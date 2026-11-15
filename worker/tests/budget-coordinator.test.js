const assert = require("node:assert/strict");
const test   = require("node:test");
const http   = require("node:http");
const fs     = require("node:fs");
const path   = require("node:path");
const { EventEmitter } = require("node:events");
const { DatabaseSync } = require("node:sqlite");

const { TukiBudgetCoordinator } = require("../budget-coordinator");
const {
    manejarPeticionHttp,
    LIMITE_PAYLOAD_BYTES,
    LONGITUD_MAX_MENSAJE,
    MAX_HISTORIAL_ITEMS,
    LIMITE_TOKENS_ENTRADA,
    LIMITE_TOKENS_SALIDA,
    MAX_CORRELATION_ID_LENGTH
} = require("../server");

// ─── Helper HTTP en memoria (sin sockets TCP) ─────────────────────────────────

function enviarPostMemoria(budgetCoordinator, ruta, cuerpo, encabezados = {}) {
    return new Promise(resolve => {
        const bodyStr = typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo);
        const req = new EventEmitter();
        req.method = "POST";
        req.url    = ruta;
        req.headers = {
            host: "127.0.0.1",
            "content-type": "application/json",
            "content-length": String(Buffer.byteLength(bodyStr)),
            ...encabezados
        };
        req.destroy = () => req.emit("close");

        const resHeaders = {};
        let resStatusCode = 200;
        let resData = "";

        const res = {
            headersSent: false,
            setHeader: (k, v) => { resHeaders[k.toLowerCase()] = String(v); },
            writeHead: (status, headers = {}) => {
                resStatusCode = status;
                res.headersSent = true;
                for (const [k, v] of Object.entries(headers)) {
                    resHeaders[k.toLowerCase()] = String(v);
                }
            },
            write: (chunk) => { resData += String(chunk || ""); },
            end: (chunk) => {
                if (chunk) resData += String(chunk || "");
                let parsed = null;
                try { parsed = JSON.parse(resData); } catch (_) { parsed = resData; }
                resolve({ status: resStatusCode, headers: resHeaders, body: parsed });
            }
        };

        manejarPeticionHttp(req, res, budgetCoordinator);

        if (bodyStr.length > 0) req.emit("data", Buffer.from(bodyStr));
        req.emit("end");
    });
}

// ═══════════════════════════════════════════════════════════════════════════════
// SUITE ORIGINAL (tests 1–17) — sin cambios
// ═══════════════════════════════════════════════════════════════════════════════

test("1. Reserva normal: reserva fondos y pasa a estado RESERVADO", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 10000, limiteMensualTokens: 50000 });

    const res = coord.solicitarReserva({ requestId: "req-1", tokensInEstimados: 1400, tokensOutEstimados: 300 });

    assert.equal(res.allow, true);
    assert.equal(res.reutilizada, false);
    assert.deepEqual(res.reserved, { in: 1400, out: 300 });

    const m = coord.obtenerMetricas();
    assert.equal(m.reservas_activas_in, 1400);
    assert.equal(m.reservas_activas_out, 300);
    assert.equal(m.diario_in_tokens, 0);
    assert.equal(m.diario_out_tokens, 0);
});

test("2. Rechazo por límite diario: frena cuando reservas + acumulado superan el cupo diario", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 2000, limiteMensualTokens: 50000 });

    const res1 = coord.solicitarReserva({ requestId: "req-1", tokensInEstimados: 1400, tokensOutEstimados: 300 });
    assert.equal(res1.allow, true);

    const res2 = coord.solicitarReserva({ requestId: "req-2", tokensInEstimados: 1400, tokensOutEstimados: 300 });
    assert.equal(res2.allow, false);
    assert.equal(res2.reason, "DAILY_LIMIT_EXCEEDED");
    assert.equal(res2.limit, 2000);
});

test("3. Rechazo por límite mensual: frena cuando el acumulado mensual supera el tope", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 10000, limiteMensualTokens: 3000 });

    const r1 = coord.solicitarReserva({ requestId: "req-1", tokensInEstimados: 1400, tokensOutEstimados: 300 });
    assert.equal(r1.allow, true);

    const r2 = coord.solicitarReserva({ requestId: "req-2", tokensInEstimados: 1400, tokensOutEstimados: 300 });
    assert.equal(r2.allow, false);
    assert.equal(r2.reason, "MONTHLY_LIMIT_EXCEEDED");
});

test("4. Rechazo por parada de emergencia activada", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 50000, limiteMensualTokens: 500000 });

    coord.establecerParadaEmergencia(true);
    const res = coord.solicitarReserva({ requestId: "req-emerg", tokensInEstimados: 1000, tokensOutEstimados: 100 });
    assert.equal(res.allow, false);
    assert.equal(res.reason, "EMERGENCY_STOP_ACTIVE");

    coord.establecerParadaEmergencia(false);
    const res2 = coord.solicitarReserva({ requestId: "req-reanudado", tokensInEstimados: 1000, tokensOutEstimados: 100 });
    assert.equal(res2.allow, true);
});

