// ============================================
// mensualidades.js — Registro y pagos de cuotas de tiendas
// ============================================

let mensualidadesEnCarga = false;
let listaMensualidades = [];
let tiendasMensualidades = [];
let mensualidadPagoSeleccionada = null;
const CLAVE_PAGO_MENSUALIDAD = 'domidelis:mensualidad-pago:';

async function cargarMensualidades() {
    if (mensualidadesEnCarga) return;
    mensualidadesEnCarga = true;
    mostrarEstadoMensualidad('Cargando mensualidades...', false);

    try {
        const [respuestaTiendas, respuestaMensualidades] = await Promise.all([
            fetchConToken(`${API_URL}?action=getTiendas`),
            fetchConToken(`${API_URL}?action=getMensualidades`)
        ]);
        const [tiendas, mensualidades] = await Promise.all([
            leerRespuestaMensualidad(respuestaTiendas),
            leerRespuestaMensualidad(respuestaMensualidades)
        ]);

        if (!Array.isArray(tiendas) || !Array.isArray(mensualidades)) {
            throw new Error('El servidor devolvió datos de mensualidades con formato inesperado.');
        }

        tiendasMensualidades = tiendas;
        listaMensualidades = mensualidades;
        inicializarFormularioMensualidad();
        llenarSelectsMensualidad();
        reconciliarPagosMensualidad(mensualidades);
        renderizarMensualidades();
        mostrarEstadoMensualidad('', false);
    } catch (error) {
        console.error('Error cargando mensualidades:', error);
        mostrarEstadoMensualidad(error.message || 'No se pudieron cargar las mensualidades.', true);
        const tbody = document.getElementById('mensualidades-tabla');
        if (tbody) {
            tbody.innerHTML = '<tr><td colspan="9" class="mensualidad-empty">No fue posible cargar los datos. Usa “Actualizar” para reintentar.</td></tr>';
        }
    } finally {
        mensualidadesEnCarga = false;
    }
}

async function leerRespuestaMensualidad(response) {
    if (!response.ok) throw new Error(`La solicitud falló (HTTP ${response.status}).`);
    const data = await response.json();
    if (data && !Array.isArray(data) && data.success === false) {
        throw new Error(data.error || 'El servidor no pudo completar la solicitud.');
    }
    return data;
}

function mostrarEstadoMensualidad(mensaje, esError) {
    const el = document.getElementById('mensualidades-status');
    if (!el) return;
    el.textContent = mensaje;
    el.classList.toggle('mensualidad-status--error', Boolean(mensaje && esError));
    el.classList.toggle('mensualidad-status--info', Boolean(mensaje && !esError));
}

function inicializarFormularioMensualidad() {
    const form = document.getElementById('form-mensualidad');
    if (!form || form.dataset.initialized) return;
    form.dataset.initialized = 'true';
    const hoy = fechaHoyMensualidad();
    const [anio, mes] = hoy.split('-');
    const ultimoDia = new Date(Number(anio), Number(mes), 0).getDate();
    const siguienteMes = new Date(Number(anio), Number(mes), 5);

    document.getElementById('mensualidad-desde').value = `${anio}-${mes}-01`;
    document.getElementById('mensualidad-hasta').value = `${anio}-${mes}-${String(ultimoDia).padStart(2, '0')}`;
    document.getElementById('mensualidad-vencimiento').value =
        `${siguienteMes.getFullYear()}-${String(siguienteMes.getMonth() + 1).padStart(2, '0')}-05`;
    form.addEventListener('submit', guardarMensualidad);
}

