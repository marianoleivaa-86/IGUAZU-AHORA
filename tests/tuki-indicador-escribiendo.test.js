const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const TUKI_SOURCE = fs.readFileSync(path.join(__dirname, "..", "tuki-asistente.js"), "utf8");

function crearHarnessUI({ mockPlanificador = async () => {}, mockResolver = null, mockObtenerUbicacion = null } = {}) {
    const hijosConversacion = [];

    const conversacionMock = {
        id: "tuki-conversation",
        scrollTop: 0,
        scrollHeight: 500,
        appendChild: (el) => {
            hijosConversacion.push(el);
            el.parentElement = conversacionMock;
        },
        insertBefore: (nuevo, referencia) => {
            const idx = hijosConversacion.indexOf(referencia);
            if (idx !== -1) {
                hijosConversacion.splice(idx, 0, nuevo);
            } else {
                hijosConversacion.push(nuevo);
            }
            nuevo.parentElement = conversacionMock;
        },
        removeChild: (el) => {
            const idx = hijosConversacion.indexOf(el);
            if (idx !== -1) hijosConversacion.splice(idx, 1);
            el.parentElement = null;
        }
    };

    const crearElemento = (tag, id = "", className = "") => {
        let clases = new Set(className.split(" ").filter(Boolean));
        let innerHtml = "";
        const el = {
            tagName: tag.toUpperCase(),
            id,
            parentElement: null,
            get className() {
                return Array.from(clases).join(" ");
            },
            set className(val) {
                clases = new Set(String(val || "").split(" ").filter(Boolean));
            },
            classList: {
                add: (cls) => clases.add(cls),
                remove: (cls) => clases.delete(cls),
                contains: (cls) => clases.has(cls)
            },
            attributes: {},
            setAttribute: (k, v) => { el.attributes[k] = String(v); },
            getAttribute: (k) => el.attributes[k] ?? null,
            hasAttribute: (k) => k in el.attributes,
            get innerHTML() {
                return innerHtml;
            },
            set innerHTML(val) {
                innerHtml = String(val || "");
            },
            remove: () => {
                if (el.parentElement) {
                    el.parentElement.removeChild(el);
                } else {
                    const idx = hijosConversacion.indexOf(el);
                    if (idx !== -1) hijosConversacion.splice(idx, 1);
                }
            }
        };
        return el;
    };

    const documentMock = {
        readyState: "loading",
        querySelector: (sel) => {
            if (sel === "#tuki-conversation") return conversacionMock;
            if (sel === "#tuki-typing-indicator") {
                return hijosConversacion.find(el => el.id === "tuki-typing-indicator") || null;
            }
            return null;
        },
        querySelectorAll: (sel) => {
            if (sel.includes("tuki-typing-indicator") || sel.includes("tuki-message-typing")) {
                return hijosConversacion.filter(el => el.id === "tuki-typing-indicator" || el.classList.contains("tuki-message-typing"));
            }
            return [];
        },
        getElementById: (id) => {
            if (id === "tuki-conversation") return conversacionMock;
            if (id === "tuki-typing-indicator") {
                return hijosConversacion.find(el => el.id === "tuki-typing-indicator") || null;
            }
            return null;
        },
        createElement: (tag) => crearElemento(tag),
        addEventListener: () => {}
    };

    let gpsDebeFallar = false;
    let gpsLlamadas = 0;

    const ctx = {
        window: {
            addEventListener: () => {},
            cargarPlanificador: mockPlanificador,
            I18n: { t: (_k, fallback) => fallback, placeText: (_l, _c, fallback) => fallback },
            PlanificadorAPI: {
                construirPlanConFallback: () => ({ lugares: [], adaptacion: { activa: false, mensaje: "" } })
            }
        },
        document: documentMock,
        navigator: { onLine: true },
        localStorage: { getItem: () => null, setItem: () => {} },
        setTimeout: (fn, ms) => {
            return { fn, ms };
        },
        clearTimeout: () => {},
        console: { info: () => {}, warn: () => {}, error: () => {}, log: () => {} },
        escapar: (val) => String(val ?? ""),
        escaparAttr: (val) => String(val ?? ""),
        obtenerUbicacionUsuario: (onSuccess, onError) => {
            gpsLlamadas++;
            if (typeof mockObtenerUbicacion === "function") {
                mockObtenerUbicacion(onSuccess, onError);
                return;
            }
            if (gpsDebeFallar) {
                if (typeof onError === "function") onError(new Error("GPS denegado"));
            } else {
                if (typeof onSuccess === "function") onSuccess();
            }
        },
        Set,
        Object,
        Array,
        String,
        Boolean,
        Number,
        Math,
        Date,
        AppState: { userCoords: null, audioActivo: true, volumenAmbiente: 58 },
        TukiUIState: { esperandoUbicacion: false, abierto: true }
    };

    vm.runInNewContext(TUKI_SOURCE, ctx);

    if (mockResolver) {
        ctx.resolverConsultaTuki = mockResolver;
    }

    return {
        ctx,
        conversacionMock,
        hijosConversacion,
        asistente: ctx.window.TukiAsistente,
        setGpsDebeFallar: (val) => { gpsDebeFallar = val; },
        getGpsLlamadas: () => gpsLlamadas
    };
}