test("5. Conciliación exitosa: devenga tokens reales y libera reservas activas", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 50000, limiteMensualTokens: 500000 });

    coord.solicitarReserva({ requestId: "req-ok", tokensInEstimados: 1400, tokensOutEstimados: 300 });
    let m = coord.obtenerMetricas();
    assert.equal(m.reservas_activas_in, 1400);
    assert.equal(m.reservas_activas_out, 300);

    const conciliacion = coord.conciliarExito({ requestId: "req-ok", tokensInReales: 1045, tokensOutReales: 112 });
    assert.equal(conciliacion.settled, true);

    m = coord.obtenerMetricas();
    assert.equal(m.reservas_activas_in, 0);
    assert.equal(m.reservas_activas_out, 0);
    assert.equal(m.diario_in_tokens, 1045);
    assert.equal(m.diario_out_tokens, 112);
    assert.equal(m.mensual_in_tokens, 1045);
    assert.equal(m.mensual_out_tokens, 112);
});

test("6. Conciliación duplicada (idempotencia): no altera saldos ante reintentos", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 50000, limiteMensualTokens: 500000 });

    coord.solicitarReserva({ requestId: "req-idem", tokensInEstimados: 1400, tokensOutEstimados: 300 });
    coord.conciliarExito({ requestId: "req-idem", tokensInReales: 1000, tokensOutReales: 100 });

    const m1 = coord.obtenerMetricas();

    const segunda = coord.conciliarExito({ requestId: "req-idem", tokensInReales: 1000, tokensOutReales: 100 });
    assert.equal(segunda.alreadySettled, true);

    const m2 = coord.obtenerMetricas();
    assert.equal(m2.diario_in_tokens, m1.diario_in_tokens);
    assert.equal(m2.diario_out_tokens, m1.diario_out_tokens);
});

test("7. Timeout tras envío: retiene entrada y salida (1.400 In + 300 Out)", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 50000, limiteMensualTokens: 500000 });

    coord.solicitarReserva({ requestId: "req-timeout-conservador", tokensInEstimados: 1400, tokensOutEstimados: 300 });

    const fallo = coord.conciliarFalloConservador({ requestId: "req-timeout-conservador" });
    assert.equal(fallo.settled, true);
    assert.equal(fallo.conservative, true);
    assert.equal(fallo.imputedInputTokens, 1400);
    assert.equal(fallo.imputedOutputTokens, 300);
    assert.equal(fallo.totalImputedTokens, 1700);

    const m = coord.obtenerMetricas();
    assert.equal(m.reservas_activas_in, 0);
    assert.equal(m.reservas_activas_out, 0);
    assert.equal(m.diario_in_tokens, 1400);
    assert.equal(m.diario_out_tokens, 300);
    assert.equal(m.diario_total_tokens, 1700);
    assert.equal(m.mensual_in_tokens, 1400);
    assert.equal(m.mensual_out_tokens, 300);
});

test("8. Error previo al envío: libera la reserva completa sin devengar consumo", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 50000, limiteMensualTokens: 500000 });

    coord.solicitarReserva({ requestId: "req-pre-send-error", tokensInEstimados: 1400, tokensOutEstimados: 300 });

    const lib = coord.liberarReservaNoEnviada({ requestId: "req-pre-send-error", motivo: "CLIENT_DISCONNECT" });
    assert.equal(lib.released, true);
    assert.equal(lib.releasedInputTokens, 1400);
    assert.equal(lib.releasedOutputTokens, 300);

    const m = coord.obtenerMetricas();
    assert.equal(m.reservas_activas_in, 0);
    assert.equal(m.reservas_activas_out, 0);
    assert.equal(m.diario_in_tokens, 0);
    assert.equal(m.diario_out_tokens, 0);
    assert.equal(m.mensual_total_tokens, 0);
});

test("9. Reintento del mismo timeout: no duplica consumo (idempotencia de FALLO_CONSERVADOR)", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 50000, limiteMensualTokens: 500000 });

    coord.solicitarReserva({ requestId: "req-retry-timeout", tokensInEstimados: 1400, tokensOutEstimados: 300 });

    const res1 = coord.conciliarFalloConservador({ requestId: "req-retry-timeout" });
    assert.equal(res1.settled, true);

    const m1 = coord.obtenerMetricas();
    assert.equal(m1.diario_total_tokens, 1700);

    const res2 = coord.conciliarFalloConservador({ requestId: "req-retry-timeout" });
    assert.equal(res2.alreadySettled, true);
    assert.equal(res2.currentState, "FALLO_CONSERVADOR");

    const res3 = coord.conciliarExito({ requestId: "req-retry-timeout", tokensInReales: 500, tokensOutReales: 50 });
    assert.equal(res3.error, "INVALID_STATE");

    const m2 = coord.obtenerMetricas();
    assert.equal(m2.diario_total_tokens, 1700);
});

