const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const Agenda = require("../agenda-eventos.js");

const TUKI_SOURCE = fs.readFileSync(path.join(__dirname, "..", "tuki-asistente.js"), "utf8");
const PLANNER_SOURCE = fs.readFileSync(path.join(__dirname, "..", "planificador-inteligente.js"), "utf8");
const RELOJ = new Date("2026-10-09T10:00:00-03:00");

function lugar(overrides = {}) {
    return {
        id: "lugar-base",
        nombre: "Lugar base",
        categoria: "actividades",
        planificable: true,
        icono: "🌿",
        descripcion: "Experiencia de prueba en el catálogo.",
        direccion: "Puerto Iguazú",
        ubicacion: "Puerto Iguazú",
        coordenadas: { lat: -25.6, lng: -54.57 },
        horario: "08:00 a 20:00",
        rangoHorario: { apertura: 8, cierre: 20 },
        diasApertura: [0, 1, 2, 3, 4, 5, 6],
        duracionHoras: 1,
        alAireLibre: false,
        aptoPara: ["solo", "pareja", "familia", "amigos", "niños"],
        momentos: ["mañana", "mediodía", "tarde"],
        tipoHorario: "diurno",
        nivelGasto: "medio",
        gratuito: false,
        prioridad: 5,
        precio: { tipo: "desconocido", monto: null, moneda: null, estado: "desconocido" },
        ...overrides
    };
}

function parqueNacionalIguazu(overrides = {}) {
    const precioTexto = "Entrada oficial: residentes nacionales AR$ 25.000; visitantes internacionales AR$ 60.000";
    return lugar({
        id: "pni",
        nombre: "Parque Nacional Iguazú",
        categoria: "naturaleza",
        descripcion: "Maravilla natural del mundo. Circuitos Superior, Inferior y pasarela hacia la majestuosa Garganta del Diablo.",
        coordenadas: { lat: -25.6953, lng: -54.4367 },
        horario: "08:00 a 18:00 (ingreso hasta las 16:30)",
        rangoHorario: { apertura: 8, cierre: 18 },
        precioTexto,
        precio: {
            tipo: "variable", monto: null, moneda: "ARS", unidad: "entrada", estado: "confirmado",
            fuente: "https://example.test/tarifas-pni", tarifas: { residentesNacionales: 25000, visitantesInternacionales: 60000 }, texto: precioTexto
        },
        gratuito: false,
        abiertoEsperado: true,
        ...overrides
    });
}

function distanciaKm(lat1, lng1, lat2, lng2) {
    const dLat = (lat2 - lat1) * 111;
    const dLng = (lng2 - lng1) * 111;
    return Math.sqrt(dLat ** 2 + dLng ** 2);
}

function crearTuki({ lugares = [], clima = { estado: "listo", lluvia: false, tormenta: false }, disponible = () => true, contextoReal = false, planificador = null, planificadorDisponible = true, panelDisponible = false } = {}) {
    let climaActual = { ...clima };
    const llamadasPlanificador = [];
    const llamadasDisponibilidad = [];
    const llamadasContextoAhora = [];
    const crearElementoUI = () => ({ classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, focus() {} });
    const elementosUI = panelDisponible ? {
        "#tuki-panel": crearElementoUI(),
        "#tuki-backdrop": crearElementoUI(),
        "#tuki-fab": crearElementoUI(),
        "#tuki-input": crearElementoUI()
    } : {};
    const construirPlanConFallback = planificador || (opciones => {
        llamadasPlanificador.push({ ...opciones, clima: { ...climaActual } });
        return {
            lugares: lugares.filter(item => !opciones.lluvia || item.alAireLibre !== true),
            contextoPlan: opciones.ahora,
            adaptacion: { activa: false, mensaje: "" }
        };
    });
    const agendaStub = {
        ...Agenda,
        cargarAgenda: async () => ({ ok: true, eventos: [] })
    };
    const ventana = {
        AgendaEventos: agendaStub,
        I18n: { t: (_key, fallback) => fallback, placeText: (item, campo) => item?.[campo] },
        addEventListener() {},
        setTimeout,
        contextoDeAhora: () => ({
            momento: "mañana",
            horaNumero: 10,
            horaTexto: "10:00",
            diaSemana: 5,
            ubicacion: {
                fuente: "gps",
                coords: { lat: -25.6, lng: -54.57 }
            }
        }),
        estaDisponibleDurantePlan: (item, contexto) => {
            llamadasDisponibilidad.push({ item, contexto });
            return disponible(item, contexto);
        },
        PlanificadorAPI: {
            esLugarValidoParaItinerario: item => Boolean(item?.planificable),
            esCompatibleConPresupuesto: () => true,
            horasDisponibles: () => 5,
            ...(planificadorDisponible ? { construirPlanConFallback } : {}),
            get climaActual() { return climaActual; },
            set climaActual(value) { climaActual = value; }
        },
        get __llamadasPlanificador() { return llamadasPlanificador; },
        get __llamadasDisponibilidad() { return llamadasDisponibilidad; }
    };
    const contexto = {
        window: ventana,
        document: {
            readyState: "loading",
            baseURI: "https://example.test/",
            activeElement: crearElementoUI(),
            addEventListener() {},
            querySelector(selector) { return elementosUI[selector] || null; },
            querySelectorAll() { return []; },
            body: { classList: { add() {}, remove() {} } }
        },
        navigator: { onLine: true },
        AppState: {
            compania: "solo",
            presupuesto: "medio",
            tiempo: "medio día",
            userCoords: { lat: -25.6, lng: -54.57 },
            gpsActive: true
        },
        lugaresReales: lugares,
        CONFIG_APP: { coordenadasCentro: { lat: -25.6, lng: -54.57 } },
        calcularDistanciaKm: distanciaKm,
        formatearDistancia: km => `${km.toFixed(1)} km`,
        obtenerEstadoDisponibilidad: (item, hora, dia) => ({
            abierto: item.abiertoEsperado ?? (hora >= item.rangoHorario.apertura && hora <= item.rangoHorario.cierre),
            texto: item.abiertoEsperado === false ? "Cerrado ahora." : `Abierto en el día ${dia}.`
        }),
        escapar: value => String(value ?? ""),
        escaparAttr: value => String(value ?? ""),
        console,
        Intl,
        Date,
        Number,
        String,
        Boolean,
        Object,
        Array,
        Set,
        Promise,
        Math
    };
    if (contextoReal) {
        vm.runInNewContext(PLANNER_SOURCE, contexto);
        const construirContextoAhoraReal = contexto.window.construirContextoAhora;
        contexto.window.construirContextoAhora = preferencias => {
            const resultado = construirContextoAhoraReal(preferencias);
            llamadasContextoAhora.push({ preferencias: { ...preferencias }, contexto: resultado });
            return resultado;
        };
        const planificadorReal = contexto.window.PlanificadorAPI;
        contexto.window.PlanificadorAPI = {
            ...planificadorReal,
            construirPlanConFallback: opciones => ({
                lugares: lugares.slice(0, 3),
                contextoPlan: opciones.ahora,
                adaptacion: { activa: false, mensaje: "" }
            })
        };
    }
    vm.runInNewContext(TUKI_SOURCE, contexto);
    return { api: contexto.window.TukiAsistente, ventana, contexto, llamadasContextoAhora, llamadasPlanificador };
}

function ejecutarConsultaConContextoReal(consulta, lugares = [lugar()]) {
    const prueba = crearTuki({ lugares, contextoReal: true });
    const respuesta = prueba.ventana.__iguazuTesting.ejecutar({
        fecha: RELOJ.toISOString(),
        clima: {
            estado: "listo",
            temperatura: 28,
            lluvia: false,
            lluviaProxima: false,
            tormenta: false
        },
        coords: { lat: -25.6, lng: -54.57 }
    }, () => prueba.api.resolver(consulta, { ahora: RELOJ }));
    return { ...prueba, respuesta };
}