test("mostrarIndicadorEscribiendoTuki crea el elemento con estructura y accesibilidad sin duplicación", () => {
    const { ctx, hijosConversacion } = crearHarnessUI();

    const indicador = ctx.window.TukiAsistente.mostrarIndicadorEscribiendo();

    assert.ok(indicador, "Debe retornar el elemento creado");
    assert.equal(indicador.id, "tuki-typing-indicator");
    assert.ok(indicador.classList.contains("tuki-message-typing"));
    assert.ok(indicador.classList.contains("tuki-message-assistant"));
    assert.equal(indicador.getAttribute("role"), "status");
    assert.equal(indicador.hasAttribute("aria-label"), false, "No debe incluir aria-label redundante sobre el live region");
    assert.ok(indicador.innerHTML.includes("tuki-typing-dots"));
    assert.ok(indicador.innerHTML.includes("sr-only"));
    assert.equal(hijosConversacion.length, 1);
});

test("ocultarIndicadorEscribiendoTuki retira el elemento del DOM cuando no hay consultas activas", () => {
    const { ctx, hijosConversacion } = crearHarnessUI();

    ctx.window.TukiAsistente.mostrarIndicadorEscribiendo();
    assert.equal(hijosConversacion.length, 1);

    ctx.window.TukiAsistente.ocultarIndicadorEscribiendo(true);
    assert.equal(hijosConversacion.length, 0, "El indicador debe ser removido de la conversación");
});

test("evita indicadores duplicados ante múltiples llamadas sucesivas", () => {
    const { ctx, hijosConversacion } = crearHarnessUI();

    ctx.window.TukiAsistente.mostrarIndicadorEscribiendo();
    ctx.window.TukiAsistente.mostrarIndicadorEscribiendo();
    ctx.window.TukiAsistente.mostrarIndicadorEscribiendo();

    assert.equal(hijosConversacion.length, 1, "Solo debe existir un indicador en el DOM");
});

test("ocultarIndicadorEscribiendoTuki tolera ser llamado sin indicador activo", () => {
    const { ctx, hijosConversacion } = crearHarnessUI();

    assert.doesNotThrow(() => {
        ctx.window.TukiAsistente.ocultarIndicadorEscribiendo(true);
    });
    assert.equal(hijosConversacion.length, 0);
});

test("mostrarIndicadorEscribiendoTuki actualiza el scroll al fondo de la conversación", () => {
    const { ctx, conversacionMock } = crearHarnessUI();
    conversacionMock.scrollHeight = 1200;

    ctx.window.TukiAsistente.mostrarIndicadorEscribiendo();

    assert.equal(conversacionMock.scrollTop, 1200, "Debe auto-scrollear al final al mostrar indicador");
});

