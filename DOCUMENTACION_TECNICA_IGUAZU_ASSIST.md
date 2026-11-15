# DOCUMENTACIÓN TÉCNICA Y ACADÉMICA — IGUAZÚ ASSIST
**Institución:** Instituto Agrotécnico San José / Nivel Superior (IAES)
**Proyecto:** Iguazú Assist — Asistente Turístico Progresivo y Guía Inteligente
**Entorno de Ejecución:** `C:\Iguazú-Ahora`
**Versión de Referencia:** Cierre Etapas 3.46, 3.48C, 3.49, 3.50B, 3.50C y 3.55 (Cierre RFN04)
**Fecha:** Noviembre de 2026
**Carácter del Documento:** Memoria Técnica y Académica Integral de Proyecto de Cátedra

---

## 1. Descripción General y Objetivo de Iguazú Assist

**Iguazú Assist** es una Aplicación Web Progresiva (PWA, por sus siglas en inglés: *Progressive Web App*) diseñada específicamente para asistir a visitantes, turistas y residentes de Puerto Iguazú y del Parque Nacional Iguazú (Provincia de Misiones, República Argentina).

El objetivo primordial del sistema es funcionar como una **guía turística inteligente, contextual y completamente autónoma**, capaz de operar sin degradación funcional en situaciones de conectividad intermitente o nula (arquitectura *Offline-First*). La aplicación centraliza la oferta de atractivos naturales, gastronomía local, paseos urbanos, actividades recreativas y eventos culturales, integrando un asistente conversacional autóctono denominado **Tuki** (un tucán toco personificado), un motor heurístico de itinerarios personalizados, geolocalización basada en distancias reales y monitoreo meteorológico en tiempo real.

---

## 2. Problema que Busca Resolver

La experiencia turística en el polo Iguazú (Cataratas del Iguazú, área de Triple Frontera y selva paranaense) presenta desafíos técnicos y logísticos concretos:

1. **Vulnerabilidad de conectividad en campo:**
   Al adentrarse en las pasarelas del Parque Nacional (Circuitos Superior, Inferior, Garganta del Diablo, Sendero Macuco) o en áreas ribereñas de los ríos Iguazú y Paraná, la cobertura de telefonía móvil (4G/LTE) sufre bloqueos por orografía, vegetación densa o interferencia por itinerancia involuntaria (*roaming*) con operadoras de Brasil y Paraguay. Las aplicaciones convencionales dependientes de la nube (*Cloud-Only*) quedan inutilizables.
2. **Dispersión y fragmentación de la información:**
   Horarios de apertura, tarifas diferenciadas, estados de circuitos y recomendaciones gastronómicas se encuentran habitualmente repartidos en múltiples sitios no adaptados para dispositivos móviles o en folletería física desactualizada.
3. **Inflexibilidad ante contingencias meteorológicas:**
   El clima subtropical presenta chubascos intensos y variaciones térmicas abruptas. Los turistas a menudo desconocen qué alternativas cubiertas o actividades bajo techo realizar cuando las lluvias inhabilitan los paseos al aire libre.
4. **Barreras de instalación y consumo de almacenamiento:**
   Obligar al visitante a descargar aplicaciones pesadas (nativas de 80 MB o más) desde tiendas de aplicaciones oficiales (Google Play Store o Apple App Store) suele provocar frustración ante conexiones lentas en terminales de transporte o aeropuertos.

Iguazú Assist resuelve esta problemática mediante una solución web ultraliviana (peso inferior a 3 MB en su *App Shell*), instalable al instante sin pasar por tiendas, que descarga sus datos esenciales en el dispositivo y opera de forma autónoma con o sin conexión a internet.

---

## 3. Requerimientos Funcionales (RF01 – RF08)

El sistema satisface la totalidad de los requerimientos funcionales definidos por la cátedra:

