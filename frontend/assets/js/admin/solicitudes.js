// ============================================
// solicitudes.js — ★ v3.7 Sección "Solicitudes Domi" del admin
// Solicitudes creadas por las tiendas ("Solicitar domiciliario").
// El admin puede: verlas en vivo, REENVIAR la notificación si nadie
// la tomó, ASIGNARLA a un domiciliario concreto o cancelarlas.
// ============================================

let solicitudesCache = [];

// ============================================
// CARGA + RENDER
// ============================================
async function cargarSolicitudesAdmin() {
    try {
        const res = await fetchConToken(`${API_URL}?action=getSolicitudes`);
        const solicitudes = await res.json();
        solicitudesCache = Array.isArray(solicitudes) ? solicitudes : [];
        renderizarSolicitudesAdmin();
    } catch (error) {
        console.error('Error cargando solicitudes de domiciliario:', error);
        mostrarNotificacion('Error cargando solicitudes', 'error');
    }
}

function renderizarSolicitudesAdmin() {
    const contenedor = document.getElementById('solicitudes-domi-lista');
    if (!contenedor) return;

    const pendientes = solicitudesCache
        .filter(s => s.estado === 'pendiente')
        .sort((a, b) => new Date(a.fecha) - new Date(b.fecha)); // la más vieja primero (urgencia)
    const cerradas = solicitudesCache
        .filter(s => s.estado !== 'pendiente')
        .sort((a, b) => new Date(b.fechaActualizacion || b.fecha) - new Date(a.fechaActualizacion || a.fecha))
        .slice(0, 8);

    const badge = document.getElementById('badge-solicitudes');
    if (badge) {
        badge.textContent = pendientes.length;
        badge.style.display = pendientes.length > 0 ? 'inline-flex' : 'none';
    }

    let html = '';
    if (pendientes.length > 0) {
        html += `<h3 class="solicitudes-domi-subtitulo"><i class="fas fa-hourglass-half"></i> Pendientes (${pendientes.length}) — nadie las ha tomado</h3>`;
        html += pendientes.map(s => tarjetaSolicitudAdmin(s, true)).join('');
    }
    if (cerradas.length > 0) {
        html += `<h3 class="solicitudes-domi-subtitulo solicitudes-domi-subtitulo-sec"><i class="fas fa-clock-rotate-left"></i> Recientes</h3>`;
        html += cerradas.map(s => tarjetaSolicitudAdmin(s, false)).join('');
    }
    if (!html) {
        contenedor.innerHTML = "<div class='panel-card empty-state'>No hay solicitudes de domiciliario</div>";
        return;
    }
    contenedor.innerHTML = html;
}