function verificarContextoReal(prueba, preferenciasEsperadas, limiteHorasEsperado) {
    assert.equal(prueba.llamadasContextoAhora.length, 1);
    const llamada = prueba.llamadasContextoAhora[0];
    assert.deepEqual(llamada.preferencias, preferenciasEsperadas);
    assert.equal(llamada.contexto.preferencias.tiempo, preferenciasEsperadas.tiempo);
    assert.equal(llamada.contexto.preferencias.compania, preferenciasEsperadas.compania);
    assert.equal(llamada.contexto.preferencias.presupuesto, preferenciasEsperadas.presupuesto);
    assert.equal(llamada.preferencias.interes, preferenciasEsperadas.interes);
    assert.deepEqual(
        Array.from(llamada.contexto.preferencias.intereses),
        [preferenciasEsperadas.interes]
    );
    assert.equal(llamada.contexto.limiteHoras, limiteHorasEsperado);
    assert.equal(llamada.contexto.ubicacion.coords.lat, -25.6);
    assert.equal(llamada.contexto.ubicacion.coords.lng, -54.57);
    assert.equal(llamada.contexto.ubicacion.fuente, "gps");
    assert.equal(llamada.contexto.clima.estado, "listo");
    assert.equal(llamada.contexto.clima.temperatura, 28);
}

test("Tuki transmite actividades para varias horas al contexto real", () => {
    const prueba = ejecutarConsultaConContextoReal("Quiero actividades para unas horas");
    verificarContextoReal(prueba, {
        interes: "actividades",
        tiempo: "unas horas",
        compania: "solo",
        presupuesto: "medio"
    }, 3);
    assert.equal(prueba.respuesta.contexto.limiteHoras, 3);
});

test("Tuki transmite comida y presupuesto económico al contexto real", () => {
    const prueba = ejecutarConsultaConContextoReal("¿Dónde comer barato?");
    verificarContextoReal(prueba, {
        interes: "comida",
        tiempo: "medio día",
        compania: "solo",
        presupuesto: "economico"
    }, 5);
});

test("Tuki transmite compañía al contexto real", () => {
    const prueba = ejecutarConsultaConContextoReal("Quiero naturaleza con mi familia");
    verificarContextoReal(prueba, {
        interes: "naturaleza",
        tiempo: "medio día",
        compania: "familia",
        presupuesto: "medio"
    }, 5);
});

test("Tuki transmite una consulta nocturna al contexto real", () => {
    const prueba = ejecutarConsultaConContextoReal("Quiero salir de noche");
    verificarContextoReal(prueba, {
        interes: "noche",
        tiempo: "medio día",
        compania: "solo",
        presupuesto: "medio"
    }, 5);
    assert.equal(prueba.respuesta.contexto.momento, "noche");
    assert.equal(prueba.respuesta.contexto.horaNumero, 20);
});

test("Tuki muestra los lugares que devuelve el planificador", () => {
    const recomendado = lugar({ id: "plan-resultado", nombre: "Lugar compatible", categoria: "naturaleza" });
    const { api } = crearTuki({
        lugares: [lugar({ id: "catalogo-respaldo", nombre: "No debería aparecer" })],
        planificador: opciones => ({
            lugares: [recomendado],
            contextoPlan: opciones.ahora,
            adaptacion: { activa: false, mensaje: "" }
        })
    });

    const respuesta = api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });

    assert.deepEqual(respuesta.lugares.map(item => item.id), ["plan-resultado"]);
    assert.equal(respuesta.exacta, true);
});

test("Tuki acepta lugares del planificador sin adaptación", () => {
    const recomendado = lugar({ id: "sin-adaptacion", nombre: "Lugar sin adaptación", categoria: "naturaleza" });
    const { api } = crearTuki({
        planificador: opciones => ({ lugares: [recomendado], contextoPlan: opciones.ahora })
    });

    const respuesta = api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });

    assert.deepEqual(respuesta.lugares.map(item => item.id), ["sin-adaptacion"]);
    assert.equal(respuesta.exacta, true);
});

test("Tuki acepta lugares del planificador con adaptación nula", () => {
    const recomendado = lugar({ id: "adaptacion-nula", nombre: "Lugar con adaptación nula", categoria: "naturaleza" });
    const { api } = crearTuki({
        planificador: opciones => ({ lugares: [recomendado], contextoPlan: opciones.ahora, adaptacion: null })
    });

    const respuesta = api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });

    assert.deepEqual(respuesta.lugares.map(item => item.id), ["adaptacion-nula"]);
    assert.equal(respuesta.exacta, true);
});

test("Tuki respeta una lista vacía válida y no activa el respaldo general del catálogo", () => {
    const { api } = crearTuki({
        lugares: [lugar({ id: "respaldo-no-permitido", nombre: "Respaldo no permitido" })],
        planificador: opciones => ({
            lugares: [],
            contextoPlan: opciones.ahora,
            adaptacion: { activa: true, nivel: "catalogo-no-disponible", mensaje: "No hay opciones compatibles." }
        })
    });

    const respuesta = api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });

    assert.equal(respuesta.lugares.length, 0);
    assert.equal(respuesta.exacta, false);
    assert.match(respuesta.texto, /No hay opciones compatibles/);
});

test("Tuki conserva el tratamiento de una lista vacía sin adaptación", () => {
    const { api } = crearTuki({
        planificador: opciones => ({ lugares: [], contextoPlan: opciones.ahora })
    });

    const respuesta = api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });

    assert.equal(respuesta.lugares.length, 0);
    assert.equal(respuesta.exacta, false);
    assert.match(respuesta.texto, /No encontré opciones compatibles/);
});

test("Una consulta posterior con resultados no queda afectada por una consulta vacía anterior", () => {
    const siguiente = lugar({ id: "resultado-posterior", nombre: "Resultado posterior", categoria: "noche" });
    let llamadas = 0;
    const { api } = crearTuki({
        lugares: [lugar({ id: "respaldo-no-permitido", nombre: "Respaldo no permitido" })],
        planificador: opciones => {
            llamadas += 1;
            return llamadas === 1
                ? { lugares: [], contextoPlan: opciones.ahora, adaptacion: { activa: true, mensaje: "Sin coincidencias." } }
                : { lugares: [siguiente], contextoPlan: opciones.ahora, adaptacion: { activa: false, mensaje: "" } };
        }
    });

    const primera = api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });
    const segunda = api.resolver("Quiero salir de noche", { ahora: RELOJ });

    assert.equal(primera.lugares.length, 0);
    assert.deepEqual(segunda.lugares.map(item => item.id), ["resultado-posterior"]);
    assert.equal(segunda.exacta, true);
});

test("Una consulta explícita vacía limpia referencias antes de un seguimiento ambiguo", () => {
    const primero = lugar({ id: "primero", nombre: "Lugar de la primera consulta", categoria: "naturaleza" });
    let llamadas = 0;
    const { api } = crearTuki({
        planificador: opciones => {
            llamadas += 1;
            return llamadas === 1
                ? { lugares: [primero], contextoPlan: opciones.ahora, adaptacion: { activa: false, mensaje: "" } }
                : { lugares: [], contextoPlan: opciones.ahora, adaptacion: { activa: true, mensaje: "Sin resultados para la nueva consulta." } };
        }
    });

    const primera = api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });
    const segunda = api.resolver("Quiero salir de noche", { ahora: RELOJ });
    const tercera = api.resolver("¿Y ese?", { ahora: RELOJ });

    assert.deepEqual(primera.lugares.map(item => item.id), ["primero"]);
    assert.equal(segunda.lugares.length, 0);
    assert.equal(tercera.lugares.length, 0);
    assert.match(tercera.texto, /No tengo una recomendación anterior concreta/);
    assert.doesNotMatch(tercera.texto, /Lugar de la primera consulta/);
});

test("Un seguimiento válido conserva referencias si no hubo una nueva consulta vacía", () => {
    const recomendado = lugar({ id: "seguimiento", nombre: "Lugar para seguimiento", categoria: "naturaleza" });
    const { api } = crearTuki({
        planificador: opciones => ({ lugares: [recomendado], contextoPlan: opciones.ahora, adaptacion: { activa: false, mensaje: "" } })
    });

    api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });
    const respuesta = api.resolver("¿Y mañana?", { ahora: RELOJ });

    assert.deepEqual(Array.from(respuesta.lugares, item => item.id), ["seguimiento"]);
    assert.match(respuesta.texto, /para mañana|disponibles/i);
});

