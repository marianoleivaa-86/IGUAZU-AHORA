const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const APP_SOURCE = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");

function crearEntornoDOM(storageInicial = {}) {
    const storage = new Map(Object.entries(storageInicial));
    const listeners = new Map();
    const docListeners = new Map();

    const localStorage = {
        getItem(clave) { return storage.has(clave) ? storage.get(clave) : null; },
        setItem(clave, valor) { storage.set(clave, String(valor)); },
        removeItem(clave) { storage.delete(clave); },
        clear() { storage.clear(); },
        get length() { return storage.size; }
    };

    function crearElemento(tag, id = "", className = "") {
        const hijos = [];
        const attrs = new Map();
        const elementListeners = new Map();
        const el = {
            tagName: tag.toUpperCase(),
            id,
            className,
            textContent: "",
            value: "",
            innerHTML: "",
            tabIndex: 0,
            classList: {
                _classes: new Set(className ? className.split(" ") : []),
                add(c) { this._classes.add(c); },
                remove(c) { this._classes.delete(c); },
                toggle(c, force) {
                    if (force !== undefined) {
                        if (force) this._classes.add(c);
                        else this._classes.delete(c);
                        return force;
                    }
                    if (this._classes.has(c)) { this._classes.delete(c); return false; }
                    this._classes.add(c); return true;
                },
                contains(c) { return this._classes.has(c); }
            },
            setAttribute(k, v) { attrs.set(k, String(v)); },
            getAttribute(k) { return attrs.get(k) || null; },
            removeAttribute(k) { attrs.delete(k); },
            hasAttribute(k) { return attrs.has(k); },
            replaceChildren(...children) { hijos.length = 0; hijos.push(...children); },
            appendChild(child) { hijos.push(child); return child; },
            append(...items) { items.forEach(i => hijos.push(i)); },
            querySelector(sel) { return crearElemento("span"); },
            querySelectorAll(sel) { return []; },
            addEventListener(ev, fn) {
                if (!elementListeners.has(ev)) elementListeners.set(ev, []);
                elementListeners.get(ev).push(fn);
            },
            click() {
                const fns = elementListeners.get("click") || [];
                fns.forEach(fn => fn({ target: this, preventDefault() {} }));
            },
            dataset: {}
        };
        return el;
    }

    const elementos = new Map([
        ["#profile-title", crearElemento("h2", "profile-title")],
        ["#profile-subtitle", crearElemento("p", "profile-subtitle")],
        ["#profile-user-name-input", crearElemento("input", "profile-user-name-input")],
        ["#profile-save-name-btn", crearElemento("button", "profile-save-name-btn")],
        ["#profile-planner-summary", crearElemento("p", "profile-planner-summary")],
        ["#profile-location-text", crearElemento("p", "profile-location-text")],
        ["#profile-gps-btn", crearElemento("button", "profile-gps-btn")],
        ["#profile-audio-toggle", crearElemento("button", "profile-audio-toggle")],
        ["#audio-toggle", crearElemento("button", "audio-toggle")],
        ["#profile-language-select", crearElemento("select", "profile-language-select")],
        ["#profile-language-text", crearElemento("p", "profile-language-text")],
        ["#profile-favorite-count", crearElemento("p", "profile-favorite-count")],
        ["#profile-storage-summary", crearElemento("p", "profile-storage-summary")],
        ["#profile-refresh-storage-btn", crearElemento("button", "profile-refresh-storage-btn")],
        ["#profile-clear-cache-btn", crearElemento("button", "profile-clear-cache-btn")],
        ["#profile-clear-favorites-btn", crearElemento("button", "profile-clear-favorites-btn")],
        ["#profile-clear-plans-btn", crearElemento("button", "profile-clear-plans-btn")],
        ["#nearby-gps-status", crearElemento("div", "nearby-gps-status")],
        ["#nearby-count", crearElemento("span", "nearby-count")],
        ["#nearby-list", crearElemento("div", "nearby-list")],
        ["#btn-refresh-gps", crearElemento("button", "btn-refresh-gps")],
        ["#gps-fallback-help", crearElemento("div", "gps-fallback-help")],
        ["#saved-plans-list", crearElemento("div", "saved-plans-list")],
        ["#saved-plans-count", crearElemento("span", "saved-plans-count")]
    ]);

    const document = {
        readyState: "loading",
        querySelector(sel) { return elementos.get(sel) || crearElemento("div"); },
        querySelectorAll(sel) { return []; },
        getElementById(id) { return elementos.get(`#${id}`) || null; },
        createElement(tag) { return crearElemento(tag); },
        createDocumentFragment() { return crearElemento("fragment"); },
        addEventListener(ev, fn) {
            if (!docListeners.has(ev)) docListeners.set(ev, []);
            docListeners.get(ev).push(fn);
        },
        removeEventListener(ev, fn) {
            if (docListeners.has(ev)) {
                docListeners.set(ev, docListeners.get(ev).filter(f => f !== fn));
            }
        }
    };

    class MockAudio {
        constructor() { this.paused = false; this.volume = 1; }
        play() { return Promise.resolve(); }
        pause() { this.paused = true; }
        setAttribute() {}
    }

    const window = {
        localStorage,
        document,
        location: { hash: "", href: "http://localhost/" },
        navigator: { geolocation: null, onLine: true },
        confirm(msg) { return true; },
        Audio: MockAudio,
        cargarPlanificador() { return Promise.resolve({}); },
        AudioContext: class {
            constructor() { this.state = "running"; this.currentTime = 0; }
            resume() { return Promise.resolve(); }
        },
        addEventListener(ev, fn) {
            if (!listeners.has(ev)) listeners.set(ev, []);
            listeners.get(ev).push(fn);
        },
        dispatchEvent(evt) {
            const fns = listeners.get(evt.type) || [];
            fns.forEach(fn => fn(evt));
        },
        I18n: {
            language: "es",
            setLanguage(l) {
                this.language = l;
                window.dispatchEvent({ type: "iguazu-language-changed", detail: { language: l } });
            },
            t(k, fb) { return fb || k; }
        }
    };

    const ctx = {
        console: { log() {}, info() {}, warn() {}, error() {} },
        window,
        document,
        localStorage,
        Audio: MockAudio,
        navigator: window.navigator,
        Date,
        Math,
        Number,
        String,
        Boolean,
        Array,
        Object,
        Set,
        Map,
        JSON,
        Intl,
        setTimeout(fn) { return 1; },
        clearTimeout() {}
    };

    vm.runInNewContext(APP_SOURCE, ctx, { filename: "app.js" });
    return { ctx, storage, elementos, window, document };
}

