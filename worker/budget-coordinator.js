/**
 * TUKI BUDGET COORDINATOR (PROTOTIPO LOCAL SIMULADO)
 *
 * Módulo desacoplado de control presupuestario y reservas atómicas SQLite.
 * Diseñado para validar la lógica transaccional antes de su traslación a Cloudflare Durable Objects.
 *
 * Correcciones aplicadas en Etapa 3.48C:
 *   H-01: purga acotada de registros terminales (CONCILIADO, NO_ENVIADO) en rotación de fecha.
 *   H-02: conciliarTardiaSolicitudIncierta detecta y señala consumo superior a la reserva.
 *   H-03: promoción segura de reservas huérfanas (RESERVADO expiradas) a FALLO_CONSERVADOR
 *         en cada rotación y bajo solicitud directa.
 */

/** Tiempo máximo tolerado de una reserva en estado RESERVADO antes de considerarla huérfana. */
const TIMEOUT_RESERVA_HUERFANA_MS_DEFAULT = 5 * 60 * 1000; // 5 minutos

/** Tiempo que se conservan registros terminales (CONCILIADO / NO_ENVIADO) antes de purgarlos. */
const RETENCION_TERMINAL_MS_DEFAULT = 30 * 24 * 60 * 60 * 1000; // 30 días

class TukiBudgetCoordinator {
    /**
     * @param {object} db - Instancia de node:sqlite DatabaseSync
     * @param {object} [opciones]
     * @param {number} [opciones.limiteDiarioTokens=50000]
     * @param {number} [opciones.limiteMensualTokens=500000]
     * @param {number} [opciones.timeoutReservaHuerfanaMs=300000]  - 5 min por defecto
     * @param {number} [opciones.retencionTerminalMs=2592000000]   - 30 días por defecto
     */
    constructor(db, {
        limiteDiarioTokens = 50000,
        limiteMensualTokens = 500000,
        timeoutReservaHuerfanaMs = TIMEOUT_RESERVA_HUERFANA_MS_DEFAULT,
        retencionTerminalMs = RETENCION_TERMINAL_MS_DEFAULT
    } = {}) {
        if (!db) throw new Error("Se requiere una instancia válida de base de datos SQLite.");
        this.db = db;
        this.limiteDiarioTokens = limiteDiarioTokens;
        this.limiteMensualTokens = limiteMensualTokens;
        this.timeoutReservaHuerfanaMs = timeoutReservaHuerfanaMs;
        this.retencionTerminalMs = retencionTerminalMs;
        this._inicializarTablas();
    }

    _formatoFechaDia(fecha = new Date()) {
        return fecha.toISOString().slice(0, 10); // YYYY-MM-DD
    }

    _formatoFechaMes(fecha = new Date()) {
        return fecha.toISOString().slice(0, 7); // YYYY-MM
    }