function llenarSelectsMensualidad() {
    const tiendaForm = document.getElementById('mensualidad-tienda');
    const tiendaFiltro = document.getElementById('mensualidad-filtro-tienda');
    if (!tiendaForm || !tiendaFiltro) return;

    const seleccionFormulario = tiendaForm.value;
    const seleccionFiltro = tiendaFiltro.value;
    const opciones = tiendasMensualidades
        .map(tienda => `<option value="${esc(tienda.id)}">${esc(tienda.nombre || `Tienda ${tienda.id}`)}</option>`)
        .join('');
    tiendaForm.innerHTML = `<option value="">Selecciona una tienda</option>${opciones}`;
    tiendaFiltro.innerHTML = `<option value="">Todas las tiendas</option>${opciones}`;
    if (tiendasMensualidades.some(tienda => String(tienda.id) === seleccionFormulario)) {
        tiendaForm.value = seleccionFormulario;
    }
    if (tiendasMensualidades.some(tienda => String(tienda.id) === seleccionFiltro)) {
        tiendaFiltro.value = seleccionFiltro;
    }
}

async function guardarMensualidad(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const datos = new FormData(form);
    const periodoDesde = String(datos.get('periodoDesde') || '');
    const periodoHasta = String(datos.get('periodoHasta') || '');
    if (periodoDesde > periodoHasta) {
        mostrarEstadoMensualidad('La fecha inicial del período debe ser anterior o igual a la fecha final.', true);
        return;
    }

    const boton = form.querySelector('[type="submit"]');
    boton.disabled = true;
    mostrarEstadoMensualidad('Guardando mensualidad...', false);
    try {
        const resultado = await enviarAccionMensualidad({
            action: 'crearMensualidad',
            tiendaId: datos.get('tiendaId'),
            periodoDesde,
            periodoHasta,
            monto: datos.get('monto'),
            fechaVencimiento: datos.get('fechaVencimiento')
        });
        mostrarNotificacion(
            resultado.duplicate ? 'Esa mensualidad ya estaba registrada.' : 'Mensualidad registrada correctamente.'
        );
        document.getElementById('mensualidad-monto').value = '';
        mostrarEstadoMensualidad('', false);
        await cargarMensualidades();
    } catch (error) {
        console.error('Error guardando mensualidad:', error);
        mostrarEstadoMensualidad(error.message || 'No se pudo guardar la mensualidad.', true);
    } finally {
        boton.disabled = false;
    }
}

async function enviarAccionMensualidad(datos) {
    const response = await fetchConToken(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(datos)
    });
    const resultado = await response.json();
    if (!response.ok || !resultado || resultado.success !== true) {
        const error = new Error(resultado && resultado.error
            ? resultado.error
            : `La solicitud falló (HTTP ${response.status}).`);
        error.definitivelyRejected = Boolean(resultado && resultado.success === false);
        throw error;
    }
    return resultado;
}

function aplicarFiltrosMensualidad() {
    renderizarMensualidades();
}

function obtenerMensualidadesFiltradas() {
    const tiendaId = document.getElementById('mensualidad-filtro-tienda')?.value || '';
    const estado = document.getElementById('mensualidad-filtro-estado')?.value || '';
    const desde = document.getElementById('mensualidad-filtro-desde')?.value || '';
    const hasta = document.getElementById('mensualidad-filtro-hasta')?.value || '';

    return listaMensualidades.filter(item => {
        if (tiendaId && String(item.tiendaId) !== tiendaId) return false;
        if (estado && item.estado !== estado) return false;
        if (desde && String(item.periodoHasta) < desde) return false;
        if (hasta && String(item.periodoDesde) > hasta) return false;
        return true;
    });
}

function renderizarMensualidades() {
    const tbody = document.getElementById('mensualidades-tabla');
    if (!tbody) return;
    const items = obtenerMensualidadesFiltradas();
    actualizarKpisMensualidad(items);

    if (!items.length) {
        tbody.innerHTML = `<tr><td colspan="9" class="mensualidad-empty">${listaMensualidades.length
            ? 'No hay mensualidades que coincidan con los filtros.'
            : 'Aún no hay mensualidades registradas.'}</td></tr>`;
        return;
    }

    tbody.innerHTML = items
        .slice()
        .sort((a, b) => String(b.periodoDesde).localeCompare(String(a.periodoDesde)))
        .map(renderFilaMensualidad)
        .join('');
    conectarAccionesMensualidad(tbody);
}

