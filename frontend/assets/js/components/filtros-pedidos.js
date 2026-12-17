(function (global) {
    'use strict';

    const ZONA_HORARIA = 'America/Bogota';

    function obtenerFechaBogota(valor) {
        if (valor === null || valor === undefined || valor === '') return '';
        const texto = String(valor).trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return texto;

        const fecha = global.FechaPedido && typeof global.FechaPedido.parsear === 'function'
            ? global.FechaPedido.parsear(valor)
            : new Date(valor);
        if (!fecha || Number.isNaN(fecha.getTime())) return '';

        const partes = new Intl.DateTimeFormat('en-CA', {
            timeZone: ZONA_HORARIA,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(fecha);
        const valores = Object.fromEntries(partes.map(parte => [parte.type, parte.value]));
        return `${valores.year}-${valores.month}-${valores.day}`;
    }

    function obtenerRangoMesActual(fechaActual = new Date()) {
        const hoy = obtenerFechaBogota(fechaActual);
        const [anio, mes] = hoy.split('-');
        return { desde: `${anio}-${mes}-01`, hasta: hoy };
    }

    function obtenerRangoPeriodo(periodo, fechaActual = new Date()) {
        const hoy = obtenerFechaBogota(fechaActual);
        const fechaUTC = new Date(`${hoy}T00:00:00Z`);
        if (periodo === 'hoy') return { desde: hoy, hasta: hoy };
        if (periodo === 'ayer') {
            fechaUTC.setUTCDate(fechaUTC.getUTCDate() - 1);
            const ayer = fechaUTC.toISOString().slice(0, 10);
            return { desde: ayer, hasta: ayer };
        }
        if (periodo === 'semana') {
            const diasDesdeLunes = (fechaUTC.getUTCDay() + 6) % 7;
            fechaUTC.setUTCDate(fechaUTC.getUTCDate() - diasDesdeLunes);
            return { desde: fechaUTC.toISOString().slice(0, 10), hasta: hoy };
        }
        if (periodo === 'mes') return obtenerRangoMesActual(fechaActual);
        return { desde: '', hasta: '' };
    }

    function normalizarTexto(valor) {
        return String(valor || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim();
    }

    function textoPedido(pedido) {
        let productos = [];
        try {
            productos = JSON.parse(pedido.productosJson || '[]');
        } catch (error) {
            productos = [];
        }

        return normalizarTexto([
            pedido.id,
            pedido.numeroPedido,
            pedido.estado,
            pedido.clienteNombre,
            pedido.clienteDireccion,
            pedido.clienteTelefono,
            pedido.tiendaNombre,
            productos.map(producto => `${producto.nombre || ''} ${producto.tiendaNombre || ''}`).join(' ')
        ].join(' '));
    }

    function filtrar(pedidos, opciones = {}) {
        const desde = opciones.desde || '';
        const hasta = opciones.hasta || '';
        const busqueda = normalizarTexto(opciones.busqueda || '');

        return (Array.isArray(pedidos) ? pedidos : []).filter(pedido => {
            const fecha = obtenerFechaBogota(opciones.fecha ? opciones.fecha(pedido) : pedido.fecha);
            if (desde && (!fecha || fecha < desde)) return false;
            if (hasta && (!fecha || fecha > hasta)) return false;
            return !busqueda || textoPedido(pedido).includes(busqueda);
        });
    }

    global.FiltrosPedidos = {
        obtenerFechaBogota,
        obtenerRangoMesActual,
        obtenerRangoPeriodo,
        normalizarTexto,
        filtrar
    };
})(typeof window !== 'undefined' ? window : globalThis);
