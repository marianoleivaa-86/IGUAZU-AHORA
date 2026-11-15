/**
 * RESPUESTAS SIMULADAS DEL PROTOTIPO LOCAL DE TUKI (MOCKS)
 *
 * Este módulo NO utiliza inteligencia artificial ni servicios externos.
 * Provee respuestas sintéticas predefinidas que emulan la salida del modelo
 * utilizando los identificadores reales existentes en 'data.js'.
 *
 * Etapa 3.48C: añadida categoría output_overflow para prueba de H-06
 * (respuestas que superan el límite de tokens de salida configurado).
 */

const RESPUESTAS_SIMULADAS = {
    comida: {
        mensaje: "Para probar pescados de río típicos de la región (como surubí o dorado) en un ambiente gastronómico tradicional cerca del centro, te recomiendo estas opciones:",
        lugares_ids: [14, 16], // 14: Aqva Restaurant, 16: La Rueda 1975
        eventos_ids: [],
        categoria: "comida",
        requiere_aclaracion: false,
        _simulado: true,
        usageMetadata: { promptTokenCount: 1045, candidatesTokenCount: 112 }
    },
    lluvia: {
        mensaje: "Para una jornada con lluvia en Iguazú, te sugiero priorizar atractivos y espacios bajo techo accesibles por vías urbanas consolidadas:",
        lugares_ids: [2, 7, 29, 9], // 2: GüiráOga, 7: La Aripuca, 29: Punto Iguazú, 9: Duty Free Shop
        eventos_ids: [],
        categoria: "actividades",
        requiere_aclaracion: false,
        _simulado: true,
        usageMetadata: { promptTokenCount: 1052, candidatesTokenCount: 118 }
    },
    cataratas: {
        mensaje: "El Parque Nacional Iguazú abre habitualmente de 08:00 a 18:00 hs (ingreso hasta las 16:30 hs). Te sugiero adquirir tu entrada con anticipación en su sitio oficial para asegurar el turno de visita.",
        lugares_ids: [1], // 1: Parque Nacional Iguazú
        eventos_ids: [],
        categoria: "naturaleza",
        requiere_aclaracion: false,
        _simulado: true,
        usageMetadata: { promptTokenCount: 1010, candidatesTokenCount: 95 }
    },
    mascotas: {
        mensaje: "Por Ley Nacional Nº 22.351 está prohibido el ingreso con animales domésticos al Parque Nacional para proteger la fauna autóctona. Excepción exclusiva: perros guía o de asistencia acreditados (Ley 26.858). El servicio de caniles en el acceso requiere verificación presencial.",
        lugares_ids: [1],
        eventos_ids: [],
        categoria: "naturaleza",
        requiere_aclaracion: false,
        _simulado: true,
        usageMetadata: { promptTokenCount: 1060, candidatesTokenCount: 125 }
    },
    general: {
        mensaje: "¡Hola! Como asistente turístico de Iguazú, puedo orientarte sobre atractivos naturales, gastronomía local, horarios oficiales y recorridos en la zona.",
        lugares_ids: [1, 6], // 1: Parque Nacional, 6: Hito Tres Fronteras
        eventos_ids: [],
        categoria: "general",
        requiere_aclaracion: false,
        _simulado: true,
        usageMetadata: { promptTokenCount: 980, candidatesTokenCount: 88 }
    },

    /**
     * Categoría de prueba (H-06): simula que el proveedor ignoró maxOutputTokens
     * y generó 500 tokens de salida (> LIMITE_TOKENS_SALIDA = 300).
     * Solo se activa mediante x-simulate-failure: output-overflow.
     */
    output_overflow: {
        mensaje: "Respuesta de prueba que supera el límite configurado de tokens de salida. En producción esto indica que el adaptador Gemini no pasó correctamente el parámetro maxOutputTokens.",
        lugares_ids: [1],
        eventos_ids: [],
        categoria: "general",
        requiere_aclaracion: false,
        _simulado: true,
        usageMetadata: { promptTokenCount: 1050, candidatesTokenCount: 500 }
        // candidatesTokenCount: 500 > LIMITE_TOKENS_SALIDA (300)
    }
};

/**
 * Selecciona una respuesta simulada según el texto de entrada.
 * @param {string} texto
 * @param {object} [opciones]
 * @param {string} [opciones.forzarCategoria] - Clave de categoría a forzar (para pruebas).
 * @returns {object}
 */
function obtenerRespuestaSimulada(texto = "", { forzarCategoria = null } = {}) {
    if (forzarCategoria && RESPUESTAS_SIMULADAS[forzarCategoria]) {
        return RESPUESTAS_SIMULADAS[forzarCategoria];
    }

    const normalizado = String(texto || "").toLowerCase();

    if (normalizado.includes("perro") || normalizado.includes("mascota") || normalizado.includes("canil")) {
        return RESPUESTAS_SIMULADAS.mascotas;
    }
    if (normalizado.includes("pescado") || normalizado.includes("surubí") || normalizado.includes("comer") || normalizado.includes("cena")) {
        return RESPUESTAS_SIMULADAS.comida;
    }
    if (normalizado.includes("lluv") || normalizado.includes("tormenta") || normalizado.includes("techo")) {
        return RESPUESTAS_SIMULADAS.lluvia;
    }
    if (normalizado.includes("catarata") || normalizado.includes("parque") || normalizado.includes("horario")) {
        return RESPUESTAS_SIMULADAS.cataratas;
    }
    return RESPUESTAS_SIMULADAS.general;
}

module.exports = {
    RESPUESTAS_SIMULADAS,
    obtenerRespuestaSimulada
};