test("Tuki conserva y comunica una alternativa relacionada del planificador", () => {
    const alternativa = lugar({ id: "alternativa-relacionada", nombre: "Paseo relacionado", categoria: "actividades" });
    const { api } = crearTuki({
        planificador: opciones => ({
            lugares: [alternativa],
            contextoPlan: opciones.ahora,
            adaptacion: { activa: true, nivel: "interes-relacionado", mensaje: "Es una alternativa relacionada." }
        })
    });

    const respuesta = api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });

    assert.deepEqual(respuesta.lugares.map(item => item.id), ["alternativa-relacionada"]);
    assert.equal(respuesta.exacta, false);
    assert.match(respuesta.texto, /alternativa relacionada/i);
});

test("Un error real del planificador no se convierte en una recomendación del catálogo", () => {
    const { api } = crearTuki({
        lugares: [lugar({ id: "respaldo-no-permitido", nombre: "Respaldo no permitido" })],
        planificador: () => { throw new Error("error del planificador"); }
    });

    assert.throws(
        () => api.resolver("Quiero visitar naturaleza", { ahora: RELOJ }),
        /error del planificador/
    );
});

test("Un planificador no disponible devuelve una respuesta explícita sin tarjetas", () => {
    const { api } = crearTuki({
        lugares: [lugar({ id: "respaldo-no-permitido", nombre: "Respaldo no permitido" })],
        planificadorDisponible: false
    });

    const respuesta = api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });

    assert.equal(respuesta.lugares.length, 0);
    assert.equal(respuesta.exacta, false);
    assert.match(respuesta.texto, /no está disponible/i);
});

test("Las ramas gastronómica y cercana informan indisponibilidad sin PlanificadorAPI completo", () => {
    const lugares = [lugar({ id: "sin-planificador", nombre: "Lugar sin planificador", categoria: "comida" })];
    const { api } = crearTuki({ lugares, planificadorDisponible: false });

    const comida = api.resolver("¿Dónde comer?", { ahora: RELOJ });
    const cerca = api.resolver("¿Qué hay cerca?", { ahora: RELOJ });

    assert.equal(comida.lugares.length, 0);
    assert.equal(cerca.lugares.length, 0);
    assert.match(comida.texto, /no está disponible/i);
    assert.match(cerca.texto, /no está disponible/i);
});

test("Tuki recomienda hasta tres opciones gastronómicas y respeta la consulta cerca", () => {
    const lugares = [
        lugar({ id: "comida-1", nombre: "Café Central", categoria: "comida", coordenadas: { lat: -25.6005, lng: -54.57 } }),
        lugar({ id: "comida-2", nombre: "Bistró Selva", categoria: "comida", coordenadas: { lat: -25.604, lng: -54.57 } }),
        lugar({ id: "comida-3", nombre: "Parrilla del Puerto", categoria: "comida", coordenadas: { lat: -25.61, lng: -54.57 } }),
        lugar({ id: "comida-4", nombre: "Mesa Guaraní", categoria: "comida", coordenadas: { lat: -25.62, lng: -54.57 } })
    ];
    const { api } = crearTuki({ lugares });
    const respuesta = api.resolver("¿Dónde comer cerca?", { ahora: RELOJ });

    assert.equal(respuesta.intencion.interes, "comida");
    assert.equal(respuesta.intencion.cerca, true);
    assert.equal(respuesta.lugares.length, 3);
    assert.deepEqual(respuesta.lugares.map(item => item.id), ["comida-1", "comida-2", "comida-3"]);
    assert.ok(respuesta.lugares.every(item => Number.isFinite(item.distanciaTuki)));
});

test("Tuki calcula cercanía desde coordenadas GPS conocidas y limita la rama breve a tres", () => {
    const lugares = [
        lugar({ id: "cerca-1", nombre: "Punto Norte", coordenadas: { lat: -25.601, lng: -54.57 } }),
        lugar({ id: "cerca-2", nombre: "Punto Medio", coordenadas: { lat: -25.605, lng: -54.57 } }),
        lugar({ id: "cerca-3", nombre: "Punto Sur", coordenadas: { lat: -25.61, lng: -54.57 } }),
        lugar({ id: "cerca-4", nombre: "Punto Lejano", coordenadas: { lat: -25.63, lng: -54.57 } })
    ];
    const { api, contexto } = crearTuki({ lugares });
    const respuesta = api.resolver("¿Qué hay cerca?", { ahora: RELOJ });

    assert.equal(contexto.AppState.gpsActive, true);
    assert.equal(respuesta.fuenteUbicacion, "tu ubicación GPS actual");
    assert.equal(respuesta.lugares.length, 3);
    assert.deepEqual(respuesta.lugares.map(item => item.id), ["cerca-1", "cerca-2", "cerca-3"]);
    assert.ok(respuesta.lugares.every(item => item.distanciaTuki <= 10));
});

test("Tuki transmite la consulta de lluvia al planificador y prioriza opciones cubiertas", () => {
    const lugares = [
        lugar({ id: "cubierto-1", nombre: "Museo Selva", categoria: "actividades", alAireLibre: false }),
        lugar({ id: "cubierto-2", nombre: "Icebar", categoria: "actividades", alAireLibre: false }),
        lugar({ id: "cubierto-3", nombre: "Centro Cultural", categoria: "actividades", alAireLibre: false }),
        lugar({ id: "exterior", nombre: "Sendero Abierto", categoria: "naturaleza", alAireLibre: true })
    ];
    const { api, ventana } = crearTuki({ lugares });
    const respuesta = api.resolver("¿Qué hacer si llueve?", { ahora: RELOJ });
    const llamada = ventana.__llamadasPlanificador[0];

    assert.equal(respuesta.intencion.lluvia, true);
    assert.equal(llamada.clima.lluvia, true);
    assert.match(respuesta.texto, /llueve|cubiertas/i);
    assert.equal(respuesta.lugares.length, 3);
    assert.ok(respuesta.lugares.every(item => item.alAireLibre === false));
});

test("Tuki consulta el estado de apertura del lugar mencionado", () => {
    const cafe = lugar({ id: "horario-1", nombre: "Café Central", categoria: "comida", abiertoEsperado: true });
    const { api } = crearTuki({ lugares: [cafe] });
    const respuesta = api.resolver("¿Está abierto Café Central?", { ahora: RELOJ });

    assert.equal(respuesta.exacta, true);
    assert.equal(Array.from(respuesta.lugares, item => item.id).join(","), "horario-1");
    assert.match(respuesta.texto, /horario informado/i);
    assert.match(respuesta.texto, /Abierto/i);
});

test("Tuki hereda el tema y las preferencias explícitas en un seguimiento sobre lluvia", () => {
    const { api, ventana } = crearTuki({ lugares: [
        lugar({ id: "selva", nombre: "Centro de la Selva", categoria: "naturaleza" }),
        lugar({ id: "museo", nombre: "Museo Cubierto", categoria: "naturaleza", alAireLibre: false })
    ] });
    api.resolver("Quiero naturaleza con mi familia, algo económico, para 2 horas", { ahora: RELOJ });
    const respuesta = api.resolver("¿Y si llueve?", { ahora: RELOJ });
    const llamada = ventana.__llamadasPlanificador.at(-1);

    assert.equal(respuesta.intencion.interes, "naturaleza");
    assert.equal(respuesta.intencion.compania, "familia");
    assert.equal(respuesta.intencion.presupuesto, "economico");
    assert.equal(respuesta.intencion.tiempo, "1-2 horas");
    assert.equal(respuesta.intencion.lluvia, true);
    assert.equal(llamada.interes, "naturaleza");
    assert.equal(llamada.compania, "familia");
    assert.equal(llamada.presupuesto, "economico");
    assert.equal(llamada.tiempo, "1-2 horas");

    const respuestaBuenClima = api.resolver("Y si no llueve", { ahora: RELOJ });
    assert.equal(respuestaBuenClima.intencion.lluvia, false);
});