function renderFilaMensualidad(item) {
    const pagos = Array.isArray(item.pagos) ? item.pagos : [];
    const pagosHtml = pagos.length
        ? `<ul class="mensualidad-pagos">${pagos.map(pago => `
            <li>${esc(formatearFechaHoraMensualidad(pago.fechaPago))} · ${esc(formatearPesosMensualidad(pago.monto))} · ${esc(pago.medioPago || 'Sin medio')}${pago.referencia ? ` · Ref: ${esc(pago.referencia)}` : ''}</li>
        `).join('')}</ul>`
        : '<span>Sin pagos</span>';
    const puedeAbonar = Number(item.saldo) > 0;
    const estado = estadoMensualidadLabel(item.estado);
    return `
        <tr>
            <td><strong>${esc(item.tiendaNombre || `Tienda ${item.tiendaId}`)}</strong></td>
            <td>${esc(formatearFechaMensualidad(item.periodoDesde))} – ${esc(formatearFechaMensualidad(item.periodoHasta))}</td>
            <td class="mensualidad-money">${esc(formatearPesosMensualidad(item.montoPactado))}</td>
            <td class="mensualidad-money">${esc(formatearPesosMensualidad(item.montoPagado))}</td>
            <td class="mensualidad-money ${puedeAbonar ? 'mensualidad-balance' : ''}">${esc(formatearPesosMensualidad(item.saldo))}</td>
            <td>${esc(formatearFechaMensualidad(item.fechaVencimiento))}</td>
            <td><span class="mensualidad-status-badge mensualidad-status-badge--${esc(item.estado)}">${esc(estado)}</span></td>
            <td>${pagosHtml}</td>
            <td>${puedeAbonar
                ? `<button class="btn btn-success btn-sm" type="button" data-abonar-mensualidad="${esc(item.mensualidadId)}"><i class="fas fa-plus"></i> Registrar abono</button>`
                : '<span>Completa</span>'}</td>
        </tr>`;
}

function actualizarKpisMensualidad(items) {
    const totales = items.reduce((acc, item) => {
        acc.pactado += Number(item.montoPactado) || 0;
        acc.pagado += Number(item.montoPagado) || 0;
        acc.saldo += Number(item.saldo) || 0;
        if (item.estado === 'vencida') acc.vencido += Number(item.saldo) || 0;
        return acc;
    }, { pactado: 0, pagado: 0, saldo: 0, vencido: 0 });

    document.getElementById('mensualidad-kpi-pactado').textContent = formatearPesosMensualidad(totales.pactado);
    document.getElementById('mensualidad-kpi-pagado').textContent = formatearPesosMensualidad(totales.pagado);
    document.getElementById('mensualidad-kpi-saldo').textContent = formatearPesosMensualidad(totales.saldo);
    document.getElementById('mensualidad-kpi-vencido').textContent = formatearPesosMensualidad(totales.vencido);
}

function estadoMensualidadLabel(estado) {
    return ({
        pendiente: 'Pendiente',
        parcial: 'Abono parcial',
        vencida: 'Vencida',
        pagada: 'Pagada'
    })[estado] || 'Sin estado';
}

function formatearPesosMensualidad(valor) {
    return new Intl.NumberFormat('es-CO', {
        style: 'currency',
        currency: 'COP',
        maximumFractionDigits: 0
    }).format(Number(valor) || 0);
}

function formatearFechaMensualidad(valor) {
    if (!valor) return '—';
    const fecha = String(valor).slice(0, 10);
    const match = fecha.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return String(valor);
    return `${match[3]}/${match[2]}/${match[1]}`;
}

function formatearFechaHoraMensualidad(valor) {
    if (!valor) return '—';
    const texto = String(valor);
    if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return formatearFechaMensualidad(texto);

    const fecha = new Date(valor);
    if (Number.isNaN(fecha.getTime())) return texto;
    return new Intl.DateTimeFormat('es-CO', {
        timeZone: 'America/Bogota',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
    }).format(fecha);
}

