# Etapa 3.44 — Detección Reactiva de Conectividad Online/Offline en Iguazú Assist

**Fecha:** 13 de noviembre de 2026  
**Proyecto:** `C:\Iguazú-Ahora`  
**Rama:** `main`  
**Commit base:** `fc6c438786d70a8a4482bd9cc792a3a916cca99f`  
**Estado:** Implementación y validación completadas. Detenido sin staging, commit ni push.

---

## 1. Resumen ejecutivo

En esta etapa se implementó la detección reactiva del estado de conexión de red para la PWA de Iguazú Assist, resolviendo una de las principales observaciones de la experiencia de usuario en campo: la falta de señalización inmediata al turista cuando pierde o recupera conectividad móvil (4G/Wi-Fi) mientras recorre el Parque Nacional o la ciudad de Puerto Iguazú.

La solución se integró en `app.js` de forma ligera y no intrusiva mediante los eventos nativos `window.addEventListener("offline")` y `window.addEventListener("online")`, coordinados con el sistema de notificaciones toast existente (`mostrarToast`). Se incorporó protección para evitar falsos avisos durante el arranque y prevención estricta de listeners duplicados. La batería de pruebas se expandió a **102 pruebas unitarias totales** con 100% de aprobación.

---

## 2. Archivos modificados y creados

| Archivo | Tipo de cambio | Propósito |
|---|---|---|
| `app.js` | Modificado | Incorporación de escuchadores reactivos `offline`/`online`, variable de guardia contra listeners duplicados y estado de transición en `inicializarExperienciaPwa()`. Exportación de `mostrarToast` e `inicializarExperienciaPwa` a `window`. |
| `tests/pwa-conectividad.test.js` | Creado | Suite unitaria (8 pruebas) que valida la reactividad de red, prevención de falsas alarmas en el arranque, transiciones y compatibilidad con el ciclo de vida PWA. |
| `outputs/etapa_3_44/informe-deteccion-conectividad-pwa.md` | Creado | Este informe de documentación y auditoría técnica. |

---

## 3. Detalle de cambios en `app.js`

### 3.1 Guardia de registro y estado de conexión previa
Se definió a nivel de módulo la bandera `listenersConectividadPwaRegistrados = false` para garantizar que sucesivas invocaciones a `inicializarExperienciaPwa()` no registren eventos redundantes.

### 3.2 Escuchadores de eventos de conectividad
Dentro de `inicializarExperienciaPwa()`:
- Al detectar `offline`:
  - Si no estaba marcado como offline, actualiza `estabaOffline = true`.
  - Emite el toast discreto:
    ```javascript
    mostrarToast("📵 Sin conexión · Algunas funciones pueden quedar limitadas");
    ```
  - Eventos `offline` sucesivos no repiten el toast ni saturan la interfaz.
- Al detectar `online`:
  - Solo si previamente había transitado a offline (`if (estabaOffline)`), actualiza `estabaOffline = false` y emite:
    ```javascript
    mostrarToast("✅ Conexión restablecida");
    ```
  - Evita falsos avisos de conexión restablecida si el navegador emite un pulso `online` durante el inicio en condiciones normales.
- Arranque sin conexión (`navigator.onLine === false` inicial):
  - Inicializa `estabaOffline = true` de forma silenciosa (sin toast emergente molesto al abrir la app).
  - Al recuperar señal por primera vez, notifica correctamente con `"✅ Conexión restablecida"`.

### 3.3 Exportación segura a `window`
Se expusieron `window.mostrarToast` y `window.inicializarExperienciaPwa` para permitir inspección y testing directo sin romper encapsulamiento.

---

## 4. Pruebas ejecutadas y resultados

### 4.1 Nueva suite `tests/pwa-conectividad.test.js`
Se ejecutó con `node --test tests/pwa-conectividad.test.js`:

