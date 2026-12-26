// ============================================
// domiciliario-solicitudes.js — ★ v3.0 Solicitudes disponibles
// Solicitudes creadas por las tiendas ("Solicitar domiciliario").
// El domiciliario ve las pendientes y puede ACEPTARLAS. El GAS decide
// el ganador (LockService): el primero crea un pedido normal a su
// nombre (estado "listo") y el resto ve "Ya la tomó otro".
// ============================================

let solicitudesDomiCache = [];
let aceptandoSolicitudDomi = false;

// ============================================
// CARGA + RENDER
// ============================================
async function cargarSolicitudesDomiciliario() {
    if (!miDomiciliarioId) return;
    try {
        const res = await fetchConToken(`${API_URL}?action=getSolicitudes`);
        const solicitudes = await res.json();
        solicitudesDomiCache = Array.isArray(solicitudes) ? solicitudes : [];
        renderizarSolicitudesDisponibles();
        await cargarPedidosDisponibles(); // ★ v4.0
    } catch (error) {
        console.warn('[DOMI] No se pudieron cargar las solicitudes:', error.message);
        const contenedor = document.getElementById('solicitudes-disponibles');
        if (contenedor && !contenedor.innerHTML.trim()) {
            contenedor.hidden = false;
            contenedor.innerHTML = `<div class="panel-card empty-state"><i class="fas fa-triangle-exclamation"></i><h3>No se pudieron cargar los pedidos disponibles</h3><p>Revisa tu conexión e inténtalo de nuevo.</p><button class="btn btn-secondary" type="button" onclick="cargarSolicitudesDomiciliario()"><i class="fas fa-sync-alt"></i> Reintentar</button></div>`;
        }
    }
}

function renderizarSolicitudesDisponibles() {
    const contenedor = document.getElementById('solicitudes-disponibles');
    if (!contenedor) return;

    const pendientes = solicitudesDomiCache
        .filter(s => s.estado === 'pendiente')
        .sort((a, b) => new Date(a.fecha) - new Date(b.fecha)); // la más vieja primero

    const pedidosListos = pedidosDisponiblesCache;
    if (pendientes.length === 0 && pedidosListos.length === 0) {
        contenedor.hidden = true;
        contenedor.innerHTML = '';
        return;
    }

    contenedor.hidden = false;
    contenedor.innerHTML = `
        <h3 class="solicitudes-disponibles-titulo"><i class="fas fa-bullhorn"></i> Disponibles (${pendientes.length + pedidosListos.length})
            <small>· el primero en tomarlo se lo lleva</small></h3>
        <div class="pedidos-grid">${pedidosListos.map(tarjetaPedidoDisponible).join('')}${pendientes.map(tarjetaSolicitudDisponible).join('')}</div>`;
}

function tarjetaSolicitudDisponible(s) {
    const numero = s.numeroPedido || ('SD-' + s.id);
    const zonaTxt = s.zonaNombre ? ` · Zona: ${esc(s.zonaNombre)}` : '';
    const detalle = s.detalle ? `<p class="solicitud-disponible-detalle"><i class="fas fa-box"></i> ${esc(s.detalle)}</p>` : '';
    // ★ v3.4: la tienda ya no envía dirección de entrega — se coordina
    // con el cliente por el teléfono de contacto. Filas vacías fuera.
    const entregaHtml = (s.clienteDireccion || s.zonaNombre)
        ? `<p><strong>Entrega:</strong> ${esc(s.clienteDireccion || 'se coordina con el cliente por teléfono')}${zonaTxt}</p>`
        : '';
    const clienteHtml = s.clienteNombre
        ? `<p><strong>Cliente:</strong> ${esc(s.clienteNombre)} · <a href="tel:${esc(s.clienteTelefono || '')}">${esc(s.clienteTelefono || '')}</a></p>`
        : (s.clienteTelefono ? `<p><strong><i class="fas fa-phone"></i> Teléfono del cliente:</strong> <a href="tel:${esc(s.clienteTelefono)}">${esc(s.clienteTelefono)}</a></p>` : '');
    const pagoHtml = s.metodoPago ? `<p><strong>Pago:</strong> ${esc(s.metodoPago)}</p>` : '';
    // El mapa apunta a la entrega si hay dirección; si no, a la recogida.
    const dirMapa = s.clienteDireccion || s.tiendaDireccion || '';
    const etiquetaMapa = s.clienteDireccion ? 'Mapa entrega' : 'Mapa recogida';

    return `
        <div class="panel-card pedido-card solicitud-disponible-card">
            <div class="pedido-header">
                <h3>Solicitud ${esc(numero)}</h3>
                <span class="estado-badge estado-pendiente">${formatearPrecio(s.valorDomicilio || 0)}</span>
            </div>
            <div class="pedido-info">
                <p><strong><i class="fas fa-store" style="color:var(--secondary);margin-right:4px"></i>Recogida:</strong> ${esc(s.tiendaNombre || '')}</p>
                <p><strong><i class="fas fa-location-dot"></i> ${esc(s.tiendaDireccion || '')}</strong></p>
                ${entregaHtml}
                ${clienteHtml}
                ${detalle}
                ${pagoHtml}
            </div>
            <div class="estado-botones">
                <button class="btn btn-success btn-sm" onclick="abrirConfirmacionSolicitudDomi(${s.id})"><i class="fas fa-hand"></i> Aceptar</button>
                <button class="btn btn-info btn-sm" onclick="verMapa('${escapeQuotes(dirMapa)}')"><i class="fas fa-map"></i> ${etiquetaMapa}</button>
            </div>
        </div>`;
}

