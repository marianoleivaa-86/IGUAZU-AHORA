const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const APP_SOURCE = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");

function crearHarness({ onLine = true, avisoVisto = false } = {}) {
    const listeners = { window: {}, document: {} };
    const toasts = [];

    const crearElemento = (id = "", className = "") => {
        let clases = new Set(className.split(" ").filter(Boolean));
        let texto = "";
        return {
            id,
            get className() {
                return Array.from(clases).join(" ");
            },
            set className(val) {
                clases = new Set(String(val || "").split(" ").filter(Boolean));
            },
            classList: {
                add: (cls) => clases.add(cls),
                remove: (cls) => clases.delete(cls),
                contains: (cls) => clases.has(cls),
                toggle: (cls, force) => {
                    if (force === undefined) {
                        if (clases.has(cls)) clases.delete(cls);
                        else clases.add(cls);
                    } else if (force) {
                        clases.add(cls);
                    } else {
                        clases.delete(cls);
                    }
                }
            },
            setAttribute: () => {},
            get textContent() {
                return texto;
            },
            set textContent(val) {
                texto = String(val ?? "");
                if (id === "app-toast" && texto) {
                    toasts.push(texto);
                }
            },
            dataset: {},
            addEventListener: () => {}
        };
    };

    const installBtn = crearElemento("install-app-btn", "install-app-btn hidden");
    const offlineBanner = crearElemento("offline-readiness-banner", "hidden");
    const dismissOffline = crearElemento("offline-readiness-dismiss");
    let toastElement = null;

    const windowMock = {
        addEventListener: (evt, cb) => {
            listeners.window[evt] = listeners.window[evt] || [];
            listeners.window[evt].push(cb);
        },
        dispatchEvent: (evt) => {
            const handlers = listeners.window[evt.type] || [];
            handlers.forEach(cb => cb(evt));
        }
    };

    const documentMock = {
        readyState: "loading",
        querySelector: (sel) => {
            if (sel === "#install-app-btn") return installBtn;
            if (sel === "#offline-readiness-banner") return offlineBanner;
            if (sel === "#offline-readiness-dismiss") return dismissOffline;
            if (sel === "#app-toast") return toastElement;
            return null;
        },
        querySelectorAll: () => [],
        getElementById: (id) => {
            if (id === "install-app-btn") return installBtn;
            if (id === "app-toast") return toastElement;
            return null;
        },
        createElement: (tag) => {
            if (tag === "div") {
                const el = crearElemento("app-toast", "app-toast");
                toastElement = el;
                return el;
            }
            return crearElemento(tag);
        },
        addEventListener: (evt, cb) => {
            listeners.document[evt] = listeners.document[evt] || [];
            listeners.document[evt].push(cb);
        },
        body: {
            appendChild: () => {}
        }
    };

    const storage = {
        "iguazu-assist-offline-ready-notice": avisoVisto ? "1" : null
    };

    const ctx = {
        window: windowMock,
        document: documentMock,
        navigator: { onLine },
        localStorage: {
            getItem: (key) => storage[key] ?? null,
            setItem: (key, val) => { storage[key] = String(val); }
        },
        setTimeout: (fn) => fn(),
        clearTimeout: () => {},
        console: { info: () => {}, warn: () => {}, error: () => {}, log: () => {} },
        Set,
        Object,
        Array,
        String,
        Boolean,
        Number,
        Math,
        Date,
        Event: class Event {
            constructor(type) {
                this.type = type;
            }
        }
    };

    vm.runInNewContext(APP_SOURCE, ctx);

    return {
        ctx,
        listeners,
        toasts,
        installBtn,
        offlineBanner,
        dismissOffline,
        getToastElement: () => toastElement
    };
}

test("inicialización no genera avisos falsos de conectividad cuando el navegador inicia online", () => {
    const { ctx, toasts } = crearHarness({ onLine: true });

    ctx.window.inicializarExperienciaPwa();

    assert.equal(toasts.length, 0, "No debe mostrar toast durante la inicialización online");

    // Pulso espurio de evento online al arrancar (comportamiento de ciertos navegadores)
    ctx.window.dispatchEvent(new ctx.Event("online"));
    assert.equal(toasts.length, 0, "No debe mostrar aviso de conexión restablecida si nunca estuvo offline");
});

test("inicialización no genera avisos falsos de conectividad cuando el navegador inicia offline", () => {
    const { ctx, toasts } = crearHarness({ onLine: false });

    ctx.window.inicializarExperienciaPwa();

    assert.equal(toasts.length, 0, "No debe mostrar toast emergente al iniciar directamente sin conexión");
});