| Código | Requerimiento | Descripción Técnica | Estado |
|---|---|---|:---:|
| **RF01** | **Geolocalización y Distancias** | Obtención de coordenadas geográficas en tiempo real vía GPS (`navigator.geolocation`) con seguimiento de cambios mediante `watchPosition()`. Cálculo dinámico de distancias terrestres a cada punto de interés utilizando la fórmula esférica de Haversine (`calcularDistanciaKm`). Si el usuario rechaza los permisos o la señal es inaccesible, se activa automáticamente el *fallback* geográfico en la Plaza San Martín (centro de Puerto Iguazú: `-25.5972`, `-54.5786`), informando tiempos estimados de traslado a pie y en vehículo. | **CUMPLIDO** |
| **RF02** | **Clima en Tiempo Real** | Consulta y procesamiento de información meteorológica mediante la API pública Open-Meteo. Interpretación de códigos WMO (temperatura, precipitación actual y probabilidad de lluvia horaria). Mecanismo de persistencia local en caché (`localStorage`) con tiempo de vida (TTL) de 20 minutos para minimizar peticiones de red y garantizar datos climáticos inmediatos en modo desconectado. | **CUMPLIDO** |
| **RF03** | **Catálogo y Filtrado Turístico** | Catálogo exhaustivo de lugares curados en `data.js` clasificados en 7 categorías temáticas (Cataratas, Naturaleza, Gastronomía, Paseos, Actividades, Noche y Compras). Tarjetas interactivas con imágenes WebP responsivas, etiquetas de accesibilidad, indicadores de cercanía en kilómetros y ordenamiento dinámico por distancia al usuario. | **CUMPLIDO** |
| **RF04** | **Agenda de Eventos Locales** | Módulo de eventos (`agenda-eventos.js`) alimentado por `eventos.json`. Filtrado cronológico y por categorías temáticas (Cultura, Gastronomía, Feria, Naturaleza). Verificación estricta de fechas ISO 8601 con zona horaria de Misiones (`America/Argentina/Buenos_Aires`). Almacenamiento de respaldo (*snapshot*) en base de datos local IndexedDB para disponibilidad 100% *offline*. | **CUMPLIDO** |
| **RF05** | **Generador de Itinerarios mediante Tuki** | Motor heurístico de planificación turística (`planificador-inteligente.js`). Elabora programas según el tiempo disponible (medio día, día completo, noche), tipo de compañía (solo, pareja, familia, amigos), intereses preferidos y presupuesto. Se adapta dinámicamente al pronóstico de lluvia (descartando pasarelas descubiertas en caso de temporal) e integra las funciones de recomendación inmediata *"¿Qué hago ahora?"* y *"Sorpréndeme"*. | **CUMPLIDO** |
| **RF06** | **Favoritos y Planes Guardados** | Gestión de lugares favoritos y planes personalizados. Persistencia híbrida de doble escritura (*dual-write*) en IndexedDB (`IguazuAssistDB`) y `localStorage` con recuperación automática de contingencia. Límite de seguridad de 20 planes persistidos, visualización en carrusel de tarjetas y actualización en tiempo real de marcadores visuales. | **CUMPLIDO** |
| **RF07** | **Chat Conversacional con Tuki** | Interfaz conversacional accesible (`tuki-asistente.js`) inspirada en la fauna misionera. Motor de lenguaje natural local determinista y heurístico con memoria de contexto de sesión, resolución de anáforas, resolución de colisiones nominales entre establecimientos de nombres similares e indicador visual de escritura con tres puntos animados (*Etapa 3.46*). | **CUMPLIDO** |
| **RF08** | **Perfil y Preferencias** | Panel de personalización integral (*completado y validado en Etapas 3.50B y 3.50C*). Configuración persistente de nombre de usuario con bienvenida contextual, persistencia de preferencias del planificador, sincronización bidireccional del sonido ambiental, sincronización de idioma (ES/EN/PT), diagnóstico del estado de ubicación (GPS / Plaza San Martín / Offline) y panel de gestión de almacenamiento con limpiezas selectivas seguras. | **CUMPLIDO** |

---

## 4. Requerimientos No Funcionales (RFN01 – RFN05)

| Código | Requerimiento | Implementación Técnica | Estado |
|---|---|---|:---:|
| **RFN01** | **Arquitectura PWA y Modo Offline** | Manifiesto de aplicación web (`manifest.json`) conforme al estándar W3C con modo de visualización `standalone`. Service Worker v51 con estrategias de caché diferenciadas: *Cache-First* para el cascarón estático (*App Shell*) y *Network-First* con *fallback* local para datos dinámicos. Compatibilidad de instalación PWA en Android, iOS, Windows y macOS. | **CUMPLIDO** |
| **RFN02** | **Optimización de Recursos Gráficos** | Todas las imágenes en formato comprimido de última generación WebP con variantes en resoluciones múltiples (`160w` y `640w`) inyectadas dinámicamente mediante atributos `srcset` y `sizes`. Carga diferida (`loading="lazy"`) en elementos fuera de pantalla y precarga con alta prioridad (`fetchpriority="high"`, `<link rel="preload">`) para recursos del área visible (*Hero Section*). | **CUMPLIDO** |
| **RFN03** | **Diseño Responsive Mobile-First** | Hoja de estilo en cascada pura (`style.css`) diseñada desde una óptica móvil con más de 15 puntos de quiebre (*media queries* desde 360px hasta escritorios ultrawide). Barra de navegación fija inferior para ergonomía táctil con una sola mano. Soporte para esquemas de color claro/oscuro y respeto por la preferencia del sistema `prefers-reduced-motion`. | **CUMPLIDO** |
| **RFN04** | **Accesibilidad y Usabilidad (A11y)** | Accesibilidad básica e intermedia orientada a las pautas WCAG 2.1, verificada exhaustivamente en navegador real (*Etapas 3.53, 3.54 y 3.55*). Incluye enlace de salto (*skip-link*) al contenido principal con visibilidad en foco, estricta jerarquía semántica de encabezados (H1 único, H2 en modales y H3 en subsecciones), indicadores visuales reforzados (`:focus-within` en búsqueda), confinamiento completo del foco por teclado (*focus trap* cíclico con `Tab` y `Shift+Tab`) en los tres paneles modales (`#main-menu-panel`, `#tuki-panel` y `#weather-sheet`), cierre universal mediante tecla `Escape` con retorno garantizado del foco al disparador, captura de focos exteriores y diseño móvil sin desbordes. La certificación formal de conformidad WCAG 2.1 AA y auditorías presenciales con usuarios de lectores de pantalla quedan como futuras líneas de investigación. | **CUMPLIDO** |
| **RFN05** | **Actualizaciones Confiables mediante SW** | Gestión estricta del ciclo de vida del Service Worker. Detección de versiones mediante constante unificada de caché (`CACHE_NAME = 'iguazu-assist-v51'`), purga automática de cachés históricas obsoletas en el evento `activate` y activación inmediata controlada vía mensaje `skipWaiting` para evitar bloqueos por pestañas concurrentes. | **CUMPLIDO** |

---

## 5. Arquitectura General de la Aplicación

Iguazú Assist implementa una arquitectura **Cliente-Céntrica Orientada a Eventos (Offline-First)** estructurada bajo el patrón **App Shell**. Este patrón desacopla la infraestructura básica de navegación y diseño visual respecto a los datos dinámicos que se inyectan en el DOM.