test("consultas concurrentes: una consulta finalizada no oculta prematuramente el indicador si otra sigue activa", async () => {
    let resolverConsulta1;
    let resolverConsulta2;

    const promesa1 = new Promise(resolve => { resolverConsulta1 = resolve; });
    const promesa2 = new Promise(resolve => { resolverConsulta2 = resolve; });

    let llamadas = 0;
    const { ctx, hijosConversacion, asistente } = crearHarnessUI({
        mockResolver: () => {
            llamadas++;
            return { texto: `Respuesta ${llamadas}`, lugares: [] };
        }
    });

    // Iniciar Consulta 1 (asíncrona demorada)
    ctx.window.cargarPlanificador = () => promesa1;
    const p1 = ctx.responderConsultaTuki("consulta uno");

    assert.equal(asistente.obtenerConsultasActivas(), 1);
    const indicador = hijosConversacion.find(el => el.id === "tuki-typing-indicator");
    assert.ok(indicador, "El indicador debe estar visible para Consulta 1");

    // Iniciar Consulta 2 (asíncrona demorada) mientras Consulta 1 sigue activa
    ctx.window.cargarPlanificador = () => promesa2;
    const p2 = ctx.responderConsultaTuki("consulta dos");

    assert.equal(asistente.obtenerConsultasActivas(), 2);
    assert.equal(hijosConversacion.filter(el => el.id === "tuki-typing-indicator").length, 1, "No debe duplicar indicador");

    // Resolver Consulta 1
    resolverConsulta1();
    await p1;

    // Verificar que al terminar Consulta 1, el indicador SIGUE VISIBLE porque Consulta 2 continúa activa
    assert.equal(asistente.obtenerConsultasActivas(), 1);
    const indicadorAunVisible = hijosConversacion.find(el => el.id === "tuki-typing-indicator");
    assert.ok(indicadorAunVisible, "El indicador NO debe desaparecer si Consulta 2 sigue activa");

    // Verificar que la respuesta de Consulta 1 se insertó antes del indicador
    const indiceRespuesta1 = hijosConversacion.findIndex(el => el.innerHTML && el.innerHTML.includes("Respuesta 1"));
    const indiceIndicador = hijosConversacion.findIndex(el => el.id === "tuki-typing-indicator");
    assert.ok(indiceRespuesta1 !== -1, "La respuesta 1 debe estar en la conversación");
    assert.ok(indiceRespuesta1 < indiceIndicador, "La respuesta 1 debe ubicarse antes del indicador activo");

    // Resolver Consulta 2
    resolverConsulta2();
    await p2;

    // Verificar que ahora que terminaron ambas consultas, el indicador se retiró definitivamente
    assert.equal(asistente.obtenerConsultasActivas(), 0);
    const indicadorFinal = hijosConversacion.find(el => el.id === "tuki-typing-indicator");
    assert.equal(indicadorFinal, undefined, "El indicador debe retirarse al finalizar todas las consultas");
});

test("consulta que falla al iniciar mientras otra está activa: el contador no se reinicia a 0 y el indicador permanece visible", async () => {
    let resolverConsulta1;
    const promesa1 = new Promise(resolve => { resolverConsulta1 = resolve; });

    const { ctx, hijosConversacion, asistente } = crearHarnessUI();

    // Iniciar Consulta 1 (en vuelo asíncrono)
    ctx.window.cargarPlanificador = () => promesa1;
    const p1 = ctx.responderConsultaTuki("consulta uno en curso");

    assert.equal(asistente.obtenerConsultasActivas(), 1);
    const indicador = hijosConversacion.find(el => el.id === "tuki-typing-indicator");
    assert.ok(indicador, "El indicador debe estar visible mientras la Consulta 1 está activa");

    // Provocar fallo síncrono durante la fase inicial de Consulta 2
    const interpretarOriginal = ctx.interpretarConsultaTuki;
    ctx.interpretarConsultaTuki = () => {
        throw new Error("Fallo forzado al interpretar consulta dos");
    };

    // Enviar consulta dos, capturando el error en el catch de enviarConsultaTuki
    ctx.enviarConsultaTuki("consulta dos con fallo");

    // Restaurar intérprete
    ctx.interpretarConsultaTuki = interpretarOriginal;

    // REQUISITO: El fallo de la consulta dos no reinicia el contador global a 0
    assert.equal(asistente.obtenerConsultasActivas(), 1, "El contador debe mantenerse en 1 para la consulta 1 aún activa");

    // El indicador debe seguir visible en el DOM para la consulta que continúa en curso
    const indicadorTrasFallo = hijosConversacion.find(el => el.id === "tuki-typing-indicator");
    assert.ok(indicadorTrasFallo, "El indicador debe seguir visible en el DOM para la consulta activa");

    // Se debe haber añadido el mensaje de contingencia para la consulta fallida
    const fallback = hijosConversacion.find(el => el.innerHTML && el.innerHTML.includes("Tuki sigue disponible, pero no pudo procesar esa consulta"));
    assert.ok(fallback, "Debe registrarse el mensaje de contingencia para la consulta fallida");

    // Resolver consulta 1
    resolverConsulta1();
    await p1;

    // Al finalizar todas las operaciones, el contador queda en 0 y el indicador desaparece
    assert.equal(asistente.obtenerConsultasActivas(), 0, "Al finalizar todas las operaciones, el contador queda en 0");
    const indicadorFinal = hijosConversacion.find(el => el.id === "tuki-typing-indicator");
    assert.equal(indicadorFinal, undefined, "El indicador debe retirarse al quedar 0 consultas activas");
});