test("Tuki hereda el tema activo cuando el turista solo actualiza una preferencia", () => {
    const { api } = crearTuki();
    api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });
    const respuesta = api.resolver("Mejor con amigos", { ahora: RELOJ });

    assert.equal(respuesta.intencion.interes, "naturaleza");
    assert.equal(respuesta.intencion.compania, "amigos");
});

test("una preferencia nueva reemplaza a la anterior sin acumular compañías contradictorias", () => {
    const { api } = crearTuki();
    api.resolver("Quiero actividades en familia", { ahora: RELOJ });
    const respuesta = api.resolver("Ahora voy con amigos, sin límite de presupuesto y para todo el día", { ahora: RELOJ });

    assert.equal(respuesta.intencion.compania, "amigos");
    assert.notEqual(respuesta.intencion.compania, "familia");
    assert.equal(respuesta.intencion.presupuesto, "alto");
    assert.equal(respuesta.intencion.tiempo, "todo el día");
});

test("un tema nuevo reemplaza la intención anterior y conserva las demás preferencias", () => {
    const { api } = crearTuki();
    api.resolver("Quiero naturaleza con mi familia, barato", { ahora: RELOJ });
    const respuesta = api.resolver("¿Dónde puedo comer?", { ahora: RELOJ });

    assert.equal(respuesta.intencion.interes, "comida");
    assert.equal(respuesta.intencion.compania, "familia");
    assert.equal(respuesta.intencion.presupuesto, "economico");
});

test("Tuki pide aclaración ante una referencia ambigua en vez de adivinar", () => {
    const { api } = crearTuki({ lugares: [
        lugar({ id: "selva", nombre: "Centro de la Selva", categoria: "naturaleza" }),
        lugar({ id: "museo", nombre: "Museo de la Selva", categoria: "naturaleza" })
    ] });
    api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });
    const respuesta = api.resolver("¿Y esa?", { ahora: RELOJ });

    assert.equal(respuesta.conversacional, true);
    assert.equal(respuesta.lugares.length, 2);
    assert.match(respuesta.texto, /No quiero adivinar/i);
});

test("una referencia singular a un único lugar anterior reutiliza catálogo y función de horarios", () => {
    const cafe = lugar({ id: "anterior-1", nombre: "Café Anterior", abiertoEsperado: true });
    const { api } = crearTuki({ lugares: [cafe] });
    api.resolver("¿Qué lugares puedo visitar?", { ahora: RELOJ });
    const respuesta = api.resolver("¿Está abierto ese lugar?", { ahora: RELOJ });

    assert.equal(respuesta.lugares[0].id, "anterior-1");
    assert.match(respuesta.texto, /Café Anterior/);
    assert.match(respuesta.texto, /Abierto/i);
    assert.equal(respuesta.intencion.ahora, true);
});

test("si una pregunta de horario apunta a varias recomendaciones, Tuki pregunta cuál", () => {
    const lugares = [
        lugar({ id: "anterior-1", nombre: "Café Anterior" }),
        lugar({ id: "anterior-2", nombre: "Museo Anterior" })
    ];
    const { api } = crearTuki({ lugares });
    api.resolver("¿Qué lugares puedo visitar?", { ahora: RELOJ });
    const respuesta = api.resolver("¿Está abierto ese lugar?", { ahora: RELOJ });

    assert.equal(respuesta.lugares.length, 2);
    assert.match(respuesta.texto, /No quiero adivinar/);
    assert.match(respuesta.texto, /Café Anterior.*Museo Anterior/);
});

test("¿Cuál de esos queda más cerca? identifica funcionalmente el más próximo de las tarjetas anteriores", () => {
    const lugares = [
        lugar({ id: "lejos", nombre: "Punto Lejano", categoria: "naturaleza", coordenadas: { lat: -25.62, lng: -54.57 } }),
        lugar({ id: "cerca", nombre: "Punto Cercano", categoria: "naturaleza", coordenadas: { lat: -25.601, lng: -54.57 } }),
        lugar({ id: "medio", nombre: "Punto Medio", categoria: "naturaleza", coordenadas: { lat: -25.61, lng: -54.57 } })
    ];
    const { api } = crearTuki({ lugares });
    api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });
    const respuesta = api.resolver("¿Cuál de esos queda más cerca?", { ahora: RELOJ });

    assert.equal(respuesta.lugares[0].id, "cerca");
    assert.match(respuesta.texto, /Punto Cercano es la opción más cercana/);
    assert.ok(respuesta.lugares[0].distanciaTuki < 1);
});

test("si faltan coordenadas para comparar cercanía, Tuki no adivina y pide precisión", () => {
    const lugares = [
        lugar({ id: "sin-coord-1", nombre: "Lugar Sin Coordenadas Uno", categoria: "naturaleza", coordenadas: null }),
        lugar({ id: "sin-coord-2", nombre: "Lugar Sin Coordenadas Dos", categoria: "naturaleza", coordenadas: null })
    ];
    const { api } = crearTuki({ lugares });
    api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });
    const respuesta = api.resolver("¿Cuál de esos queda más cerca?", { ahora: RELOJ });

    assert.equal(respuesta.exacta, false);
    assert.match(respuesta.texto, /No quiero adivinar/);
});

test("Tuki compara cercanía de las tres recomendaciones gastronómicas originales sin introducir opciones ajenas", () => {
    const donaMaria = lugar({ id: "dona-maria", nombre: "Restaurante Doña María", categoria: "comida", coordenadas: { lat: -25.602, lng: -54.57 } });
    const aqva = lugar({ id: "aqva", nombre: "Restaurante Aqva", categoria: "comida", coordenadas: { lat: -25.604, lng: -54.57 } });
    const argentineExperience = lugar({ id: "argentine-exp", nombre: "The Argentine Experience Iguazú", categoria: "comida", coordenadas: { lat: -25.607, lng: -54.57 } });
    const cassino = lugar({ id: "cassino", nombre: "Cassino Iguazú", categoria: "noche", coordenadas: { lat: -25.601, lng: -54.57 } });

    const { api } = crearTuki({ lugares: [donaMaria, aqva, argentineExperience, cassino] });

    // 1. Consulta inicial: Recomendame tres lugares para comer
    const r1 = api.resolver("Recomendame tres lugares para comer", { ahora: RELOJ });
    assert.equal(r1.lugares.length, 3);
    assert.deepEqual(r1.lugares.map(l => l.id), ["dona-maria", "aqva", "argentine-exp"]);
    assert.ok(!r1.lugares.some(l => l.id === "cassino"), "Cassino no debe estar en la recomendación de comida inicial");

    // 2. Consulta comparativa: ¿Cuál queda más cerca?
    const r2 = api.resolver("¿Cuál queda más cerca?", { ahora: RELOJ });
    assert.equal(r2.lugares.length, 1);
    assert.equal(r2.lugares[0].id, "dona-maria", "El lugar elegido debe ser Doña María (el de menor distancia entre los tres)");
    assert.ok(!r2.lugares.some(l => l.id === "cassino"), "No debe introducir Cassino");
    assert.match(r2.texto, /Doña María/i);

    // 3. Consulta comparativa explícita: ¿Cuál de los tres lugares que me recomendaste originalmente queda más cerca?
    const r3 = api.resolver("¿Cuál de los tres lugares que me recomendaste originalmente queda más cerca?", { ahora: RELOJ });
    assert.equal(r3.lugares.length, 1);
    assert.equal(r3.lugares[0].id, "dona-maria");
    assert.ok(!r3.lugares.some(l => l.id === "cassino"), "No debe re-ejecutar búsqueda general ni introducir Cassino");
    assert.match(r3.texto, /Doña María/i);
    assert.match(r3.texto, /original/i);
});