test("RF08.1 - Guarda y recupera nombre de usuario en perfil y actualiza bienvenida", () => {
    const { ctx, storage, elementos } = crearEntornoDOM();

    // Guardar nombre
    const guardado = ctx.window.guardarNombreUsuario("Lucía Iguazú");
    assert.equal(guardado, "Lucía Iguazú");
    assert.equal(storage.get("iguazu-assist-user-name"), "Lucía Iguazú");

    const input = elementos.get("#profile-user-name-input");
    assert.equal(input.value, "Lucía Iguazú");

    const subtitle = elementos.get("#profile-subtitle");
    assert.match(subtitle.textContent, /¡Hola, Lucía Iguazú!/);

    // Restablecer / limpiar nombre
    ctx.window.guardarNombreUsuario("");
    assert.equal(storage.has("iguazu-assist-user-name"), false);
    assert.equal(ctx.window.AppState.userName, "");
    assert.equal(subtitle.textContent, "Personalizá tu asistente y disfrutá de Puerto Iguazú al máximo.");
});

test("RF08.2 - Persiste preferencias del planificador al seleccionar y las restaura tras recarga", () => {
    // 1. Sesión inicial donde el usuario cambia opciones
    const env1 = crearEntornoDOM();
    env1.ctx.window.AppState.interes = "comida";
    env1.ctx.window.AppState.compania = "pareja";
    env1.ctx.window.AppState.tiempo = "todo el día";
    env1.ctx.window.AppState.presupuesto = "alto";

    env1.ctx.window.guardarPreferenciasPlanificador();

    const storedRaw = env1.storage.get("iguazu-assist-planner-prefs");
    assert.ok(storedRaw, "debe guardarse la clave iguazu-assist-planner-prefs");
    const stored = JSON.parse(storedRaw);
    assert.equal(stored.interes, "comida");
    assert.equal(stored.compania, "pareja");
    assert.equal(stored.tiempo, "todo el día");
    assert.equal(stored.presupuesto, "alto");

    // 2. Nueva sesión simulando recarga del navegador con localStorage previo
    const env2 = crearEntornoDOM({
        "iguazu-assist-planner-prefs": storedRaw
    });

    const cargado = env2.ctx.window.cargarPreferenciasPlanificador();
    assert.equal(cargado, true);
    assert.equal(env2.ctx.window.AppState.interes, "comida");
    assert.equal(env2.ctx.window.AppState.compania, "pareja");
    assert.equal(env2.ctx.window.AppState.tiempo, "todo el día");
    assert.equal(env2.ctx.window.AppState.presupuesto, "alto");

    // Resumen visual en el perfil
    const summary = env2.elementos.get("#profile-planner-summary");
    assert.match(summary.textContent, /Comida/);
    assert.match(summary.textContent, /Pareja/);
    assert.match(summary.textContent, /Alto/);
});

test("RF08.3 - Sincroniza ubicación de referencia visual en perfil según GPS o fallback", () => {
    const { ctx, elementos } = crearEntornoDOM();
    const locText = elementos.get("#profile-location-text");

    // Fallback por defecto
    ctx.window.AppState.gpsActive = false;
    ctx.window.actualizarPerfilUbicacion();
    assert.equal(locText.textContent, "Plaza San Martín (Centro de Puerto Iguazú)");

    // GPS activado
    ctx.window.AppState.gpsActive = true;
    ctx.window.actualizarPerfilUbicacion();
    assert.match(locText.textContent, /GPS en tiempo real activo/);

    // Coordenadas guardadas offline sin GPS activo
    ctx.window.AppState.gpsActive = false;
    ctx.window.localStorage.setItem("iguazu-assist-last-coords", JSON.stringify({
        lat: -25.6, lng: -54.5, savedAt: Date.now()
    }));
    ctx.window.actualizarPerfilUbicacion();
    assert.equal(locText.textContent, "Última ubicación guardada (offline)");
});