    _inicializarTablas() {
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS control_presupuesto (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                limite_diario_tokens INTEGER NOT NULL,
                limite_mensual_tokens INTEGER NOT NULL,
                diario_in_tokens INTEGER NOT NULL DEFAULT 0,
                diario_out_tokens INTEGER NOT NULL DEFAULT 0,
                mensual_in_tokens INTEGER NOT NULL DEFAULT 0,
                mensual_out_tokens INTEGER NOT NULL DEFAULT 0,
                reservas_activas_in INTEGER NOT NULL DEFAULT 0,
                reservas_activas_out INTEGER NOT NULL DEFAULT 0,
                parada_emergencia INTEGER NOT NULL DEFAULT 0,
                fecha_dia TEXT NOT NULL,
                fecha_mes TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS solicitudes_reservas (
                request_id TEXT PRIMARY KEY,
                estado TEXT NOT NULL CHECK (estado IN ('RESERVADO', 'CONCILIADO', 'FALLO_CONSERVADOR', 'NO_ENVIADO')),
                tokens_in_reservados INTEGER NOT NULL,
                tokens_out_reservados INTEGER NOT NULL,
                tokens_in_reales INTEGER DEFAULT 0,
                tokens_out_reales INTEGER DEFAULT 0,
                timestamp INTEGER NOT NULL,
                motivo_liberacion TEXT
            );

            CREATE INDEX IF NOT EXISTS idx_solicitudes_estado_ts
            ON solicitudes_reservas (estado, timestamp);
        `);

        const diaHoy = this._formatoFechaDia();
        const mesHoy = this._formatoFechaMes();

        const row = this.db.prepare("SELECT id FROM control_presupuesto WHERE id = 1;").get();
        if (!row) {
            this.db.prepare(`
                INSERT INTO control_presupuesto (
                    id, limite_diario_tokens, limite_mensual_tokens,
                    fecha_dia, fecha_mes
                ) VALUES (1, ?, ?, ?, ?);
            `).run(this.limiteDiarioTokens, this.limiteMensualTokens, diaHoy, mesHoy);
        }
    }

    // ─── Rotación de período ───────────────────────────────────────────────────

    /**
     * Verifica si cambió el día o el mes y ejecuta, en este orden:
     *   1. Resetea los contadores del período que cerró.
     *   2. Promueve reservas huérfanas (expiradas) al período nuevo.
     *   3. Purga registros terminales viejos (solo en rotaciones).
     *
     * Debe llamarse siempre dentro de un BEGIN IMMEDIATE TRANSACTION activo.
     */
    _verificarRotacionFechas(ahora = new Date()) {
        const diaActual = this._formatoFechaDia(ahora);
        const mesActual = this._formatoFechaMes(ahora);
        const ahoraMs = ahora.getTime();

        const ctrl = this.db.prepare(
            "SELECT fecha_dia, fecha_mes FROM control_presupuesto WHERE id = 1;"
        ).get();
        if (!ctrl) return;

        if (ctrl.fecha_mes !== mesActual) {
            // 1. Reset mensual y diario
            this.db.prepare(`
                UPDATE control_presupuesto
                SET fecha_mes = ?, fecha_dia = ?,
                    diario_in_tokens = 0, diario_out_tokens = 0,
                    mensual_in_tokens = 0, mensual_out_tokens = 0
                WHERE id = 1;
            `).run(mesActual, diaActual);

            // 2. Promover huérfanas al nuevo período (DESPUÉS del reset)
            this._promoverReservasHuerfanas(ahoraMs);

            // 3. Purgar terminales viejos
            this._purgarTerminalesEnTransaccion(ahoraMs);

        } else if (ctrl.fecha_dia !== diaActual) {
            // 1. Reset solo diario
            this.db.prepare(`
                UPDATE control_presupuesto
                SET fecha_dia = ?, diario_in_tokens = 0, diario_out_tokens = 0
                WHERE id = 1;
            `).run(diaActual);

            // 2. Promover huérfanas al nuevo día (DESPUÉS del reset)
            this._promoverReservasHuerfanas(ahoraMs);

            // 3. Purgar terminales viejos
            this._purgarTerminalesEnTransaccion(ahoraMs);

        } else {
            // Mismo período: solo verificar huérfanas sin resetear nada
            this._promoverReservasHuerfanas(ahoraMs);
        }
    }

    // ─── Gestión de reservas huérfanas (H-03) ─────────────────────────────────

    /**
     * [PRIVADO] Convierte a FALLO_CONSERVADOR todas las reservas en estado RESERVADO
     * cuyo timestamp supera el umbral de expiración. Debe ejecutarse dentro de una
     * transacción activa.
     *
     * Los tokens imputados se acumulan al período corriente (el que quedó activo
     * después de cualquier reset de fecha), lo que garantiza que el consumo incierto
     * siempre quede registrado contra algún período y nunca se pierda.
     *
     * @param {number} ahoraMs - Timestamp de referencia en milisegundos.
     * @returns {number} Cantidad de reservas promovidas.
     */
    _promoverReservasHuerfanas(ahoraMs) {
        const umbral = ahoraMs - this.timeoutReservaHuerfanaMs;

        // Obtener totales de huérfanas en un solo SELECT (eficiente)
        const totales = this.db.prepare(`
            SELECT SUM(tokens_in_reservados) AS total_in,
                   SUM(tokens_out_reservados) AS total_out,
                   COUNT(*) AS cnt
            FROM solicitudes_reservas
            WHERE estado = 'RESERVADO' AND timestamp < ?;
        `).get(umbral);

        if (!totales || !totales.cnt) return 0;

        // Actualizar estado de todas las huérfanas en un solo UPDATE
        this.db.prepare(`
            UPDATE solicitudes_reservas
            SET estado = 'FALLO_CONSERVADOR',
                tokens_in_reales = tokens_in_reservados,
                tokens_out_reales = tokens_out_reservados
            WHERE estado = 'RESERVADO' AND timestamp < ?;
        `).run(umbral);

        // Ajustar contadores globales: liberar reservas activas e imputar al período corriente
        this.db.prepare(`
            UPDATE control_presupuesto
            SET reservas_activas_in  = MAX(0, reservas_activas_in  - ?),
                reservas_activas_out = MAX(0, reservas_activas_out - ?),
                diario_in_tokens     = diario_in_tokens     + ?,
                diario_out_tokens    = diario_out_tokens    + ?,
                mensual_in_tokens    = mensual_in_tokens    + ?,
                mensual_out_tokens   = mensual_out_tokens   + ?
            WHERE id = 1;
        `).run(
            totales.total_in, totales.total_out,
            totales.total_in, totales.total_out,
            totales.total_in, totales.total_out
        );

        return totales.cnt;
    }

    /**
     * Promueve reservas huérfanas en su propia transacción atómica.
     * Uso directo para mantenimiento o pruebas.
     *
     * @param {number} [ahoraMs] - Timestamp de referencia (por defecto Date.now()).
     * @returns {{ promovidas: number }}
     */
    promoverReservasHuerfanas(ahoraMs = Date.now()) {
        this.db.exec("BEGIN IMMEDIATE TRANSACTION;");
        try {
            const count = this._promoverReservasHuerfanas(ahoraMs);
            this.db.exec("COMMIT;");
            return { promovidas: count };
        } catch (error) {
            this.db.exec("ROLLBACK;");
            throw error;
        }
    }

    // ─── Purga de registros terminales (H-01) ─────────────────────────────────

    /**
     * [PRIVADO] Elimina registros CONCILIADO y NO_ENVIADO más viejos que el período
     * de retención. Nunca elimina RESERVADO ni FALLO_CONSERVADOR.
     * Debe ejecutarse dentro de una transacción activa.
     */
    _purgarTerminalesEnTransaccion(ahoraMs) {
        const umbral = ahoraMs - this.retencionTerminalMs;
        const result = this.db.prepare(`
            DELETE FROM solicitudes_reservas
            WHERE estado IN ('CONCILIADO', 'NO_ENVIADO')
            AND timestamp < ?;
        `).run(umbral);
        return result.changes;
    }

    /**
     * Elimina registros terminales (CONCILIADO y NO_ENVIADO) más viejos que
     * `retencionTerminalMs`. Preserva RESERVADO y FALLO_CONSERVADOR intactos.
     *
     * Uso recomendado: tarea periódica de mantenimiento (no en cada petición).
     *
     * @param {number} [ahoraMs] - Timestamp de referencia (por defecto Date.now()).
     * @returns {{ purgados: number }}
     */
    purgarRegistrosTerminales(ahoraMs = Date.now()) {
        this.db.exec("BEGIN IMMEDIATE TRANSACTION;");
        try {
            const purgados = this._purgarTerminalesEnTransaccion(ahoraMs);
            this.db.exec("COMMIT;");
            return { purgados };
        } catch (error) {
            this.db.exec("ROLLBACK;");
            throw error;
        }
    }

    // ─── Reservas ─────────────────────────────────────────────────────────────

    /**
     * Solicita una reserva pesimista de presupuesto antes de despachar al proveedor.
     * Garantiza idempotencia por requestId.
     */
    solicitarReserva({ requestId, tokensInEstimados = 1400, tokensOutEstimados = 300, fecha = new Date() }) {
        if (!requestId || typeof requestId !== "string") {
            throw new Error("requestId es obligatorio y debe ser un string.");
        }

        this.db.exec("BEGIN IMMEDIATE TRANSACTION;");
        try {
            this._verificarRotacionFechas(fecha);

            // 1. Verificar idempotencia de la reserva
            const reservaExistente = this.db.prepare(
                "SELECT request_id, estado, tokens_in_reservados, tokens_out_reservados FROM solicitudes_reservas WHERE request_id = ?;"
            ).get(requestId);

            if (reservaExistente) {
                this.db.exec("COMMIT;");
                return {
                    allow: reservaExistente.estado === "RESERVADO",
                    requestId,
                    reutilizada: true,
                    estado: reservaExistente.estado,
                    reason: reservaExistente.estado !== "RESERVADO" ? "ID_ALREADY_USED" : undefined,
                    reserved: {
                        in: reservaExistente.tokens_in_reservados,
                        out: reservaExistente.tokens_out_reservados
                    }
                };
            }

            // 2. Leer control presupuestario global
            const ctrl = this.db.prepare(`
                SELECT limite_diario_tokens, limite_mensual_tokens,
                       diario_in_tokens, diario_out_tokens,
                       mensual_in_tokens, mensual_out_tokens,
                       reservas_activas_in, reservas_activas_out,
                       parada_emergencia
                FROM control_presupuesto WHERE id = 1;
            `).get();

            // A. Interruptor de emergencia
            if (ctrl.parada_emergencia === 1) {
                this.db.exec("COMMIT;");
                return {
                    allow: false,
                    requestId,
                    reason: "EMERGENCY_STOP_ACTIVE",
                    message: "Parada de emergencia activada manualmente en el coordinador."
                };
            }

            const totalReservaPedida = tokensInEstimados + tokensOutEstimados;

            // B. Límite diario
            const usoDiarioComprometido = (ctrl.diario_in_tokens + ctrl.diario_out_tokens) +
                                          (ctrl.reservas_activas_in + ctrl.reservas_activas_out);
            if (usoDiarioComprometido + totalReservaPedida > ctrl.limite_diario_tokens) {
                this.db.exec("COMMIT;");
                return {
                    allow: false,
                    requestId,
                    reason: "DAILY_LIMIT_EXCEEDED",
                    limit: ctrl.limite_diario_tokens,
                    committed: usoDiarioComprometido,
                    requested: totalReservaPedida
                };
            }

            // C. Límite mensual
            const usoMensualComprometido = (ctrl.mensual_in_tokens + ctrl.mensual_out_tokens) +
                                           (ctrl.reservas_activas_in + ctrl.reservas_activas_out);
            if (usoMensualComprometido + totalReservaPedida > ctrl.limite_mensual_tokens) {
                this.db.exec("COMMIT;");
                return {
                    allow: false,
                    requestId,
                    reason: "MONTHLY_LIMIT_EXCEEDED",
                    limit: ctrl.limite_mensual_tokens,
                    committed: usoMensualComprometido,
                    requested: totalReservaPedida
                };
            }

            // 3. Registrar la reserva atómicamente
            this.db.prepare(`
                INSERT INTO solicitudes_reservas (
                    request_id, estado, tokens_in_reservados, tokens_out_reservados, timestamp
                ) VALUES (?, 'RESERVADO', ?, ?, ?);
            `).run(requestId, tokensInEstimados, tokensOutEstimados, Date.now());

            this.db.prepare(`
                UPDATE control_presupuesto
                SET reservas_activas_in  = reservas_activas_in  + ?,
                    reservas_activas_out = reservas_activas_out + ?
                WHERE id = 1;
            `).run(tokensInEstimados, tokensOutEstimados);

            this.db.exec("COMMIT;");
            return {
                allow: true,
                requestId,
                reutilizada: false,
                reserved: { in: tokensInEstimados, out: tokensOutEstimados }
            };
        } catch (error) {
            this.db.exec("ROLLBACK;");
            throw error;
        }
    }

    // ─── Conciliaciones ───────────────────────────────────────────────────────

    /**
     * Concilia una solicitud exitosa imputando los tokens reales de usageMetadata.
     * Idempotente: una segunda llamada con el mismo requestId retorna alreadySettled.
     */
    conciliarExito({ requestId, tokensInReales, tokensOutReales }) {
        if (!requestId) throw new Error("requestId es obligatorio.");
        if (!Number.isSafeInteger(tokensInReales) || tokensInReales < 0) {
            throw new Error("tokensInReales debe ser un entero no negativo.");
        }
        if (!Number.isSafeInteger(tokensOutReales) || tokensOutReales < 0) {
            throw new Error("tokensOutReales debe ser un entero no negativo.");
        }

        this.db.exec("BEGIN IMMEDIATE TRANSACTION;");
        try {
            const reserva = this.db.prepare(
                "SELECT estado, tokens_in_reservados, tokens_out_reservados FROM solicitudes_reservas WHERE request_id = ?;"
            ).get(requestId);

            if (!reserva) {
                this.db.exec("COMMIT;");
                return { error: "NOT_FOUND", requestId };
            }

            if (reserva.estado === "CONCILIADO") {
                this.db.exec("COMMIT;");
                return {
                    alreadySettled: true,
                    requestId,
                    message: "La solicitud ya fue conciliada previamente de forma idempotente."
                };
            }

            if (reserva.estado !== "RESERVADO") {
                this.db.exec("COMMIT;");
                return {
                    error: "INVALID_STATE",
                    requestId,
                    currentState: reserva.estado,
                    message: `Solo RESERVADO puede conciliarse con éxito. Estado actual: ${reserva.estado}.`
                };
            }

            this.db.prepare(`
                UPDATE solicitudes_reservas
                SET estado = 'CONCILIADO',
                    tokens_in_reales = ?,
                    tokens_out_reales = ?
                WHERE request_id = ?;
            `).run(tokensInReales, tokensOutReales, requestId);

            this.db.prepare(`
                UPDATE control_presupuesto
                SET reservas_activas_in  = MAX(0, reservas_activas_in  - ?),
                    reservas_activas_out = MAX(0, reservas_activas_out - ?),
                    diario_in_tokens     = diario_in_tokens  + ?,
                    diario_out_tokens    = diario_out_tokens + ?,
                    mensual_in_tokens    = mensual_in_tokens  + ?,
                    mensual_out_tokens   = mensual_out_tokens + ?
                WHERE id = 1;
            `).run(
                reserva.tokens_in_reservados,
                reserva.tokens_out_reservados,
                tokensInReales,
                tokensOutReales,
                tokensInReales,
                tokensOutReales
            );

            this.db.exec("COMMIT;");
            return {
                settled: true,
                requestId,
                actual: { in: tokensInReales, out: tokensOutReales }
            };
        } catch (error) {
            this.db.exec("ROLLBACK;");
            throw error;
        }
    }

    /**
     * Tratamiento conservador ante timeout, fallo de red o respuesta incierta del upstream.
     * Imputa el 100% de entrada Y el 100% de salida reservadas (total: tokensIn + tokensOut).
     * El upstream pudo haber procesado el prompt y generado tokens antes de la interrupción.
     * Idempotente: reintentos sobre el mismo requestId retornan alreadySettled.
     */
    conciliarFalloConservador({ requestId }) {
        if (!requestId) throw new Error("requestId es obligatorio.");

        this.db.exec("BEGIN IMMEDIATE TRANSACTION;");
        try {
            const reserva = this.db.prepare(
                "SELECT estado, tokens_in_reservados, tokens_out_reservados FROM solicitudes_reservas WHERE request_id = ?;"
            ).get(requestId);

            if (!reserva) {
                this.db.exec("COMMIT;");
                return { error: "NOT_FOUND", requestId };
            }

            if (reserva.estado === "FALLO_CONSERVADOR" || reserva.estado === "CONCILIADO") {
                this.db.exec("COMMIT;");
                return {
                    alreadySettled: true,
                    requestId,
                    currentState: reserva.estado
                };
            }

            if (reserva.estado !== "RESERVADO") {
                this.db.exec("COMMIT;");
                return {
                    error: "INVALID_STATE",
                    requestId,
                    currentState: reserva.estado,
                    message: `Solo RESERVADO puede transicionar a FALLO_CONSERVADOR. Estado actual: ${reserva.estado}.`
                };
            }

            // Imputar 100% entrada + 100% salida reservadas
            this.db.prepare(`
                UPDATE solicitudes_reservas
                SET estado = 'FALLO_CONSERVADOR',
                    tokens_in_reales  = ?,
                    tokens_out_reales = ?
                WHERE request_id = ?;
            `).run(reserva.tokens_in_reservados, reserva.tokens_out_reservados, requestId);

            this.db.prepare(`
                UPDATE control_presupuesto
                SET reservas_activas_in  = MAX(0, reservas_activas_in  - ?),
                    reservas_activas_out = MAX(0, reservas_activas_out - ?),
                    diario_in_tokens     = diario_in_tokens  + ?,
                    diario_out_tokens    = diario_out_tokens + ?,
                    mensual_in_tokens    = mensual_in_tokens  + ?,
                    mensual_out_tokens   = mensual_out_tokens + ?
                WHERE id = 1;
            `).run(
                reserva.tokens_in_reservados,
                reserva.tokens_out_reservados,
                reserva.tokens_in_reservados,
                reserva.tokens_out_reservados,
                reserva.tokens_in_reservados,
                reserva.tokens_out_reservados
            );

            this.db.exec("COMMIT;");
            return {
                settled: true,
                requestId,
                conservative: true,
                imputedInputTokens: reserva.tokens_in_reservados,
                imputedOutputTokens: reserva.tokens_out_reservados,
                totalImputedTokens: reserva.tokens_in_reservados + reserva.tokens_out_reservados
            };
        } catch (error) {
            this.db.exec("ROLLBACK;");
            throw error;
        }
    }

    /**
     * Liberación completa para solicitudes que fallaron ANTES de ser enviadas al proveedor.
     * No devenga ningún consumo acumulado. Libera el 100% de las reservas activas.
     * Idempotente si se llama en estado NO_ENVIADO.
     */
    liberarReservaNoEnviada({ requestId, motivo = "PRE_SEND_ERROR" }) {
        if (!requestId) throw new Error("requestId es obligatorio.");

        this.db.exec("BEGIN IMMEDIATE TRANSACTION;");
        try {
            const reserva = this.db.prepare(
                "SELECT estado, tokens_in_reservados, tokens_out_reservados FROM solicitudes_reservas WHERE request_id = ?;"
            ).get(requestId);

            if (!reserva) {
                this.db.exec("COMMIT;");
                return { error: "NOT_FOUND", requestId };
            }

            if (reserva.estado === "NO_ENVIADO") {
                this.db.exec("COMMIT;");
                return {
                    alreadyReleased: true,
                    requestId,
                    currentState: "NO_ENVIADO"
                };
            }

            if (reserva.estado !== "RESERVADO") {
                this.db.exec("COMMIT;");
                return {
                    error: "INVALID_STATE",
                    requestId,
                    currentState: reserva.estado,
                    message: `Solo RESERVADO puede liberarse como NO_ENVIADO. Estado actual: ${reserva.estado}.`
                };
            }

            this.db.prepare(`
                UPDATE solicitudes_reservas
                SET estado = 'NO_ENVIADO',
                    tokens_in_reales  = 0,
                    tokens_out_reales = 0,
                    motivo_liberacion = ?
                WHERE request_id = ?;
            `).run(String(motivo || "").slice(0, 64), requestId);

            this.db.prepare(`
                UPDATE control_presupuesto
                SET reservas_activas_in  = MAX(0, reservas_activas_in  - ?),
                    reservas_activas_out = MAX(0, reservas_activas_out - ?)
                WHERE id = 1;
            `).run(reserva.tokens_in_reservados, reserva.tokens_out_reservados);

            this.db.exec("COMMIT;");
            return {
                released: true,
                requestId,
                motivo: String(motivo || "").slice(0, 64),
                releasedInputTokens: reserva.tokens_in_reservados,
                releasedOutputTokens: reserva.tokens_out_reservados
            };
        } catch (error) {
            this.db.exec("ROLLBACK;");
            throw error;
        }
    }

    /**
     * Conciliación tardía e idempotente de una solicitud en FALLO_CONSERVADOR.
     * Aplica si con posterioridad se obtienen métricas auditadas fehacientes del proveedor.
     *
     * Detecta y señala (H-02) si el consumo real supera la reserva original. En ese caso
     * aplica igualmente el delta (el consumo ya ocurrió), pero retorna overflowDetectado=true
     * para que el sistema de auditoría lo registre.
     *
     * Idempotente: si ya fue CONCILIADO, retorna alreadySettled.
     */
    conciliarTardiaSolicitudIncierta({ requestId, tokensInReales, tokensOutReales }) {
        if (!requestId) throw new Error("requestId es obligatorio.");
        if (!Number.isSafeInteger(tokensInReales) || tokensInReales < 0) {
            throw new Error("tokensInReales debe ser un entero no negativo.");
        }
        if (!Number.isSafeInteger(tokensOutReales) || tokensOutReales < 0) {
            throw new Error("tokensOutReales debe ser un entero no negativo.");
        }

        this.db.exec("BEGIN IMMEDIATE TRANSACTION;");
        try {
            const reserva = this.db.prepare(
                "SELECT estado, tokens_in_reservados, tokens_out_reservados, tokens_in_reales, tokens_out_reales FROM solicitudes_reservas WHERE request_id = ?;"
            ).get(requestId);

            if (!reserva) {
                this.db.exec("COMMIT;");
                return { error: "NOT_FOUND", requestId };
            }

            if (reserva.estado === "CONCILIADO") {
                this.db.exec("COMMIT;");
                return {
                    alreadySettled: true,
                    requestId,
                    message: "La solicitud incierta ya fue ajustada y conciliada previamente."
                };
            }

            if (reserva.estado !== "FALLO_CONSERVADOR") {
                this.db.exec("COMMIT;");
                return {
                    error: "INVALID_STATE",
                    requestId,
                    currentState: reserva.estado,
                    message: `Solo FALLO_CONSERVADOR puede conciliarse tardíamente. Estado actual: ${reserva.estado}.`
                };
            }

            // H-02: Detectar si el consumo real supera la reserva original
            const overflowDetectado = tokensInReales > reserva.tokens_in_reservados ||
                                      tokensOutReales > reserva.tokens_out_reservados;

            // Delta respecto a la imputación conservadora previa
            const deltaIn  = tokensInReales  - reserva.tokens_in_reales;
            const deltaOut = tokensOutReales - reserva.tokens_out_reales;

            this.db.prepare(`
                UPDATE solicitudes_reservas
                SET estado = 'CONCILIADO',
                    tokens_in_reales  = ?,
                    tokens_out_reales = ?
                WHERE request_id = ?;
            `).run(tokensInReales, tokensOutReales, requestId);

            // Ajustar contadores con el delta. MAX(0,...) evita negativos por redondeo.
            this.db.prepare(`
                UPDATE control_presupuesto
                SET diario_in_tokens   = MAX(0, diario_in_tokens   + ?),
                    diario_out_tokens  = MAX(0, diario_out_tokens  + ?),
                    mensual_in_tokens  = MAX(0, mensual_in_tokens  + ?),
                    mensual_out_tokens = MAX(0, mensual_out_tokens + ?)
                WHERE id = 1;
            `).run(deltaIn, deltaOut, deltaIn, deltaOut);

            this.db.exec("COMMIT;");
            return {
                settled: true,
                lateSettled: true,
                requestId,
                overflowDetectado,
                previousImputed: { in: reserva.tokens_in_reales, out: reserva.tokens_out_reales },
                actual: { in: tokensInReales, out: tokensOutReales },
                delta: { in: deltaIn, out: deltaOut }
            };
        } catch (error) {
            this.db.exec("ROLLBACK;");
            throw error;
        }
    }

    // ─── Control de emergencia ─────────────────────────────────────────────────

    /**
     * Activa o desactiva el interruptor manual de emergencia persistente.
     */
    establecerParadaEmergencia(activa = true) {
        const val = activa ? 1 : 0;
        this.db.prepare("UPDATE control_presupuesto SET parada_emergencia = ? WHERE id = 1;").run(val);
        return { emergencyStop: Boolean(activa) };
    }

    // ─── Métricas ─────────────────────────────────────────────────────────────

    /**
     * Consulta el estado de métricas presupuestarias actuales.
     */
    obtenerMetricas() {
        return this.db.prepare(`
            SELECT limite_diario_tokens, limite_mensual_tokens,
                   diario_in_tokens, diario_out_tokens,
                   (diario_in_tokens + diario_out_tokens) AS diario_total_tokens,
                   mensual_in_tokens, mensual_out_tokens,
                   (mensual_in_tokens + mensual_out_tokens) AS mensual_total_tokens,
                   reservas_activas_in, reservas_activas_out,
                   (reservas_activas_in + reservas_activas_out) AS reservas_activas_total,
                   parada_emergencia, fecha_dia, fecha_mes
            FROM control_presupuesto WHERE id = 1;
        `).get();
    }
}

module.exports = { TukiBudgetCoordinator };