test("consulta que espera GPS mientras otra finaliza: el indicador permanece visible durante toda la espera", async () => {
    let resolverConsulta1;
    const promesa1 = new Promise(resolve => { resolverConsulta1 = resolve; });

    let resolverGps;
    const promesaGps = new Promise(resolve => { resolverGps = resolve; });

    const { ctx, hijosConversacion, asistente } = crearHarnessUI({
        mockObtenerUbicacion: (onSuccess, onError) => {
            promesaGps.then(() => onSuccess());
        }
    });

    // Consulta 1 (sin GPS, en vuelo)
    ctx.window.cargarPlanificador = () => promesa1;
    const p1 = ctx.responderConsultaTuki("consulta general en curso");

    assert.equal(asistente.obtenerConsultasActivas(), 1);
    assert.ok(hijosConversacion.find(el => el.id === "tuki-typing-indicator"));

    // Consulta 2 (requiere GPS: 'cerca' sin userCoords)
    ctx.AppState.userCoords = null;
    ctx.enviarConsultaTuki("¿Qué hay cerca para almorzar?");

    // Durante la espera de GPS, ambas consultas están activas
    assert.equal(asistente.obtenerConsultasActivas(), 2, "La espera de GPS debe contabilizarse como consulta activa");
    assert.equal(asistente.estaEsperandoUbicacion(), true, "esperandoUbicacion debe estar activo durante la espera de GPS");

    // Finalizar Consulta 1 mientras Consulta 2 sigue esperando GPS
    resolverConsulta1();
    await p1;

    // Consulta 1 terminó, pero Consulta 2 SIGUE esperando GPS
    assert.equal(asistente.obtenerConsultasActivas(), 1, "Debe quedar 1 consulta activa (espera de GPS)");
    const indicadorDuranteGps = hijosConversacion.find(el => el.id === "tuki-typing-indicator");
    assert.ok(indicadorDuranteGps, "El indicador debe permanecer visible durante toda la espera de GPS");

    // Resolver el GPS
    ctx.window.cargarPlanificador = async () => {};
    resolverGps();
    await new Promise(r => setImmediate(r));
    await new Promise(r => setTimeout(r, 10));

    // Ambas consultas finalizaron
    assert.equal(asistente.obtenerConsultasActivas(), 0, "Al finalizar el procesamiento post-GPS, el contador queda en 0");
    assert.equal(asistente.estaEsperandoUbicacion(), false, "esperandoUbicacion debe liberarse");
    const indicadorFinal = hijosConversacion.find(el => el.id === "tuki-typing-indicator");
    assert.equal(indicadorFinal, undefined, "El indicador debe retirarse al finalizar todas las consultas");
});

test("flujo de error GPS: callback de error libera esperandoUbicacion y permite procesar la consulta", async () => {
    let resolverErrorGps;
    const promesaGps = new Promise(resolve => { resolverErrorGps = resolve; });

    let llamadaErrorEjecutada = false;
    const { ctx, hijosConversacion, asistente } = crearHarnessUI({
        mockObtenerUbicacion: (onSuccess, onError) => {
            promesaGps.then(() => {
                llamadaErrorEjecutada = true;
                if (typeof onError === "function") onError(new Error("Permiso de GPS denegado"));
            });
        }
    });

    // Enviar consulta de cercanía sin coordenadas GPS
    ctx.AppState.userCoords = null;
    ctx.enviarConsultaTuki("¿Qué puedo hacer cerca?");

    assert.equal(asistente.obtenerConsultasActivas(), 1, "Debe contabilizar la operación durante la espera GPS");
    assert.equal(asistente.estaEsperandoUbicacion(), true, "esperandoUbicacion debe ser true durante la búsqueda");
    assert.ok(hijosConversacion.find(el => el.id === "tuki-typing-indicator"), "El indicador debe mostrarse");

    // Despachar el callback de error de GPS
    resolverErrorGps();
    await new Promise(r => setImmediate(r));
    await new Promise(r => setTimeout(r, 10));

    assert.ok(llamadaErrorEjecutada, "Debe haberse ejecutado el callback de error de GPS");
    assert.equal(asistente.estaEsperandoUbicacion(), false, "El estado esperandoUbicacion debe liberarse ante error");
    assert.equal(asistente.obtenerConsultasActivas(), 0, "El contador de consultas debe quedar en 0");

    // El indicador debe haberse retirado
    const indicador = hijosConversacion.find(el => el.id === "tuki-typing-indicator");
    assert.equal(indicador, undefined, "El indicador debe retirarse tras la resolución con fallback");

    // El chat debe seguir aceptando nuevas consultas (no quedar bloqueado)
    const resultadoSiguiente = ctx.enviarConsultaTuki("¿Y qué más hay?");
    assert.doesNotThrow(() => resultadoSiguiente, "El chat debe poder procesar nuevas consultas normalmente");
});