test("10. Conciliación posterior de solicitud incierta: ajusta valores una sola vez", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 50000, limiteMensualTokens: 500000 });

    coord.solicitarReserva({ requestId: "req-audit-late", tokensInEstimados: 1400, tokensOutEstimados: 300 });
    coord.conciliarFalloConservador({ requestId: "req-audit-late" });

    let m = coord.obtenerMetricas();
    assert.equal(m.diario_in_tokens, 1400);
    assert.equal(m.diario_out_tokens, 300);

    // Consumo real auditado: 1020 in y 110 out (menos que lo imputado)
    const ajuste = coord.conciliarTardiaSolicitudIncierta({
        requestId: "req-audit-late",
        tokensInReales: 1020,
        tokensOutReales: 110
    });

    assert.equal(ajuste.settled, true);
    assert.equal(ajuste.lateSettled, true);
    assert.equal(ajuste.overflowDetectado, false, "No debe haber overflow: 1020 < 1400 y 110 < 300");
    assert.deepEqual(ajuste.previousImputed, { in: 1400, out: 300 });
    assert.deepEqual(ajuste.actual, { in: 1020, out: 110 });
    assert.deepEqual(ajuste.delta, { in: -380, out: -190 });

    m = coord.obtenerMetricas();
    assert.equal(m.diario_in_tokens, 1020);
    assert.equal(m.diario_out_tokens, 110);
    assert.equal(m.diario_total_tokens, 1130);
    assert.equal(m.mensual_total_tokens, 1130);

    // Reintento: idempotente
    const reintento = coord.conciliarTardiaSolicitudIncierta({
        requestId: "req-audit-late",
        tokensInReales: 1020,
        tokensOutReales: 110
    });
    assert.equal(reintento.alreadySettled, true);

    const mFinal = coord.obtenerMetricas();
    assert.equal(mFinal.diario_total_tokens, 1130);
});

test("11. Dos solicitudes concurrentes que intentan consumir el último cupo: solo admite la elegible", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 2500, limiteMensualTokens: 100000 });

    const reqA = coord.solicitarReserva({ requestId: "req-conc-A", tokensInEstimados: 1400, tokensOutEstimados: 300 });
    const reqB = coord.solicitarReserva({ requestId: "req-conc-B", tokensInEstimados: 1400, tokensOutEstimados: 300 });

    assert.equal(reqA.allow, true);
    assert.equal(reqB.allow, false);
    assert.equal(reqB.reason, "DAILY_LIMIT_EXCEEDED");

    const m = coord.obtenerMetricas();
    assert.equal(m.reservas_activas_total, 1700);
});

test("12. Reinicio del proceso con reserva incierta: mantiene estado en SQLite", () => {
    const tempDbPath = path.join(__dirname, "temp-uncertain-persistence.db");
    if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);

    try {
        const db1 = new DatabaseSync(tempDbPath);
        const coord1 = new TukiBudgetCoordinator(db1, { limiteDiarioTokens: 50000, limiteMensualTokens: 500000 });
        coord1.solicitarReserva({ requestId: "req-uncertain-restart", tokensInEstimados: 1400, tokensOutEstimados: 300 });
        coord1.conciliarFalloConservador({ requestId: "req-uncertain-restart" });
        db1.close();

        const db2 = new DatabaseSync(tempDbPath);
        const coord2 = new TukiBudgetCoordinator(db2);
        const m = coord2.obtenerMetricas();

        assert.equal(m.diario_in_tokens, 1400);
        assert.equal(m.diario_out_tokens, 300);
        assert.equal(m.diario_total_tokens, 1700);
        assert.equal(m.reservas_activas_total, 0);

        const row = db2.prepare(
            "SELECT estado, tokens_in_reales, tokens_out_reales FROM solicitudes_reservas WHERE request_id = ?;"
        ).get("req-uncertain-restart");
        assert.equal(row.estado, "FALLO_CONSERVADOR");
        assert.equal(row.tokens_in_reales, 1400);
        assert.equal(row.tokens_out_reales, 300);

        const ajusteTardio = coord2.conciliarTardiaSolicitudIncierta({
            requestId: "req-uncertain-restart",
            tokensInReales: 950,
            tokensOutReales: 80
        });
        assert.equal(ajusteTardio.settled, true);
        const mPost = coord2.obtenerMetricas();
        assert.equal(mPost.diario_in_tokens, 950);
        assert.equal(mPost.diario_out_tokens, 80);

        db2.close();
    } finally {
        if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
    }
});