test("evento offline muestra aviso discreto de conectividad limitada", () => {
    const { ctx, toasts } = crearHarness({ onLine: true });

    ctx.window.inicializarExperienciaPwa();
    ctx.window.dispatchEvent(new ctx.Event("offline"));

    assert.equal(toasts.length, 1);
    assert.match(toasts[0], /sin conexi[oó]n/i);
    assert.match(toasts[0], /limitadas/i);

    // Múltiples eventos offline consecutivos no deben saturar de avisos
    ctx.window.dispatchEvent(new ctx.Event("offline"));
    assert.equal(toasts.length, 1, "No debe duplicar el aviso si ya estaba en estado offline");
});

test("evento online sin desconexión previa no muestra aviso falso", () => {
    const { ctx, toasts } = crearHarness({ onLine: true });

    ctx.window.inicializarExperienciaPwa();
    ctx.window.dispatchEvent(new ctx.Event("online"));

    assert.equal(toasts.length, 0, "No debe mostrar 'Conexión restablecida' si no hubo caída previa");
});

test("transición completa offline -> online muestra aviso de conexión restablecida", () => {
    const { ctx, toasts } = crearHarness({ onLine: true });

    ctx.window.inicializarExperienciaPwa();

    // 1. Cae la conexión
    ctx.window.dispatchEvent(new ctx.Event("offline"));
    assert.equal(toasts.length, 1);
    assert.match(toasts[0], /sin conexi[oó]n/i);

    // 2. Vuelve la conexión
    ctx.window.dispatchEvent(new ctx.Event("online"));
    assert.equal(toasts.length, 2);
    assert.match(toasts[1], /conexi[oó]n restablecida/i);

    // 3. Evento online redundante posterior no repite aviso
    ctx.window.dispatchEvent(new ctx.Event("online"));
    assert.equal(toasts.length, 2, "No debe repetir aviso si ya se encuentra online");
});

test("transición inicial offline -> online al recuperar señal muestra aviso de conexión restablecida", () => {
    const { ctx, toasts } = crearHarness({ onLine: false });

    ctx.window.inicializarExperienciaPwa();
    assert.equal(toasts.length, 0, "Arranque offline sin aviso espurio");

    // Conecta a Internet tras haber iniciado offline
    ctx.window.dispatchEvent(new ctx.Event("online"));
    assert.equal(toasts.length, 1);
    assert.match(toasts[0], /conexi[oó]n restablecida/i);
});

test("prevención de listeners duplicados ante múltiples llamadas a inicializarExperienciaPwa", () => {
    const { ctx, listeners, toasts } = crearHarness({ onLine: true });

    // Ejecutar inicialización múltiples veces
    ctx.window.inicializarExperienciaPwa();
    ctx.window.inicializarExperienciaPwa();
    ctx.window.inicializarExperienciaPwa();

    assert.equal(listeners.window.offline?.length, 1, "Debe registrar exactamente un listener offline");
    assert.equal(listeners.window.online?.length, 1, "Debe registrar exactamente un listener online");

    // Disparar evento y verificar que no se invoca 3 veces
    ctx.window.dispatchEvent(new ctx.Event("offline"));
    assert.equal(toasts.length, 1, "El toast se debe emitir solo una vez");
});

test("compatibilidad con lógica PWA preexistente de instalación y banner offline", () => {
    const { ctx, installBtn, toasts } = crearHarness({ onLine: true, avisoVisto: false });

    ctx.window.inicializarExperienciaPwa();

    // Comprobar beforeinstallprompt
    let preventDefaultCalled = false;
    const promptEvent = new ctx.Event("beforeinstallprompt");
    promptEvent.preventDefault = () => { preventDefaultCalled = true; };

    ctx.window.dispatchEvent(promptEvent);
    assert.ok(preventDefaultCalled, "beforeinstallprompt debe llamar preventDefault()");
    assert.equal(installBtn.classList.contains("hidden"), false, "Botón debe quedar visible al emitir beforeinstallprompt");

    // Comprobar appinstalled
    ctx.window.dispatchEvent(new ctx.Event("appinstalled"));
    assert.equal(installBtn.classList.contains("hidden"), true, "Botón debe ocultarse tras la instalación");
    assert.ok(toasts.some(t => t.includes("instalada")), "Debe notificar la instalación exitosa");
});
