(function (global) {
    'use strict';

    const ZONA_HORARIA = 'America/Bogota';
    const FECHA_HORA_LOCAL = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)$/;
    const FECHA_LOCAL = /^\d{4}-\d{2}-\d{2}$/;
    const TIENE_ZONA = /(?:[zZ]|[+-]\d{2}:?\d{2})$/;

    function parsearFechaPedido(valor) {
        if (valor instanceof Date) {
            return Number.isNaN(valor.getTime()) ? null : valor;
        }
        if (valor === null || valor === undefined || valor === '') return null;

        const texto = String(valor).trim();
        let fecha;

        if (TIENE_ZONA.test(texto)) {
            fecha = new Date(texto);
        } else {
            const fechaHoraLocal = texto.match(FECHA_HORA_LOCAL);
            if (fechaHoraLocal) {
                fecha = new Date(`${fechaHoraLocal[1]}T${fechaHoraLocal[2]}-05:00`);
            } else if (FECHA_LOCAL.test(texto)) {
                fecha = new Date(`${texto}T00:00:00-05:00`);
            } else {
                fecha = new Date(texto);
            }
        }

        return Number.isNaN(fecha.getTime()) ? null : fecha;
    }

    function formatearFechaHoraPedido(valor) {
        const fecha = parsearFechaPedido(valor);
        if (!fecha) return '-';

        return new Intl.DateTimeFormat('es-CO', {
            timeZone: ZONA_HORARIA,
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23'
        }).format(fecha);
    }

    global.FechaPedido = {
        parsear: parsearFechaPedido,
        formatear: formatearFechaHoraPedido
    };
})(typeof window !== 'undefined' ? window : globalThis);
