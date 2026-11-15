/**
 * SERVIDOR HTTP LOCAL DEL PROTOTIPO WORKER (NODE.JS NATIVO)
 *
 * Implementa el endpoint /api/tuki/v1 con validaciones estrictas de payload,
 * orquestación del BudgetCoordinator y respuestas simuladas locales.
 * NO realiza llamadas externas y NO requiere paquetes npm.
 *
 * Correcciones aplicadas en Etapa 3.48C:
 *   H-04: el servidor genera siempre su propio requestId (UUID). El header
 *         x-request-id del cliente se usa exclusivamente como correlationId
 *         de trazabilidad en la respuesta — nunca como clave de idempotencia.
 *   H-05: el correlationId externo se valida en longitud (máx. 128 chars) y
 *         formato (alfanumérico, guión, guión_bajo, punto). Valores inválidos
 *         son rechazados con HTTP 400 antes de leer el body.
 *   H-06: se definen LIMITE_TOKENS_ENTRADA y LIMITE_TOKENS_SALIDA como
 *         constantes documentadas. Respuestas que superen LIMITE_TOKENS_SALIDA
 *         son marcadas con _output_limit_excedido en la respuesta. El futuro
 *         adaptador Gemini real DEBE pasar maxOutputTokens = LIMITE_TOKENS_SALIDA
 *         en cada llamada a la API para imponer el límite a nivel de protocolo.
 */

const http   = require("node:http");
const crypto = require("node:crypto");
const { obtenerRespuestaSimulada } = require("./mock-responses");

// ─── Constantes de contrato ───────────────────────────────────────────────────

/** Tamaño máximo del cuerpo de la petición. */
const LIMITE_PAYLOAD_BYTES = 8192; // 8 KB

/** Longitud máxima del campo 'mensaje'. */
const LONGITUD_MAX_MENSAJE = 250;

/** Número máximo de ítems en el historial conversacional. */
const MAX_HISTORIAL_ITEMS = 6;

/**
 * [H-06] Máximo de tokens de entrada estimados que se reservarán por consulta.
 * El adaptador Gemini real debe recortar el prompt si su tamaño estimado supera
 * este valor antes de llamar a la API.
 */
const LIMITE_TOKENS_ENTRADA = 1400;

/**
 * [H-06] Máximo de tokens de salida permitidos por consulta.
 * El adaptador Gemini real DEBE pasar generationConfig.maxOutputTokens = LIMITE_TOKENS_SALIDA
 * en cada llamada para imponer el límite a nivel de protocolo (no solo en SQLite).
 */
const LIMITE_TOKENS_SALIDA = 300;

/**
 * [H-05] Longitud máxima del correlationId externo (x-request-id del cliente).
 */
const MAX_CORRELATION_ID_LENGTH = 128;

/**
 * [H-05] Patrón válido para el correlationId externo.
 * Acepta: letras, dígitos, guión (-), guión_bajo (_) y punto (.).
 */
const CORRELATION_ID_REGEX = /^[a-zA-Z0-9\-_.]+$/;

// ─── Controlador HTTP ─────────────────────────────────────────────────────────

/**
 * Función controladora pura de solicitudes HTTP.
 * Desacoplada del socket TCP para permitir pruebas unitarias en memoria.
 */