test("consulta explícita de nuevas recomendaciones genera una lista nueva y actualiza el contexto", () => {
    const lugaresComida = [
        lugar({ id: "c1", nombre: "Comida Uno", categoria: "comida", coordenadas: { lat: -25.601, lng: -54.57 } }),
        lugar({ id: "c2", nombre: "Comida Dos", categoria: "comida", coordenadas: { lat: -25.602, lng: -54.57 } }),
        lugar({ id: "c3", nombre: "Comida Tres", categoria: "comida", coordenadas: { lat: -25.603, lng: -54.57 } }),
        lugar({ id: "c4", nombre: "Comida Cuatro", categoria: "comida", coordenadas: { lat: -25.604, lng: -54.57 } })
    ];
    const { api } = crearTuki({ lugares: lugaresComida });
    const r1 = api.resolver("Recomendame tres lugares para comer", { ahora: RELOJ });
    assert.equal(r1.lugares.length, 3);

    const r2 = api.resolver("Recomendame otros tres lugares", { ahora: RELOJ });
    assert.equal(r2.lugares.length, 3);
    assert.equal(r2.intencion.interes, "comida");
});

test("si existen varias listas anteriores y la referencia es ambigua, Tuki pide aclaración", () => {
    const comida = [
        lugar({ id: "com-1", nombre: "Resto Uno", categoria: "comida", coordenadas: { lat: -25.601, lng: -54.57 } }),
        lugar({ id: "com-2", nombre: "Resto Dos", categoria: "comida", coordenadas: { lat: -25.602, lng: -54.57 } })
    ];
    const naturaleza = [
        lugar({ id: "nat-1", nombre: "Parque Uno", categoria: "naturaleza", coordenadas: { lat: -25.61, lng: -54.57 } }),
        lugar({ id: "nat-2", nombre: "Parque Dos", categoria: "naturaleza", coordenadas: { lat: -25.62, lng: -54.57 } })
    ];
    const { api } = crearTuki({ lugares: [...comida, ...naturaleza] });
    api.resolver("Recomendame lugares para comer", { ahora: RELOJ });
    api.resolver("Recomendame lugares de naturaleza", { ahora: RELOJ });

    const respuesta = api.resolver("¿Cuál de esos lugares queda más cerca?", { ahora: RELOJ });
    assert.equal(respuesta.exacta, false);
    assert.match(respuesta.texto, /más de una lista|cuál de ellas/i);

    const respOriginal = api.resolver("¿Cuál de los lugares que me recomendaste originalmente queda más cerca?", { ahora: RELOJ });
    assert.equal(respOriginal.exacta, true);
    assert.equal(respOriginal.lugares[0].id, "com-1");
});

test("¿Y el segundo es más barato? compara el segundo lugar con las otras opciones del catálogo", () => {
    const lugares = [
        lugar({ id: "opcion-1", nombre: "Opción Alta", categoria: "naturaleza", nivelGasto: "alto" }),
        lugar({ id: "opcion-2", nombre: "Opción Económica", categoria: "naturaleza", nivelGasto: "economico" }),
        lugar({ id: "opcion-3", nombre: "Opción Media", categoria: "naturaleza", nivelGasto: "medio" })
    ];
    const { api } = crearTuki({ lugares });
    api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });
    const respuesta = api.resolver("¿Y el segundo es más barato?", { ahora: RELOJ });

    assert.equal(respuesta.lugares[0].id, "opcion-2");
    assert.match(respuesta.texto, /Según los niveles de gasto del catálogo/);
    assert.match(respuesta.texto, /sí figura como la opción de menor gasto/);
});

test("¿Y mañana puedo ir? comprueba disponibilidad usando el contexto de mañana", () => {
    const lugarManana = lugar({ id: "manana-1", nombre: "Paseo Mañana", categoria: "naturaleza" });
    const { api, ventana } = crearTuki({ lugares: [lugarManana], disponible: (_lugar, contexto) => contexto.desplazamientoDia === 1 });
    api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });
    const respuesta = api.resolver("¿Y mañana puedo ir?", { ahora: RELOJ });

    assert.equal(respuesta.lugares[0].id, "manana-1");
    assert.match(respuesta.texto, /para mañana, podés considerar Paseo Mañana/);
    assert.equal(ventana.__llamadasDisponibilidad.at(-1).contexto.desplazamientoDia, 1);
});

test("¿Y mañana? comprueba las recomendaciones previas sin exigir que se repita el tema", () => {
    const lugarManana = lugar({ id: "manana-2", nombre: "Sendero Mañana", categoria: "naturaleza" });
    const { api, ventana } = crearTuki({ lugares: [lugarManana], disponible: (_lugar, contexto) => contexto.desplazamientoDia === 1 });
    api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });
    const respuesta = api.resolver("¿Y mañana?", { ahora: RELOJ });

    assert.equal(respuesta.lugares[0].id, "manana-2");
    assert.match(respuesta.texto, /para mañana, podés considerar Sendero Mañana/);
    assert.equal(ventana.__llamadasDisponibilidad.at(-1).contexto.desplazamientoDia, 1);
});

test("reiniciarSesion descarta las preferencias y el tema guardados en memoria", () => {
    const { api } = crearTuki();
    api.resolver("Quiero naturaleza con mi familia, barato", { ahora: RELOJ });
    api.reiniciarSesion();
    const respuesta = api.resolver("¿Y si llueve?", { ahora: RELOJ });

    assert.equal(respuesta.intencion.interes, "actividades");
    assert.equal(respuesta.intencion.compania, "solo");
    assert.equal(respuesta.intencion.presupuesto, "medio");
    assert.equal(respuesta.intencion.lluvia, true);
});

test("reiniciarSesion también elimina las referencias a lugares anteriores", () => {
    const lugarAnterior = lugar({ id: "anterior-1", nombre: "Lugar Anterior" });
    const { api } = crearTuki({ lugares: [lugarAnterior] });
    api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });
    api.reiniciarSesion();
    const respuesta = api.resolver("¿Está abierto ese lugar?", { ahora: RELOJ });

    assert.equal(respuesta.lugares.length, 0);
    assert.match(respuesta.texto, /No tengo una recomendación anterior concreta/);
});

test("el planificador público puede construir varias paradas sin confundirse con el límite de Tuki", () => {
    const lugares = [
        lugar({ id: "plan-1", nombre: "Parada Uno", categoria: "naturaleza", coordenadas: { lat: -25.601, lng: -54.57 } }),
        lugar({ id: "plan-2", nombre: "Parada Dos", categoria: "naturaleza", coordenadas: { lat: -25.602, lng: -54.57 } }),
        lugar({ id: "plan-3", nombre: "Parada Tres", categoria: "naturaleza", coordenadas: { lat: -25.603, lng: -54.57 } }),
        lugar({ id: "plan-4", nombre: "Parada Cuatro", categoria: "naturaleza", coordenadas: { lat: -25.604, lng: -54.57 } })
    ];
    const { api } = crearPlanificador({ lugares });
    const resultado = api.construirPlanConFallback({
        interes: "naturaleza",
        tiempo: "medio día",
        compania: "solo",
        presupuesto: "medio",
        limiteHoras: 5,
        ahora: { momento: "mañana", horaNumero: 10, horaTexto: "10:00", diaSemana: 5 }
    });

    assert.ok(Array.isArray(resultado.lugares));
    assert.ok(resultado.lugares.length >= 2);
    assert.ok(resultado.lugares.length <= 4);
    assert.ok(resultado.lugares.every(item => item.categoria === "naturaleza"));
});

function crearPlanificador({ lugares = [] } = {}) {
    const noopElement = {
        textContent: "",
        innerHTML: "",
        classList: { add() {}, remove() {}, toggle() {} },
        setAttribute() {},
        appendChild() {},
        addEventListener() {},
        querySelector() { return null; },
        querySelectorAll() { return []; }
    };
    const ventana = {
        I18n: { placeText: (item, campo) => item?.[campo] },
        addEventListener() {},
        setTimeout,
        open() {}
    };
    const contexto = {
        window: ventana,
        document: {
            readyState: "loading",
            addEventListener() {},
            querySelector() { return noopElement; },
            querySelectorAll() { return []; }
        },
        navigator: {},
        localStorage: { getItem() { return null; }, setItem() {} },
        fetch: async () => { throw new Error("red deshabilitada en la prueba"); },
        lugaresReales: lugares,
        AppState: { userCoords: { lat: -25.6, lng: -54.57 }, gpsActive: true, currentPlanId: null },
        CONFIG_APP: { coordenadasCentro: { lat: -25.6, lng: -54.57 } },
        estaAbiertoEnHorario: (item, hora, dia) => {
            const rango = item.rangoHorario;
            return Boolean(rango && dia >= 0 && dia <= 6 && hora >= rango.apertura && hora <= rango.cierre);
        },
        calcularDistanciaKm: distanciaKm,
        escapar: value => String(value ?? ""),
        escaparAttr: value => String(value ?? ""),
        console,
        Intl,
        Date,
        Number,
        String,
        Boolean,
        Object,
        Array,
        Set,
        Promise,
        Math
    };
    vm.runInNewContext(PLANNER_SOURCE, contexto);
    return { api: contexto.window.PlanificadorAPI, contexto };
}

