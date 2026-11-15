/**
 * IGUAZÚ ASSIST — Tuki, asistente turístico local
 *
 * Interpreta consultas frecuentes sin servicios externos y reutiliza el catálogo,
 * los horarios, el clima, la ubicación y el Plan B del planificador.
 */

const TukiUIState = {
    abierto: false,
    ultimoFoco: null,
    esperandoUbicacion: false,
    burbujaTimer: null
};

const TUKI_CATEGORIAS_TURISTICAS = ["naturaleza", "actividades", "noche", "comida"];
let tukiAgendaPromise = null;
let tukiAgendaEventos = [];
let tukiAgendaError = null;
// Memoria temporal: vive únicamente en esta carga de la página y nunca se persiste.
const TUKI_MEMORIA_SESION_INICIAL = () => ({ interes: null, compania: null, presupuesto: null, tiempo: null, lluvia: null, lugarReferenciaConversacional: null, lugaresReferenciados: [], historialRecomendaciones: [] });
let tukiMemoriaSesion = TUKI_MEMORIA_SESION_INICIAL();

function tukiText(key, fallback) {
    return window.I18n?.t(key, fallback) || fallback;
}

function tukiPlaceText(lugar, campo, fallback = "") {
    return window.I18n?.placeText(lugar, campo) || lugar?.[campo] || fallback;
}