test("13. Endpoint HTTP: falla previa al envío libera reserva íntegra", async () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db);

    const res = await enviarPostMemoria(
        coord, "/api/tuki/v1",
        { mensaje: "Consulta que falla antes del envío" },
        { "x-simulate-failure": "pre-send-error" }
    );

    assert.equal(res.status, 500);
    assert.equal(res.body.error, "PRE_SEND_FAILURE");
    assert.equal(res.body.fallback, true);

    const m = coord.obtenerMetricas();
    assert.equal(m.reservas_activas_total, 0);
    assert.equal(m.diario_total_tokens, 0);
});

test("14. Endpoint HTTP: timeout conservador imputa 1.400 In + 300 Out", async () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db);

    const res = await enviarPostMemoria(
        coord, "/api/tuki/v1",
        { mensaje: "Consulta con timeout upstream simulado" },
        { "x-simulate-failure": "timeout" }
    );

    assert.equal(res.status, 504);
    assert.equal(res.body.error, "GATEWAY_TIMEOUT");

    const m = coord.obtenerMetricas();
    assert.equal(m.reservas_activas_total, 0);
    assert.equal(m.diario_in_tokens, 1400);
    assert.equal(m.diario_out_tokens, 300);
    assert.equal(m.diario_total_tokens, 1700);
});

test("15. Solicitud HTTP inválida: validaciones estrictas de contrato y payload", async () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db);

    const r1 = await enviarPostMemoria(coord, "/api/tuki/v1", "{ malformed json");
    assert.equal(r1.status, 400);
    assert.equal(r1.body.error, "MALFORMED_JSON");

    const r2 = await enviarPostMemoria(coord, "/api/tuki/v1", { mensaje: "   " });
    assert.equal(r2.status, 400);
    assert.equal(r2.body.error, "INVALID_FIELD");

    const r3 = await enviarPostMemoria(coord, "/api/tuki/v1", { mensaje: "a".repeat(251) });
    assert.equal(r3.status, 400);
    assert.equal(r3.body.error, "MESSAGE_TOO_LONG");

    const r4 = await enviarPostMemoria(coord, "/api/tuki/v1", {
        mensaje: "Hola",
        historial: new Array(7).fill({ rol: "user", texto: "hola" })
    });
    assert.equal(r4.status, 400);
    assert.equal(r4.body.error, "HISTORY_INVALID");
});

test("16. Respuesta simulada válida: contrato JSON y coincidencia con IDs reales", async () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db);

    const res = await enviarPostMemoria(coord, "/api/tuki/v1", {
        mensaje: "¿Dónde puedo comer surubí o pescado de río cerca del centro?"
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers["x-simulated-backend"], "true");
    assert.ok(res.body.mensaje.includes("pescados de río"));
    assert.deepEqual(res.body.lugares_ids, [14, 16]);
    assert.equal(res.body.categoria, "comida");
    assert.equal(res.body._simulado, true);

    const m = coord.obtenerMetricas();
    assert.equal(m.diario_in_tokens, 1045);
    assert.equal(m.diario_out_tokens, 112);
    assert.equal(m.reservas_activas_total, 0);
});

test("17. Ausencia de llamadas externas: verificación estricta de aislamiento", async () => {
    let llamadaExternaDetectada = false;
    const originalHttpRequest = http.request;
    http.request = function (options, ...args) {
        llamadaExternaDetectada = true;
        return originalHttpRequest.call(http, options, ...args);
    };

    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db);

    try {
        const res = await enviarPostMemoria(coord, "/api/tuki/v1", { mensaje: "¿Qué puedo hacer si llueve?" });
        assert.equal(res.status, 200);
        assert.equal(llamadaExternaDetectada, false);
    } finally {
        http.request = originalHttpRequest;
    }
});

// ═══════════════════════════════════════════════════════════════════════════════
// SUITE 3.48C: nuevos tests para H-01 a H-06
// ═══════════════════════════════════════════════════════════════════════════════

// ── H-02: Conciliación tardía con distintos volúmenes ────────────────────────

test("18. Conciliación tardía con consumo igual a lo imputado (delta cero)", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 50000, limiteMensualTokens: 500000 });

    coord.solicitarReserva({ requestId: "req-delta-cero", tokensInEstimados: 1400, tokensOutEstimados: 300 });
    coord.conciliarFalloConservador({ requestId: "req-delta-cero" });

    // Consumo real exactamente igual al imputado → delta = 0 en ambas columnas
    const ajuste = coord.conciliarTardiaSolicitudIncierta({
        requestId: "req-delta-cero",
        tokensInReales: 1400,
        tokensOutReales: 300
    });

    assert.equal(ajuste.settled, true);
    assert.equal(ajuste.overflowDetectado, false, "1400 no supera 1400 ni 300 supera 300");
    assert.deepEqual(ajuste.delta, { in: 0, out: 0 });
    assert.deepEqual(ajuste.actual, { in: 1400, out: 300 });

    const m = coord.obtenerMetricas();
    assert.equal(m.diario_in_tokens, 1400, "Sin cambio: el delta fue cero");
    assert.equal(m.diario_out_tokens, 300);
    assert.equal(m.diario_total_tokens, 1700);
});