// ============================================
// CONFIRMACIÓN — al aceptar se muestra la info de recogida
// ============================================
function abrirConfirmacionSolicitudDomi(solicitudId) {
    const s = solicitudesDomiCache.find(x => String(x.id) === String(solicitudId));
    if (!s) return;
    const numero = s.numeroPedido || ('SD-' + s.id);
    const zonaTxt = s.zonaNombre ? ` (Zona: ${esc(s.zonaNombre)})` : '';
    // ★ v3.4: dirección de entrega opcional — se coordina por teléfono
    const entregaHtml = (s.clienteDireccion || s.zonaNombre)
        ? `<p>${esc(s.clienteDireccion || 'se coordina con el cliente por teléfono')}${zonaTxt}</p>`
        : '<p>Se coordina con el cliente por teléfono.</p>';
    const clienteHtml = s.clienteNombre
        ? `<p><strong>Cliente:</strong> ${esc(s.clienteNombre)} · <a href="tel:${esc(s.clienteTelefono || '')}">${esc(s.clienteTelefono || '')}</a></p>`
        : (s.clienteTelefono ? `<p><strong>Teléfono del cliente:</strong> <a href="tel:${esc(s.clienteTelefono)}">${esc(s.clienteTelefono)}</a></p>` : '');
    const pagoHtml = s.metodoPago ? `<p><strong>Pago:</strong> ${esc(s.metodoPago)}</p>` : '';

    const m = document.createElement('div');
    m.className = 'modal active modal-domiciliario';
    m.id = 'modalConfirmarSolicitudDomi';
    m.innerHTML = `<div class="modal-content" style="max-width:480px">
        <div class="modal-header"><h3><i class="fas fa-hand"></i> Tomar solicitud ${esc(numero)}</h3>
            <button class="close-modal" onclick="document.getElementById('modalConfirmarSolicitudDomi').remove()"><i class="fas fa-times"></i></button></div>
        <div class="detalle-pedido">
            <h4 style="margin-top:.2rem"><i class="fas fa-store" style="color:var(--secondary)"></i> Recoges en:</h4>
            <p><strong>${esc(s.tiendaNombre || '')}</strong></p>
            <p>${esc(s.tiendaDireccion || '')}</p>
            <h4 style="margin-top:1rem"><i class="fas fa-location-dot"></i> Entregas en:</h4>
            ${entregaHtml}
            ${clienteHtml}
            ${s.detalle ? `<p><strong>Lleva:</strong> ${esc(s.detalle)}</p>` : ''}
            ${pagoHtml}
            <div class="total-pedido"><strong>Ganas: ${formatearPrecio(s.valorDomicilio || 0)}</strong></div>
        </div>
        <div style="margin-top:1rem;display:flex;gap:.5rem">
            <button class="btn btn-success" style="flex:1" onclick="confirmarAceptarSolicitudDomi(${s.id})"><i class="fas fa-check"></i> Aceptar solicitud</button>
            <button class="btn btn-secondary" style="flex:1" onclick="document.getElementById('modalConfirmarSolicitudDomi').remove()">Cancelar</button>
        </div>
    </div>`;
    document.body.appendChild(m);
    m.addEventListener('click', e => { if (e.target === m) m.remove(); });
}