function normalizarConsultaTuki(texto) {
    return String(texto || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9ñ\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function consultaTukiIncluye(texto, terminos) {
    return terminos.some(termino => texto.includes(termino));
}

function detectarCategoriaAgendaTuki(texto) {
    const categorias = [
        ["recital", ["recital", "musica en vivo", "musica", "banda", "concierto"]],
        ["feria", ["feria", "emprendedor", "emprendedores", "artesanos"]],
        ["cultural", ["cultural", "cultura", "teatro", "danza"]],
        ["deportivo", ["deportivo", "deporte", "carrera", "torneo"]],
        ["exposicion", ["exposicion", "muestra", "galeria"]],
        ["fiesta_popular", ["fiesta popular", "fiesta", "celebracion"]],
        ["encuentro_autos", ["encuentro de autos", "encuentro autos", "autos"]],
        ["encuentro_motos", ["encuentro de motos", "encuentro motos", "motos"]],
        ["festival", ["festival", "carnaval"]]
    ];
    return categorias.find(([, terminos]) => consultaTukiIncluye(texto, terminos))?.[0] || null;
}

function interpretarConsultaAgendaTuki(textoNormalizado) {
    const texto = normalizarConsultaTuki(textoNormalizado);
    const categoria = detectarCategoriaAgendaTuki(texto);
    const periodo = consultaTukiIncluye(texto, ["manana", "mañana"])
        ? "manana"
        : consultaTukiIncluye(texto, ["fin de semana", "fin de semana largo"])
            ? "fin_de_semana"
            : consultaTukiIncluye(texto, ["esta noche", "hoy a la noche", "esta noche"])
                ? "noche"
                : consultaTukiIncluye(texto, ["hoy", "ahora"])
                    ? "hoy"
                    : consultaTukiIncluye(texto, ["proximamente", "próximamente", "proximo", "próximo"])
                        ? "proximos"
                        : null;
    const marcadorAgenda = consultaTukiIncluye(texto, [
        "evento", "eventos", "agenda", "cartelera", "programacion", "programación",
        "recital", "musica en vivo", "feria", "emprendedor", "cultural", "deportivo",
        "exposicion", "fiesta", "festival", "autos", "motos"
    ]);
    const preguntaPeriodo = consultaTukiIncluye(texto, ["que hay", "qué hay", "que se hace", "qué se hace"]);
    const consultaAgenda = Boolean(marcadorAgenda || (periodo && preguntaPeriodo) || (periodo === "noche" && consultaTukiIncluye(texto, ["actividad", "actividades"])));
    return {
        esAgenda: consultaAgenda,
        periodo: periodo || "proximos",
        categoria,
        parque: consultaTukiIncluye(texto, ["parque nacional", "parque iguazu", "parque iguazú"])
    };
}

function interpretarConsultaTuki(consulta) {
    const texto = normalizarConsultaTuki(consulta);
    const agenda = interpretarConsultaAgendaTuki(texto);
    const intencion = {
        texto,
        esAgenda: agenda.esAgenda,
        agendaPeriodo: agenda.periodo,
        agendaCategoria: agenda.categoria,
        agendaParque: agenda.parque,
        interes: null,
        compania: AppState.compania || "solo",
        presupuesto: AppState.presupuesto || "medio",
        tiempo: AppState.tiempo || "medio día",
        ahora: consultaTukiIncluye(texto, ["ahora", "abierto", "abiertos", "en este momento"]),
        manana: consultaTukiIncluye(texto, ["mañana", "manana"]),
        lluvia: consultaTukiIncluye(texto, ["llueve", "lluvia", "lloviendo", "mojar"]),
        cerca: consultaTukiIncluye(texto, ["cerca", "cercano", "cercanos", "a pie", "caminando", "lejos", "distancia", "distante"]),
        consultaHorario: consultaTukiIncluye(texto, ["horario", "abre", "cierra", "abierto", "abiertos"]),
        consultaPrecio: consultaTukiIncluye(texto, ["precio", "cuesta", "cuanto", "sale", "tarifa", "presupuesto", "economico", "barato"]),
        ambigua: false
    };

    if (consultaTukiIncluye(texto, ["comer", "como", "comida", "restaurant", "restaurante", "almorzar", "cenar", "gastronomia"])) {
        intencion.interes = "comida";
    } else if (consultaTukiIncluye(texto, ["tomar algo", "tragos", "bar", "cerveza", "cerveceria", "noche", "nocturno"])) {
        intencion.interes = "noche";
    } else if (consultaTukiIncluye(texto, ["compras", "comprar", "feria", "artesanias", "regalos"])) {
        intencion.interes = "compras";
    } else if (consultaTukiIncluye(texto, ["animales", "aves", "fauna", "tucan", "pajaros"])) {
        intencion.interes = "fauna";
    } else if (consultaTukiIncluye(texto, ["tres paises", "3 paises", "frontera", "hito"])) {
        intencion.interes = "tres_paises";
    } else if (consultaTukiIncluye(texto, ["cataratas", "naturaleza", "selva", "sendero", "cascada"])) {
        intencion.interes = "naturaleza";
    } else if (consultaTukiIncluye(texto, ["pasear", "paseo", "caminar", "visitar"])) {
        intencion.interes = "paseos";
    } else if (consultaTukiIncluye(texto, ["hacer", "actividad", "actividades", "plan"])) {
        intencion.interes = "actividades";
    }

    if (consultaTukiIncluye(texto, ["pareja", "romantico", "romantica", "novio", "novia"])) {
        intencion.compania = "pareja";
    } else if (consultaTukiIncluye(texto, ["chicos", "niños", "ninos", "hijos", "nenes"])) {
        intencion.compania = "niños";
    } else if (consultaTukiIncluye(texto, ["familia", "familiar"])) {
        intencion.compania = "familia";
    } else if (consultaTukiIncluye(texto, ["amigos", "grupo"])) {
        intencion.compania = "amigos";
    } else if (consultaTukiIncluye(texto, ["solo", "sola"])) {
        intencion.compania = "solo";
    }

    if (consultaTukiIncluye(texto, ["poco presupuesto", "economico", "economica", "barato", "gratis", "gratuito"])) {
        intencion.presupuesto = "economico";
    } else if (consultaTukiIncluye(texto, ["sin limite", "alto presupuesto", "premium"])) {
        intencion.presupuesto = "alto";
    }

    if (consultaTukiIncluye(texto, ["dos horas", "2 horas", "2 hs", "una hora", "1 hora", "1 hs"])) {
        intencion.tiempo = "1-2 horas";
    } else if (consultaTukiIncluye(texto, ["unas horas", "3 horas", "3 hs"])) {
        intencion.tiempo = "unas horas";
    } else if (consultaTukiIncluye(texto, ["todo el dia", "día completo", "dia completo"])) {
        intencion.tiempo = "todo el día";
    }

    if (!intencion.interes && !intencion.ahora && !intencion.cerca && !intencion.consultaHorario) {
        intencion.ambigua = true;
        intencion.interes = "actividades";
    }

    return intencion;
}

function construirContextoTuki(intencion) {
    const contexto = typeof window.construirContextoAhora === "function"
        ? window.construirContextoAhora({
            interes: intencion.interes,
            tiempo: intencion.tiempo,
            compania: intencion.compania,
            presupuesto: intencion.presupuesto
        })
        : typeof window.contextoDeAhora === "function"
            ? window.contextoDeAhora()
            : {
                momento: "mediodía",
                horaNumero: 12,
                horaTexto: "12:00",
                diaSemana: 0,
                esNocturnoTardio: false
            };

    let contextoFinal = { ...contexto, desplazamientoDia: 0 };

    if (intencion.manana) {
        contextoFinal = {
            ...contexto,
            momento: "mañana",
            horaNumero: 9,
            horaTexto: "09:00",
            diaSemana: (contexto.diaSemana + 1) % 7,
            desplazamientoDia: 1
        };
    } else if (intencion.interes === "noche" && contexto.horaNumero >= 6 && contexto.horaNumero < 18) {
        contextoFinal = {
            ...contexto,
            momento: "noche",
            horaNumero: 20,
            horaTexto: "20:00",
            desplazamientoDia: 0
        };
    }

    if (intencion.lluvia) {
        const climaLluvia = {
            ...(contextoFinal.clima || window.PlanificadorAPI?.climaActual || {}),
            estado: "listo",
            descripcion: "Escenario con lluvia",
            lluvia: true,
            icono: "🌧️"
        };
        contextoFinal.clima = climaLluvia;
        if (contextoFinal.contextoAhora) {
            contextoFinal.contextoAhora = {
                ...contextoFinal.contextoAhora,
                clima: climaLluvia
            };
        }
    }

    return contextoFinal;
}

function textoFuenteUbicacionTuki(contexto) {
    const fuente = contexto?.ubicacion?.fuente;
    if (fuente === "gps") return "tu ubicación GPS actual";
    if (fuente === "guardada") return "la última ubicación guardada (no GPS actual)";
    return "Plaza San Martín (referencia aproximada)";
}

function respuestaConversacionalTuki(textoNormalizado) {
    const texto = String(textoNormalizado || "").trim();
    const respuesta = (mensaje, lugares = []) => ({
        texto: mensaje,
        lugares,
        contexto: null,
        intencion: null,
        fuenteUbicacion: null,
        exacta: true,
        conversacional: true
    });

    if (/^(hola( tuki)?|buen dia|buenas( tardes| noches)?|hey|que tal)$/.test(texto)) {
        return respuesta(tukiText("tukiHello", "¡Hola! 👋 Soy Tuki, tu asistente para descubrir Puerto Iguazú. ¿Querés que te recomiende qué hacer, dónde comer o qué visitar?"));
    }

    if (/^(gracias|muchas gracias|genial|perfecto|excelente)$/.test(texto)) {
        return respuesta(tukiText("tukiThanks", "¡De nada! Cuando quieras, puedo ayudarte a descubrir otro lugar o armar un plan en Iguazú."));
    }

    if (/^(quien sos|que sos|que haces|para que servis|sos un chatbot)$/.test(texto)) {
        return respuesta(tukiText("tukiWho", "Soy Tuki, el asistente turístico de Iguazú Assist. Puedo ayudarte a encontrar lugares, actividades, comida, información del clima y armar planes para Puerto Iguazú."));
    }

    if (/^(ayuda|que puedo preguntar|que podes hacer|como te uso)$/.test(texto)) {
        return respuesta(tukiText("tukiHelp", "Podés preguntarme qué hacer, dónde comer, qué visitar, qué hay cerca, qué opciones hay con lluvia o pedirme una recomendación para algunas horas."));
    }

    return null;
}

function detectarReferenciaAmbiguaTuki(texto) {
    return /^(y\s+)?(ese|esa|eso|estos|estas|ellos|ellas|ahi|all[ií]|alli|la otra|el otro|cual|cu[aá]l)(\b|\s)/.test(texto) ||
        /\b(esa opcion|ese lugar|la anterior|el anterior|cual de esos|esos|esas|el primero|la primera|el segundo|la segunda|el tercero|la tercera|primer lugar|segunda opcion)\b/.test(texto);
}

function detectarConsultaContextualLugarTuki(texto) {
    const normalizado = normalizarConsultaTuki(texto);
    const tieneReferencia = /\b(ahi|alli|ese lugar|esa opcion|ese sitio)\b/.test(normalizado);
    const consultaActividad = /\b(que|cual(?:es)?)\b.*\b(hacer|actividades?|experiencias?)\b/.test(normalizado);
    const consultaPrecioEntrada = /\b(cuanto|cuesta|costo|precio|sale|tarifa)\b.*\b(entrar|entrada|ingreso)\b/.test(normalizado);
    const consultaDistancia = /\b(lejos|distancia|distante)\b/.test(normalizado);
    return tieneReferencia && (consultaActividad || consultaPrecioEntrada || consultaDistancia);
}

function esSeguimientoTuki(texto) {
    return /^(y\b|ademas\b|tambien\b|otra\b|otro\b|mas\b|algo mas\b|si\b|pero\b|mejor\b|prefiero\b|vamos\b|voy\b|estoy\b|en ese caso\b)/.test(texto);
}

function actualizarMemoriaYResolverSeguimientoTuki(intencion) {
    const texto = intencion.texto;
    const prefiereSinLluvia = /\b(sin lluvia|sin lluvias|no llueve|si no llueve|buen clima|despejado)\b/.test(texto);
    if (prefiereSinLluvia) intencion.lluvia = false;
    const referenciaAmbigua = detectarReferenciaAmbiguaTuki(texto);
    const indiceOrdinal = indiceLugarReferenciadoTuki(texto);
    const ordinalResuelto = indiceOrdinal !== null && tukiMemoriaSesion.lugaresReferenciados.length > 0 &&
        (indiceOrdinal === -1 || indiceOrdinal < tukiMemoriaSesion.lugaresReferenciados.length);
    if (referenciaAmbigua && !ordinalResuelto && (!intencion.interes || intencion.ambigua) && !intencion.ahora && !intencion.cerca && !intencion.consultaHorario) {
        return { intencion, pedirAclaracion: true };
    }

    const esReferenciaOrdinal = indiceOrdinal !== null;
    const esConsultaContextualLugar = detectarConsultaContextualLugarTuki(texto);
    const esSeguimientoLugarSingular = Boolean(
        tukiMemoriaSesion.lugarReferenciaConversacional &&
        intencion.consultaHorario &&
        (intencion.ahora || referenciaAmbigua)
    );
    const esConsultaIndependienteCircuitos = /\bcircuitos?\b/.test(texto) &&
        !esConsultaContextualLugar &&
        !esReferenciaOrdinal;
    const nuevoInteres = intencion.ambigua && !esConsultaIndependienteCircuitos
        ? null
        : intencion.interes;
    const dependeDeReferenciaActiva = esConsultaContextualLugar ||
        esReferenciaOrdinal ||
        esSeguimientoLugarSingular;
    const cambioTema = Boolean(
        nuevoInteres &&
        nuevoInteres !== tukiMemoriaSesion.interes &&
        !dependeDeReferenciaActiva
    );
    if (nuevoInteres) tukiMemoriaSesion.interes = nuevoInteres;

    const companiaExplicita = consultaTukiIncluye(texto, ["pareja", "romantico", "romantica", "novio", "novia", "chicos", "niños", "ninos", "hijos", "nenes", "familia", "familiar", "amigos", "grupo", "solo", "sola"]);
    const presupuestoExplicito = consultaTukiIncluye(texto, ["poco presupuesto", "economico", "economica", "barato", "barata", "gratis", "gratuito", "sin limite", "alto presupuesto", "premium"]);
    const tiempoExplicito = consultaTukiIncluye(texto, ["dos horas", "2 horas", "2 hs", "una hora", "1 hora", "1 hs", "unas horas", "3 horas", "3 hs", "todo el dia", "día completo", "dia completo"]);
    const preferenciaExplicita = companiaExplicita || presupuestoExplicito || tiempoExplicito;

    if (companiaExplicita) tukiMemoriaSesion.compania = intencion.compania;
    if (presupuestoExplicito) tukiMemoriaSesion.presupuesto = intencion.presupuesto;
    if (tiempoExplicito) tukiMemoriaSesion.tiempo = intencion.tiempo;

    const lluviaExplicita = intencion.lluvia || prefiereSinLluvia;
    if (lluviaExplicita) tukiMemoriaSesion.lluvia = intencion.lluvia;

    // Las restricciones situacionales no se arrastran a un tema nuevo.
    if (cambioTema) tukiMemoriaSesion.lluvia = intencion.lluvia ? true : null;

    // Un cambio de tema invalida las referencias conversacionales activas, pero
    // conserva el historial para comparaciones o referencias explícitas posteriores.
    if (cambioTema) {
        tukiMemoriaSesion.lugarReferenciaConversacional = null;
        tukiMemoriaSesion.lugaresReferenciados = [];
    }

    const memoriaTieneTema = Boolean(tukiMemoriaSesion.interes);
    const pideOtrosLugares = /\b(otr[oa]s?\s+(?:tres\s+)?lugares|otr[oa]s?\s+opciones|nuev[oa]s?\s+opciones|nuev[oa]s?\s+lugares|recomenda(?:me)?\s+otr[oa]s?)\b/.test(texto);
    const esReferenciaDeSeguimiento = esSeguimientoTuki(texto) || preferenciaExplicita || intencion.lluvia || intencion.cerca || intencion.consultaHorario || pideOtrosLugares;
    const intencionFinal = { ...intencion };
    if ((!nuevoInteres || pideOtrosLugares) && memoriaTieneTema && esReferenciaDeSeguimiento) {
        intencionFinal.interes = tukiMemoriaSesion.interes;
        intencionFinal.ambigua = false;
    }
    if (!companiaExplicita && tukiMemoriaSesion.compania) intencionFinal.compania = tukiMemoriaSesion.compania;
    if (!presupuestoExplicito && tukiMemoriaSesion.presupuesto) intencionFinal.presupuesto = tukiMemoriaSesion.presupuesto;
    if (!tiempoExplicito && tukiMemoriaSesion.tiempo) intencionFinal.tiempo = tukiMemoriaSesion.tiempo;
    if (!cambioTema && tukiMemoriaSesion.lluvia !== null && !intencion.lluvia) intencionFinal.lluvia = tukiMemoriaSesion.lluvia;

    return { intencion: intencionFinal, pedirAclaracion: false };
}

function aclararReferenciaLugarTuki(intencion, lugares = []) {
    const nombres = lugares.map(lugar => tukiPlaceText(lugar, "nombre", lugar.nombre)).filter(Boolean);
    const opciones = nombres.length ? ` Las opciones anteriores fueron: ${nombres.join(", ")}.` : " No tengo una recomendación anterior concreta para identificarlo.";
    return {
        texto: `¿Cuál lugar querés que revise? No quiero adivinar.${opciones}`,
        lugares,
        contexto: null,
        intencion,
        fuenteUbicacion: null,
        exacta: false,
        conversacional: true
    };
}

function indiceLugarReferenciadoTuki(texto) {
    const ordinal = texto.match(/\b(primer(?:o|a)?|segund[oa]|tercer(?:o|a)?|cuart[oa]|ultim[oa])\b/);
    if (!ordinal) return null;
    return ({ primero: 0, primera: 0, primer: 0, segundo: 1, segunda: 1, tercero: 2, tercera: 2, tercer: 2, cuarto: 3, cuarta: 3, ultimo: -1, ultima: -1 })[ordinal[1]] ?? null;
}

function esNuevaConsultaExplicitaTuki(intencion) {
    return Boolean(
        intencion?.interes &&
        !intencion.ambigua &&
        !intencion.manana &&
        !intencion.cerca &&
        !intencion.consultaHorario &&
        !esSeguimientoTuki(intencion.texto)
    );
}

function puntajeGastoReferenciaTuki(lugar) {
    if (lugar?.gratuito === true) return 0;
    return ({ economico: 1, medio: 2, alto: 3 })[lugar?.nivelGasto] ?? null;
}

function resolverReferenciaLugarTuki(intencion, contexto) {
    const lugares = tukiMemoriaSesion.lugaresReferenciados;
    const historial = tukiMemoriaSesion.historialRecomendaciones || [];
    const lugarConversacional = tukiMemoriaSesion.lugarReferenciaConversacional;
    const texto = intencion.texto;
    const indice = indiceLugarReferenciadoTuki(texto);
    const tieneReferenciaExplicita = /\b(ahi|alli|ese lugar|esa opcion|ese sitio)\b/.test(texto);
    const referenciaDemostrativa = detectarReferenciaAmbiguaTuki(texto) || /\b(ese lugar|esa opcion|esos lugares|de esos)\b/.test(texto);
    const consultaMasCercano = intencion.cerca && /\b(cual|cuales|queda|quedan|mas cerca|cercano)\b/.test(texto);
    const consultaComparativaPrecio = intencion.consultaPrecio && /\b(mas barato|mas economico|cuesta menos|mas caro)\b/.test(texto);
    const consultaActividadEnLugar = detectarConsultaContextualLugarTuki(texto) && /\b(hacer|actividad|actividades|experiencia|experiencias)\b/.test(texto);
    const consultaCircuitosEnLugar = /\bcircuitos?\b/.test(texto) && Boolean(lugarConversacional || lugares.length);
    const consultaPrecioEntradaEnLugar = intencion.consultaPrecio && /\b(entrar|entrada|ingreso)\b/.test(texto) && (tieneReferenciaExplicita || Boolean(lugarConversacional));
    const consultaDistanciaLugar = intencion.cerca && /\b(lejos|distancia|distante)\b/.test(texto) && (tieneReferenciaExplicita || Boolean(lugarConversacional));
    const consultaEstadoLugar = intencion.consultaHorario && /\b(abierto|abierta|abre|cerrado|cerrada|horario|puedo ir)\b/.test(texto) &&
        !buscarLugarMencionadoTuki(texto);
    const consultaDisponibilidadManana = intencion.manana && (
        /\b(puedo ir|se puede ir|esta abierto|abierto)\b/.test(texto) || (lugares.length > 0 && esSeguimientoTuki(texto))
    );

    if (consultaActividadEnLugar || consultaCircuitosEnLugar || consultaPrecioEntradaEnLugar) {
        const candidatos = lugares.length > 0 ? lugares : (lugarConversacional ? [lugarConversacional] : []);
        if (candidatos.length !== 1) {
            return {
                ...aclararReferenciaLugarTuki(intencion, candidatos),
                contexto,
                preservarReferenciasTuki: true
            };
        }

        const lugar = candidatos[0];
        if (consultaPrecioEntradaEnLugar) {
            const precio = lugar.precio || {};
            if (lugar.gratuito === true || precio.estado === "gratuito") {
                return {
                    texto: `Según mi catálogo, ${tukiPlaceText(lugar, "nombre", lugar.nombre)}: la entrada figura como gratuita.`,
                    lugares: [lugar], contexto, intencion, fuenteUbicacion: null, exacta: true, preservarReferenciasTuki: true
                };
            }
            if (!precioTukiEstaConfirmado(lugar)) {
                return {
                    texto: construirAvisoPrecioNoConfirmadoTuki(lugar),
                    lugares: [lugar], contexto, intencion, fuenteUbicacion: null, exacta: false, preservarReferenciasTuki: true
                };
            }
            const detallePrecio = precio.texto || lugar.precioTexto || (
                precio.monto !== null && precio.monto !== undefined && Number.isFinite(Number(precio.monto))
                    ? `${precio.moneda || ""} ${precio.monto}${precio.unidad ? ` por ${precio.unidad}` : ""}`.trim()
                    : "El catálogo registra tarifas confirmadas y variables."
            );
            const fuentePrecio = precio.fuente || precio.fuenteUrl;
            const montoConfirmado = precio.monto !== null && precio.monto !== undefined && precio.monto !== "" && Number.isFinite(Number(precio.monto));
            return {
                texto: `Según mi catálogo, ${tukiPlaceText(lugar, "nombre", lugar.nombre)}: ${detallePrecio}${fuentePrecio ? ` Fuente: ${fuentePrecio}` : ""}`,
                lugares: [lugar], contexto, intencion, fuenteUbicacion: null, exacta: Boolean(precio.texto || lugar.precioTexto || montoConfirmado), preservarReferenciasTuki: true
            };
        }

        const descripcion = tukiPlaceText(lugar, "descripcion", lugar.descripcion);
        return {
            texto: descripcion
                ? `En ${tukiPlaceText(lugar, "nombre", lugar.nombre)}: ${descripcion}`
                : `No tengo información confirmada sobre actividades o circuitos de ${tukiPlaceText(lugar, "nombre", lugar.nombre)} en el catálogo.`,
            lugares: [lugar], contexto, intencion, fuenteUbicacion: null, exacta: Boolean(descripcion), preservarReferenciasTuki: true
        };
    }

    if (consultaDistanciaLugar) {
        const candidatos = lugares.length > 0 ? lugares : (lugarConversacional ? [lugarConversacional] : []);
        if (candidatos.length !== 1) {
            return {
                ...aclararReferenciaLugarTuki(intencion, candidatos),
                contexto,
                preservarReferenciasTuki: true
            };
        }
        const lugar = candidatos[0];
        const coordenadasLugar = lugar.coordenadas;
        const ubicacion = contexto?.ubicacion;
        const coordenadasOrigen = ubicacion?.coords;
        if (!coordenadasLugar || !Number.isFinite(Number(coordenadasLugar.lat)) || !Number.isFinite(Number(coordenadasLugar.lng))) {
            return {
                texto: `No tengo coordenadas confirmadas para calcular la distancia hasta ${tukiPlaceText(lugar, "nombre", lugar.nombre)}.`,
                lugares: [lugar], contexto, intencion, fuenteUbicacion: null, exacta: false, preservarReferenciasTuki: true
            };
        }
        if (ubicacion?.fuente !== "gps" || !coordenadasOrigen || !Number.isFinite(Number(coordenadasOrigen.lat)) || !Number.isFinite(Number(coordenadasOrigen.lng))) {
            return {
                texto: `No puedo confirmar si ${tukiPlaceText(lugar, "nombre", lugar.nombre)} queda lejos sin una ubicación GPS actual fiable. La referencia disponible es aproximada o guardada.`,
                lugares: [lugar], contexto, intencion, fuenteUbicacion: null, exacta: false, preservarReferenciasTuki: true
            };
        }
        const distancia = calcularDistanciaKm(Number(coordenadasOrigen.lat), Number(coordenadasOrigen.lng), Number(coordenadasLugar.lat), Number(coordenadasLugar.lng));
        return {
            texto: `${tukiPlaceText(lugar, "nombre", lugar.nombre)} queda a unos ${formatearDistancia(distancia)} de tu ubicación GPS actual.`,
            lugares: [{ ...lugar, distanciaTuki: distancia }], contexto, intencion,
            fuenteUbicacion: "tu ubicación GPS actual", exacta: true, preservarReferenciasTuki: true
        };
    }

    if (consultaMasCercano) {
        const pideOriginal = /\b(original(?:es|mente)?|primer[ao]s?)\b/.test(texto);
        let listaComparar = lugares;

        if (pideOriginal && historial.length > 0) {
            listaComparar = historial[0];
        } else if (historial.length > 1 && /\b(esos lugares|de esos)\b/.test(texto) && !pideOriginal) {
            return {
                texto: "Tengo más de una lista de recomendaciones anteriores en esta conversación. ¿A cuál de ellas te referís para comparar la cercanía?",
                lugares: [],
                contexto,
                intencion,
                fuenteUbicacion: null,
                exacta: false,
                conversacional: true,
                preservarReferenciasTuki: true
            };
        } else if (historial.length > 0) {
            listaComparar = historial.at(-1);
        }

        const origen = contexto?.origenCoords || contexto?.ubicacion?.coords || CONFIG_APP.coordenadasCentro;
        if (listaComparar.length < 2 || !origen || !listaComparar.every(lugar => lugar.coordenadas && Number.isFinite(lugar.coordenadas.lat) && Number.isFinite(lugar.coordenadas.lng))) {
            return {
                ...aclararReferenciaLugarTuki(intencion, listaComparar),
                preservarReferenciasTuki: true
            };
        }
        const ordenados = listaComparar.map(lugar => ({
            lugar,
            distancia: calcularDistanciaKm(origen.lat, origen.lng, lugar.coordenadas.lat, lugar.coordenadas.lng)
        })).sort((a, b) => a.distancia - b.distancia);
        const masCercano = ordenados[0];
        const referenciaUbicacion = textoFuenteUbicacionTuki(contexto);
        const fuenteUbicacion = referenciaUbicacion;
        const nombreMasCercano = tukiPlaceText(masCercano.lugar, "nombre", masCercano.lugar.nombre);
        const distTexto = formatearDistancia(masCercano.distancia);
        const cantLugares = listaComparar.length === 3 ? "tres" : String(listaComparar.length);
        const textoRespuesta = pideOriginal
            ? `De los ${cantLugares} lugares originales, el más cercano es ${nombreMasCercano}, a unos ${distTexto} de ${referenciaUbicacion}. (${nombreMasCercano} es la opción más cercana entre las recomendaciones anteriores).`
            : `${nombreMasCercano} es la opción más cercana entre las recomendaciones anteriores (${distTexto} desde ${referenciaUbicacion}).`;

        return {
            texto: textoRespuesta,
            lugares: [{ ...masCercano.lugar, distanciaTuki: masCercano.distancia }],
            contexto,
            intencion,
            fuenteUbicacion,
            exacta: true,
            preservarReferenciasTuki: true
        };
    }

    if (consultaComparativaPrecio) {
        const indiceReal = indice === -1 ? lugares.length - 1 : indice;
        if (indiceReal === null || indiceReal < 0 || indiceReal >= lugares.length || lugares.length < 2) {
            return aclararReferenciaLugarTuki(intencion, lugares);
        }
        const objetivo = lugares[indiceReal];
        const otros = lugares.filter((_, posicion) => posicion !== indiceReal);
        const gastoObjetivo = puntajeGastoReferenciaTuki(objetivo);
        const gastosOtros = otros.map(puntajeGastoReferenciaTuki);
        if (gastoObjetivo === null || gastosOtros.some(gasto => gasto === null)) {
            return {
                texto: `No tengo niveles de gasto comparables para confirmar si ${tukiPlaceText(objetivo, "nombre", objetivo.nombre)} cuesta menos que las otras opciones. ¿Querés que compare otro par de lugares o preferís consultar un precio confirmado?`,
                lugares: [objetivo], contexto, intencion, fuenteUbicacion: null, exacta: false, preservarReferenciasTuki: true
            };
        }
        const esMasBarato = gastoObjetivo < Math.min(...gastosOtros);
        const respuestaPrecio = /mas caro/.test(texto)
            ? (gastoObjetivo > Math.max(...gastosOtros) ? "sí figura como la opción de mayor gasto" : "no figura como más cara que todas las demás")
            : (esMasBarato ? "sí figura como la opción de menor gasto" : "no figura como más barata que todas las demás");
        return {
            texto: `Según los niveles de gasto del catálogo, ${tukiPlaceText(objetivo, "nombre", objetivo.nombre)} ${respuestaPrecio}.`,
            lugares: [objetivo], contexto, intencion, fuenteUbicacion: null, exacta: true, preservarReferenciasTuki: true
        };
    }

    if (consultaDisponibilidadManana) {
        if (!lugares.length) return aclararReferenciaLugarTuki(intencion, lugares);
        const disponibles = lugares.filter(lugar => window.estaDisponibleDurantePlan(lugar, contexto));
        return {
            texto: disponibles.length
                ? `Según los horarios y la disponibilidad del catálogo para mañana, podés considerar ${disponibles.map(lugar => tukiPlaceText(lugar, "nombre", lugar.nombre)).join(", ")}.`
                : "Las recomendaciones anteriores no figuran disponibles para mañana según los horarios y la disponibilidad del catálogo.",
            lugares: disponibles,
            contexto,
            intencion,
            fuenteUbicacion: null,
            exacta: disponibles.length > 0,
            preservarReferenciasTuki: true
        };
    }

    if (consultaEstadoLugar || referenciaDemostrativa || indice !== null) {
        let indiceReal = indice === -1 ? lugares.length - 1 : indice;
        if (indiceReal === null && lugares.length === 1) indiceReal = 0;
        if (indiceReal === null || indiceReal < 0 || indiceReal >= lugares.length) {
            return aclararReferenciaLugarTuki(intencion, lugares);
        }
        const lugar = lugares[indiceReal];
        if (!consultaEstadoLugar) {
            return {
                texto: `Entiendo que te referís a ${tukiPlaceText(lugar, "nombre", lugar.nombre)}. ¿Qué querés saber sobre ese lugar?`,
                lugares: [lugar], contexto, intencion, fuenteUbicacion: null, exacta: false, conversacional: true
            };
        }
        const disponibilidad = obtenerEstadoDisponibilidad(lugar, contexto.horaNumero, contexto.diaSemana);
        return {
            texto: `${tukiPlaceText(lugar, "nombre", lugar.nombre)}: ${lugar.horario || "No tengo un horario confirmado"}. ${disponibilidad.texto}`,
            lugares: [lugar], contexto, intencion, fuenteUbicacion: null, exacta: Boolean(disponibilidad.abierto !== undefined)
        };
    }

    return null;
}

const TUKI_PALABRAS_GENERICAS_LUGAR = new Set([
    "iguazu", "puerto", "misiones", "argentina",
    "restaurant", "restaurante", "comunidad", "centro", "central",
    "hotel", "parque", "paseo", "sendero", "museo", "casino",
    "nacional", "parque nacional", "natural", "reserva", "experiencia",
    "actividad", "actividades", "salto", "visita",
    "plaza", "calle", "avenida", "costanera", "parada",
    "taxis", "remises", "linea", "colectivo", "traslados", "aeropuerto",
    "night", "club", "disco", "lounge", "bar", "shopping", "mall"
]);

function generarVariantesNombreLugarTuki(nombreOriginal) {
    const variantes = new Set();
    const completo = normalizarConsultaTuki(nombreOriginal);
    if (completo.length >= 5) variantes.add(completo);

    // 1. Sin texto entre paréntesis: ej. "Güirá Oga (Casa de los Pájaros)" -> "guira oga"
    const sinParentesis = normalizarConsultaTuki(String(nombreOriginal || "").replace(/\(.*?\)/g, ""));
    if (sinParentesis.length >= 5) variantes.add(sinParentesis);

    // 2. Sin año de fundación/identificación (ej. "La Rueda 1975" -> "la rueda")
    const sinAnio = normalizarConsultaTuki(sinParentesis.replace(/\b(19\d\d|20\d\d)\b/g, ""));
    if (sinAnio.length >= 5) variantes.add(sinAnio);

    // 3. Sin prefijo o sufijo geográfico ("iguazú", "puerto iguazú", etc.)
    const sinGeo = normalizarConsultaTuki(
        sinAnio
            .replace(/\bpuerto iguazu\b/g, "")
            .replace(/\bdel iguazu\b/g, "")
            .replace(/\bde iguazu\b/g, "")
            .replace(/\biguazu\b/g, "")
    );
    if (sinGeo.length >= 4 && !TUKI_PALABRAS_GENERICAS_LUGAR.has(sinGeo)) {
        variantes.add(sinGeo);
    }

    // 4. Sin sufijos de rubro o establecimiento comunes
    const sinRubro = normalizarConsultaTuki(
        sinGeo
            .replace(/\b(restaurant|restaurante|trattoria|cerveceria|terraza|hotel|resort|shopping mall|disco|lounge|night club|bar)\b/g, "")
    );
    if (sinRubro.length >= 4 && !TUKI_PALABRAS_GENERICAS_LUGAR.has(sinRubro)) {
        variantes.add(sinRubro);
    }

    return Array.from(variantes);
}

function buscarLugarMencionadoTuki(textoConsulta, listaLugares = lugaresReales) {
    const texto = normalizarConsultaTuki(textoConsulta);
    if (!texto || texto.length < 3 || !Array.isArray(listaLugares)) return null;

    const variantesPorLugar = listaLugares.map(lugar => ({
        lugar,
        variantes: generarVariantesNombreLugarTuki(lugar?.nombre)
    }));

    // Pasada 1: variantes multi-palabra (con al menos un espacio)
    for (const { lugar, variantes } of variantesPorLugar) {
        for (const variante of variantes) {
            if (!variante.includes(" ")) continue;
            const patron = new RegExp(`(^|\\s)${variante}(\\s|$)`);
            if (patron.test(texto)) {
                return lugar;
            }
        }
    }

    // Pasada 2: variantes mono-palabra
    for (const { lugar, variantes } of variantesPorLugar) {
        for (const variante of variantes) {
            if (variante.includes(" ")) continue;
            const patron = new RegExp(`(^|\\s)${variante}(\\s|$)`);
            if (patron.test(texto)) {
                return lugar;
            }
        }
    }

    return null;
}

function esActividadTuristicaTuki(lugar) {
    return window.PlanificadorAPI.esLugarValidoParaItinerario(lugar) && TUKI_CATEGORIAS_TURISTICAS.includes(lugar.categoria);
}

function respuestaPlanificadorNoDisponibleTuki(intencion, contexto) {
    return {
        texto: "El planificador inteligente todavía no está disponible. Probá nuevamente en unos segundos.",
        lugares: [],
        contexto,
        intencion,
        fuenteUbicacion: null,
        exacta: false
    };
}

function precioTukiEstaConfirmado(lugar) {
    const montoValido = lugar?.precio?.monto !== null && lugar?.precio?.monto !== undefined && lugar?.precio?.monto !== "" &&
        Number.isFinite(Number(lugar.precio.monto));
    const tarifasValidas = lugar?.precio?.tarifas && typeof lugar.precio.tarifas === "object" && Object.keys(lugar.precio.tarifas).length > 0;
    return lugar?.precio?.estado === "confirmado" && (
        montoValido || tarifasValidas
    );
}

function construirAvisoPrecioNoConfirmadoTuki(lugar) {
    return `No tengo un precio actualizado confirmado para ${tukiPlaceText(lugar, "nombre", lugar.nombre)}. Te recomiendo verificar la tarifa y las condiciones en la fuente oficial antes de ir.`;
}

function obtenerOpcionesComidaTuki(intencion, contexto, soloEconomicas = false, filtrarDisponibilidad = true) {
    const origen = contexto?.origenCoords || contexto?.ubicacion?.coords || CONFIG_APP.coordenadasCentro;
    return lugaresReales
        .filter(esActividadTuristicaTuki)
        .filter(lugar => lugar.categoria === "comida")
        .filter(lugar => !soloEconomicas || lugar.nivelGasto === "economico" || lugar.gratuito === true)
        .filter(lugar => !filtrarDisponibilidad || window.estaDisponibleDurantePlan(lugar, contexto))
        .filter(lugar => lugar.aptoPara && lugar.aptoPara.includes(intencion.compania))
        .map(lugar => ({ lugar, distancia: calcularDistanciaKm(origen.lat, origen.lng, lugar.coordenadas.lat, lugar.coordenadas.lng) }))
        .sort((a, b) => a.distancia - b.distancia)
        .slice(0, 3)
        .map(item => ({ ...item.lugar, distanciaTuki: item.distancia }));
}

function ejecutarConClimaTuki(lluviaForzada, callback) {
    const planificador = window.PlanificadorAPI;
    if (!planificador || !lluviaForzada || planificador.climaActual.lluvia) return callback();

    const climaAnterior = { ...planificador.climaActual };
    planificador.climaActual = {
        ...planificador.climaActual,
        estado: "listo",
        descripcion: "Escenario con lluvia",
        lluvia: true,
        icono: "🌧️"
    };

    try {
        return callback();
    } finally {
        planificador.climaActual = climaAnterior;
    }
}

function obtenerRecomendacionesAmpliasTuki(intencion, contexto) {
    return lugaresReales
        .filter(esActividadTuristicaTuki)
        .filter(lugar => !intencion.lluvia || lugar.alAireLibre !== true)
        .filter(lugar => window.estaDisponibleDurantePlan(lugar, contexto))
        .filter(lugar => window.PlanificadorAPI.esCompatibleConPresupuesto(lugar, intencion.presupuesto))
        .filter(lugar => lugar.aptoPara && lugar.aptoPara.includes(intencion.compania))
        .map(lugar => ({
            lugar,
            puntaje: window.calcularPuntaje(lugar, contexto, intencion.compania, lugar.categoria)
        }))
        .sort((a, b) => b.puntaje - a.puntaje)
        .slice(0, 3)
        .map(item => item.lugar);
}

function obtenerRecomendacionesCercanasTuki(intencion, contexto) {
    const origen = contexto?.origenCoords || contexto?.ubicacion?.coords || CONFIG_APP.coordenadasCentro;

    return lugaresReales
        .filter(esActividadTuristicaTuki)
        .filter(lugar => lugar.coordenadas && typeof lugar.coordenadas.lat === "number")
        .filter(lugar => !intencion.lluvia || lugar.alAireLibre !== true)
        .filter(lugar => window.estaDisponibleDurantePlan(lugar, contexto))
        .filter(lugar => window.PlanificadorAPI.esCompatibleConPresupuesto(lugar, intencion.presupuesto))
        .filter(lugar => lugar.aptoPara && lugar.aptoPara.includes(intencion.compania))
        .map(lugar => ({
            lugar,
            distancia: calcularDistanciaKm(origen.lat, origen.lng, lugar.coordenadas.lat, lugar.coordenadas.lng)
        }))
        .filter(item => item.distancia <= 10)
        .sort((a, b) => a.distancia - b.distancia)
        .slice(0, 3)
        .map(item => ({ ...item.lugar, distanciaTuki: item.distancia }));
}

const TUKI_ZONA_AGENDA = "America/Argentina/Buenos_Aires";

function partesFechaAgendaTuki(fecha) {
    const partes = new Intl.DateTimeFormat("en-CA", {
        timeZone: TUKI_ZONA_AGENDA,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23"
    }).formatToParts(new Date(fecha));
    return Object.fromEntries(partes.map(parte => [parte.type, Number(parte.value)]));
}

function medianocheAgendaTuki(anio, mes, dia) {
    let instante = Date.UTC(anio, mes - 1, dia);
    for (let intento = 0; intento < 3; intento += 1) {
        const partes = partesFechaAgendaTuki(instante);
        const representado = Date.UTC(partes.year, partes.month - 1, partes.day, partes.hour, partes.minute, partes.second);
        const deseado = Date.UTC(anio, mes - 1, dia);
        instante += deseado - representado;
    }
    return instante;
}

function intervaloAgendaTuki(periodo, ahora = new Date()) {
    const partes = partesFechaAgendaTuki(ahora);
    const inicioHoy = medianocheAgendaTuki(partes.year, partes.month, partes.day);
    const diaActual = new Date(Date.UTC(partes.year, partes.month - 1, partes.day)).getUTCDay();
    const siguienteDia = (dias) => {
        const fecha = new Date(Date.UTC(partes.year, partes.month - 1, partes.day + dias));
        return medianocheAgendaTuki(fecha.getUTCFullYear(), fecha.getUTCMonth() + 1, fecha.getUTCDate());
    };

    if (periodo === "hoy") return { desde: inicioHoy, hasta: siguienteDia(1), etiqueta: "hoy" };
    if (periodo === "manana") return { desde: siguienteDia(1), hasta: siguienteDia(2), etiqueta: "mañana" };
    if (periodo === "noche") return { desde: inicioHoy + 18 * 60 * 60 * 1000, hasta: siguienteDia(1) + 5 * 60 * 60 * 1000, etiqueta: "esta noche" };
    if (periodo === "fin_de_semana") {
        const diasHastaSabado = diaActual === 0 ? -1 : diaActual === 6 ? 0 : 6 - diaActual;
        const inicio = siguienteDia(diasHastaSabado);
        return { desde: inicio, hasta: siguienteDia(diasHastaSabado + 2), etiqueta: "este fin de semana" };
    }
    return { desde: new Date(ahora).getTime(), hasta: new Date(ahora).getTime() + 14 * 24 * 60 * 60 * 1000, etiqueta: "próximamente" };
}

async function cargarAgendaParaTuki() {
    if (tukiAgendaPromise) return tukiAgendaPromise;
    if (!window.AgendaEventos?.cargarAgenda) {
        tukiAgendaError = { codigo: "MOTOR_NO_DISPONIBLE" };
        return { ok: false, eventos: [], error: tukiAgendaError };
    }
    tukiAgendaPromise = window.AgendaEventos.cargarAgenda({ base: document.baseURI })
        .then(resultado => {
            if (!resultado.ok) {
                tukiAgendaError = resultado.error || { codigo: "AGENDA_NO_CARGADA" };
                tukiAgendaEventos = [];
                return resultado;
            }
            tukiAgendaError = null;
            tukiAgendaEventos = Array.isArray(resultado.eventos) ? resultado.eventos : [];
            return resultado;
        })
        .catch(error => {
            tukiAgendaError = error;
            tukiAgendaEventos = [];
            return { ok: false, eventos: [], error };
        });
    return tukiAgendaPromise;
}

function eventoCoincideParqueTuki(evento) {
    const lugar = evento?.lugar && typeof evento.lugar === "object" ? evento.lugar : {};
    const texto = normalizarConsultaTuki([
        evento?.titulo,
        evento?.descripcion,
        lugar.nombre,
        lugar.direccion
    ].filter(Boolean).join(" "));
    return texto.includes("parque nacional") || texto.includes("parque iguazu");
}

function consultarAgendaTuki(intencion, ahora = new Date()) {
    if (tukiAgendaError) {
        const sinConexion = typeof navigator !== "undefined" && navigator.onLine === false;
        return {
            texto: sinConexion
                ? "No pude consultar la agenda sin conexión. Cuando recuperes señal, podés abrir Agenda y volver a intentarlo."
                : "No pude consultar la agenda local en este momento. El resto de mis recomendaciones turísticas sigue disponible.",
            eventos: [], contexto: null, intencion, exacta: false, error: tukiAgendaError
        };
    }
    const publicos = window.AgendaEventos.obtenerEventosPublicos(tukiAgendaEventos, ahora);
    const intervalo = intervaloAgendaTuki(intencion.agendaPeriodo, ahora);
    let eventos = intencion.agendaPeriodo === "proximos"
        ? publicos
        : window.AgendaEventos.filtrarPorFecha(publicos, new Date(intervalo.desde).toISOString(), new Date(intervalo.hasta).toISOString());
    if (intencion.agendaCategoria) eventos = window.AgendaEventos.filtrarPorCategoria(eventos, intencion.agendaCategoria);
    if (intencion.agendaParque) eventos = eventos.filter(eventoCoincideParqueTuki);
    eventos = window.AgendaEventos.ordenarPorInicio(eventos).slice(0, 5);
    if (!eventos.length) {
        return {
            texto: `No tengo eventos confirmados cargados en la Agenda para ${intervalo.etiqueta}. Eso se refiere a la agenda de la aplicación, no a que no haya actividades en toda la ciudad. También podés explorar los atractivos turísticos permanentes.`,
            eventos: [], contexto: null, intencion, exacta: false
        };
    }
    return {
        texto: `Encontré ${eventos.length === 1 ? "un evento confirmado" : `${eventos.length} eventos confirmados`} para ${intervalo.etiqueta}. Te dejo los datos y la fuente original:`,
        eventos, contexto: null, intencion, exacta: true
    };
}

function resolverConsultaTukiInterna(consulta, opciones = {}) {
    const intencionInicial = interpretarConsultaTuki(consulta);
    const conversacional = respuestaConversacionalTuki(intencionInicial.texto);
    if (conversacional) return conversacional;

    if (intencionInicial.esAgenda) return consultarAgendaTuki(intencionInicial, opciones.ahora || new Date());

    if (/\bparque nacional\b/.test(intencionInicial.texto) && !/\biguazu\b/.test(intencionInicial.texto)) {
        return {
            texto: "¿Te referís al Parque Nacional Iguazú? Si buscás otro parque nacional, indicame cuál.",
            lugares: [],
            contexto: null,
            intencion: intencionInicial,
            fuenteUbicacion: null,
            exacta: false,
            conversacional: true
        };
    }

    const consultaContextual = detectarConsultaContextualLugarTuki(intencionInicial.texto) ||
        (/\bcircuitos?\b/.test(intencionInicial.texto) && Boolean(tukiMemoriaSesion.lugarReferenciaConversacional || tukiMemoriaSesion.lugaresReferenciados.length));
    const consultaIndependiente = !consultaContextual && !esSeguimientoTuki(intencionInicial.texto) && (
        (intencionInicial.interes && !intencionInicial.ambigua) || intencionInicial.cerca
    );
    if (consultaIndependiente && !buscarLugarMencionadoTuki(intencionInicial.texto)) {
        tukiMemoriaSesion.lugarReferenciaConversacional = null;
    }

    const { intencion, pedirAclaracion } = actualizarMemoriaYResolverSeguimientoTuki(intencionInicial);
    if (pedirAclaracion) {
        return aclararReferenciaLugarTuki(intencion, tukiMemoriaSesion.lugaresReferenciados);
    }

    const contexto = construirContextoTuki(intencion);
    const respuestaReferencia = resolverReferenciaLugarTuki(intencion, contexto);
    if (respuestaReferencia) return respuestaReferencia;

    const consultaEntradaCataratas = intencion.consultaPrecio &&
        consultaTukiIncluye(intencion.texto, ["cataratas"]) &&
        consultaTukiIncluye(intencion.texto, ["entrar", "entrada", "ingreso"]);
    const lugarMencionado = consultaEntradaCataratas
        ? lugaresReales.find(lugar => lugar.nombre === "Parque Nacional Iguazú")
        : buscarLugarMencionadoTuki(intencion.texto) || (
            intencion.consultaPrecio && consultaTukiIncluye(intencion.texto, ["cataratas", "tren ecologico", "tren ecológico"])
                ? lugaresReales.find(lugar => lugar.nombre === "Parque Nacional Iguazú")
                : null
        );

    if (lugarMencionado) {
        const disponibilidad = obtenerEstadoDisponibilidad(lugarMencionado, contexto.horaNumero, contexto.diaSemana);
        const horario = lugarMencionado.horario || "No tengo un horario confirmado";
        const precio = lugarMencionado.precio?.texto || lugarMencionado.precioTexto || "No tengo un precio confirmado";
        if (intencion.consultaPrecio && !precioTukiEstaConfirmado(lugarMencionado)) {
            return {
                texto: construirAvisoPrecioNoConfirmadoTuki(lugarMencionado),
                lugares: [lugarMencionado],
                contexto,
                intencion,
                fuenteUbicacion: null,
                exacta: false
            };
        }
        const datoPrincipal = intencion.consultaPrecio
            ? `El precio informado es: ${precio}. Fuente oficial: ${lugarMencionado.precio.fuente || "consultar sitio oficial"}.`
            : intencion.consultaHorario
                ? `El horario informado es: ${horario}. ${disponibilidad.texto}.`
                : `${tukiPlaceText(lugarMencionado, "descripcion", lugarMencionado.descripcion)}`;

        return {
            texto: `Según mi catálogo, ${tukiPlaceText(lugarMencionado, "nombre", lugarMencionado.nombre)}: ${datoPrincipal}`,
            lugares: [lugarMencionado],
            contexto,
            intencion,
            fuenteUbicacion: null,
            exacta: true
        };
    }

    const planificador = window.PlanificadorAPI;
    const planificadorDisponible = Boolean(
        planificador &&
        typeof planificador.esLugarValidoParaItinerario === "function" &&
        typeof planificador.esCompatibleConPresupuesto === "function" &&
        typeof planificador.construirPlanConFallback === "function"
    );
    if (!planificadorDisponible) return respuestaPlanificadorNoDisponibleTuki(intencion, contexto);

    if (intencion.interes === "comida") {
        const comida = obtenerOpcionesComidaTuki(intencion, contexto, intencion.presupuesto === "economico");
        const referencia = textoFuenteUbicacionTuki(contexto);
        if (comida.length > 0) {
            return {
                texto: `${intencion.presupuesto === "economico"
                    ? "Encontré estas opciones gastronómicas económicas o accesibles confirmadas en el catálogo:"
                    : "Encontré estas opciones gastronómicas compatibles en el catálogo:"} Las ordené por distancia desde ${referencia}.`,
                lugares: comida,
                contexto,
                intencion,
                fuenteUbicacion: referencia,
                exacta: true
            };
        }

        const alternativasComida = obtenerOpcionesComidaTuki(intencion, contexto, false, false);
        const aviso = intencion.presupuesto === "economico"
            ? "No encontré restaurantes con precio económico confirmado cerca. El catálogo solo tiene opciones gastronómicas de precio medio o superior; te las muestro como alternativa, no como opciones económicas."
            : "No encontré una opción gastronómica compatible y disponible en este momento.";
        return {
            texto: alternativasComida.length ? `${aviso} Las ordené por distancia desde ${referencia}.` : aviso,
            lugares: alternativasComida,
            contexto,
            intencion,
            fuenteUbicacion: alternativasComida.length ? referencia : null,
            exacta: false
        };
    }

    if (intencion.cerca) {
        const lugares = obtenerRecomendacionesCercanasTuki(intencion, contexto);
        if (lugares.length > 0) {
            const referencia = textoFuenteUbicacionTuki(contexto);
            return {
                texto: `Tomé ${referencia} como referencia. Estas son las mejores opciones cercanas y disponibles que tengo confirmadas:`,
                lugares,
                contexto,
                intencion,
                fuenteUbicacion: referencia,
                exacta: true
            };
        }
    }

    if (!intencion.interes && (intencion.ahora || intencion.consultaHorario)) {
        const lugares = obtenerRecomendacionesAmpliasTuki(intencion, contexto);
        if (lugares.length > 0) {
            const referencia = textoFuenteUbicacionTuki(contexto);
            const mensaje = intencion.lluvia
                ? "Para este momento y con lluvia, prioricé lugares cubiertos que figuran disponibles en el catálogo."
                : "Estas opciones figuran disponibles para este momento en mi catálogo:";
            return {
                texto: `${mensaje} Consideré ${referencia} al ordenar por distancia.`,
                lugares,
                contexto,
                intencion,
                fuenteUbicacion: referencia,
                exacta: true
            };
        }
    }

	    const interes = intencion.interes || "actividades";

	    const resultado = ejecutarConClimaTuki(intencion.lluvia, () => planificador.construirPlanConFallback({
	        interes,
	        tiempo: intencion.tiempo,
	        compania: intencion.compania,
	        presupuesto: intencion.presupuesto,
	        limiteHoras: typeof planificador.horasDisponibles === "function"
	            ? planificador.horasDisponibles(intencion.tiempo)
	            : undefined,
	        ahora: contexto
	    }));

	    if (!resultado || !Array.isArray(resultado.lugares)) {
	        throw new Error("El planificador devolvió un resultado inválido.");
	    }

	    const adaptacion = resultado.adaptacion ?? { activa: false, mensaje: "" };

	    if (resultado.lugares.length === 0) {
        if (esNuevaConsultaExplicitaTuki(intencionInicial)) {
            tukiMemoriaSesion.lugarReferenciaConversacional = null;
            tukiMemoriaSesion.lugaresReferenciados = [];
            tukiMemoriaSesion.historialRecomendaciones = [];
        }
	        const mensaje = adaptacion.mensaje || "No encontré opciones compatibles con esos criterios.";
        return {
	            texto: mensaje,
            lugares: [],
	            contexto: resultado.contextoPlan || contexto,
            intencion,
            fuenteUbicacion: null,
            exacta: false,
	            adaptacion
        };
    }

    let textoRespuesta = "Encontré estas propuestas en el catálogo de Iguazú.";
    if (intencion.lluvia) {
        textoRespuesta = "Si llueve, conviene priorizar opciones cubiertas. Estas son las alternativas válidas que encontré:";
    } else if (intencion.manana) {
        textoRespuesta = `Para mañana desde las ${resultado.contextoPlan.horaTexto} hs, te recomiendo estas opciones:`;
    } else if (interes === "comida") {
        textoRespuesta = `Para comer, encontré estas opciones compatibles desde las ${resultado.contextoPlan.horaTexto} hs:`;
    } else if (interes === "noche") {
        textoRespuesta = `Para disfrutar la noche, estas propuestas figuran compatibles desde las ${resultado.contextoPlan.horaTexto} hs:`;
    } else if (intencion.ambigua) {
        textoRespuesta = "No pude identificar una condición exacta en tu pregunta. Igual, te propongo estas experiencias válidas para empezar:";
    }

	    if (adaptacion.activa && adaptacion.mensaje) {
	        textoRespuesta += ` ${adaptacion.mensaje}`;
    }
    const referencia = textoFuenteUbicacionTuki(contexto);
    textoRespuesta += ` Consideré ${referencia} al ordenar por distancia.`;

    return {
        texto: textoRespuesta,
        lugares: resultado.lugares.slice(0, 3),
        contexto: resultado.contextoPlan,
        intencion,
        fuenteUbicacion: referencia,
	        exacta: !adaptacion.activa && !intencion.ambigua
    };
}

function resolverConsultaTuki(consulta, opciones = {}) {
    const respuesta = resolverConsultaTukiInterna(consulta, opciones);
    if (respuesta?.preservarReferenciasTuki) {
        const { preservarReferenciasTuki, ...respuestaPublica } = respuesta;
        return respuestaPublica;
    }
    const lugares = Array.isArray(respuesta?.lugares) ? respuesta.lugares : [];
    if (lugares.length > 1) {
        tukiMemoriaSesion.lugaresReferenciados = [...lugares];
        if (!Array.isArray(tukiMemoriaSesion.historialRecomendaciones)) {
            tukiMemoriaSesion.historialRecomendaciones = [];
        }
        tukiMemoriaSesion.historialRecomendaciones.push([...lugares]);
    } else if (lugares.length === 1) {
        tukiMemoriaSesion.lugarReferenciaConversacional = lugares[0];
        tukiMemoriaSesion.lugaresReferenciados = [...lugares];
    }
    return respuesta;
}

function crearTarjetasTuki(lugares, contexto) {
    if (!Array.isArray(lugares) || lugares.length === 0) return "";

    return `
        <div class="tuki-recommendations">
            ${lugares.map((lugar, indice) => {
                const nombre = tukiPlaceText(lugar, "nombre", "Lugar sin nombre");
                const distancia = Number.isFinite(lugar.distanciaTuki)
                    ? `${formatearDistancia(lugar.distanciaTuki)} · `
                    : "";
                const horario = lugar.horario || "Horario no confirmado";
                const gasto = lugar.gratuito
                    ? "Gratuito"
                    : lugar.nivelGasto === "economico" ? "Económico" : lugar.nivelGasto === "alto" ? "Gasto alto" : "Gasto medio";
                const etiqueta = lugares.length >= 2
                    ? tukiText(
                        indice === 0 ? "tukiPrimaryRecommendation" : "tukiAlternatives",
                        indice === 0 ? "Mi recomendación" : "Alternativas"
                    )
                    : "";

                return `
                    <button class="tuki-place-card" type="button" data-tuki-place="${escaparAttr(lugar.nombre)}">
                        <span class="tuki-place-icon" aria-hidden="true">${lugar.icono}</span>
                        <span class="tuki-place-info">
                            ${etiqueta ? `<span class="tuki-place-label">${escapar(etiqueta)}</span>` : ""}
                            <strong>${escapar(nombre)}</strong>
                            <span>${escapar(`${distancia}${gasto} · ${horario}`)}</span>
                        </span>
                        <span class="tuki-place-arrow" aria-hidden="true">›</span>
                    </button>
                `;
            }).join("")}
        </div>
    `;
}

function crearTarjetasAgendaTuki(eventos) {
    if (!Array.isArray(eventos) || eventos.length === 0) return "";
    return `
        <div class="tuki-recommendations">
            ${eventos.map(evento => {
                const lugar = evento.lugar && typeof evento.lugar === "object" ? evento.lugar : null;
                const lugarTexto = [lugar?.nombre, lugar?.direccion].filter(Boolean).join(" · ");
                const precio = evento.precio?.estado === "gratuito"
                    ? "Gratis confirmado"
                    : evento.precio?.estado === "confirmado" && Number.isFinite(evento.precio.monto)
                        ? `${evento.precio.moneda || ""} ${evento.precio.monto}`.trim()
                        : null;
                const fecha = new Intl.DateTimeFormat("es-AR", {
                    timeZone: evento.zonaHoraria || TUKI_ZONA_AGENDA,
                    dateStyle: "medium",
                    timeStyle: "short"
                }).format(new Date(evento.inicio));
                return `
                    <article class="tuki-place-card tuki-agenda-card">
                        <span class="tuki-place-icon" aria-hidden="true">📆</span>
                        <span class="tuki-place-info">
                            <strong>${escapar(evento.titulo)}</strong>
                            <span>🗓️ ${escapar(fecha)}${evento.fin ? `–${escapar(new Intl.DateTimeFormat("es-AR", { timeZone: evento.zonaHoraria || TUKI_ZONA_AGENDA, timeStyle: "short" }).format(new Date(evento.fin)))} hs` : ""}</span>
                            ${lugarTexto ? `<span>📍 ${escapar(lugarTexto)}</span>` : ""}
                            ${precio ? `<span>🎟️ ${escapar(precio)}</span>` : ""}
                        </span>
                        <a class="tuki-place-arrow" href="${escapar(evento.fuenteUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Ver fuente oficial">↗</a>
                    </article>
                `;
            }).join("")}
        </div>
    `;
}

let tukiConsultasActivas = 0;

function mostrarIndicadorEscribiendoTuki() {
    const conversacion = document.querySelector("#tuki-conversation");
    if (!conversacion) return null;

    let indicador = document.querySelector("#tuki-typing-indicator");
    if (indicador) return indicador;

    indicador = document.createElement("article");
    indicador.id = "tuki-typing-indicator";
    indicador.className = "tuki-message tuki-message-assistant tuki-message-typing";
    indicador.setAttribute("role", "status");
    indicador.innerHTML = `
        <div class="tuki-message-avatar" aria-hidden="true">🦜</div>
        <div class="tuki-message-body tuki-typing-body">
            <div class="tuki-typing-dots" aria-hidden="true">
                <span class="tuki-typing-dot"></span>
                <span class="tuki-typing-dot"></span>
                <span class="tuki-typing-dot"></span>
            </div>
            <span class="sr-only">${tukiText("tukiTyping", "Tuki está escribiendo...")}</span>
        </div>
    `;
    conversacion.appendChild(indicador);
    conversacion.scrollTop = conversacion.scrollHeight;
    return indicador;
}

function ocultarIndicadorEscribiendoTuki(forzar = false) {
    if (!forzar && tukiConsultasActivas > 0) {
        return;
    }
    const indicadores = document.querySelectorAll("#tuki-typing-indicator, .tuki-message-typing");
    indicadores.forEach(el => el.remove());
}

function agregarMensajeUsuarioTuki(texto) {
    const conversacion = document.querySelector("#tuki-conversation");
    if (!conversacion) return;

    const mensaje = document.createElement("article");
    mensaje.className = "tuki-message tuki-message-user";
    mensaje.innerHTML = `<div class="tuki-message-body"><p>${escapar(texto)}</p></div>`;
    conversacion.appendChild(mensaje);
    conversacion.scrollTop = conversacion.scrollHeight;
}

function agregarRespuestaTuki(respuesta) {
    const conversacion = document.querySelector("#tuki-conversation");
    if (!conversacion) return;

    const indicador = document.querySelector("#tuki-typing-indicator");
    if (tukiConsultasActivas === 0 && indicador) {
        indicador.remove();
    }

    const mensaje = document.createElement("article");
    mensaje.className = "tuki-message tuki-message-assistant";
    mensaje.innerHTML = `
        <div class="tuki-message-avatar" aria-hidden="true">🦜</div>
        <div class="tuki-message-body">
            <p>${escapar(respuesta.texto || tukiText("tukiNoExact", "No encontré una respuesta exacta, pero puedo ayudarte con actividades, comida, clima y lugares cercanos."))}</p>
            ${crearTarjetasTuki(respuesta.lugares || [], respuesta.contexto)}
            ${crearTarjetasAgendaTuki(respuesta.eventos || [])}
        </div>
    `;

    if (indicador && indicador.parentElement === conversacion) {
        conversacion.insertBefore(mensaje, indicador);
    } else {
        conversacion.appendChild(mensaje);
    }
    conversacion.scrollTop = conversacion.scrollHeight;
}

function actualizarContextoVisualTuki() {
    if (typeof window.contextoDeAhora !== "function") return;
    const contexto = window.contextoDeAhora();
    const clima = window.PlanificadorAPI?.climaActual;
    const tiempo = document.querySelector("#tuki-context-time");
    const climaTexto = document.querySelector("#tuki-context-weather");
    const hora = Math.floor(contexto.horaNumero);
    const minutos = Math.round((contexto.horaNumero % 1) * 60);
    const hora24 = `${String(hora).padStart(2, "0")}:${String(minutos).padStart(2, "0")}`;
    if (tiempo) tiempo.innerText = `${hora24} hs · ${contexto.momento}`;
    if (climaTexto) climaTexto.innerText = clima?.estado === "cargando" ? tukiText("searching", "Buscando…") : (clima?.descripcion || tukiText("localWeather", "Clima local"));
}

function actualizarControlSonidoTuki() {
    if (typeof actualizarControlesAudio === "function") {
        actualizarControlesAudio();
        return;
    }
    const boton = document.querySelector("#tuki-sound-toggle");
    const volumen = document.querySelector("#tuki-volume");
    if (boton) {
        boton.innerText = AppState.audioActivo ? "Sonido activo" : "Activar sonido";
        boton.classList.toggle("active", AppState.audioActivo);
        boton.setAttribute("aria-pressed", String(AppState.audioActivo));
    }
    if (volumen) volumen.value = String(AppState.volumenAmbiente);
}

const TUKI_FAB_POSITION_KEY = "iguazu-tuki-fab-position-v1";
const TUKI_FAB_VIEWPORT_GUTTER = 8;
let tukiFabDragState = null;
let tukiFabSuppressClick = false;
let tukiFabHasCustomPosition = false;

function limitarPosicionTukiFab(fab, left, top) {
    const rect = fab.getBoundingClientRect();
    const maxLeft = Math.max(TUKI_FAB_VIEWPORT_GUTTER, window.innerWidth - rect.width - TUKI_FAB_VIEWPORT_GUTTER);
    const maxTop = Math.max(TUKI_FAB_VIEWPORT_GUTTER, window.innerHeight - rect.height - TUKI_FAB_VIEWPORT_GUTTER);
    return {
        left: Math.min(Math.max(left, TUKI_FAB_VIEWPORT_GUTTER), maxLeft),
        top: Math.min(Math.max(top, TUKI_FAB_VIEWPORT_GUTTER), maxTop)
    };
}

function aplicarPosicionTukiFab(fab, left, top) {
    const posicion = limitarPosicionTukiFab(fab, left, top);
    fab.style.left = `${posicion.left}px`;
    fab.style.top = `${posicion.top}px`;
    fab.style.right = "auto";
    fab.style.bottom = "auto";
    tukiFabHasCustomPosition = true;
    return posicion;
}

function guardarPosicionTukiFab(fab) {
    try {
        const rect = fab.getBoundingClientRect();
        localStorage.setItem(TUKI_FAB_POSITION_KEY, JSON.stringify({
            x: Math.round(rect.left),
            y: Math.round(rect.top)
        }));
    } catch (_) {
        // El almacenamiento puede estar deshabilitado; el botón sigue funcionando en memoria.
    }
}

function restaurarPosicionTukiFab(fab) {
    try {
        const guardada = JSON.parse(localStorage.getItem(TUKI_FAB_POSITION_KEY) || "null");
        if (!guardada || !Number.isFinite(guardada.x) || !Number.isFinite(guardada.y)) return;
        aplicarPosicionTukiFab(fab, guardada.x, guardada.y);
        guardarPosicionTukiFab(fab);
    } catch (_) {
        // Una entrada inválida o un almacenamiento inaccesible no impiden usar la posición predeterminada.
    }
}

function iniciarArrastreTukiFab(fab) {
    if (typeof window.PointerEvent !== "function") return;

    fab.addEventListener("pointerdown", evento => {
        if (!evento.isPrimary || (evento.pointerType === "mouse" && evento.button !== 0) || TukiUIState.abierto) return;
        const rect = fab.getBoundingClientRect();
        tukiFabDragState = {
            pointerId: evento.pointerId,
            startX: evento.clientX,
            startY: evento.clientY,
            left: rect.left,
            top: rect.top,
            moved: false
        };
        try {
            fab.setPointerCapture(evento.pointerId);
        } catch (_) {
            // Algunos entornos sintéticos no implementan captura; el gesto sigue siendo válido dentro del botón.
        }
    });

    fab.addEventListener("pointermove", evento => {
        const estado = tukiFabDragState;
        if (!estado || estado.pointerId !== evento.pointerId) return;
        const deltaX = evento.clientX - estado.startX;
        const deltaY = evento.clientY - estado.startY;
        if (!estado.moved && Math.hypot(deltaX, deltaY) < 5) return;
        estado.moved = true;
        evento.preventDefault();
        evento.stopPropagation();
        fab.classList.add("is-dragging");
        aplicarPosicionTukiFab(fab, estado.left + deltaX, estado.top + deltaY);
    });

    const finalizarArrastre = (evento, cancelado = false) => {
        const estado = tukiFabDragState;
        if (!estado || estado.pointerId !== evento.pointerId) return;
        tukiFabDragState = null;
        if (estado.moved) {
            fab.classList.remove("is-dragging");
            guardarPosicionTukiFab(fab);
            tukiFabSuppressClick = !cancelado;
            if (tukiFabSuppressClick) window.setTimeout(() => { tukiFabSuppressClick = false; }, 0);
        }
    };

    fab.addEventListener("pointerup", evento => finalizarArrastre(evento));
    fab.addEventListener("pointercancel", evento => finalizarArrastre(evento, true));

    fab.addEventListener("click", evento => {
        if (!tukiFabSuppressClick) return;
        evento.preventDefault();
        evento.stopImmediatePropagation();
        tukiFabSuppressClick = false;
    }, true);

    restaurarPosicionTukiFab(fab);
    const limitarAlViewport = () => {
        if (!tukiFabHasCustomPosition) return;
        const rect = fab.getBoundingClientRect();
        aplicarPosicionTukiFab(fab, rect.left, rect.top);
        guardarPosicionTukiFab(fab);
    };
    window.addEventListener("resize", limitarAlViewport);
    window.visualViewport?.addEventListener("resize", limitarAlViewport);
}

function abrirTuki() {
    const panel = document.querySelector("#tuki-panel");
    const backdrop = document.querySelector("#tuki-backdrop");
    const fab = document.querySelector("#tuki-fab");
    const input = document.querySelector("#tuki-input");
    if (!fab || !panel || !backdrop) return;

    const menuPanel = document.querySelector("#main-menu-panel");
    if (menuPanel && !menuPanel.classList.contains("hidden")) {
        document.querySelector("#main-menu-close")?.click();
    }
    if (typeof window.cerrarFichaClima === "function") {
        window.cerrarFichaClima();
    }

    const anterior = document.querySelector("#tuki-fab-bubble");
    if (anterior) anterior.remove();
    if (TukiUIState.burbujaTimer) clearTimeout(TukiUIState.burbujaTimer);
    TukiUIState.ultimoFoco = document.activeElement;
    TukiUIState.abierto = true;
    panel.classList.add("open");
    panel.setAttribute("aria-hidden", "false");
    backdrop.classList.remove("hidden");
    backdrop.setAttribute("aria-hidden", "false");
    fab.setAttribute("aria-expanded", "true");
    document.body.classList.add("tuki-open");
    actualizarContextoVisualTuki();
    actualizarControlSonidoTuki();
    window.setTimeout(() => input?.focus(), 180);
}

function cerrarTuki() {
    const panel = document.querySelector("#tuki-panel");
    const backdrop = document.querySelector("#tuki-backdrop");
    const fab = document.querySelector("#tuki-fab");
    if (!panel || !backdrop || !fab) return;

    TukiUIState.abierto = false;
    panel.classList.remove("open");
    panel.setAttribute("aria-hidden", "true");
    backdrop.classList.add("hidden");
    backdrop.setAttribute("aria-hidden", "true");
    fab.setAttribute("aria-expanded", "false");
    document.body.classList.remove("tuki-open");
    if (fab && typeof fab.focus === "function") {
        fab.focus();
    } else if (TukiUIState.ultimoFoco && typeof TukiUIState.ultimoFoco.focus === "function") {
        TukiUIState.ultimoFoco.focus();
    }
}

async function responderConsultaTuki(consulta, opciones = {}) {
    const yaContabilizada = Boolean(opciones && opciones.yaContabilizada);
    if (!yaContabilizada) {
        tukiConsultasActivas++;
    }
    mostrarIndicadorEscribiendoTuki();
    let respuesta;
    try {
        await window.cargarPlanificador();
        const intencion = interpretarConsultaTuki(consulta);
        if (intencion.esAgenda) await cargarAgendaParaTuki();
        respuesta = resolverConsultaTuki(consulta);
    } catch (error) {
        console.error("Tuki no pudo resolver la consulta.", error);
        console.error("ERROR REAL DE TUKI:", error?.message, error?.stack);

        respuesta = {
            texto: tukiText("tukiError", "No pude completar la recomendación en este momento. Probá nuevamente o elegí otro horario."),
            lugares: [],
            contexto: null,
            intencion: null,
            fuenteUbicacion: null,
            exacta: false
        };
    } finally {
        tukiConsultasActivas = Math.max(0, tukiConsultasActivas - 1);
        ocultarIndicadorEscribiendoTuki();
    }
    agregarRespuestaTuki(respuesta);
    return respuesta;
}

function enviarConsultaTuki(consulta) {
    const texto = String(consulta || "").trim();
    if (!texto || TukiUIState.esperandoUbicacion) return null;

    let operacionIniciada = false;
    try {
        agregarMensajeUsuarioTuki(texto);
        tukiConsultasActivas++;
        operacionIniciada = true;
        mostrarIndicadorEscribiendoTuki();
        const intencion = interpretarConsultaTuki(texto);

        if (intencion.cerca && !AppState.userCoords && !TukiUIState.esperandoUbicacion) {
            TukiUIState.esperandoUbicacion = true;
            agregarRespuestaTuki({
                texto: tukiText("searchingLocation", "Estoy buscando tu ubicación. Si el GPS no está disponible, usaré la Plaza San Martín como referencia segura."),
                lugares: []
            });
            let gpsFinalizado = false;
            const alFinalizarGps = () => {
                if (gpsFinalizado) return;
                gpsFinalizado = true;
                TukiUIState.esperandoUbicacion = false;
                void responderConsultaTuki(texto, { yaContabilizada: true });
            };
            if (typeof obtenerUbicacionUsuario === "function") {
                try {
                    obtenerUbicacionUsuario(alFinalizarGps, alFinalizarGps);
                } catch (gpsError) {
                    console.warn("Error al invocar obtenerUbicacionUsuario, continuando con referencia segura:", gpsError);
                    alFinalizarGps();
                }
            } else {
                alFinalizarGps();
            }
            return null;
        }

        void responderConsultaTuki(texto, { yaContabilizada: true });
        return null;
    } catch (error) {
        if (operacionIniciada) {
            tukiConsultasActivas = Math.max(0, tukiConsultasActivas - 1);
            TukiUIState.esperandoUbicacion = false;
        }
        ocultarIndicadorEscribiendoTuki();
        console.error("Tuki no pudo procesar la consulta.", error);
        const respuestaFallback = {
            texto: tukiText("tukiStillAvailable", "Tuki sigue disponible, pero no pudo procesar esa consulta. Probá preguntarme por actividades, comida, clima o lugares cercanos."),
            lugares: [],
            contexto: null,
            intencion: null,
            fuenteUbicacion: null,
            exacta: false
        };
        agregarRespuestaTuki(respuestaFallback);
        return respuestaFallback;
    }
}

window.addEventListener("iguazu-language-changed", () => {
    actualizarContextoVisualTuki();
    actualizarControlSonidoTuki();
});

function initTukiAsistente() {
    const fab = document.querySelector("#tuki-fab");
    const close = document.querySelector("#tuki-close");
    const backdrop = document.querySelector("#tuki-backdrop");
    const form = document.querySelector("#tuki-form");
    const input = document.querySelector("#tuki-input");
    const conversacion = document.querySelector("#tuki-conversation");
    const soundToggle = document.querySelector("#tuki-sound-toggle");
    const volumen = document.querySelector("#tuki-volume");

    if (!fab || !close || !backdrop || !form || !input || !conversacion) return;

    iniciarArrastreTukiFab(fab);
    fab.addEventListener("click", abrirTuki);
    close.addEventListener("click", cerrarTuki);
    backdrop.addEventListener("click", cerrarTuki);

    document.querySelectorAll("[data-tuki-question]").forEach(boton => {
        boton.addEventListener("click", () => enviarConsultaTuki(boton.dataset.tukiQuestion));
    });

    form.addEventListener("submit", evento => {
        evento.preventDefault();
        const consulta = input.value.trim();
        if (!consulta) return;
        input.value = "";
        input.style.height = "auto";
        enviarConsultaTuki(consulta);
    });

    input.addEventListener("keydown", evento => {
        if (evento.key === "Enter" && !evento.shiftKey) {
            evento.preventDefault();
            form.requestSubmit();
        }
    });

    input.addEventListener("input", () => {
        input.style.height = "auto";
        input.style.height = `${Math.min(input.scrollHeight, 110)}px`;
    });

    conversacion.addEventListener("click", evento => {
        const tarjeta = evento.target.closest("[data-tuki-place]");
        if (!tarjeta) return;
        const nombre = tarjeta.dataset.tukiPlace;
        cerrarTuki();
        mostrarDetalle(nombre);
    });

    document.addEventListener("keydown", evento => {
        if (!TukiUIState.abierto) return;

        if (evento.key === "Escape") {
            evento.preventDefault();
            cerrarTuki();
            return;
        }

        if (evento.key === "Tab") {
            const panel = document.querySelector("#tuki-panel");
            if (!panel) return;

            const focusable = Array.from(panel.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
                .filter(el => !el.disabled && el.getAttribute("aria-hidden") !== "true" && (el.offsetParent !== null || el.getClientRects().length > 0));

            if (!focusable.length) {
                evento.preventDefault();
                return;
            }

            const first = focusable[0];
            const last = focusable[focusable.length - 1];

            if (!panel.contains(document.activeElement)) {
                evento.preventDefault();
                if (evento.shiftKey) {
                    last.focus();
                } else {
                    first.focus();
                }
                return;
            }

            if (evento.shiftKey) {
                if (document.activeElement === first) {
                    evento.preventDefault();
                    last.focus();
                }
            } else {
                if (document.activeElement === last) {
                    evento.preventDefault();
                    first.focus();
                }
            }
        }
    });

    if (soundToggle) {
        soundToggle.addEventListener("click", () => {
            const controlPrincipal = document.querySelector("#audio-toggle");
            if (controlPrincipal) controlPrincipal.click();
            actualizarControlSonidoTuki();
        });
    }

    if (volumen) {
        volumen.addEventListener("input", () => SoundFX.setAmbientVolume(volumen.value));
    }

    actualizarControlSonidoTuki();
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initTukiAsistente, { once: true });
} else {
    initTukiAsistente();
}

window.TukiAsistente = {
    abrir: abrirTuki,
    cerrar: cerrarTuki,
    enviar: enviarConsultaTuki,
    interpretar: interpretarConsultaTuki,
    resolver: resolverConsultaTuki,
    mostrarIndicadorEscribiendo: mostrarIndicadorEscribiendoTuki,
    ocultarIndicadorEscribiendo: ocultarIndicadorEscribiendoTuki,
    obtenerConsultasActivas: () => tukiConsultasActivas,
    estaEsperandoUbicacion: () => TukiUIState.esperandoUbicacion,
    reiniciarSesion() { tukiMemoriaSesion = TUKI_MEMORIA_SESION_INICIAL(); },
    agenda: {
        interpretar: interpretarConsultaAgendaTuki,
        intervalo: intervaloAgendaTuki,
        consultar: consultarAgendaTuki,
        cargar: cargarAgendaParaTuki
    }
};