test("RF08.4 - Sincroniza estado de sonido entre header y perfil inmediatamente", () => {
    const { ctx, elementos, storage } = crearEntornoDOM();
    const audioHeader = elementos.get("#audio-toggle");
    const audioProfile = elementos.get("#profile-audio-toggle");

    // Inicializar controles de sonido
    ctx.initControlSonido();

    // Estado inicial
    assert.equal(audioHeader.getAttribute("aria-pressed"), "true");
    assert.equal(audioProfile.getAttribute("aria-pressed"), "true");
    assert.match(audioProfile.textContent, /Activado/);

    // Click en botón del perfil silencia ambos controles
    audioProfile.click();
    assert.equal(ctx.window.AppState.audioActivo, false);
    assert.equal(storage.get("iguazu-assist-audio-enabled"), "false");
    assert.equal(audioHeader.getAttribute("aria-pressed"), "false");
    assert.equal(audioProfile.getAttribute("aria-pressed"), "false");
    assert.match(audioProfile.textContent, /Silenciado/);

    // Click en botón del header reactiva ambos controles
    audioHeader.click();
    assert.equal(ctx.window.AppState.audioActivo, true);
    assert.equal(storage.get("iguazu-assist-audio-enabled"), "true");
    assert.equal(audioHeader.getAttribute("aria-pressed"), "true");
    assert.equal(audioProfile.getAttribute("aria-pressed"), "true");
    assert.match(audioProfile.textContent, /Activado/);
});

test("RF08.5 - Gestión de almacenamiento local: limpieza controlada sin eliminar datos no seleccionados", () => {
    const { ctx, storage, elementos } = crearEntornoDOM({
        "iguazu-assist-weather": JSON.stringify({ clima: "nublado" }),
        "iguazu-assist-last-coords": JSON.stringify({ lat: -25.6, lng: -54.5, savedAt: Date.now() }),
        "iguazu-assist-user-name": "Marcos",
        "iguazu-assist-language": "es"
    });

    ctx.window.AppState.favoriteIds = new Set(["1", "2", "3"]);
    ctx.window.AppState.savedPlans = [{ id: "plan-1", titulo: "Mi plan" }];

    // Consultar resumen de almacenamiento
    ctx.window.actualizarResumenAlmacenamiento();
    const summary = elementos.get("#profile-storage-summary");
    assert.match(summary.textContent, /3 favoritos/);
    assert.match(summary.textContent, /1 plan/);
    assert.match(summary.textContent, /caché clima activa/);

    // 1. Limpiar caché temporal: NO debe tocar favoritos, planes, nombre ni idioma
    ctx.window.limpiarCacheTemporal();
    assert.equal(storage.has("iguazu-assist-weather"), false, "clima eliminado");
    assert.equal(storage.has("iguazu-assist-last-coords"), false, "coords eliminadas");
    assert.equal(ctx.window.AppState.favoriteIds.size, 3, "favoritos intactos");
    assert.equal(ctx.window.AppState.savedPlans.length, 1, "planes intactos");
    assert.equal(storage.get("iguazu-assist-user-name"), "Marcos", "nombre usuario intacto");
    assert.equal(storage.get("iguazu-assist-language"), "es", "idioma intacto");

    // 2. Limpiar favoritos: NO debe tocar planes ni usuario
    ctx.window.limpiarFavoritosGuardados();
    assert.equal(ctx.window.AppState.favoriteIds.size, 0, "favoritos eliminados");
    assert.equal(ctx.window.AppState.savedPlans.length, 1, "planes intactos");
    assert.equal(storage.get("iguazu-assist-user-name"), "Marcos", "nombre usuario intacto");

    // 3. Limpiar planes: NO debe tocar usuario ni idioma
    ctx.window.limpiarPlanesGuardados();
    assert.equal(ctx.window.AppState.savedPlans.length, 0, "planes eliminados");
    assert.equal(storage.get("iguazu-assist-user-name"), "Marcos", "nombre usuario intacto");
});

test("RF08.6 - Sincroniza selector de idioma del perfil con la infraestructura i18n", () => {
    const { ctx, elementos } = crearEntornoDOM();
    ctx.initPerfil();

    const profSelect = elementos.get("#profile-language-select");
    const langText = elementos.get("#profile-language-text");

    // Idioma inicial en español
    assert.equal(profSelect.value, "es");
    assert.equal(langText.textContent, "Español (ES)");

    // Cambiar idioma a inglés vía I18n
    ctx.window.I18n.setLanguage("en");
    assert.equal(profSelect.value, "en");
    assert.equal(langText.textContent, "English (EN)");

    // Cambiar idioma a portugués vía I18n
    ctx.window.I18n.setLanguage("pt");
    assert.equal(profSelect.value, "pt");
    assert.equal(langText.textContent, "Português (PT)");
});