function manejarPeticionHttp(req, res, budgetCoordinator) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Request-ID, X-Simulate-Failure");

    if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
    }

    const url = new URL(req.url, `http://${req.headers?.host || "localhost"}`);

    // ── Health / Métricas ────────────────────────────────────────────────────
    if (req.method === "GET" && url.pathname === "/api/tuki/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
            status: "ok",
            simulated: true,
            limites: { tokensEntrada: LIMITE_TOKENS_ENTRADA, tokensSalida: LIMITE_TOKENS_SALIDA },
            metrics: budgetCoordinator.obtenerMetricas()
        }));
        return;
    }

    // ── Parada de emergencia ─────────────────────────────────────────────────
    if (req.method === "POST" && url.pathname === "/api/tuki/emergency-stop") {
        let body = "";
        req.on("data", chunk => { body += chunk; });
        req.on("end", () => {
            try {
                const data = body ? JSON.parse(body) : {};
                const activa = data.active !== false;
                const result = budgetCoordinator.establecerParadaEmergencia(activa);
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(JSON.stringify(result));
            } catch (e) {
                res.writeHead(400, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ error: "INVALID_JSON" }));
            }
        });
        return;
    }

    // ── Endpoint principal: /api/tuki/v1 ─────────────────────────────────────
    if (req.method === "POST" && url.pathname === "/api/tuki/v1") {

        // [H-04/H-05] Validar correlationId ANTES de leer el body.
        // El x-request-id del cliente es solo trazabilidad, nunca clave de idempotencia.
        const rawCorrelationId = req.headers && req.headers["x-request-id"];
        let correlationId = null;

        if (rawCorrelationId !== undefined) {
            const cidStr = String(rawCorrelationId);
            if (cidStr.length > MAX_CORRELATION_ID_LENGTH) {
                res.writeHead(400, { "Content-Type": "application/json" });
                res.end(JSON.stringify({
                    error: "INVALID_CORRELATION_ID",
                    reason: "ID_TOO_LONG",
                    maxLength: MAX_CORRELATION_ID_LENGTH
                }));
                return;
            }
            if (!CORRELATION_ID_REGEX.test(cidStr)) {
                res.writeHead(400, { "Content-Type": "application/json" });
                res.end(JSON.stringify({
                    error: "INVALID_CORRELATION_ID",
                    reason: "INVALID_FORMAT",
                    allowedPattern: "alfanumérico, guión, guión_bajo, punto"
                }));
                return;
            }
            correlationId = cidStr;
        }

        // [H-04] requestId interno siempre generado por el servidor.
        // El cliente NO puede influir en la clave de idempotencia del coordinador.
        const internalRequestId = crypto.randomUUID();

        // ── Lectura del body ───────────────────────────────────────────────
        let body = "";
        let bytesRecibidos = 0;
        let payloadExcedido = false;

        req.on("data", chunk => {
            bytesRecibidos += chunk.length;
            if (bytesRecibidos > LIMITE_PAYLOAD_BYTES) {
                payloadExcedido = true;
                if (typeof req.destroy === "function") req.destroy();
                return;
            }
            body += chunk;
        });

        const finalizarConErrorPayload = () => {
            if (!res.headersSent) {
                res.writeHead(413, { "Content-Type": "application/json" });
                res.end(JSON.stringify({
                    error: "PAYLOAD_TOO_LARGE",
                    message: `El cuerpo de la solicitud no puede superar ${LIMITE_PAYLOAD_BYTES} bytes.`
                }));
            }
        };

        req.on("close", () => { if (payloadExcedido) finalizarConErrorPayload(); });

        req.on("end", () => {
            if (payloadExcedido) { finalizarConErrorPayload(); return; }

            // ── Parse JSON ────────────────────────────────────────────────
            let data;
            try {
                data = JSON.parse(body || "{}");
            } catch (error) {
                res.writeHead(400, { "Content-Type": "application/json" });
                res.end(JSON.stringify({
                    error: "MALFORMED_JSON",
                    message: "El cuerpo de la solicitud debe ser un JSON válido."
                }));
                return;
            }

            // ── Validaciones semánticas ───────────────────────────────────
            const mensaje = typeof data.mensaje === "string" ? data.mensaje.trim() : "";
            if (!mensaje) {
                res.writeHead(400, { "Content-Type": "application/json" });
                res.end(JSON.stringify({
                    error: "INVALID_FIELD",
                    field: "mensaje",
                    message: "El campo 'mensaje' es obligatorio y no puede estar vacío."
                }));
                return;
            }

            if (mensaje.length > LONGITUD_MAX_MENSAJE) {
                res.writeHead(400, { "Content-Type": "application/json" });
                res.end(JSON.stringify({
                    error: "MESSAGE_TOO_LONG",
                    message: `El mensaje no puede exceder ${LONGITUD_MAX_MENSAJE} caracteres.`
                }));
                return;
            }

            if (data.historial && (!Array.isArray(data.historial) || data.historial.length > MAX_HISTORIAL_ITEMS)) {
                res.writeHead(400, { "Content-Type": "application/json" });
                res.end(JSON.stringify({
                    error: "HISTORY_INVALID",
                    message: `El historial debe ser un array de hasta ${MAX_HISTORIAL_ITEMS} elementos.`
                }));
                return;
            }

            // ── Orquestación presupuestaria ───────────────────────────────
            let reserva;
            try {
                reserva = budgetCoordinator.solicitarReserva({
                    requestId: internalRequestId,
                    tokensInEstimados: LIMITE_TOKENS_ENTRADA,
                    tokensOutEstimados: LIMITE_TOKENS_SALIDA
                });
            } catch (e) {
                res.writeHead(500, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ error: "COORDINATOR_ERROR", details: e.message }));
                return;
            }

            if (!reserva.allow) {
                res.writeHead(503, {
                    "Content-Type": "application/json",
                    "X-Tuki-Fallback": "budget-exceeded"
                });
                res.end(JSON.stringify({
                    error: "SERVICE_UNAVAILABLE",
                    reason: reserva.reason,
                    message: "Servicio de IA en pausa operativa o cupo alcanzado. Active fallback local.",
                    fallback: true
                }));
                return;
            }

            // ── Simulaciones de falla para pruebas de laboratorio ─────────
            const simulacionFallo = req.headers && req.headers["x-simulate-failure"];

            // 4.1 Falla previa al envío: error local antes del fetch (libera reserva completa)
            if (simulacionFallo === "pre-send-error") {
                budgetCoordinator.liberarReservaNoEnviada({
                    requestId: internalRequestId,
                    motivo: "SIMULATED_PRE_SEND_ERROR"
                });
                res.writeHead(500, {
                    "Content-Type": "application/json",
                    "X-Tuki-Fallback": "pre-send-error"
                });
                res.end(JSON.stringify({
                    error: "PRE_SEND_FAILURE",
                    message: "Falla antes del envío. Reserva liberada íntegramente.",
                    fallback: true
                }));
                return;
            }

            // 4.2 Timeout / error tras envío: resultado incierto (imputa 100% entrada + 100% salida)
            if (simulacionFallo === "timeout" || simulacionFallo === "error500") {
                budgetCoordinator.conciliarFalloConservador({ requestId: internalRequestId });
                res.writeHead(504, {
                    "Content-Type": "application/json",
                    "X-Tuki-Fallback": "simulated-timeout"
                });
                res.end(JSON.stringify({
                    error: "GATEWAY_TIMEOUT",
                    message: "Simulación de timeout hacia proveedor upstream.",
                    fallback: true
                }));
                return;
            }

            // 4.3 [H-06] Simulación de respuesta con tokens de salida superiores al límite.
            // En producción esto ocurriría si Gemini ignorara maxOutputTokens. El prototipo
            // lo simula para verificar que el sistema detecta y registra la discrepancia.
            if (simulacionFallo === "output-overflow") {
                const mockOverflow = obtenerRespuestaSimulada(mensaje, { forzarCategoria: "output_overflow" });

                budgetCoordinator.conciliarExito({
                    requestId: internalRequestId,
                    tokensInReales: mockOverflow.usageMetadata.promptTokenCount,
                    tokensOutReales: mockOverflow.usageMetadata.candidatesTokenCount
                });

                const resHeaders = {
                    "Content-Type": "application/json",
                    "X-Request-ID": internalRequestId,
                    "X-Simulated-Backend": "true"
                };
                if (correlationId) resHeaders["X-Correlation-ID"] = correlationId;

                res.writeHead(200, resHeaders);
                res.end(JSON.stringify({
                    mensaje: mockOverflow.mensaje,
                    lugares_ids: mockOverflow.lugares_ids,
                    eventos_ids: mockOverflow.eventos_ids,
                    categoria: mockOverflow.categoria,
                    requiere_aclaracion: mockOverflow.requiere_aclaracion,
                    _simulado: true,
                    _output_limit_excedido: true,
                    _tokens_salida_reales: mockOverflow.usageMetadata.candidatesTokenCount,
                    _limite_tokens_salida: LIMITE_TOKENS_SALIDA
                }));
                return;
            }

            // ── Respuesta simulada normal ──────────────────────────────────
            const mockResult = obtenerRespuestaSimulada(mensaje);

            // [H-06] Detectar si la respuesta simulada supera el límite de salida.
            // En producción, el adaptador Gemini real evitaría esto con maxOutputTokens.
            const outputLimitExcedido = mockResult.usageMetadata.candidatesTokenCount > LIMITE_TOKENS_SALIDA;

            budgetCoordinator.conciliarExito({
                requestId: internalRequestId,
                tokensInReales: mockResult.usageMetadata.promptTokenCount,
                tokensOutReales: mockResult.usageMetadata.candidatesTokenCount
            });

            const resHeaders = {
                "Content-Type": "application/json",
                "X-Request-ID": internalRequestId,
                "X-Simulated-Backend": "true"
            };
            if (correlationId) resHeaders["X-Correlation-ID"] = correlationId;

            const responseBody = {
                mensaje: mockResult.mensaje,
                lugares_ids: mockResult.lugares_ids,
                eventos_ids: mockResult.eventos_ids,
                categoria: mockResult.categoria,
                requiere_aclaracion: mockResult.requiere_aclaracion,
                _simulado: true
            };
            if (outputLimitExcedido) {
                responseBody._output_limit_excedido = true;
                responseBody._tokens_salida_reales = mockResult.usageMetadata.candidatesTokenCount;
                responseBody._limite_tokens_salida = LIMITE_TOKENS_SALIDA;
            }

            res.writeHead(200, resHeaders);
            res.end(JSON.stringify(responseBody));
        });
        return;
    }

    // ── Ruta no encontrada ────────────────────────────────────────────────────
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "NOT_FOUND" }));
}

function crearServidorPrototipo(budgetCoordinator) {
    return http.createServer((req, res) => manejarPeticionHttp(req, res, budgetCoordinator));
}

module.exports = {
    manejarPeticionHttp,
    crearServidorPrototipo,
    LIMITE_PAYLOAD_BYTES,
    LONGITUD_MAX_MENSAJE,
    MAX_HISTORIAL_ITEMS,
    LIMITE_TOKENS_ENTRADA,
    LIMITE_TOKENS_SALIDA,
    MAX_CORRELATION_ID_LENGTH,
    CORRELATION_ID_REGEX
};