test("19. Conciliación tardía con consumo superior a la reserva (overflow detectado)", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 50000, limiteMensualTokens: 500000 });

    coord.solicitarReserva({ requestId: "req-overflow", tokensInEstimados: 1400, tokensOutEstimados: 300 });
    coord.conciliarFalloConservador({ requestId: "req-overflow" });
    // Imputado conservadoramente: 1400 in + 300 out = 1700

    // Consumo real superior al reservado: 1600 in y 420 out
    const ajuste = coord.conciliarTardiaSolicitudIncierta({
        requestId: "req-overflow",
        tokensInReales: 1600,
        tokensOutReales: 420
    });

    assert.equal(ajuste.settled, true);
    assert.equal(ajuste.overflowDetectado, true, "1600 > 1400 y 420 > 300 → overflow en ambas columnas");
    assert.deepEqual(ajuste.delta, { in: 200, out: 120 });

    const m = coord.obtenerMetricas();
    assert.equal(m.diario_in_tokens, 1600, "Delta positivo incrementa el acumulado diario");
    assert.equal(m.diario_out_tokens, 420);
    assert.equal(m.diario_total_tokens, 2020);
    assert.equal(m.mensual_in_tokens, 1600);
    assert.equal(m.mensual_out_tokens, 420);
});

test("20. Conciliación tardía con overflow que supera el límite diario configurado", () => {
    const db = new DatabaseSync(":memory:");
    // Límite: 2000 tokens diarios
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 2000, limiteMensualTokens: 50000 });

    coord.solicitarReserva({ requestId: "req-ov-limit", tokensInEstimados: 1400, tokensOutEstimados: 300 });
    coord.conciliarFalloConservador({ requestId: "req-ov-limit" });
    // Acumulado diario: 1700. Límite: 2000. Margen: 300.

    // Consumo real: 1700 in + 500 out = 2200 (overflow: supera 1400 y 300)
    // Delta: 300 in + 200 out = 500 → nuevo total: 1700 + 500 = 2200 > 2000
    const ajuste = coord.conciliarTardiaSolicitudIncierta({
        requestId: "req-ov-limit",
        tokensInReales: 1700,
        tokensOutReales: 500
    });

    assert.equal(ajuste.settled, true);
    assert.equal(ajuste.overflowDetectado, true);
    assert.deepEqual(ajuste.delta, { in: 300, out: 200 });

    const m = coord.obtenerMetricas();
    assert.equal(m.diario_total_tokens, 2200, "El acumulado diario supera el límite (el consumo ya ocurrió)");

    // La siguiente solicitud debe ser bloqueada: 2200 + 1700 > 2000
    const r = coord.solicitarReserva({ requestId: "req-post-ov", tokensInEstimados: 1400, tokensOutEstimados: 300 });
    assert.equal(r.allow, false);
    assert.equal(r.reason, "DAILY_LIMIT_EXCEEDED");
});

test("21. Dos conciliaciones tardías concurrentes del mismo ID: solo la primera se aplica", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, { limiteDiarioTokens: 50000, limiteMensualTokens: 500000 });

    coord.solicitarReserva({ requestId: "req-conc-late", tokensInEstimados: 1400, tokensOutEstimados: 300 });
    coord.conciliarFalloConservador({ requestId: "req-conc-late" });

    // Primera conciliación tardía
    const r1 = coord.conciliarTardiaSolicitudIncierta({
        requestId: "req-conc-late",
        tokensInReales: 1050,
        tokensOutReales: 95
    });
    assert.equal(r1.settled, true);
    assert.equal(r1.lateSettled, true);

    const mEntre = coord.obtenerMetricas();
    assert.equal(mEntre.diario_in_tokens, 1050);

    // Segunda conciliación "concurrente" del mismo ID: debe ser idempotente
    const r2 = coord.conciliarTardiaSolicitudIncierta({
        requestId: "req-conc-late",
        tokensInReales: 1050,
        tokensOutReales: 95
    });
    assert.equal(r2.alreadySettled, true);

    const mFinal = coord.obtenerMetricas();
    assert.equal(mFinal.diario_in_tokens, 1050, "No debe duplicar la imputación");
    assert.equal(mFinal.diario_out_tokens, 95);
});