function tarjetaSolicitudAdmin(s, esPendiente) {
    const numero = s.numeroPedido || ('SD-' + s.id);
    const fechaTexto = formatearFecha(s.fechaActualizacion || s.fecha);
    const zonaTxt = s.zonaNombre ? ` · Zona: ${esc(s.zonaNombre)}` : '';
    const detalle = s.detalle ? `<p class="solicitud-admin-detalle"><i class="fas fa-box"></i> ${esc(s.detalle)}</p>` : '';
    const reenvios = (s.reenvios || 0) > 0 ? ` · <i class="fas fa-rotate"></i> reenviada ${s.reenvios} vez${s.reenvios > 1 ? 'es' : ''}` : '';

    let estadoBadge = '';
    let acciones = '';
    if (esPendiente) {
        estadoBadge = `<span class="badge" style="background:#F4A261;color:#fff;"><i class="fas fa-hourglass-half"></i> Pendiente</span>`;
        acciones = `
            <button class="btn btn-warning btn-sm" onclick="reenviarSolicitudAdmin(${s.id})"><i class="fas fa-rotate-right"></i> Reenviar</button>
            <button class="btn btn-primary btn-sm" onclick="abrirAsignarSolicitud(${s.id})"><i class="fas fa-user-plus"></i> Asignar</button>
            <button class="btn btn-secondary btn-sm" onclick="cancelarSolicitudAdmin(${s.id})"><i class="fas fa-ban"></i> Cancelar</button>`;
    } else if (s.estado === 'asignada') {
        const asignadaPor = s.asignadaPor && String(s.asignadaPor).indexOf('admin:') === 0
            ? ' (por el admin)' : '';
        // ★ v3.5 FIX: el pedido derivado manda. Con pedidoEstado la tarjeta
        //   muestra el estado REAL (en camino / entregado) en vez de "Tomada"
        //   eterno, y un pedido entregado ya no cae al badge "Cancelada".
        const pedidoEstado = String(s.pedidoEstado || '').toLowerCase().trim().replace(/\s+/g, '-');
        if (pedidoEstado === 'entregado') {
            // ★ v3.7: mismo texto verde que la solicitud "entregada" — cubre las
            // solicitudes viejas atascadas en "asignada" con pedido ya entregado.
            estadoBadge = `<span class="badge" style="background:#28a745;color:#fff;"><i class="fas fa-circle-check"></i> Entregada</span>`;
        } else if (pedidoEstado === 'en-camino') {
            estadoBadge = `<span class="badge" style="background:#17a2b8;color:#fff;"><i class="fas fa-motorcycle"></i> En camino</span>`;
        } else {
            estadoBadge = `<span class="badge" style="background:#2A9D8F;color:#fff;"><i class="fas fa-check-circle"></i> Tomada${asignadaPor}</span>`;
        }
        acciones = `<span class="solicitud-admin-asignada"><i class="fas fa-clipboard-check"></i> Pedido #${esc(s.numeroPedido || s.id)} · domiciliario ID ${esc(s.domiciliarioId || '—')}</span>`;
    } else if (s.estado === 'entregada') {
        // ★ v3.7: el GAS marcó la solicitud "entregada" (el pedido SD- derivado
        // se entregó — 07-pedidos.gs → marcarSolicitudEntregadaSiExiste_).
        // Estado final: badge verde "Entregada", sin acciones, y SIN caer en
        // la rama de abajo que la pintaba como "Cancelada".
        estadoBadge = `<span class="badge" style="background:#28a745;color:#fff;"><i class="fas fa-circle-check"></i> Entregada</span>`;
        acciones = '';
    } else {
        estadoBadge = `<span class="badge" style="background:#e0e0e0;color:#666;"><i class="fas fa-ban"></i> Cancelada</span>`;
        acciones = '';
    }

    return `
        <div class="panel-card pedido-card solicitud-admin-card ${esPendiente ? 'solicitud-admin-pendiente' : ''}">
            <div class="pedido-header">
                <h3>Solicitud ${esc(numero)}</h3>
                ${estadoBadge}
                <span class="pedido-fecha-hora"><i class="fas fa-clock"></i> ${fechaTexto}${reenvios}</span>
            </div>
            <div class="pedido-info">
                <p><strong><i class="fas fa-store"></i> Recogida:</strong> ${esc(s.tiendaNombre || '')} — ${esc(s.tiendaDireccion || '')}</p>
                ${(s.clienteDireccion || s.zonaNombre) ? `<p><strong><i class="fas fa-location-dot"></i> Entrega:</strong> ${esc(s.clienteDireccion || 'se coordina con el cliente')}${zonaTxt}</p>` : ''}
                ${(s.clienteNombre || s.clienteTelefono) ? `<p><strong><i class="fas fa-user"></i> ${s.clienteNombre ? 'Cliente:' : 'Teléfono:'}</strong> ${esc(s.clienteNombre || '')}${(s.clienteNombre && s.clienteTelefono) ? ' · ' : ''}<a href="tel:${esc(s.clienteTelefono || '')}">${esc(s.clienteTelefono || '')}</a></p>` : ''}
                ${detalle}
                <p><strong><i class="fas fa-coins"></i> Domicilio:</strong> ${formatearPrecio(s.valorDomicilio || 0)}${s.metodoPago ? ' · ' + esc(s.metodoPago) : ''}</p>
            </div>
            <div class="estado-botones">${acciones}</div>
        </div>`;
}