function construirPlanDePrueba(lugares, opciones = {}) {
    const { api } = crearPlanificador({ lugares });
    return api.construirPlanConFallback({
        interes: "naturaleza",
        tiempo: "medio día",
        compania: "solo",
        presupuesto: "medio",
        limiteHoras: 5,
        ahora: { momento: "mañana", horaNumero: 10, horaTexto: "10:00", diaSemana: 5 },
        ...opciones
    });
}

test("el fallback de naturaleza no devuelve una experiencia nocturna sin relación explícita", () => {
    const resultado = construirPlanDePrueba([
        lugar({ id: "noche-ajena", categoria: "noche", intereses: ["noche"] })
    ]);

    assert.equal(Array.from(resultado.lugares).length, 0);
    assert.equal(resultado.adaptacion.nivel, "catalogo-no-disponible");
    assert.match(resultado.adaptacion.mensaje, /No encontré una experiencia compatible/i);
});

test("el fallback de naturaleza conserva una alternativa con interés relacionado explícito", () => {
    const resultado = construirPlanDePrueba([
        lugar({
            id: "paseo-relacionado",
            categoria: "actividades",
            intereses: ["actividades", "paseos"]
        })
    ]);

    assert.deepEqual(Array.from(resultado.lugares, item => item.id), ["paseo-relacionado"]);
    assert.equal(resultado.lugares[0].categoria, "actividades");
    assert.equal(resultado.adaptacion.nivel, "interes-relacionado");
});

test("el fallback gastronómico relaja presupuesto pero conserva restaurantes", () => {
    const resultado = construirPlanDePrueba([
        lugar({
            id: "restaurante-caro",
            categoria: "comida",
            intereses: ["comida"],
            nivelGasto: "alto",
            precio: { tipo: "fijo", monto: 1000, estado: "confirmado" }
        })
    ], { interes: "comida", presupuesto: "economico" });

    assert.deepEqual(Array.from(resultado.lugares, item => item.id), ["restaurante-caro"]);
    assert.equal(resultado.lugares[0].categoria, "comida");
    assert.equal(resultado.adaptacion.nivel, "presupuesto");
});

test("el fallback de actividades no devuelve categorías incompatibles", () => {
    const resultado = construirPlanDePrueba([
        lugar({ id: "noche-ajena", categoria: "noche", intereses: ["noche"] })
    ], { interes: "actividades" });

    assert.equal(Array.from(resultado.lugares).length, 0);
    assert.equal(resultado.adaptacion.nivel, "catalogo-no-disponible");
});

test("el fallback nocturno no devuelve una experiencia diurna sin relación explícita", () => {
    const resultado = construirPlanDePrueba([
        lugar({
            id: "paseo-diurno",
            categoria: "naturaleza",
            intereses: ["naturaleza", "paseos"],
            momentos: ["mañana", "tarde"],
            tipoHorario: "diurno"
        })
    ], { interes: "noche" });

    assert.equal(Array.from(resultado.lugares).length, 0);
    assert.equal(resultado.adaptacion.nivel, "catalogo-no-disponible");
});

test("un interés desconocido no activa categorías arbitrarias", () => {
    const resultado = construirPlanDePrueba([
        lugar({ id: "actividad-generica", categoria: "actividades", intereses: ["actividades"] }),
        lugar({ id: "naturaleza-generica", categoria: "naturaleza", intereses: ["naturaleza"] })
    ], { interes: "astronomia" });

    assert.equal(Array.from(resultado.lugares).length, 0);
    assert.equal(resultado.adaptacion.nivel, "catalogo-no-disponible");
});

test("el fallback de compañía conserva el interés principal", () => {
    const resultado = construirPlanDePrueba([
        lugar({ id: "naturaleza-solo", categoria: "naturaleza", intereses: ["naturaleza"], aptoPara: ["solo"] })
    ], { compania: "pareja" });

    assert.deepEqual(Array.from(resultado.lugares, item => item.id), ["naturaleza-solo"]);
    assert.equal(resultado.lugares[0].categoria, "naturaleza");
    assert.equal(resultado.adaptacion.nivel, "compania");
});

// ============================================================================
// Pruebas de regresión: Etapa 3.32 (Defectos climáticos y reconocimiento nominal)
// ============================================================================

test("Tuki con lluvia activa descarta actividades al aire libre y conserva opciones cubiertas", () => {
    const lugares = [
        lugar({ id: "aire-libre", nombre: "Mirador Panorámico", categoria: "actividades", alAireLibre: true, planificable: true }),
        lugar({ id: "cubierto", nombre: "Centro Cultural Cubierto", categoria: "actividades", alAireLibre: false, planificable: true })
    ];
    const { api: planificadorReal } = crearPlanificador({ lugares });
    const { api } = crearTuki({
        lugares,
        planificador: planificadorReal.construirPlanConFallback
    });

    const respuesta = api.resolver("¿Qué puedo hacer si llueve?", { ahora: RELOJ });

    assert.equal(respuesta.exacta, true);
    assert.ok(respuesta.lugares.length > 0, "Debe devolver al menos una opción cubierta");
    assert.ok(respuesta.lugares.every(l => l.alAireLibre !== true), "Ningún lugar recomendado debe ser al aire libre");
    assert.equal(respuesta.lugares[0].id, "cubierto");
    assert.match(respuesta.texto, /Si llueve, conviene priorizar opciones cubiertas/);
});

test("Tuki sin lluvia mantiene el comportamiento normal y permite actividades al aire libre", () => {
    const lugares = [
        lugar({ id: "aire-libre", nombre: "Mirador Panorámico", categoria: "actividades", alAireLibre: true, planificable: true }),
        lugar({ id: "cubierto", nombre: "Centro Cultural Cubierto", categoria: "actividades", alAireLibre: false, planificable: true })
    ];
    const { api: planificadorReal } = crearPlanificador({ lugares });
    const { api } = crearTuki({
        lugares,
        planificador: planificadorReal.construirPlanConFallback
    });

    const respuesta = api.resolver("¿Qué actividades me recomendás?", { ahora: RELOJ });

    assert.ok(respuesta.lugares.length > 0);
    assert.ok(respuesta.lugares.some(l => l.alAireLibre === true), "Debe incluir opciones al aire libre cuando no llueve");
});

test("una consulta previa de lluvia no contamina las consultas posteriores en la sesión", () => {
    const lugares = [
        lugar({ id: "aire-libre", nombre: "Mirador Panorámico", categoria: "actividades", alAireLibre: true, planificable: true }),
        lugar({ id: "cubierto", nombre: "Centro Cultural Cubierto", categoria: "actividades", alAireLibre: false, planificable: true })
    ];
    const { api: planificadorReal } = crearPlanificador({ lugares });
    const { api, ventana } = crearTuki({
        lugares,
        planificador: planificadorReal.construirPlanConFallback
    });

    // 1. Consulta con lluvia
    const r1 = api.resolver("¿Qué hacer si llueve?", { ahora: RELOJ });
    assert.ok(r1.lugares.length > 0);
    assert.ok(r1.lugares.every(l => l.alAireLibre !== true), "Debe filtrar opciones al aire libre bajo lluvia");

    // 2. Consulta de seguimiento aclarando explícitamente que ya no llueve
    const r2 = api.resolver("¿Y si no llueve qué actividades hay?", { ahora: RELOJ });
    assert.ok(r2.lugares.length > 0);
    assert.ok(r2.lugares.some(l => l.alAireLibre === true), "La consulta posterior sin lluvia debe volver a incluir actividades al aire libre");
    assert.equal(ventana.PlanificadorAPI.climaActual.lluvia, false, "PlanificadorAPI.climaActual no debe quedar permanentemente en lluvia");
});