```
+-----------------------------------------------------------------------------------+
|                                 USUARIO / NAVEGADOR                               |
+-----------------------------------------------------------------------------------+
                                         │
                                         ▼
+-----------------------------------------------------------------------------------+
|                        CAPA DE PRESENTACIÓN (UI / VIEW)                           |
|  - index.html (Estructura semántica, accesibilidad WAI-ARIA, modales y templates) |
|  - style.css (Mobile-First, CSS Grid/Flexbox, Custom Properties, Media Queries)   |
|  - Componentes: Header, Carrusel, Agenda, Planificador, Chat Tuki, Perfil, Modales|
+-----------------------------------------------------------------------------------+
                                         │
                                         ▼
+-----------------------------------------------------------------------------------+
|                    CAPA DE LÓGICA DE NEGOCIO (APPLICATION CORE)                   |
|  - app.js (Controlador central, navegación por hash, eventos de UI, estados, A11y)|
|  - planificador-inteligente.js (Motor heurístico de itinerarios, clima y modales) |
|  - tuki-asistente.js (NLP conversacional, contexto, focus trap, indicador 3.46)   |
|  - agenda-eventos.js (Filtrado cronológico y validación de eventos locales)       |
|  - i18n.js (Traducción en tiempo real: ES / EN / PT)                             |
+-----------------------------------------------------------------------------------+
                   │                                         │
                   ▼                                         ▼
+--------------------------------------+   +----------------------------------------+
|       CAPA DE PERSISTENCIA LOCAL     |   |      CAPA DE INFRAESTRUCTURA Y RED     |
|  - IndexedDB (IguazuAssistDB):       |   |  - Service Worker (service-worker.js): |
|    * Almacén de favoritos            |   |    * Cache Storage (App Shell v51)     |
|    * Almacén de itinerarios/planes   |   |    * Estrategias Cache-First / Net-First|
|    * Snapshot de eventos offline     |   |  - API Web Geolocation (GPS / Fallback)|
|  - LocalStorage:                     |   |  - Fetch API -> Open-Meteo (Clima ext.)|
|    * Nombre usuario / Preferencias   |   |  - Web Audio API (Ambiente de selva)   |
|    * Idioma / Configuración audio    |   |  - Web App Manifest (Instalabilidad)   |
+--------------------------------------+   +----------------------------------------+
```

### Componentes Clave:
1. **Controlador Central (`app.js`):** Mantiene el estado global reactivo (`AppState`), gestiona la sincronización entre componentes, orquesta el enrutamiento visual mediante identificadores de sección (`#hero-section`, `#categories-section`, `#agenda`, `#planner`, `#surprise`, `#profile`, `#detail`) y administra el ciclo de vida y confinamiento de foco de los paneles del menú principal y del clima.
2. **Motor de Datos (`data.js`):** Banco de conocimiento estático y curado que contiene el inventario exhaustivo de atractivos con sus polígonos, coordenadas precisas, rangos horarios de visita, exigencia física y recomendaciones.
3. **Módulo de Idiomas (`i18n.js`):** Diccionario trilingüe desacoplado que actualiza de manera reactiva todos los textos estáticos e inyectados al cambiar la preferencia cultural del usuario.

---

## 6. Tecnologías y Herramientas Utilizadas