// ============================================
// REENVIAR — vuelve a difundir la notificación a TODOS los domiciliarios
// ============================================
async function reenviarSolicitudAdmin(solicitudId) {
    const solicitud = solicitudesCache.find(s => String(s.id) === String(solicitudId));
    const numero = solicitud ? (solicitud.numeroPedido || ('SD-' + solicitud.id)) : solicitudId;
    if (!confirm(`¿Reenviar la solicitud ${numero} a todos los domiciliarios?`)) return;
    try {
        const res = await fetchConToken(`${API_URL}?action=reenviarSolicitud`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ solicitudId: String(solicitudId) })
        });
        const data = await res.json();
        if (data.success) {
            mostrarNotificacion(`🔁 Solicitud ${numero} reenviada a todos los domiciliarios`);
        } else {
            mostrarNotificacion(data.error || 'No se pudo reenviar', 'error');
        }
        cargarSolicitudesAdmin();
    } catch (error) {
        mostrarNotificacion('Error de conexión', 'error');
    }
}

// ============================================
// ASIGNAR — el admin la toma y la entrega a UN domiciliario
// Reusa el modal de asignación de pedidos (modalAsignarDomiciliario).
// confirmarAsignacion() detecta el modo por window.__asignarDesdeSolicitud.
// ============================================
function abrirAsignarSolicitud(solicitudId) {
    if (domiciliariosCache.length === 0) {
        mostrarNotificacion('No hay domiciliarios', 'error');
        return;
    }
    const solicitud = solicitudesCache.find(s => String(s.id) === String(solicitudId));
    if (!solicitud) return;

    window.__asignarDesdeSolicitud = {
        solicitudId: String(solicitud.id),
        numero: solicitud.numeroPedido || ('SD-' + solicitud.id)
    };

    document.getElementById('asignarPedidoId').textContent = window.__asignarDesdeSolicitud.numero;
    document.getElementById('buscarDomiciliario').value = '';
    renderizarDomiciliarios(domiciliariosCache);
    document.getElementById('modalAsignarDomiciliario').classList.add('active');
}

async function confirmarAsignacionSolicitud(domiciliarioId, domiciliarioNombre) {
    const info = window.__asignarDesdeSolicitud;
    if (!info) return;
    if (!confirm(`¿Asignar la solicitud ${info.numero} a ${domiciliarioNombre}? Se creará el pedido directamente a su nombre.`)) return;

    let nombreAdmin = 'admin';
    try {
        const sesion = (typeof obtenerSesion === 'function') ? obtenerSesion() : {};
        nombreAdmin = sesion.nombre || sesion.usuario || 'admin';
    } catch (e) { }

    try {
        const res = await fetchConToken(`${API_URL}?action=asignarSolicitudAdmin`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                solicitudId: info.solicitudId,
                domiciliarioId: String(domiciliarioId),
                asignadaPor: String(nombreAdmin)
            })
        });
        const data = await res.json();
        if (data.success) {
            mostrarNotificacion(`✅ Solicitud ${info.numero} asignada a ${domiciliarioNombre}`);
            cerrarModalAsignarDomiciliario();
            invalidarCacheGetPedidos();
            await cargarPedidosAdmin();
            cargarSolicitudesAdmin();
        } else {
            mostrarNotificacion(data.error || 'Error al asignar la solicitud', 'error');
        }
    } catch (error) {
        mostrarNotificacion('Error de conexión', 'error');
    }
}

// ============================================
// CANCELAR
// ============================================
async function cancelarSolicitudAdmin(solicitudId) {
    if (!confirm('¿Cancelar esta solicitud de domiciliario?')) return;
    try {
        const res = await fetchConToken(`${API_URL}?action=cancelarSolicitud`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ solicitudId: String(solicitudId), canceladaPor: 'admin' })
        });
        const data = await res.json();
        if (data.success) {
            mostrarNotificacion('Solicitud cancelada');
        } else {
            mostrarNotificacion(data.error || 'No se pudo cancelar', 'error');
        }
        cargarSolicitudesAdmin();
    } catch (error) {
        mostrarNotificacion('Error de conexión', 'error');
    }
}