// ── H-04/H-05: Identificadores ───────────────────────────────────────────────

test("22. Servidor genera requestId propio; correlationId válido del cliente en header de respuesta", async () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db);
    const clientId = "mi-cliente-id-123";

    const r1 = await enviarPostMemoria(
        coord, "/api/tuki/v1",
        { mensaje: "¿Qué puedo visitar hoy?" },
        { "x-request-id": clientId }
    );

    assert.equal(r1.status, 200);
    // El X-Request-ID de la respuesta debe ser un UUID generado por el servidor (no el del cliente)
    assert.ok(r1.headers["x-request-id"], "El servidor debe incluir X-Request-ID en la respuesta");
    assert.match(
        r1.headers["x-request-id"],
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
        "El X-Request-ID de la respuesta debe ser un UUID v4 generado por el servidor"
    );
    assert.notEqual(r1.headers["x-request-id"], clientId, "No debe ser el ID del cliente");

    // El correlationId del cliente debe estar en X-Correlation-ID
    assert.equal(r1.headers["x-correlation-id"], clientId);

    // Reenviar el mismo x-request-id del cliente: el servidor genera un UUID nuevo
    // → no provoca bloqueo (a diferencia del diseño anterior)
    const r2 = await enviarPostMemoria(
        coord, "/api/tuki/v1",
        { mensaje: "¿Qué hay para comer?" },
        { "x-request-id": clientId }
    );
    assert.equal(r2.status, 200, "Una segunda solicitud con el mismo x-request-id del cliente debe procesarse normalmente");
    assert.notEqual(r2.headers["x-request-id"], r1.headers["x-request-id"], "Cada solicitud tiene su propio UUID interno");
});

test("23. Correlación ID demasiado larga: rechazada con 400 antes de leer el body", async () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db);

    const idLargo = "A".repeat(MAX_CORRELATION_ID_LENGTH + 1); // 129 chars

    const res = await enviarPostMemoria(
        coord, "/api/tuki/v1",
        { mensaje: "Consulta con ID largo" },
        { "x-request-id": idLargo }
    );

    assert.equal(res.status, 400);
    assert.equal(res.body.error, "INVALID_CORRELATION_ID");
    assert.equal(res.body.reason, "ID_TOO_LONG");
    assert.equal(res.body.maxLength, MAX_CORRELATION_ID_LENGTH);

    // No debe haber consumo ni reserva registrada
    const m = coord.obtenerMetricas();
    assert.equal(m.reservas_activas_total, 0);
    assert.equal(m.diario_total_tokens, 0);
});

test("24. Correlación ID con caracteres inválidos: rechazada con 400", async () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db);

    // Contiene < y > que no son alfanuméricos ni guión/guión_bajo/punto
    const idInvalido = "valid<script>alert(xss)</script>";

    const res = await enviarPostMemoria(
        coord, "/api/tuki/v1",
        { mensaje: "Consulta con ID inválido" },
        { "x-request-id": idInvalido }
    );

    assert.equal(res.status, 400);
    assert.equal(res.body.error, "INVALID_CORRELATION_ID");
    assert.equal(res.body.reason, "INVALID_FORMAT");

    const m = coord.obtenerMetricas();
    assert.equal(m.reservas_activas_total, 0);
    assert.equal(m.diario_total_tokens, 0);
});

// ── H-01: Purga de registros terminales ──────────────────────────────────────