// ============================================
// ACEPTAR — el GAS resuelve la carrera (LockService)
// ============================================
async function confirmarAceptarSolicitudDomi(solicitudId) {
    if (aceptandoSolicitudDomi) return;
    aceptandoSolicitudDomi = true;
    if (navigator.vibrate) navigator.vibrate([200, 80, 200]);

    const s = solicitudesDomiCache.find(x => String(x.id) === String(solicitudId));
    const numero = s ? (s.numeroPedido || ('SD-' + s.id)) : solicitudId;

    const modal = document.getElementById('modalConfirmarSolicitudDomi');
    if (modal) modal.remove();

    try {
        const res = await fetchConToken(`${API_URL}?action=aceptarSolicitud`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ solicitudId: String(solicitudId) })
        });
        const data = await res.json();

        if (data.success) {
            mostrarToast('¡Es tuya!', `Solicitud ${numero} aceptada. El pedido ya está en tu lista (sección "Listos").`, 'success', 8000);
            await cargarPedidosDomiciliario(miDomiciliarioId);
            cargarSolicitudesDomiciliario();
        } else if (data.code === 'YA_TOMADA' || data.code === 'NO_DISPONIBLE') {
            mostrarToast('Llegaste tarde', data.error || 'Otro domiciliario ya la tomó.', 'error', 6000);
            cargarSolicitudesDomiciliario();
        } else {
            mostrarToast('No se pudo aceptar', data.error || 'Intenta de nuevo.', 'error', 6000);
            cargarSolicitudesDomiciliario();
        }
    } catch (error) {
        mostrarToast('Error de conexión', 'No se pudo confirmar la solicitud. Intenta de nuevo.', 'error', 6000);
    } finally {
        aceptandoSolicitudDomi = false;
    }
}

// ============================================
// NOTIFICACIONES EN VIVO (llamadas desde domiciliario.js)
// ============================================
function notificarNuevaSolicitudDomi(data, esReenvio) {
    reproducirSonidoAlerta();
    mostrarToast(
        esReenvio ? '🔁 Solicitud reenviada' : '📣 ¡Nueva solicitud de domicilio!',
        data.mensaje || 'Una tienda necesita un domiciliario',
        'pedido',
        10000
    );
    enviarNotificacionNavegador(esReenvio ? 'Solicitud reenviada' : 'Nueva solicitud de domicilio', {
        body: data.mensaje || 'Una tienda necesita un domiciliario',
        icon: '/assets/img/icon-192x192.png',
        badge: '/assets/img/icon-192x192.png',
        tag: `solicitud-domi-${(data.solicitud && data.solicitud.id) || Date.now()}`,
        requireInteraction: true,
        silent: true,
        data: { url: '/domiciliario.html' }
    });
    cargarSolicitudesDomiciliario();
}

function refrescarTrasAsignacionSolicitud(data) {
    const esMia = miDomiciliarioId && data && String(data.domiciliarioId) === String(miDomiciliarioId);
    cargarSolicitudesDomiciliario();
    cargarPedidosDomiciliario(miDomiciliarioId);
    if (esMia) {
        mostrarToast('¡La tomaste!', `Pedido ${data.numeroPedido || ''} agregado a tu lista.`, 'success', 8000);
    }
}

// ============================================
// ★ v4.0 PEDIDOS DISPONIBLES (pedidos del catálogo marcados "listo")
// La tienda solo marca "listo". Aquí el domiciliario lo toma; el primero gana.
// ============================================
let pedidosDisponiblesCache = [];
let tomandoPedidoDisponible = false;

function notificarPedidoListoDisponible(data) {
    const numero = data.numeroPedido || data.pedidoId || '';
    const mensaje = `El pedido #${numero} ya está listo en la tienda. Tómalo desde Disponibles.`;
    reproducirSonidoAlerta();
    mostrarToast('🛵 ¡Pedido listo para recoger!', mensaje, 'pedido', 10000);
    enviarNotificacionNavegador('Pedido listo para recoger', {
        body: mensaje,
        icon: '/assets/img/icon-192x192.png',
        badge: '/assets/img/icon-192x192.png',
        tag: `pedido-listo-${data.pedidoId || numero}`,
        requireInteraction: true,
        silent: true,
        data: { url: '/domiciliario.html', pedidoId: String(data.pedidoId || '') }
    });
}