function fechaHoyMensualidad() {
    const partes = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Bogota',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());
    const valores = Object.fromEntries(partes.map(parte => [parte.type, parte.value]));
    return `${valores.year}-${valores.month}-${valores.day}`;
}

function conectarAccionesMensualidad(tbody) {
    if (tbody.dataset.initialized) return;
    tbody.dataset.initialized = 'true';
    tbody.addEventListener('click', event => {
        const boton = event.target.closest('[data-abonar-mensualidad]');
        if (!boton) return;
        const item = listaMensualidades.find(mensualidad =>
            String(mensualidad.mensualidadId) === boton.dataset.abonarMensualidad
        );
        if (item) abrirPagoMensualidad(item);
    });
}

function abrirPagoMensualidad(item) {
    mensualidadPagoSeleccionada = item;
    const modal = document.getElementById('modal-pago-mensualidad');
    const form = document.getElementById('form-pago-mensualidad');
    const pendiente = leerPagoPendiente(item.mensualidadId);
    form.reset();
    document.getElementById('mensualidad-pago-status').textContent = '';
    document.getElementById('mensualidad-pago-resumen').textContent =
        `${item.tiendaNombre} · Período ${formatearFechaMensualidad(item.periodoDesde)} – ${formatearFechaMensualidad(item.periodoHasta)} · Pendiente ${formatearPesosMensualidad(item.saldo)}`;
    form.elements.namedItem('monto').max = String(item.saldo);
    form.elements.namedItem('monto').value = pendiente ? pendiente.monto : String(item.saldo);

    if (pendiente) {
        form.elements.namedItem('medioPago').value = pendiente.medioPago;
        form.elements.namedItem('referencia').value = pendiente.referencia || '';
        bloquearFormularioPagoMensualidad(form, true);
        document.getElementById('mensualidad-pago-status').textContent =
            'Hay un registro cuyo resultado no se confirmó. Reintenta sin cambiar los datos para evitar duplicarlo.';
    } else {
        bloquearFormularioPagoMensualidad(form, false);
    }

    modal.classList.add('active');
    modal.setAttribute('aria-hidden', 'false');
    form.elements.namedItem('monto').focus();
}

function bloquearFormularioPagoMensualidad(form, bloqueado) {
    ['monto', 'medioPago', 'referencia'].forEach(nombre => {
        form.elements.namedItem(nombre).readOnly = bloqueado && nombre !== 'medioPago';
        form.elements.namedItem(nombre).disabled = bloqueado && nombre === 'medioPago';
    });
}

function leerPagoPendiente(mensualidadId) {
    try {
        const raw = sessionStorage.getItem(CLAVE_PAGO_MENSUALIDAD + mensualidadId);
        return raw ? JSON.parse(raw) : null;
    } catch (error) {
        console.warn('No se pudo recuperar el intento de pago pendiente:', error);
        return null;
    }
}

function guardarPagoPendiente(mensualidadId, pago) {
    try {
        sessionStorage.setItem(CLAVE_PAGO_MENSUALIDAD + mensualidadId, JSON.stringify(pago));
    } catch (error) {
        console.warn('No se pudo guardar la clave de idempotencia del pago:', error);
    }
}

function limpiarPagoPendiente(mensualidadId) {
    try {
        sessionStorage.removeItem(CLAVE_PAGO_MENSUALIDAD + mensualidadId);
    } catch (error) {
        console.warn('No se pudo limpiar el intento de pago pendiente:', error);
    }
}

function reconciliarPagosMensualidad(mensualidades) {
    try {
        const claves = [];
        for (let i = 0; i < sessionStorage.length; i++) {
            const clave = sessionStorage.key(i);
            if (clave && clave.startsWith(CLAVE_PAGO_MENSUALIDAD)) claves.push(clave);
        }
        claves.forEach(clave => {
            const pagoPendiente = JSON.parse(sessionStorage.getItem(clave));
            const mensualidad = mensualidades.find(item =>
                String(item.mensualidadId) === String(pagoPendiente.mensualidadId)
            );
            const yaRegistrado = mensualidad && Array.isArray(mensualidad.pagos) &&
                mensualidad.pagos.some(pago => String(pago.pagoId) === pagoPendiente.idempotencyKey);
            if (yaRegistrado) sessionStorage.removeItem(clave);
        });
    } catch (error) {
        console.warn('No se pudieron reconciliar intentos de pago previos:', error);
    }
}