test("25. Purga de registros terminales: elimina CONCILIADO y NO_ENVIADO viejos; conserva pendientes", () => {
    const db = new DatabaseSync(":memory:");
    // Retención muy corta para pruebas: 100 ms
    const coord = new TukiBudgetCoordinator(db, {
        limiteDiarioTokens: 50000,
        limiteMensualTokens: 500000,
        retencionTerminalMs: 100
    });

    // Registros que deben ser eliminados (terminales):
    coord.solicitarReserva({ requestId: "req-conc-viejo", tokensInEstimados: 100, tokensOutEstimados: 20 });
    coord.conciliarExito({ requestId: "req-conc-viejo", tokensInReales: 90, tokensOutReales: 18 });

    coord.solicitarReserva({ requestId: "req-noe-viejo", tokensInEstimados: 100, tokensOutEstimados: 20 });
    coord.liberarReservaNoEnviada({ requestId: "req-noe-viejo" });

    // Registros que deben conservarse (activos o inciertos):
    coord.solicitarReserva({ requestId: "req-reservado-activo", tokensInEstimados: 100, tokensOutEstimados: 20 });

    coord.solicitarReserva({ requestId: "req-fallo-incierto", tokensInEstimados: 100, tokensOutEstimados: 20 });
    coord.conciliarFalloConservador({ requestId: "req-fallo-incierto" });

    // Manipular timestamps de los terminales para que superen el período de retención
    const tsViejo = Date.now() - 200; // 200 ms atrás > 100 ms de retención
    db.prepare(
        "UPDATE solicitudes_reservas SET timestamp = ? WHERE request_id IN ('req-conc-viejo', 'req-noe-viejo');"
    ).run(tsViejo);

    // Ejecutar purga
    const resultado = coord.purgarRegistrosTerminales(Date.now());
    assert.equal(resultado.purgados, 2, "Deben purgarse exactamente 2 registros terminales viejos");

    // Verificar que los activos/inciertos permanecen intactos
    const restantes = db.prepare("SELECT request_id, estado FROM solicitudes_reservas ORDER BY request_id;").all();
    const ids = restantes.map(r => r.request_id);
    assert.ok(ids.includes("req-reservado-activo"), "El RESERVADO activo no debe ser purgado");
    assert.ok(ids.includes("req-fallo-incierto"), "El FALLO_CONSERVADOR incierto no debe ser purgado");
    assert.ok(!ids.includes("req-conc-viejo"), "El CONCILIADO viejo debe haber sido purgado");
    assert.ok(!ids.includes("req-noe-viejo"), "El NO_ENVIADO viejo debe haber sido purgado");
    assert.equal(restantes.length, 2);

    // Los contadores no deben verse afectados por la purga
    const m = coord.obtenerMetricas();
    assert.equal(m.reservas_activas_total, 120, "La reserva activa debe conservarse: 100+20=120");
});

// ── H-03: Reinicio y rotación ─────────────────────────────────────────────────

test("26. Reinicio del proceso con reserva pendiente (RESERVADO): preserva estado y limita nuevo período", () => {
    const tempDbPath = path.join(__dirname, "temp-reservado-restart.db");
    if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);

    try {
        // Primera ejecución: dejar una reserva en estado RESERVADO (sin conciliar)
        const db1 = new DatabaseSync(tempDbPath);
        const coord1 = new TukiBudgetCoordinator(db1, { limiteDiarioTokens: 50000, limiteMensualTokens: 500000 });
        coord1.solicitarReserva({ requestId: "req-pendiente", tokensInEstimados: 1400, tokensOutEstimados: 300 });
        db1.close();

        // Segunda ejecución: la reserva activa se recupera del archivo
        const db2 = new DatabaseSync(tempDbPath);
        const coord2 = new TukiBudgetCoordinator(db2);
        const m = coord2.obtenerMetricas();

        assert.equal(m.reservas_activas_in, 1400, "La reserva activa de entrada debe conservarse tras reinicio");
        assert.equal(m.reservas_activas_out, 300, "La reserva activa de salida debe conservarse tras reinicio");
        assert.equal(m.diario_total_tokens, 0, "No debe haber consumo acumulado (aún no conciliado)");

        // La reserva pendiente debe contar contra el límite del nuevo período
        // Límite diario = 50000, comprometido = 1700 (reservas activas)
        // Pedir 49000 tokens adicionales → 1700 + 49000 = 50700 > 50000 → RECHAZADO
        const r = coord2.solicitarReserva({
            requestId: "req-nueva",
            tokensInEstimados: 40000,
            tokensOutEstimados: 9000
        });
        assert.equal(r.allow, false);
        assert.equal(r.reason, "DAILY_LIMIT_EXCEEDED");

        const row = db2.prepare("SELECT estado FROM solicitudes_reservas WHERE request_id = ?;")
            .get("req-pendiente");
        assert.equal(row.estado, "RESERVADO", "El estado RESERVADO debe persistir en SQLite");

        db2.close();
    } finally {
        if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
    }
});

test("27. Rotación diaria: promueve reservas huérfanas a FALLO_CONSERVADOR en el nuevo día", () => {
    const db = new DatabaseSync(":memory:");
    // Timeout muy corto para que cualquier reserva sea inmediatamente huérfana
    const coord = new TukiBudgetCoordinator(db, {
        limiteDiarioTokens: 50000,
        limiteMensualTokens: 500000,
        timeoutReservaHuerfanaMs: 1  // 1 ms → cualquier reserva con timestamp < ahora-1ms es huérfana
    });

    // Crear una reserva
    coord.solicitarReserva({ requestId: "req-huerfana-dia", tokensInEstimados: 1400, tokensOutEstimados: 300 });

    let m = coord.obtenerMetricas();
    assert.equal(m.reservas_activas_in, 1400);
    assert.equal(m.diario_in_tokens, 0);

    // Manipular el timestamp para que la reserva quede fuera del timeout
    db.prepare("UPDATE solicitudes_reservas SET timestamp = ? WHERE request_id = ?;")
        .run(Date.now() - 1000, "req-huerfana-dia");

    // Disparar rotación de día pasando una fecha del día siguiente
    const manana = new Date(Date.now() + 86400000);
    coord.solicitarReserva({
        requestId: "req-nueva-dia",
        tokensInEstimados: 100,
        tokensOutEstimados: 20,
        fecha: manana
    });
    // La rotación resetea el diario a 0, luego promueve la huérfana sumando al nuevo día

    m = coord.obtenerMetricas();
    assert.equal(m.reservas_activas_in, 100, "Solo la nueva reserva debe quedar activa");
    assert.equal(m.reservas_activas_out, 20);

    // La huérfana promovida debe aparecer en el diario del nuevo día
    assert.equal(m.diario_in_tokens, 1400, "Tokens de huérfana promovida al nuevo día");
    assert.equal(m.diario_out_tokens, 300);

    // Verificar estado en tabla
    const row = db.prepare("SELECT estado FROM solicitudes_reservas WHERE request_id = ?;")
        .get("req-huerfana-dia");
    assert.equal(row.estado, "FALLO_CONSERVADOR");
});