async function cargarPedidosDisponibles() {
    try {
        const res = await fetchConToken(`${API_URL}?action=getPedidosDisponibles`);
        const data = await res.json();
        pedidosDisponiblesCache = Array.isArray(data) ? data : [];
        renderizarSolicitudesDisponibles();
    } catch (error) {
        console.warn('[DOMI] No se pudieron cargar los pedidos disponibles:', error.message);
    }
}

function escDisponible(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function nombresTiendasDePedido(p) {
    let productos = [];
    try { productos = JSON.parse(p.productosJson || '[]'); } catch (e) { productos = []; }
    const nombres = [...new Set(productos.map(x => x.tiendaNombre).filter(Boolean))];
    return nombres.length ? nombres.join(', ') : 'Tienda';
}

function tarjetaPedidoDisponible(p) {
    // El campo `tomable` puede venir desactualizado de una versión anterior
    // del Apps Script. El estado del pedido es la fuente de verdad.
    const estado = String(p.estado || '').trim().toLowerCase();
    const estaListo = estado ? estado === 'listo' : p.tomable === true;
    const numero = escDisponible(p.numeroPedido || p.id);
    const productos = (() => {
        try {
            const lista = JSON.parse(p.productosJson || '[]');
            return Array.isArray(lista) ? lista : [];
        } catch (error) { return []; }
    })();
    const resumenProductos = productos.length
        ? `<p><strong><i class="fas fa-box"></i> Pedido:</strong> ${productos.map(x => `${escDisponible(x.cantidad || 1)} × ${escDisponible(x.nombre || 'Producto')}`).join(', ')}</p>`
        : '';
    const boton = estaListo
        ? `<button class="btn btn-success btn-sm" onclick="tomarPedidoDisponible(${Number(p.id)})">
            <i class="fas fa-hand"></i> Tomar pedido
        </button>`
        : '';
    return `
    <div class="panel-card pedido-card solicitud-disponible-card pedido-catalogo-disponible">
        <div class="pedido-header">
            <h3>Pedido #${numero}</h3>
            <span class="estado-badge ${estaListo ? 'estado-listo' : 'estado-pendiente'}">${estaListo ? 'Listo para recoger' : 'En preparación'}</span>
        </div>
        <div class="pedido-info">
            <p><strong><i class="fas fa-store"></i> Recogida:</strong> ${escDisponible(nombresTiendasDePedido(p))}</p>
            ${resumenProductos}
            <p><strong><i class="fas fa-credit-card"></i> Pago:</strong> ${escDisponible(p.metodoPago || 'Efectivo')}</p>
        </div>
        ${boton ? `<div class="estado-botones">${boton}</div>` : ''}
    </div>`;
}

async function tomarPedidoDisponible(pedidoId) {
    if (tomandoPedidoDisponible) return;
    tomandoPedidoDisponible = true;
    if (navigator.vibrate) navigator.vibrate([200, 80, 200]);
    try {
        const res = await fetchConToken(`${API_URL}?action=tomarPedido`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pedidoId: String(pedidoId) })
        });
        const data = await res.json();
        if (data.success) {
            const numero = data.pedido && data.pedido.numeroPedido ? data.pedido.numeroPedido : pedidoId;
            mostrarToast('¡Es tuyo!', `Pedido #${numero} en tu lista. Ve a recogerlo.`, 'success', 8000);
            await cargarPedidosDomiciliario(miDomiciliarioId);
        } else if (data.code === 'YA_TOMADA' || data.code === 'NO_DISPONIBLE') {
            mostrarToast('Llegaste tarde', data.error || 'Ya no está disponible.', 'error', 6000);
        } else {
            mostrarToast('No se pudo tomar', data.error || 'Intenta de nuevo.', 'error', 6000);
        }
    } catch (error) {
        mostrarToast('Error de conexión', 'No se pudo tomar el pedido. Intenta de nuevo.', 'error', 6000);
    } finally {
        tomandoPedidoDisponible = false;
        cargarSolicitudesDomiciliario();
    }
}