test("las consultas genéricas del informe 3.31 no seleccionan erróneamente establecimientos nominales", () => {
    const lugares = [
        lugar({ id: "pesca-punto", nombre: "Pesca y Punto Iguazú", categoria: "actividades", planificable: true }),
        lugar({ id: "punto-mall", nombre: "Punto Iguazú Shopping Mall", categoria: "actividades", planificable: true }),
        lugar({ id: "aqva", nombre: "Aqva Restaurant", categoria: "comida", planificable: true }),
        lugar({ id: "comunidad-mborore", nombre: "Comunidad Mbororé", categoria: "actividades", planificable: true }),
        lugar({ id: "actividad-gral", nombre: "Centro de Actividades", categoria: "actividades", planificable: true })
    ];
    const { api } = crearTuki({ lugares });

    const consultasGenericas = [
        "¿Qué hacer en Iguazú?",
        "Quiero hacer astronomía en Iguazú",
        "¿Hay actividades en Iguazú?",
        "Busco un restaurant",
        "Quiero conocer la comunidad"
    ];

    for (const consulta of consultasGenericas) {
        const respuesta = api.resolver(consulta, { ahora: RELOJ });
        if (respuesta.lugares.length === 1 && respuesta.texto.includes("Según mi catálogo")) {
            assert.notEqual(respuesta.lugares[0].id, "pesca-punto", `La consulta "${consulta}" no debe activar Pesca y Punto`);
            assert.notEqual(respuesta.lugares[0].id, "aqva", `La consulta "${consulta}" no debe activar Aqva como ficha única`);
            assert.notEqual(respuesta.lugares[0].id, "comunidad-mborore", `La consulta "${consulta}" no debe activar Comunidad como ficha única`);
        }
    }
});

test("el reconocimiento nominal identifica nombres completos y variantes válidas de establecimientos", () => {
    const parque = lugar({ id: "pni", nombre: "Parque Nacional Iguazú", categoria: "naturaleza", abiertoEsperado: true });
    const aripuca = lugar({ id: "aripuca", nombre: "La Aripuca", categoria: "actividades", abiertoEsperado: true });
    const { api } = crearTuki({ lugares: [parque, aripuca] });

    const { api: apiGenerica } = crearTuki({ lugares: [parque] });
    const rParqueGenerico = apiGenerica.resolver("parque nacional", { ahora: RELOJ });
    assert.equal(rParqueGenerico.lugares.length, 0, "Una consulta genérica no debe devolver pni");
    assert.equal(rParqueGenerico.exacta, false);

    const rParque = api.resolver("¿Está abierto Parque Nacional Iguazú?", { ahora: RELOJ });
    assert.equal(rParque.lugares[0].id, "pni");
    assert.match(rParque.texto, /Parque Nacional Iguazú/);
    assert.match(rParque.texto, /Abierto/);

    const rAripuca = api.resolver("¿Qué horario tiene La Aripuca?", { ahora: RELOJ });
    assert.equal(rAripuca.lugares[0].id, "aripuca");
    assert.match(rAripuca.texto, /La Aripuca/);
});

test("Tuki mantiene Parque Nacional Iguazú durante todo el diálogo contextual de seis consultas", () => {
    const parque = parqueNacionalIguazu();
    const propuestasGenericas = [
        lugar({ id: "hito", nombre: "Hito Tres Fronteras", categoria: "actividades" }),
        lugar({ id: "mirador", nombre: "Mirador del Río", categoria: "paseos" })
    ];
    const { api } = crearTuki({ lugares: [parque, ...propuestasGenericas] });

    const inicial = api.resolver("Parque Nacional Iguazú", { ahora: RELOJ });
    assert.equal(inicial.lugares[0].id, "pni");

    const actividades = api.resolver("¿Y qué puedo hacer ahí?", { ahora: RELOJ });
    assert.equal(actividades.lugares.length, 1);
    assert.equal(actividades.lugares[0].id, "pni");
    assert.match(actividades.texto, /Circuitos Superior, Inferior/);
    assert.doesNotMatch(actividades.texto, /Hito Tres Fronteras|Mirador del Río/);

    const precio = api.resolver("¿Cuánto cuesta entrar ahí?", { ahora: RELOJ });
    assert.equal(precio.lugares.length, 1);
    assert.equal(precio.lugares[0].id, "pni");
    assert.equal(precio.exacta, true);
    assert.match(precio.texto, /AR\$ 25\.000/);
    assert.match(precio.texto, /tarifas-pni/);

    const circuitos = api.resolver("¿Qué circuitos tiene?", { ahora: RELOJ });
    assert.equal(circuitos.lugares[0].id, "pni");
    assert.match(circuitos.texto, /Superior, Inferior/);
    assert.match(circuitos.texto, /Garganta del Diablo/);

    const horario = api.resolver("¿Está abierto ahora?", { ahora: RELOJ });
    assert.equal(horario.lugares[0].id, "pni");
    assert.match(horario.texto, /08:00 a 18:00/);

    const distancia = api.resolver("¿Y ese lugar queda lejos?", { ahora: RELOJ });
    assert.equal(distancia.lugares[0].id, "pni");
    assert.equal(distancia.fuenteUbicacion, "tu ubicación GPS actual");
    assert.ok(Number.isFinite(distancia.lugares[0].distanciaTuki));
    assert.match(distancia.texto, /GPS actual/);
});

test("la consulta contextual de precio distingue tarifa gratuita, confirmada y no confirmada", () => {
    const gratuito = lugar({ id: "gratis", nombre: "Paseo Gratuito Iguazú", gratuito: true, precio: { estado: "gratuito", monto: 0 } });
    const desconocido = lugar({ id: "sin-precio", nombre: "Reserva Sin Tarifa", precioTexto: "", precio: { estado: "confirmado", monto: null, tarifas: {}, texto: "" } });
    for (const candidato of [gratuito, desconocido]) {
        const { api } = crearTuki({ lugares: [candidato] });
        api.resolver(candidato.nombre, { ahora: RELOJ });
        const respuesta = api.resolver("¿Cuánto cuesta entrar ahí?", { ahora: RELOJ });
        assert.equal(respuesta.lugares[0].id, candidato.id);
        if (candidato.id === "gratis") {
            assert.equal(respuesta.exacta, true);
            assert.match(respuesta.texto, /gratuita/);
        } else {
            assert.equal(respuesta.exacta, false);
            assert.match(respuesta.texto, /No tengo un precio actualizado confirmado/);
            assert.doesNotMatch(respuesta.texto, /AR\$\s*0/);
        }
    }
});

test("una recomendación independiente de comida cambia el tema y no conserva al parque como respuesta", () => {
    const parque = parqueNacionalIguazu();
    const restaurantes = [
        lugar({ id: "resto-1", nombre: "Café Uno", categoria: "comida" }),
        lugar({ id: "resto-2", nombre: "Café Dos", categoria: "comida" }),
        lugar({ id: "resto-3", nombre: "Café Tres", categoria: "comida" })
    ];
    const { api } = crearTuki({ lugares: [parque, ...restaurantes] });
    api.resolver("Parque Nacional Iguazú", { ahora: RELOJ });

    const respuesta = api.resolver("Recomendame lugares para comer", { ahora: RELOJ });
    assert.ok(respuesta.lugares.length > 0);
    assert.ok(respuesta.lugares.every(item => item.categoria === "comida"));
    assert.ok(!respuesta.lugares.some(item => item.id === "pni"));
});