test("28. Rotación mensual: resetea contadores y promueve huérfanas al nuevo mes", () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db, {
        limiteDiarioTokens: 50000,
        limiteMensualTokens: 500000,
        timeoutReservaHuerfanaMs: 1
    });

    // Generar algo de consumo acumulado
    coord.solicitarReserva({ requestId: "req-mes-1", tokensInEstimados: 1400, tokensOutEstimados: 300 });
    coord.conciliarExito({ requestId: "req-mes-1", tokensInReales: 1000, tokensOutReales: 100 });

    // Dejar una reserva pendiente (que será la huérfana)
    coord.solicitarReserva({ requestId: "req-mes-huerfana", tokensInEstimados: 800, tokensOutEstimados: 150 });
    db.prepare("UPDATE solicitudes_reservas SET timestamp = ? WHERE request_id = ?;")
        .run(Date.now() - 1000, "req-mes-huerfana");

    let m = coord.obtenerMetricas();
    assert.equal(m.mensual_in_tokens, 1000);
    assert.equal(m.mensual_out_tokens, 100);
    assert.equal(m.reservas_activas_in, 800);

    // Disparar rotación de mes
    const mesProximo = new Date("2027-01-01T00:00:00Z");
    coord.solicitarReserva({
        requestId: "req-nuevo-mes",
        tokensInEstimados: 50,
        tokensOutEstimados: 10,
        fecha: mesProximo
    });

    m = coord.obtenerMetricas();

    // Mensual reseteado a 0 + tokens de huérfana promovida
    assert.equal(m.mensual_in_tokens, 800, "Solo la huérfana promovida al nuevo mes");
    assert.equal(m.mensual_out_tokens, 150);
    assert.equal(m.diario_in_tokens, 800, "También se suma al diario del nuevo período");

    // Verificar estado de la huérfana
    const row = db.prepare("SELECT estado FROM solicitudes_reservas WHERE request_id = ?;")
        .get("req-mes-huerfana");
    assert.equal(row.estado, "FALLO_CONSERVADOR");
});

// ── H-06: Límites de tokens de salida ────────────────────────────────────────

test("29. Respuesta que supera el límite de salida simulado: flagged en respuesta y tokens imputados", async () => {
    const db = new DatabaseSync(":memory:");
    const coord = new TukiBudgetCoordinator(db);

    // La simulación output-overflow retorna candidatesTokenCount=500 > LIMITE_TOKENS_SALIDA=300
    const res = await enviarPostMemoria(
        coord, "/api/tuki/v1",
        { mensaje: "Consulta con respuesta demasiado larga" },
        { "x-simulate-failure": "output-overflow" }
    );

    assert.equal(res.status, 200, "El endpoint retorna 200 (la respuesta llegó, aunque excede el límite)");
    assert.equal(res.body._simulado, true);
    assert.equal(res.body._output_limit_excedido, true, "Debe estar marcado como excedido");
    assert.equal(res.body._tokens_salida_reales, 500, "Debe informar los tokens reales generados");
    assert.equal(res.body._limite_tokens_salida, LIMITE_TOKENS_SALIDA, "Debe indicar el límite configurado");

    // Verificar que el coordinador imputó los tokens reales (500), no el límite (300)
    const m = coord.obtenerMetricas();
    assert.equal(m.diario_out_tokens, 500, "El coordinador debe imputar los tokens reales, no el límite");
    assert.equal(m.diario_in_tokens, 1050);
    assert.equal(m.reservas_activas_total, 0);

    // La acción correctiva (no implementada en el prototipo, documentada aquí):
    // En producción, el adaptador Gemini real debe pasar maxOutputTokens=LIMITE_TOKENS_SALIDA
    // para evitar que esto ocurra. Si aun así ocurre, se registra el exceso en la respuesta.
});