* **Lenguajes Estándar:**
  - **HTML5:** Semántica pura (`<main>`, `<section>`, `<article>`, `<nav>`, `<header>`, `<dialog>`), atributos WAI-ARIA estructurados (`role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `aria-expanded`, `aria-live="polite"`).
  - **CSS3:** Variables CSS nativas (*Custom Properties*), diseño multidimensional mediante Flexbox y CSS Grid. Cero preprocesadores pesados para máxima velocidad de renderizado.
  - **JavaScript (ECMAScript 2022+):** Sintaxis moderna (`async/await`, `Set`, `Optional Chaining`, desestructuración, módulos dinámicos vía `import()`). Sin *frameworks* monolíticos (cero dependencia de React, Angular o Vue), garantizando un inicio casi instantáneo (*Time to Interactive < 1.2s*).
* **APIs Nativas del Navegador (Web Platform APIs):**
  - **Service Workers API & Cache Storage API:** Control del ciclo de vida y almacenamiento binario fuera de línea.
  - **IndexedDB API:** Almacenamiento no relacional indexado y transaccional para objetos complejos.
  - **Web Storage API (localStorage):** Par clave-valor sincrónico para configuraciones escalares y preferencias rápidas.
  - **Geolocation API:** Posicionamiento satelital de alta precisión (`enableHighAccuracy: true`).
  - **Web Audio API / HTMLAudioElement:** Motor de audio ambiente con bucle continuo de sonidos de la selva paranaense (`audio/iguazu-ambiente.mp3`).
* **Herramientas de Soporte, Testing y Automatización:**
  - **Node.js (v22 LTS):** Motor de ejecución para pruebas automatizadas y soporte de scripts locales.
  - **Node.js Native Test Runner (`node:test` y `node:assert`):** Ejecución nativa de pruebas unitarias y de integración sin dependencias externas complejas.
  - **Puppeteer (v25.x):** Automatización de navegador Chrome headless para la validación E2E (*End-to-End*), emulación de eventos de teclado físico (`Tab`, `Shift+Tab`, `Escape`), verificación de viewports móviles y comprobación del confinamiento de foco.
  - **Git:** Control de versiones distribuido.

---

## 7. Funcionamiento de Tuki y su Integración con el Catálogo y el Planificador

### 7.1 Naturaleza del Asistente
A diferencia de los asistentes que dependen exclusivamente de APIs generativas remotas (que quedan mudos sin señal o consumen créditos costosos), **Tuki opera en producción como un motor conversacional local y autónomo**, ejecutado íntegramente en el motor JavaScript del navegador del usuario.

### 7.2 Procesamiento de Lenguaje Natural Local (NLP Heurístico)
El archivo `tuki-asistente.js` implementa un canalizador (*pipeline*) de análisis que interpreta el texto introducido por el usuario:
1. **Normalización lingüística:** Eliminación de diacríticos, puntuación y conversión a minúsculas sin distorsionar topónimos característicos (e.g., "Yabotí", "GüiráOga", "San Martín").
2. **Clasificación de intenciones (*Intent Recognition*):** Identificación de patrones deterministas mediante expresiones regulares optimizadas:
   - Consultas de cercanía (*"¿qué tengo cerca?"*, *"lugares a menos de 2 km"*).
   - Consultas de gastronomía (*"dónde cenar"*, *"restaurantes de pescado"*).
   - Consultas climáticas y de contingencia (*"está lloviendo, ¿qué hago?"*).
   - Consultas de horarios y precios (*"cuánto cuesta entrar al parque"*, *"a qué hora abre Aripuca"*).
   - Consultas ordinales y de seguimiento (*"contame más del primero"*, *"cómo llego al que me dijiste recién"*).
3. **Resolución de Colisiones Nominales:**
   Algoritmo especializado que previene confusiones habituales entre comercios y atractivos que comparten vocablos (por ejemplo, diferenciación inequívoca entre el comercio *"Pesca y Punto"* y el centro comercial *"Punto Iguazú Shopping Mall"*).

### 7.3 Memoria Conversacional de Sesión
Tuki gestiona una estructura volátil en memoria (`tukiMemoriaSesion`) que almacena el último lugar mencionado, el último conjunto de recomendaciones emitidas y el hilo temático. Esto permite resolver anáforas como:
- *Usuario:* "Recomendame un restaurante para esta noche."
- *Tuki:* Recomienda "La Rueda 1975" y "Aqva Restaurant".
- *Usuario:* "¿Cuál es el horario del primero?"
- *Tuki:* Recupera "La Rueda 1975" de su memoria activa y responde con su rango horario verificado (`11:30 a 15:30 y 19:30 a 00:00`).

### 7.4 Indicador Visual de Escritura (Aportación de la Etapa 3.46)
Para humanizar la experiencia y proporcionar retroalimentación perceptiva sin bloquear el hilo principal, se diseñó un componente visual (`#tuki-typing-indicator`) con tres puntos animados mediante pulsos CSS (*bouncing dots*):
- Se activa al iniciar el análisis asincrónico y se oculta al renderizar la burbuja final de respuesta.
- Está programado para manejar **consultas concurrentes** mediante un contador de referencias (`AppState.consultasActivas`), impidiendo que una respuesta rápida oculte el indicador si una consulta secundaria (como la triangulación GPS) aún está pendiente.
- Incorpora accesibilidad estricta: `role="status"` y texto oculto `.sr-only` (*"Tuki está escribiendo..."*).

---

## 8. Geolocalización, Clima, Agenda, Favoritos y Funcionamiento Offline

### 8.1 Algoritmo Geográfico (Fórmula de Haversine)
Ubicado en `app.js` (`calcularDistanciaKm`), calcula la distancia ortodrómica sobre un radio terrestre medio de $R = 6371\text{ km}$:
$$\Delta\sigma = 2 \arcsin \left( \sqrt{\sin^2\left(\frac{\Delta\phi}{2}\right) + \cos(\phi_1)\cos(\phi_2)\sin^2\left(\frac{\Delta\lambda}{2}\right)} \right)$$
$$d = R \cdot \Delta\sigma$$
Permite clasificar los atractivos en filtros de distancia (*"Caminando: < 1.5 km"* o *"En vehículo"*), actualizando las insignias de distancia en cada tarjeta con un solo ciclo de renderizado.

### 8.2 Monitoreo Meteorológico y Adaptabilidad
El módulo meteorológico en `planificador-inteligente.js` consulta el punto geográfico de las Cataratas. Si la probabilidad de lluvia supera el 60% o el código de tiempo indica tormenta/precipitación, el motor del planificador **aplica una penalización a las actividades al aire libre**, priorizando museos, gastronomía y centros temáticos cubiertos (como el Hito Tres Fronteras con espectáculo protegido, La Aripuca techada o centros de compras). Si no hay conexión, se lee el registro serializado en `localStorage`, garantizando que la aplicación continúe recomendando itinerarios coherentes con el último pronóstico capturado.

### 8.3 Agenda de Eventos y Snapshot en IndexedDB
Los eventos locales provienen del archivo `eventos.json` (validados bajo esquema estricto de fecha, categoría, tarifa confirmada y geoposición). La función `cargarAgenda()` realiza una petición mediante la estrategia *Network-First*; si la red no responde, recupera de inmediato el *snapshot* previamente persistido en IndexedDB (`agendaSnapshot`), informando al usuario que visualiza información almacenada localmente.

### 8.4 Favoritos y Planes (Dual-Write)
La lista de favoritos y los itinerarios del planificador se gestionan mediante una arquitectura de persistencia duplicada:
- Se escribe primero en la base transaccional IndexedDB (`IguazuAssistDB`, almacén `favoritos` y `itinerarios`).
- En simultáneo, se mantiene una copia de respaldo serializada en `localStorage` (`iguazu-assist-favorites` e `iguazu-assist-saved-plans`).
- Este diseño garantiza que, si un navegador en modo incógnito restringe el acceso a IndexedDB por cuotas de seguridad, la aplicación transiciona transparentemente a Web Storage sin perder los datos guardados por el turista.

---

## 9. Perfil y Preferencias del Usuario (Implementación Etapas 3.50B y 3.50C)

En las etapas 3.50B y 3.50C se consolidó el módulo de Perfil (`#profile`) en `index.html` y `app.js`, completando formalmente el requerimiento **RF08**:

1. **Configuración y Persistencia de Nombre de Usuario:**
   Campo de texto con validación y sanitización (longitud máxima de 40 caracteres). Persistido en `localStorage['iguazu-assist-user-name']`. Su valor se refleja dinámicamente en el encabezado de bienvenida del perfil (`¡Hola, [Nombre]!`) y en los mensajes introductorios del asistente Tuki.
2. **Persistencia Automática de Preferencias del Planificador:**
   Al interactuar con los selectores de interés, compañía, tiempo y presupuesto, los valores se serializan en `localStorage['iguazu-assist-planner-prefs']`. Al recargar la aplicación o volver a abrir el navegador, las opciones seleccionadas se restauran visualmente con la clase `.selected` y sus atributos accesibles `aria-pressed="true"`.
3. **Sincronización Bidireccional de Sonido:**
   El conmutador de sonido ambiental del encabezado (`#audio-toggle`) y el botón del perfil (`#profile-audio-toggle`) se encuentran rígidamente sincronizados mediante la función `actualizarControlesAudio()`. Ambos reflejan idéntico estado visual (icono `🔊` / `🔇`), texto de ayuda y valor persistido en `iguazu-assist-audio-enabled`.
4. **Sincronización de Idioma (I18n):**
   El selector de idiomas del perfil (`#profile-language-select`) y el del menú principal se comunican a través del evento del sistema `iguazu-language-changed`, garantizando un cambio lingüístico unificado en toda la interfaz (Español, Inglés y Portugués).
5. **Diagnóstico Visual de Ubicación de Referencia:**
   Panel informativo que reporta el estado exacto del sensor:
   - *📡 GPS en tiempo real activo* (cuando las coordenadas satelitales son vivas y tienen precisión aceptable).
   - *Plaza San Martín (Centro de Puerto Iguazú)* (ubicación segura por defecto cuando el GPS no está autorizado).
   - *Última ubicación guardada (offline)* (cuando se aprovecha una coordenada previa ante pérdida de señal en la selva).
6. **Gestión Granular del Almacenamiento Local:**
   Panel de mantenimiento que informa el peso y volumen de los datos guardados, proveyendo tres acciones independientes protegidas por confirmación explícita (`confirm()`):
   - **Limpiar caché temporal:** Elimina el clima cacheado y las coordenadas efímeras, **preservando intactos** los favoritos, los itinerarios guardados, el nombre del usuario y el idioma configurado.
   - **Borrar favoritos:** Reinicia únicamente el conjunto de lugares guardados en IndexedDB y LocalStorage.
   - **Borrar planes:** Elimina exclusivamente los itinerarios generados, sin tocar los favoritos ni las credenciales del usuario.

---

## 10. Accesibilidad, Confinamiento de Foco y Usabilidad (Cierre RFN04 — Etapas 3.53 y 3.55)

En las etapas 3.53, 3.54 y 3.55 se ejecutó una auditoría exhaustiva y la posterior implementación técnica para cerrar formalmente el requerimiento **RFN04**. La solución aborda los pilares esenciales de navegación por teclado y diseño accesible:

### 10.1 Enlace de Salto Semántico (*Skip Link*)
- Ubicado como el primer elemento interactivo del `<body>`: `<a href="#main-content" class="skip-link">Saltar al contenido principal</a>`.
- Permanece oculto fuera de vista (`top: -120px`) para usuarios visuales hasta que recibe foco por teclado (`Tab`), momento en el que transiciona a `top: 16px` con contorno de 3px verde lima (`#99cc33`) de alta visibilidad.
- Al activarse mediante la tecla `Enter`, transfiere el foco programático al contenedor principal de la aplicación: `<main id="main-content" tabindex="-1">`.

### 10.2 Jerarquía Semántica de Encabezados
- Se aseguró la existencia de un **único `<h1>`** al inicio del cuerpo (`IGUAZÚ ‹‹ ASSIST ››`), garantizando que la estructura semántica comience en el nivel principal.
- Los títulos de los paneles modales se estructuraron en nivel `<h2>` (`#main-menu-title` y `#weather-sheet-title`).
- La subsección de pronóstico horario dentro de la ficha del clima se adaptó en `planificador-inteligente.js` como `<h3 class="weather-sheet-subtitle">Próximas horas</h3>`, eliminando saltos de nivel injustificados (H2 → H4).

### 10.3 Indicadores Visuales de Foco
- En `style.css` se reforzó la pseudo-clase `:focus-within` en la caja de búsqueda del feed (`.nearby-search-box:focus-within`), proveyendo un contorno sólido de 2px en color lima y una sombra perceptible (`box-shadow: 0 0 0 3px rgba(126, 229, 41, .25)`), verificado tanto en escritorio como en viewports móviles reducidos (375 px).
- Todos los controles interactivos primarios cuentan con estados `:focus-visible` discernibles.

### 10.4 Confinamiento Modal de Teclado (*Focus Trap*)
Para garantizar que los usuarios que navegan exclusivamente mediante teclado no queden desorientados ni pierdan el foco hacia elementos de fondo, se implementó un mecanismo riguroso de captura en los tres paneles de la aplicación:

1. **Menú Principal (`#main-menu-panel`):**
   - Atributos semánticos: `role="dialog"`, `aria-modal="true"`, `aria-labelledby="main-menu-title"`.
   - Al abrirse mediante `#main-menu-toggle`, el foco se sitúa de inmediato en el botón de cierre `#main-menu-close`.
   - El foco cicla estrictamente entre los cuatro controles interactivos internos: `#main-menu-close` → `#main-menu-install` → `#main-menu-preferences` → `#bnav-favorites` (botón de la tarjeta de acciones). Al presionar `Tab` en el último, regresa a `close`; al presionar `Shift+Tab` en el primero, salta al último.
   - Si el foco se desplaza al exterior con el menú abierto, al presionar `Tab` se reatrapa en el interior.
   - Al presionar `Escape`, el menú se cierra y el foco se restaura en `#main-menu-toggle`.
2. **Asistente Tuki (`#tuki-panel`):**
   - Atributos semánticos: `role="dialog"`, `aria-modal="true"`, `aria-labelledby="tuki-panel-title"`.
   - Al abrirse con `#tuki-fab`, el foco se traslada al textarea `#tuki-input` tras 180 ms.
   - El *focus trap* contiene la navegación entre `#tuki-close`, los 4 botones de sugerencias rápidas, `#tuki-input`, el botón de envío y el botón de sonido `#tuki-sound-toggle`.
   - Bloqueo total de escape: se impide que la navegación acceda a los botones de la barra inferior (`.bottom-nav`) o al fondo de la pantalla.
   - Si el foco se coloca deliberadamente fuera, la siguiente pulsación de `Tab` lo devuelve al interior.
   - Al cerrar con `Escape` o botón de cierre, el foco se restaura con exactitud en `#tuki-fab`.
3. **Ficha del Clima (`#weather-sheet`):**
   - Atributos semánticos: `role="dialog"`, `aria-modal="true"`, `aria-labelledby="weather-sheet-title"`.
   - Al abrirse mediante `#weather-badge`, el foco se sitúa automáticamente en `.weather-sheet-close`.
   - Las pulsaciones de `Tab` y `Shift+Tab` quedan confinadas dentro de la ficha.
   - Al cerrar con `Escape`, el foco retorna a `#weather-badge`.

### 10.5 Prevención de Conflictos entre Paneles
La apertura de cualquiera de los paneles modales (Menú, Tuki o Clima) comprueba y cierra automáticamente los demás si se encontraran abiertos, evitando trampas de foco cruzadas, colisiones de eventos de teclado o capas superpuestas en el DOM.

---

## 11. Service Worker, Caché y Almacenamiento Local

El archivo `service-worker.js` es el núcleo de la infraestructura de conectividad de Iguazú Assist:

### 11.1 Ciclo de Vida y Versionado
- La constante `CACHE_NAME = 'iguazu-assist-v51'` gobierna la versión de los recursos almacenados.
- En la etapa `install`, se precachea el *App Shell* completo: `index.html`, `style.css`, `app.js`, `data.js`, `i18n.js`, `agenda-eventos.js`, `planificador-inteligente.js`, `tuki-asistente.js`, fuentes, iconos y el archivo de eventos.
- En la etapa `activate`, se recorren las llaves de `caches.keys()`, eliminando cualquier caché distinta a la versión activa, previniendo el crecimiento desmedido del almacenamiento en el dispositivo móvil.

### 11.2 Estrategias de Red Diferenciadas por Recurso
```
PETICIÓN ENTRANTE (Fetch Event)
         │
         ├── ¿Es App Shell / Estático / Fuente / Icono?
         │       └── ESTRATEGIA: Cache-First (Responde de caché; si falta, busca en red y guarda)
         │
         ├── ¿Es Audio de fondo (.mp3)?
         │       └── ESTRATEGIA: Range Requests Handling (Soporte de streaming parcial HTTP 206)
         │
         └── ¿Es Clima (Open-Meteo) o Eventos Dinámicos?
                 └── ESTRATEGIA: Network-First (Consulta red con timeout corto; si falla, sirve caché)
```

---

## 12. Prototipo Worker y Coordinador Presupuestario (Alcance Experimental)

> [!IMPORTANT]
> **ACLARACIÓN ACADÉMICA RIGUROSA SOBRE EL MÓDULO `worker/`:**
> En el marco de la investigación tecnológica para futuras versiones de la cátedra (Etapa 3.48 y 3.48C), se desarrolló en el directorio `worker/` un **prototipo backend experimental e independiente**.
>
> **Este módulo NO está conectado al flujo productivo de la PWA ni realiza llamadas activas a internet.** La PWA de Iguazú Assist en producción es 100% autosuficiente y opera localmente mediante el motor de `tuki-asistente.js`.
>
> El objetivo académico del prototipo `worker/` es diseñar, auditar y validar una arquitectura segura de intermediación para cuando se decida incorporar un Modelo de Lenguaje de Gran Escala (LLM como Google Gemini 2.5 Flash), protegiendo al proyecto de desbordes financieros o ataques de denegación de servicio de cuota (*Denial of Wallet*).

### 12.1 Componentes del Prototipo Experimental (`worker/`)
1. **`budget-coordinator.js`:**
   Coordinador financiero basado en transacciones ACID sobre una base de datos local SQLite nativa (`node:sqlite`). Implementa:
   - **Reserva atómica previa:** Cada consulta debe reservar 1.400 tokens de entrada y 300 de salida antes de despacharse.
   - **Control estricto de cupos:** Rechazo automático si la reserva proyectada supera el límite diario configurado (ej. 50.000 tokens) o el mensual (1.000.000 tokens).
   - **Conciliación tardía idempotente (H-02):** Si el proveedor responde después de un timeout, la conciliación ajusta el gasto real contra la reserva previa sin duplicar saldos, detectando excesos (*overflows*) y activando interruptores de emergencia (*circuit breakers*).
   - **Tratamiento conservador de fallos (H-01 / H-03):** Peticiones inciertas (enviadas a la red pero cuyo socket se cortó) se imputan preventivamente como consumo máximo para no quebrar las finanzas, y la rotación diaria/mensual promueve reservas pendientes sin fugar consumos inciertos.
   - **Límites de salida simulados (H-06):** Verificación de respuestas salientes para rechazar payloads excesivos antes de consumirlos en el cliente.
2. **`server.js`:**
   Servidor HTTP ligero en Node.js que expone los endpoints `/v1/tuki/query` y `/v1/tuki/health`, validando encabezados `X-Correlation-ID` sanitizados contra inyecciones y generando identificadores criptográficos `requestId` del lado del servidor (H-04 / H-05).
3. **`mock-responses.js`:**
   Generador de respuestas sintéticas estructuradas que simulan la salida de Gemini respetando la taxonomía y los identificadores reales de lugares de Puerto Iguazú, asegurando que las pruebas de carga se ejecuten en aislamiento absoluto sin gastar API keys ni enviar telemetría a servidores de terceros.

---

## 13. Pruebas Unitarias y E2E Realizadas (Resultados y Evidencia)

La solidez técnica del proyecto está respaldada por una batería completa de pruebas automatizadas que abarcan desde lógica matemática unitaria hasta la renderización dinámica en navegadores reales:

```
RESUMEN GENERAL DE VERIFICACIÓN AUTOMATIZADA:
====================================================================
Sub-sistema                           Tipo/Ámbito      Tests  Aprobados
--------------------------------------------------------------------
1. PWA — Pruebas Unitarias Integradas  Unitarias / DOM   120     120
   (incluye las 12 del indicador Tuki)
2. Backend Worker — Coordinador        Unitarias / API    29      29
   (prototipo presupuestario 3.48C)
3. Validación E2E de Accesibilidad     Navegador Puppeteer 20     20
   (comprobaciones dinámicas RFN04)
====================================================================
TOTAL DE COMPROBACIONES SISTÉMICAS                       169     169 (100% PASS)
```

> [!NOTE]
> El total oficial del proyecto es de **169 comprobaciones automatizadas aprobadas (100% pass)**.
> Se distingue con rigor metodológico entre las **149 pruebas unitarias automatizadas** (120 de la PWA + 29 del Worker experimental) y las **20 comprobaciones dinámicas en navegador real** (E2E con Puppeteer). Las 12 pruebas del indicador de escritura de Tuki forman parte del conjunto de 120 pruebas unitarias de la PWA y no se contabilizan por duplicado.

### 13.1 Detalle del Inventario de Pruebas:
* **Pruebas de Agenda y Eventos (`tests/agenda-eventos.test.js`, `tests/agenda-persistencia.test.js`, `tests/validate-eventos.test.js` — 23 tests):**
  Valida la estructura de fechas ISO, el orden cronológico estricto, la exclusión de eventos cancelados y la recuperación offline desde el snapshot en IndexedDB (10 en agenda-eventos, 5 en persistencia y 8 en validate-eventos).
* **Pruebas de Catálogo y Conectividad (`tests/catalogo-lugares.test.js`, `tests/pwa-conectividad.test.js` — 11 tests):**
  Verifica que no existan IDs duplicados en el catálogo, que los nombres de establecimientos sean válidos y que las cabeceras de caché del Service Worker respondan correctamente en escenarios sin conexión (3 en catalogo-lugares y 8 en pwa-conectividad).
* **Pruebas de Recomendación e Inteligencia (`tests/tuki-recomendaciones.test.js`, `tests/tuki-agenda.test.js` — 68 tests):**
  Evalúa el motor de recomendaciones en 62 escenarios combinatorios: respeto de horarios de cierre, penalización por lluvia, preferencias de viaje (pareja, familia, solo) y resolución de ambigüedades (62 en recomendaciones y 6 en tuki-agenda).
* **Pruebas del Indicador de Escritura de Tuki (`tests/tuki-indicador-escribiendo.test.js` — 12 tests):**
  Verifica la no duplicación de elementos DOM, persistencia del indicador durante esperas asincrónicas de geolocalización, decrecimiento seguro de contadores en bloques `finally` y atributos de accesibilidad `role="status"`. *(Integradas dentro de las 120 pruebas unitarias de la PWA)*.
* **Pruebas de Perfil y Preferencias (`tests/perfil-preferencias.test.js` — 6 tests):**
  Valida el almacenamiento de nombre de usuario, restauración de opciones del planificador, sincronización de sonido entre vistas, sincronización con `i18n.js` y limpiezas selectivas de almacenamiento.
* **Pruebas del Coordinador Presupuestario (`worker/tests/budget-coordinator.test.js` — 29 tests):**
  Pruebas unitarias de backend en Node.js con SQLite: valida reservas normales, rechazo por tope diario y mensual, conciliaciones duplicadas idempotentes, conciliación tardía con consumo superior a la reserva, rotación de día/mes con reservas pendientes, purga de terminales y sanitización de identificadores.
* **Comprobaciones E2E de Accesibilidad y Modales en Navegador Real (20 comprobaciones):**
  Evaluación dinámica ejecutada en Chromium Headless mediante Puppeteer. Comprueba de forma empírica:
  1. *Menú principal (5 comprobaciones):* Apertura y foco inicial en botón de cierre, recorrido cíclico con `Tab` a través de los 4 controles internos sin escapar, recorrido inverso con `Shift+Tab`, recuperación de foco al tabular desde el exterior, y cierre mediante `Escape` con restauración en `#main-menu-toggle`.
  2. *Asistente Tuki (5 comprobaciones):* Apertura con foco inicial en `#tuki-input`, confinamiento de `Tab` bloqueando estrictamente el acceso a la barra inferior, recorrido inverso con `Shift+Tab`, recuperación de foco externo, y cierre mediante `Escape` con restauración en `#tuki-fab`.
  3. *Ficha del Clima (5 comprobaciones):* Apertura y foco inicial en `.weather-sheet-close`, confinamiento de `Tab`, confinamiento de `Shift+Tab`, recuperación de foco exterior, y cierre con `Escape` con restauración en `#weather-badge`.
  4. *Prevención de conflictos (2 comprobaciones):* Apertura de Clima cierra automáticamente Menú; apertura de Tuki cierra automáticamente Clima.
  5. *Adaptación responsive y regresión (3 comprobaciones):* Confinamiento modal en viewport móvil de 375 px, envío de consulta interactiva en Tuki y navegación del menú en pantalla compacta.

---

## 14. Limitaciones Conocidas y Mejoras Futuras

Como en todo proyecto de ingeniería de software sometido a plazos de desarrollo e iteraciones sucesivas, se reconocen aspectos susceptibles de perfeccionamiento:

### 14.1 Limitaciones Actuales
1. **Volatilidad de la Memoria Conversacional de Tuki:**
   La memoria de contexto del asistente reside en variables de ejecución de JavaScript. Si el usuario recarga la pestaña del navegador, el diálogo previo se borra (comportamiento habitual en chats efímeros, pero que podría persistirse opcionalmente en IndexedDB).
2. **Dependencia de `eventos.json` Estático:**
   La agenda de eventos locales se nutre de un archivo JSON versionado con la aplicación. Aunque el snapshot offline funciona perfectamente, la incorporación de nuevos espectáculos requiere desplegar una nueva versión del Service Worker o habilitar un endpoint dinámico de ingesta.
3. **Desacople del Prototipo LLM:**
   El coordinador de presupuesto de `worker/` se encuentra validado y probado a nivel de servidor independiente, pero su enlace directo con la interfaz de usuario está deshabilitado para evitar costos y mantener la naturaleza autónoma offline del proyecto.
4. **Parámetro de Versión Manual en Recursos:**
   La actualización del cascarón depende del incremento manual de la constante `CACHE_NAME = 'iguazu-assist-v51'` en el Service Worker, en lugar de un proceso de integración continua que genere *hashes* criptográficos de contenido (*cache-busting* automatizado).
5. **Alcance de la Evaluación de Accesibilidad:**
   Las pruebas de accesibilidad y confinamiento modal fueron validadas de manera programática mediante Chromium Headless y Puppeteer. Aunque certifican que los eventos de teclado físico (`Tab`, `Shift+Tab`, `Escape`), la visibilidad del foco y los atributos WAI-ARIA funcionan según lo especificado, esto no equivale a una certificación formal WCAG 2.1 AA ni reemplaza auditorías presenciales con usuarios y lectores de pantalla específicos (NVDA, JAWS, TalkBack o VoiceOver).

### 14.2 Hoja de Ruta y Mejoras Futuras (Roadmap)
1. **Integración Gradual con Tuki AI Remoto:**
   Implementar un modelo híbrido en el que Tuki resuelva el 90% de las dudas turísticas mediante el motor heurístico local offline, y solo derive a la API de Gemini (a través del `budget-coordinator`) preguntas abiertas de gran complejidad cuando exista red de alta velocidad y saldo disponible.
2. **Geocercas (*Geofencing*) y Alertas de Proximidad:**
   Incorporar la API de geocercas para notificar al visitante mediante alertas nativas cuando se encuentre a menos de 100 metros de un punto histórico relevante o un mirador concurrido.
3. **Sincronización en la Nube Multi-dispositivo:**
   Desarrollar un sistema de autenticación ligero (o enlace mediante código QR) para que un itinerario planificado en la computadora del hotel pueda transferirse al teléfono móvil del viajero sin requerir registro de cuenta invasivo.
4. **Filtros Combinados Avanzados en el Catálogo:**
   Ampliar la interfaz de búsqueda para permitir el filtrado por múltiples facetas simultáneas (ejemplo: *"Naturaleza" + "Gratuito" + "A menos de 3 km"*).

---

## 15. Conclusión

**Iguazú Assist** representa una solución de ingeniería de software robusta, moderna y fielmente adaptada a las realidades del territorio en el que opera.

Al priorizar una arquitectura **Offline-First**, el proyecto demuestra que es factible brindar una experiencia digital sofisticada, rápida e interactiva sin sobrecargar el dispositivo del usuario ni depender ciegamente de infraestructuras de telecomunicaciones o servicios de pago en la nube.

El cumplimiento riguroso de la totalidad de los requerimientos funcionales (**RF01–RF08**) y no funcionales (**RFN01–RFN05**), respaldado por un ecosistema de **169 comprobaciones automatizadas aprobadas al 100%** (120 pruebas unitarias PWA, 29 pruebas de backend en el coordinador presupuestario y 20 verificaciones dinámicas E2E de accesibilidad en navegador real), posiciona a Iguazú Assist como un proyecto tecnológicamente maduro, académicamente defendible y con un impacto positivo palpable para el desarrollo turístico y sustentable de la región de las Cataratas del Iguazú.

---
*Fin de la Documentación Técnica.*
*Archivo generado para la defensa académica en el IAES.*