async function guardarPagoMensualidad(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const datos = new FormData(form);
    const mensualidadId = String(mensualidadPagoSeleccionada.mensualidadId);
    let pago = leerPagoPendiente(mensualidadId);

    if (!pago) {
        pago = {
            mensualidadId,
            monto: String(datos.get('monto') || ''),
            medioPago: String(datos.get('medioPago') || ''),
            referencia: String(datos.get('referencia') || '').trim(),
            idempotencyKey: crearClaveIdempotenciaMensualidad()
        };
        guardarPagoPendiente(mensualidadId, pago);
    }

    if (!pago.monto || Number(pago.monto) <= 0 || Number(pago.monto) > Number(mensualidadPagoSeleccionada.saldo)) {
        mostrarEstadoPagoMensualidad('El monto debe ser mayor que cero y no superar el saldo pendiente.', true);
        limpiarPagoPendiente(mensualidadId);
        return;
    }

    const boton = form.querySelector('[type="submit"]');
    boton.disabled = true;
    mostrarEstadoPagoMensualidad('Registrando pago...', false);
    try {
        await enviarAccionMensualidad({
            action: 'registrarPagoMensualidad',
            mensualidadId: pago.mensualidadId,
            monto: pago.monto,
            medioPago: pago.medioPago,
            referencia: pago.referencia,
            idempotencyKey: pago.idempotencyKey
        });
        limpiarPagoPendiente(mensualidadId);
        cerrarPagoMensualidad();
        mostrarNotificacion('Pago de mensualidad registrado correctamente.');
        await cargarMensualidades();
    } catch (error) {
        console.error('Error registrando pago de mensualidad:', error);
        mostrarEstadoPagoMensualidad(error.message || 'No se pudo confirmar el pago.', true);
        if (error.definitivelyRejected) {
            limpiarPagoPendiente(mensualidadId);
            bloquearFormularioPagoMensualidad(form, false);
        } else {
            bloquearFormularioPagoMensualidad(form, true);
        }
    } finally {
        boton.disabled = false;
    }
}

function crearClaveIdempotenciaMensualidad() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return window.crypto.randomUUID();
    }
    return `mens-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function mostrarEstadoPagoMensualidad(mensaje, esError) {
    const el = document.getElementById('mensualidad-pago-status');
    el.textContent = mensaje;
    el.classList.toggle('mensualidad-status--error', Boolean(mensaje && esError));
    el.classList.toggle('mensualidad-status--info', Boolean(mensaje && !esError));
}

function cerrarPagoMensualidad() {
    const modal = document.getElementById('modal-pago-mensualidad');
    modal.classList.remove('active');
    modal.setAttribute('aria-hidden', 'true');
    mensualidadPagoSeleccionada = null;
}

function iniciarInterfazMensualidades() {
    const formPago = document.getElementById('form-pago-mensualidad');
    if (!formPago || formPago.dataset.initialized) return;
    formPago.dataset.initialized = 'true';
    formPago.addEventListener('submit', guardarPagoMensualidad);

    document.querySelectorAll('[data-cerrar-pago-mensualidad]').forEach(boton => {
        boton.addEventListener('click', cerrarPagoMensualidad);
    });
    document.getElementById('modal-pago-mensualidad').addEventListener('click', event => {
        if (event.target.id === 'modal-pago-mensualidad') cerrarPagoMensualidad();
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && document.getElementById('modal-pago-mensualidad').classList.contains('active')) {
            cerrarPagoMensualidad();
        }
    });
}

document.addEventListener('DOMContentLoaded', iniciarInterfazMensualidades);