test("la secuencia Parque Nacional Iguazú, comida y circuitos separa el tema vigente de las referencias anteriores", () => {
    const parque = parqueNacionalIguazu();
    const restaurantes = [
        lugar({ id: "resto-secuencia-1", nombre: "Café Secuencia Uno", categoria: "comida" }),
        lugar({ id: "resto-secuencia-2", nombre: "Café Secuencia Dos", categoria: "comida" }),
        lugar({ id: "resto-secuencia-3", nombre: "Café Secuencia Tres", categoria: "comida" })
    ];
    const circuitos = [
        lugar({ id: "circuito-superior", nombre: "Circuito Superior", categoria: "actividades" }),
        lugar({ id: "circuito-inferior", nombre: "Circuito Inferior", categoria: "actividades" })
    ];
    const { api } = crearTuki({
        lugares: [parque, ...restaurantes, ...circuitos],
        planificador: opciones => ({
            lugares: opciones.interes === "actividades" ? circuitos : restaurantes,
            contextoPlan: opciones.ahora,
            adaptacion: { activa: false, mensaje: "" }
        })
    });

    const consultaParque = api.resolver("Parque Nacional Iguazú", { ahora: RELOJ });
    assert.equal(consultaParque.lugares[0].id, "pni");

    const consultaComida = api.resolver("Recomendame lugares para comer", { ahora: RELOJ });
    assert.deepEqual(consultaComida.lugares.map(item => item.id), restaurantes.map(item => item.id));

    const consultaCircuitos = api.resolver("¿Qué circuitos tiene?", { ahora: RELOJ });
    assert.equal(consultaCircuitos.intencion.interes, "actividades");
    assert.deepEqual(consultaCircuitos.lugares.map(item => item.id), circuitos.map(item => item.id));
    assert.ok(!consultaCircuitos.lugares.some(item => item.id === "pni"));
});

test("las consultas independientes de actividades y cercanía siguen usando el planificador y el GPS", () => {
    const parque = parqueNacionalIguazu();
    const lugarCercano = lugar({ id: "cercano", nombre: "Paseo Cercano", categoria: "naturaleza", coordenadas: { lat: -25.601, lng: -54.57 } });
    const { api, llamadasPlanificador } = crearTuki({ lugares: [parque, lugarCercano] });
    api.resolver("Parque Nacional Iguazú", { ahora: RELOJ });

    const antes = llamadasPlanificador.length;
    api.resolver("¿Qué actividades hay?", { ahora: RELOJ });
    assert.ok(llamadasPlanificador.length > antes, "la pregunta independiente debe llegar al planificador general");

    const cerca = api.resolver("¿Qué hay cerca?", { ahora: RELOJ });
    assert.equal(cerca.lugares[0].id, "cercano");
    assert.equal(cerca.fuenteUbicacion, "tu ubicación GPS actual");
});

test("una anáfora de lugar pide aclaración si hay varias recomendaciones posibles", () => {
    const opciones = [
        lugar({ id: "opcion-1", nombre: "Opción Uno", categoria: "naturaleza" }),
        lugar({ id: "opcion-2", nombre: "Opción Dos", categoria: "naturaleza" }),
        lugar({ id: "opcion-3", nombre: "Opción Tres", categoria: "naturaleza" })
    ];
    const { api } = crearTuki({ lugares: opciones });
    api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });

    const respuesta = api.resolver("¿Qué puedo hacer ahí?", { ahora: RELOJ });
    assert.equal(respuesta.exacta, false);
    assert.equal(respuesta.lugares.length, 3);
    assert.match(respuesta.texto, /No quiero adivinar|¿a cuál|cuál de/i);
});

test("la comparación ordinal conserva la selección del tercer lugar", () => {
    const opciones = [
        lugar({ id: "opcion-1", nombre: "Opción Alta", categoria: "naturaleza", nivelGasto: "alto" }),
        lugar({ id: "opcion-2", nombre: "Opción Media", categoria: "naturaleza", nivelGasto: "medio" }),
        lugar({ id: "opcion-3", nombre: "Opción Económica", categoria: "naturaleza", nivelGasto: "economico" })
    ];
    const { api } = crearTuki({ lugares: opciones });
    api.resolver("Quiero visitar naturaleza", { ahora: RELOJ });

    const respuesta = api.resolver("¿Y el tercer lugar es más barato?", { ahora: RELOJ });
    assert.equal(respuesta.lugares[0].id, "opcion-3");
    assert.match(respuesta.texto, /Según los niveles de gasto del catálogo/);
});

test("la distancia del lugar referenciado informa cuando no hay GPS actual fiable", () => {
    const parque = parqueNacionalIguazu();
    const { api, ventana } = crearTuki({ lugares: [parque] });
    ventana.contextoDeAhora = () => ({
        momento: "mañana", horaNumero: 10, horaTexto: "10:00", diaSemana: 5,
        ubicacion: { fuente: "guardada", coords: { lat: -25.6, lng: -54.57 } }
    });
    api.resolver("Parque Nacional Iguazú", { ahora: RELOJ });

    const respuesta = api.resolver("¿Y ese lugar queda lejos?", { ahora: RELOJ });
    assert.equal(respuesta.lugares[0].id, "pni");
    assert.equal(respuesta.exacta, false);
    assert.match(respuesta.texto, /sin una ubicación GPS actual fiable/);
    assert.doesNotMatch(respuesta.texto, /km/);
});

test("abrir y cerrar el panel no reinicia la referencia conversacional de Tuki", () => {
    const parque = parqueNacionalIguazu();
    const { api } = crearTuki({ lugares: [parque], panelDisponible: true });
    api.resolver("Parque Nacional Iguazú", { ahora: RELOJ });
    api.cerrar();
    api.abrir();
    api.cerrar();

    const respuesta = api.resolver("¿Está abierto ahora?", { ahora: RELOJ });
    assert.equal(respuesta.lugares[0].id, "pni");
    assert.match(respuesta.texto, /08:00 a 18:00/);
});

test("se resuelve correctamente la colisión entre Pesca y Punto y Punto Iguazú Shopping Mall", () => {
    const pescaPunto = lugar({ id: "pesca-punto", nombre: "Pesca y Punto Iguazú", categoria: "actividades", abiertoEsperado: true });
    const puntoMall = lugar({ id: "punto-mall", nombre: "Punto Iguazú Shopping Mall", categoria: "actividades", abiertoEsperado: true });
    // Orden donde Punto Mall va primero en el array (como en el catálogo data.js)
    const { api } = crearTuki({ lugares: [puntoMall, pescaPunto] });

    const rPesca = api.resolver("¿Está abierto Pesca y Punto?", { ahora: RELOJ });
    assert.equal(rPesca.lugares[0].id, "pesca-punto", "Debe reconocer Pesca y Punto Iguazú, no el Shopping");
    assert.match(rPesca.texto, /Pesca y Punto Iguazú/);

    const rMall = api.resolver("¿Está abierto Punto Iguazú Shopping Mall?", { ahora: RELOJ });
    assert.equal(rMall.lugares[0].id, "punto-mall", "Debe reconocer Punto Iguazú Shopping Mall");
    assert.match(rMall.texto, /Punto Iguazú Shopping Mall/);
});

test("las consultas de horario sobre lugares mencionados explícitamente siguen funcionando", () => {
    const cafe = lugar({ id: "cafe-central", nombre: "Café Central", categoria: "comida", abiertoEsperado: true });
    const { api } = crearTuki({ lugares: [cafe] });

    const respuesta = api.resolver("¿En qué horario abre Café Central?", { ahora: RELOJ });
    assert.equal(respuesta.lugares[0].id, "cafe-central");
    assert.match(respuesta.texto, /Café Central/);
    assert.match(respuesta.texto, /Abierto/);
});

test("se conserva la referencia conversacional de seguimiento a un lugar recomendado previamente", () => {
    const lugares = [
        lugar({ id: "lugar-1", nombre: "Café de la Selva", categoria: "comida", abiertoEsperado: true }),
        lugar({ id: "lugar-2", nombre: "Restaurante del Río", categoria: "comida", abiertoEsperado: true })
    ];
    const { api } = crearTuki({ lugares });

    api.resolver("¿Dónde puedo ir a comer?", { ahora: RELOJ });

    const rSeguimiento = api.resolver("¿Está abierto ese lugar?", { ahora: RELOJ });
    assert.ok(rSeguimiento.texto.length > 0);
    assert.ok(!rSeguimiento.texto.includes("Pesca y Punto"));
});