| # | Caso de prueba | Resultado |
|---|---|:---:|
| 1 | Inicialización no genera avisos falsos de conectividad cuando el navegador inicia online | ✅ Pass |
| 2 | Inicialización no genera avisos falsos de conectividad cuando el navegador inicia offline | ✅ Pass |
| 3 | Evento offline muestra aviso discreto de conectividad limitada | ✅ Pass |
| 4 | Evento online sin desconexión previa no muestra aviso falso | ✅ Pass |
| 5 | Transición completa offline → online muestra aviso de conexión restablecida | ✅ Pass |
| 6 | Transición inicial offline → online al recuperar señal muestra aviso de conexión restablecida | ✅ Pass |
| 7 | Prevención de listeners duplicados ante múltiples llamadas a `inicializarExperienciaPwa` | ✅ Pass |
| 8 | Compatibilidad con lógica PWA preexistente de instalación y banner offline | ✅ Pass |

**Resultado sub-suite:** 8 pruebas aprobadas, 0 fallidas (duración: 265 ms).

### 4.2 Suite unitaria completa del proyecto
Se ejecutaron los 7 archivos de pruebas unitarias existentes:
1. `tests/agenda-eventos.test.js`
2. `tests/agenda-persistencia.test.js`
3. `tests/catalogo-lugares.test.js`
4. `tests/pwa-conectividad.test.js` *(nuevo)*
5. `tests/tuki-agenda.test.js`
6. `tests/tuki-recomendaciones.test.js`
7. `tests/validate-eventos.test.js`

**Resultado suite completa:** **102 pruebas aprobadas, 0 fallidas, 0 omitidas** (100% éxito).

### 4.3 Comprobaciones de sintaxis y calidad
- `node --check app.js tests/pwa-conectividad.test.js`: Código 0 (sin errores sintácticos).
- `git diff --check`: Código 0 (sin conflictos ni espacios en blanco indeseados).
- `git diff --stat`:
  ```text
  app.js | 27 +++++++++++++++++++++++++++
  1 file changed, 27 insertions(+)
  ```

---

## 5. Evaluación del Service Worker y Requerimiento de Publicación

### 5.1 ¿Requiere incrementar el Service Worker ahora?
- **En entorno local de desarrollo / testing:** No. Las pruebas se ejecutan directamente sobre el archivo fuente de Node VM y los desarrolladores consumen `app.js` local. No se modificó `service-worker.js` en esta etapa para cumplir con la restricción de cambios mínimos e indispensables.
- **Para publicación en GitHub Pages (Producción):** **Sí requerirá actualización de caché.**
  - `service-worker.js` gestiona `./app.js` bajo la política `cacheFirst` en la caché `iguazu-assist-v50`.
  - Como `./app.js` en `APP_SHELL` no incluye parámetro de versión `?v=...`, las instancias de la PWA ya instaladas en teléfonos y navegadores de los turistas continuarán sirviendo el `app.js` preexistente desde la caché `v50` a menos que el Service Worker detecte un cambio byte-a-byte en su propio archivo.
  - **Recomendación para el despliegue:** Al momento de commitear y publicar esta etapa, se deberá incrementar `CACHE_NAME` a `"iguazu-assist-v51"` en `service-worker.js` (y actualizar `HISTORICAL_CACHES` agregando `"iguazu-assist-v50"`). De esta forma, el mecanismo de aviso flotante `#pwa-update-banner` detectará la nueva versión y permitirá al turista actualizar la aplicación con un solo toque.

---

## 6. Riesgos conocidos y consideraciones de red

1. **Fiabilidad de `navigator.onLine`:** Los eventos `online` y `offline` reflejan la conexión a la interfaz de red local (Wi-Fi / antena celular), no necesariamente la existencia de salida a Internet abierta (ej. portales cautivos o cortes de enlace del ISP). La redacción *"Algunas funciones pueden quedar limitadas"* es deliberadamente prudente para no prometer conectividad total.
2. **Preservación del árbol de trabajo:** Se mantuvieron intactos todos los archivos no rastreados existentes en el workspace. No se ejecutaron operaciones destructivas.