test("al finalizar todas las operaciones concurrentes, el contador queda en 0 y el indicador desaparece", async () => {
    let resolver1, resolver2, resolver3;
    const p1 = new Promise(r => { resolver1 = r; });
    const p2 = new Promise(r => { resolver2 = r; });
    const p3 = new Promise(r => { resolver3 = r; });

    const { ctx, hijosConversacion, asistente } = crearHarnessUI();

    ctx.window.cargarPlanificador = () => p1;
    const op1 = ctx.responderConsultaTuki("consulta 1");

    ctx.window.cargarPlanificador = () => p2;
    const op2 = ctx.responderConsultaTuki("consulta 2");

    ctx.window.cargarPlanificador = () => p3;
    const op3 = ctx.responderConsultaTuki("consulta 3");

    assert.equal(asistente.obtenerConsultasActivas(), 3, "Debe registrar 3 consultas activas");
    assert.ok(hijosConversacion.find(el => el.id === "tuki-typing-indicator"), "Indicador debe estar visible");

    // Finalizar op1
    resolver1();
    await op1;
    assert.equal(asistente.obtenerConsultasActivas(), 2, "Debe decrementar a 2");
    assert.ok(hijosConversacion.find(el => el.id === "tuki-typing-indicator"), "Indicador debe seguir visible");

    // Finalizar op2
    resolver2();
    await op2;
    assert.equal(asistente.obtenerConsultasActivas(), 1, "Debe decrementar a 1");
    assert.ok(hijosConversacion.find(el => el.id === "tuki-typing-indicator"), "Indicador debe seguir visible");

    // Finalizar op3
    resolver3();
    await op3;
    assert.equal(asistente.obtenerConsultasActivas(), 0, "Al finalizar todas las operaciones, el contador queda en 0");
    assert.equal(hijosConversacion.find(el => el.id === "tuki-typing-indicator"), undefined, "El indicador desaparece");
});

test("excepción inesperada en resolver: bloque finally decrementa consultas y retira indicador", async () => {
    const { ctx, hijosConversacion, asistente } = crearHarnessUI({
        mockPlanificador: async () => {
            throw new Error("Fallo forzado inesperado");
        }
    });

    // Iniciar consulta que arrojará error en la promesa
    await ctx.responderConsultaTuki("consulta con fallo");

    // Verificar que el contador volvió a 0
    assert.equal(asistente.obtenerConsultasActivas(), 0, "El contador de consultas activas debe quedar en 0");

    // Verificar que el indicador fue retirado del DOM por el bloque finally
    const indicador = hijosConversacion.find(el => el.id === "tuki-typing-indicator");
    assert.equal(indicador, undefined, "El indicador debe ser retirado en el bloque finally");

    // Verificar que se agregó el mensaje de error de respaldo
    assert.ok(hijosConversacion.some(el => el.className && el.className.includes("tuki-message-assistant")));
});

test("integridad accesible: role=status y único texto sr-only sin atributos duplicados", () => {
    const { ctx, hijosConversacion } = crearHarnessUI();

    const indicador = ctx.window.TukiAsistente.mostrarIndicadorEscribiendo();

    assert.equal(indicador.getAttribute("role"), "status", "Debe tener role=status");
    assert.equal(indicador.hasAttribute("aria-label"), false, "No debe tener aria-label duplicando el texto accesible");

    // Debe contener el span accesible para lectores de pantalla
    assert.ok(indicador.innerHTML.includes('class="sr-only"'));
    assert.ok(indicador.innerHTML.includes("Tuki está escribiendo"));
});
