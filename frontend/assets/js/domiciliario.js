// ============================================
// domiciliario.js — Panel del domiciliario
// Socket.IO (tiempo real) + Push (segundo plano)
// ============================================

let pedidosActivosCache = [];
let pedidosHistorialCache = [];
let HISTORIAL_KEY = 'domiciliario_historial';
let miDomiciliarioId = null;

// ★ VARIABLE GLOBAL PARA EL SONIDO REAL ★
let audioAlerta = null;

// ★ v3.8: Descuento fijo de Domidelis por domicilio entregado.
//   Con tope: si el valor del envío es menor a $1.000, se descuenta solo el valor del envío
//   (misma regla que aplica el backend al generar las liquidaciones y el informe "Pagos Domis").
const DESCUENTO_DOMIDELIS_POR_DOMICILIO = 1000;

// ─── NUEVA FUNCIÓN: FETCH SEGURO CON JWT ───
async function fetchConToken(url, opciones = {}) {
    const token = localStorage.getItem('token');
    if (!token) {
        cerrarSesion(); // Si no hay token, lo sacamos
        throw new Error('Sesión expirada');
    }

    opciones.headers = opciones.headers || {};
    if (opciones.headers instanceof Headers) {
        opciones.headers.append('Authorization', `Bearer ${token}`);
    } else {
        opciones.headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(url, opciones);

    // Si el servidor rechaza el token (401 No autorizado o 403 Prohibido)
    if (response.status === 401 || response.status === 403) {
        alert('Tu sesión ha expirado o no tienes permisos. Por favor, inicia sesión nuevamente.');
        cerrarSesion();
        throw new Error('No autorizado');
    }

    return response;
}

// ============================================
// CARGA INICIAL
// ============================================
async function cargarDomiciliarioData() {
    const sesion = obtenerSesion();
    if (!sesion || !sesion.id) return;
    miDomiciliarioId = sesion.id;

    // ★★★ NUEVO: Esperar de forma segura a que fcm-manager.js se inicialice ★★★
    const fcmInterval = setInterval(() => {
        if (typeof window.solicitarPermisoFCM === 'function') {
            clearInterval(fcmInterval);
            console.log(`⚙️ Registrando token FCM de Domiciliario ID: ${sesion.id}...`);
            window.solicitarPermisoFCM('domiciliario', null, sesion.id) // Guardará rol 'domiciliario' y usuarioId
                .then(token => {
                    if (token) console.log("✅ Token de domiciliario registrado con éxito:", token);
                })
                .catch(err => console.error("❌ Error al registrar token del domiciliario:", err));
        }
    }, 150);

    // ★ SOLUCIÓN: Buscamos el nombre en cualquiera de las variables donde pueda estar guardado
    const nombreUsuario = sesion.usuario || sesion.nombre || sesion.user || 'Domiciliario';

    const el = document.getElementById('user-display');
    if (el) el.innerHTML = `<i class="fas fa-user-circle"></i> ${nombreUsuario}`;

    // Actualizar nombre arriba y en configuración
    const elTop = document.getElementById('nombre-usuario-top');
    if (elTop) elTop.textContent = nombreUsuario;
    
    const elConfigNombre = document.getElementById('config-nombre');
    if (elConfigNombre) elConfigNombre.value = nombreUsuario;

    HISTORIAL_KEY = `domiciliario_historial_${miDomiciliarioId}`;
    restablecerFiltrosActivos();

    // PRECARGAR EL SONIDO
    if (!audioAlerta) {
        audioAlerta = new Audio('assets/sounds/alerta.aac');
        audioAlerta.volume = 1.0;
    }

    cargarHistorialLocal();
    await cargarPedidosDomiciliario(sesion.id);
    if (typeof cargarSolicitudesDomiciliario === 'function') cargarSolicitudesDomiciliario();

    const socket = conectarSocket('domiciliario', sesion.id);

    socket.on('connect', () => {
        console.log(`✅ [DOMI] Socket: ${socket.id}`);
        const chip = document.getElementById('mi-presencia');
        if (chip) {
            const dot = chip.querySelector('.presence-dot');
            const lab = chip.querySelector('.presence-label');
            if (dot) {
                dot.classList.remove('presence-away', 'presence-offline');
                dot.classList.add('presence-online');
            }
            if (lab) {
                lab.className = 'presence-label presence-online';
                lab.textContent = 'Conectado';
            }
        }
    });

    document.addEventListener('visibilitychange', () => {
        const chip = document.getElementById('mi-presencia');
        if (!chip) return;
        const hidden = document.hidden;
        const estado = hidden ? 'away' : 'online';
        const label = hidden ? 'En reposo' : 'Conectado';
        const dot = chip.querySelector('.presence-dot');
        const lab = chip.querySelector('.presence-label');
        if (dot) {
            dot.classList.remove('presence-online', 'presence-away', 'presence-offline');
            dot.classList.add('presence-' + estado);
        }
        if (lab) {
            lab.className = 'presence-label presence-' + estado;
            lab.textContent = label;
        }
    });

    socket.on('nuevoPedidoAsignado', (data) => {
        console.log('🔔 [DOMI] nuevoPedidoAsignado:', data);
        notificarNuevoPedidoAsignado(data);
    });

    socket.on('pedidoAsignado', (data) => {
        if (String(data.domiciliarioId) === String(miDomiciliarioId)) {
            cargarPedidosDomiciliario(miDomiciliarioId);
        }
    });

    socket.on('estadoActualizado', () => {
        cargarPedidosDomiciliario(miDomiciliarioId);
    });

    // ★ v3.0 SOLICITUDES DE DOMICILIARIO (creadas por las tiendas)
    socket.on('nuevaSolicitudDomiciliario', (data) => {
        console.log('📣 [DOMI] nuevaSolicitudDomiciliario:', data);
        if (typeof notificarNuevaSolicitudDomi === 'function') notificarNuevaSolicitudDomi(data, false);
    });

    socket.on('solicitudReenviada', (data) => {
        console.log('🔁 [DOMI] solicitudReenviada:', data);
        if (typeof notificarNuevaSolicitudDomi === 'function') notificarNuevaSolicitudDomi(data, true);
    });

    socket.on('solicitudAsignada', (data) => {
        console.log('📢 [DOMI] solicitudAsignada:', data);
        if (typeof refrescarTrasAsignacionSolicitud === 'function') refrescarTrasAsignacionSolicitud(data);
    });

    socket.on('solicitudCancelada', () => {
        if (typeof cargarSolicitudesDomiciliario === 'function') cargarSolicitudesDomiciliario();
    });

    // ★ v4.0: pedidos del catálogo que pasan a "listo" o se toman / sueltan
    const refrescarDisponibles = () => {
        if (typeof cargarSolicitudesDomiciliario === 'function') cargarSolicitudesDomiciliario();
    };
    socket.on('pedidoDisponible', (data) => {
        if (data && data.motivo === 'listo' && typeof notificarPedidoListoDisponible === 'function') {
            notificarPedidoListoDisponible(data);
        }
        refrescarDisponibles();
    });
    socket.on('pedidoTomado', refrescarDisponibles);

    window.addEventListener('socket:reconectado', (event) => {
        const identificacion = event.detail && event.detail.identificacion;
        if (!identificacion ||
            identificacion.rol !== 'domiciliario' ||
            String(identificacion.id) !== String(miDomiciliarioId)) {
            return;
        }

        console.log('🔄 [DOMI] Socket reconectado — refrescando pedidos');
        cargarPedidosDomiciliario(miDomiciliarioId);
        if (typeof cargarSolicitudesDomiciliario === 'function') cargarSolicitudesDomiciliario();
    });
}

// ============================================
// NOTIFICACIÓN AL DOMICILIARIO
// ============================================
function notificarNuevoPedidoAsignado(data) {
    const pedidoId = data.pedidoId || (data.pedido ? data.pedido.id : '?');
    const numeroPedido = data.numeroPedido || (data.pedido && data.pedido.numeroPedido) || pedidoId;
    const mensaje = data.mensaje || `Pedido #${numeroPedido} asignado`;

    reproducirSonidoAlerta();
    mostrarToast('🛵 Nueva Asignación', mensaje, 'pedido', 10000);

    enviarNotificacionNavegador('Nuevo pedido asignado', {
        body: mensaje,
        icon: '/assets/img/icon-192x192.png',
        badge: '/assets/img/icon-192x192.png',
        tag: `pedido-${pedidoId}`,
        requireInteraction: true,
        silent: true, // Mantenemos silent en true para que no suene el timbre del sistema operativo
        
        // ★★★ ELIMINADA la línea 'vibrate' PARA EVITAR EL ERROR EN CONSOLA ★★★
        // (No se puede usar vibrate junto con silent: true en el estándar de notificaciones web)
        
        data: { url: '/domiciliario.html', pedidoId, numeroPedido }
    });

    cargarPedidosDomiciliario(miDomiciliarioId);
}

function reproducirSonidoAlerta() {
    try {
        if (!audioAlerta) {
            audioAlerta = new Audio('assets/sounds/alerta.aac');
            audioAlerta.volume = 1.0;
        }
        audioAlerta.currentTime = 0;
        audioAlerta.play().catch(e => {
            console.warn('⚠️ Navegador bloqueó el audio automático.');
            const desbloquearAudio = () => {
                audioAlerta.play().catch(() => {});
                document.removeEventListener('click', desbloquearAudio);
                document.removeEventListener('touchstart', desbloquearAudio);
            };
            document.addEventListener('click', desbloquearAudio, { once: true });
            document.addEventListener('touchstart', desbloquearAudio, { once: true });
        });
    } catch (e) {
        console.error('Error al reproducir alerta.aac:', e);
    }
}

// ============================================
// CARGAR PEDIDOS
// ============================================
async function cargarPedidosDomiciliario(domiciliarioId) {
    try {
        const res = await fetchConToken(`${API_URL}?action=getPedidos&domiciliario=${domiciliarioId}`);
        const pedidos = await res.json();
        pedidosActivosCache = pedidos.filter(p => !['entregado', 'cancelado'].includes(String(p.estado || '').toLowerCase().trim()));
        pedidos
            .filter(p => String(p.estado || '').toLowerCase().trim() === 'entregado' && String(p.domiciliarioId) === String(domiciliarioId))
            .forEach(p => agregarAHistorialLocal(p));
        guardarHistorialLocal();
        renderizarPedidosActivos();
        renderizarHistorial();
        actualizarBadges();
    } catch (error) {
        const c = document.getElementById('pedidos-activos');
        if (c) c.innerHTML = `<div class="empty-state"><i class="fas fa-exclamation-triangle"></i><h3>Error cargando</h3><button onclick="cargarDomiciliarioData()" class="btn btn-secondary"><i class="fas fa-sync-alt"></i> Reintentar</button></div>`;
    }
}

// ============================================
// HISTORIAL LOCAL
// ============================================
function cargarHistorialLocal() {
    try { pedidosHistorialCache = JSON.parse(localStorage.getItem(HISTORIAL_KEY) || '[]'); }
    catch (e) { pedidosHistorialCache = []; }
}
function guardarHistorialLocal() {
    if (pedidosHistorialCache.length > 100) pedidosHistorialCache = pedidosHistorialCache.slice(0, 100);
    localStorage.setItem(HISTORIAL_KEY, JSON.stringify(pedidosHistorialCache));
}
function agregarAHistorialLocal(p) {
    const existente = pedidosHistorialCache.find(h => String(h.id) === String(p.id));
    const fechaEntrega = p.fechaEntrega || existente?.fechaEntrega || p.fecha || existente?.fechaEntregaLocal;
    if (existente) Object.assign(existente, p, { fechaEntregaLocal: fechaEntrega });
    else pedidosHistorialCache.unshift({ ...p, fechaEntregaLocal: fechaEntrega });
}

// ============================================
// RENDERIZAR ACTIVOS
// ============================================
function renderizarPedidosActivos() {
    const c = document.getElementById('pedidos-activos');
    if (!c) return;
    if (pedidosActivosCache.length === 0) {
        c.innerHTML = `<div class="empty-state"><i class="fas fa-motorcycle"></i><h3>Sin pedidos activos</h3><p>Aparecerán aquí automáticamente</p><button onclick="cargarDomiciliarioData()" class="btn btn-secondary"><i class="fas fa-sync-alt"></i> Actualizar</button></div>`;
        return;
    }
    const pedidosFiltrados = FiltrosPedidos.filtrar(pedidosActivosCache, leerFiltrosDomiciliario('activos', true));
    if (pedidosFiltrados.length === 0) {
        c.innerHTML = `<div class="empty-state"><i class="fas fa-calendar-xmark"></i><h3>Sin pedidos en este período</h3><p>Ajusta las fechas o limpia la búsqueda para revisar otros pedidos.</p></div>`;
        return;
    }
    const aceptados = pedidosFiltrados.filter(p => p.estado === 'aceptado');
    const listo = pedidosFiltrados.filter(p => p.estado === 'listo');
    const pendientes = pedidosFiltrados.filter(p => p.estado === 'pendiente');
    const enCamino = pedidosFiltrados.filter(p => p.estado === 'en camino');
    let html = '';
    if (listo.length) { html += `<h3 class="estado-seccion"><i class="fas fa-check-double"></i> Listos (${listo.length})</h3><div class="pedidos-grid">${renderCards(listo)}</div>`; }
    if (pendientes.length) { html += `<h3 class="estado-seccion"><i class="fas fa-clock"></i> Pendientes (${pendientes.length})</h3><div class="pedidos-grid">${renderCards(pendientes)}</div>`; }
    if (aceptados.length) { html += `<h3 class="estado-seccion"><i class="fas fa-check-circle"></i> Aceptados (${aceptados.length})</h3><div class="pedidos-grid">${renderCards(aceptados)}</div>`; }
    if (enCamino.length) { html += `<h3 class="estado-seccion"><i class="fas fa-shipping-fast"></i> En Camino (${enCamino.length})</h3><div class="pedidos-grid">${renderCards(enCamino)}</div>`; }
    c.innerHTML = html;
}

function renderCards(pedidos) {
    return pedidos.map(p => crearTarjetaPedidoDomiciliario(p)).join('');
}

// ============================================
// RENDERIZAR HISTORIAL
// ============================================
function renderizarHistorial() {
    const c = document.getElementById('pedidos-historial');
    if (!c) return;
    const tipoSeleccionado = document.getElementById('historial-tipo')?.value || 'todos';
    const pedidosPorTipo = tipoSeleccionado === 'todos' ? pedidosHistorialCache : pedidosHistorialCache.filter(p => tipoPedidoHistorial(p) === tipoSeleccionado);
    let filtrados = FiltrosPedidos.filtrar(pedidosPorTipo, {
        ...leerFiltrosDomiciliario('historial'),
        fecha: pedido => pedido.fechaEntrega || pedido.fechaEntregaLocal || pedido.fecha
    });
    filtrados.sort((a, b) =>
        FiltrosPedidos.obtenerFechaBogota(b.fechaEntrega || b.fechaEntregaLocal || b.fecha)
            .localeCompare(FiltrosPedidos.obtenerFechaBogota(a.fechaEntrega || a.fechaEntregaLocal || a.fecha))
    );

    actualizarEstadisticas();

    if (!filtrados.length) {
        c.innerHTML = `<div class="empty-state"><i class="fas fa-inbox"></i><h3>Sin pedidos en este período</h3></div>`;
        return;
    }
    c.innerHTML = filtrados.map(p => crearTarjetaPedidoHistorial(p)).join('');
}

function tipoPedidoHistorial(pedido) {
    const numero = String(pedido.numeroPedido || '').trim().toUpperCase();
    let productos = pedido.productosJson || [];
    if (typeof productos === 'string') {
        try { productos = JSON.parse(productos); } catch (_) { productos = []; }
    }
    const esSolicitud = numero.startsWith('SD-') || (Array.isArray(productos) && productos.some(producto => producto && producto.solicitudId));
    return esSolicitud ? 'solicitud' : 'tienda';
}

// ★ v3.8: Valor del domicilio (envío) de un pedido = total − subtotal de productos.
//   Misma fórmula que usan el backend (liquidaciones) y el informe "Pagos Domis" del admin.
function calcularEnvioPedido(p) {
    let productos = [];
    try { productos = JSON.parse(p.productosJson || '[]'); } catch (e) { productos = []; }
    const subtotalProductos = productos.reduce((s, pr) => s + (parseFloat(pr && pr.subtotal) || 0), 0);
    return Math.max(0, (parseFloat(p.total) || 0) - subtotalProductos);
}

// ★ v3.8: Estadísticas FIJAS del DÍA (fecha Bogotá) — NO dependen de los filtros del historial.
//   Caja 1: domicilios entregados hoy · Caja 2: valor de esos domicilios (envíos) ·
//   Caja 3: descuento Domidelis de hoy (N × $1.000, con tope al valor del envío).
function actualizarEstadisticas() {
    const hoy = FiltrosPedidos.obtenerFechaBogota(new Date());
    const entregadosHoy = pedidosHistorialCache.filter(p =>
        FiltrosPedidos.obtenerFechaBogota(p.fechaEntrega || p.fechaEntregaLocal || p.fecha) === hoy
    );

    let valorDomiciliosHoy = 0;
    let descuentoDomidelisHoy = 0;
    entregadosHoy.forEach(p => {
        const envio = calcularEnvioPedido(p);
        valorDomiciliosHoy += envio;
        descuentoDomidelisHoy += Math.min(envio, DESCUENTO_DOMIDELIS_POR_DOMICILIO);
    });

    const elEntregados = document.getElementById('total-entregados');
    const elValor = document.getElementById('total-ganado');
    const elDescuento = document.getElementById('descuento-domidelis-hoy');
    if (elEntregados) elEntregados.textContent = entregadosHoy.length;
    if (elValor) elValor.textContent = formatearPrecio(valorDomiciliosHoy);
    if (elDescuento) elDescuento.textContent = formatearPrecio(descuentoDomidelisHoy);
}

// ============================================
// ACCIONES
// ============================================
async function cambiarEstadoPedido(pedidoId, nuevoEstado, numeroPedido) {
    const numeroVisible = numeroPedido || pedidoId;
    let btn = null, orig = '';
    try {
        btn = event.target.closest('button'); orig = btn.innerHTML;
        btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
        const r = await fetchConToken(`${API_URL}?action=actualizarEstado&pedidoId=${pedidoId}&estado=${encodeURIComponent(nuevoEstado)}`);
        const d = await r.json();
        if (d.success) { mostrarToast('Actualizado', `Pedido #${numeroVisible} → ${nuevoEstado}`, 'success'); await cargarPedidosDomiciliario(miDomiciliarioId); }
        else { mostrarToast('Error', 'No se pudo actualizar', 'error'); btn.disabled = false; btn.innerHTML = orig; }
    } catch (e) { if (btn) { btn.disabled = false; btn.innerHTML = orig; } mostrarToast('Error', 'Conexión fallida', 'error'); }
}

async function soltarPedidoDomiciliario(pedidoId, numeroPedido) {
    const numeroVisible = numeroPedido || pedidoId;
    if (!confirm(`¿Quieres soltar el pedido #${numeroVisible}? Volverá a Disponibles para que otro domiciliario lo tome.`)) return;
    try {
        const respuesta = await fetchConToken(`${API_URL}?action=soltarPedido`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pedidoId: String(pedidoId) })
        });
        const resultado = await respuesta.json();
        if (!resultado.success) {
            mostrarToast('No se pudo soltar', resultado.error || 'El pedido ya no se puede liberar.', 'error', 6000);
            return;
        }
        mostrarToast('Pedido liberado', `El pedido #${numeroVisible} volvió a Disponibles.`, 'success', 6000);
        await cargarPedidosDomiciliario(miDomiciliarioId);
        if (typeof cargarSolicitudesDomiciliario === 'function') await cargarSolicitudesDomiciliario();
    } catch (error) {
        mostrarToast('Error de conexión', 'No se pudo liberar el pedido. Intenta de nuevo.', 'error', 6000);
    }
}

function marcarEntregado(id, numeroPedido) {
    const numeroVisible = numeroPedido || id;
    if (confirm(`¿Confirmas la entrega del pedido #${numeroVisible}?`)) {
        cambiarEstadoPedido(id, 'entregado', numeroVisible);
    }
}
function verMapa(dir) { window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(dir)}`, '_blank'); }

function verDetallePedidoDomiciliario(id, numeroPedido) {
    const p = pedidosActivosCache.find(x => x.id === id);
    if (!p) return;
    const numeroVisible = numeroPedido || p.numeroPedido || p.id;
    let productos = []; try { productos = JSON.parse(p.productosJson); } catch (e) { }
    const m = document.createElement('div');
    m.className = 'modal active modal-domiciliario';
    m.innerHTML = `<div class="modal-content" style="max-width:500px"><div class="modal-header"><h3><i class="fas fa-clipboard-list"></i> Pedido #${esc(numeroVisible)}</h3><button class="close-modal" onclick="this.closest('.modal').remove()"><i class="fas fa-times"></i></button></div>
    <div class="detalle-pedido">
        <p><strong>Cliente:</strong> ${p.clienteNombre}</p>
        <p><strong>Teléfono:</strong> <a href="tel:${p.clienteTelefono}">${p.clienteTelefono}</a></p>
        <p><strong>Dirección:</strong> ${p.clienteDireccion}</p>
        <p><strong>Pago:</strong> ${p.metodoPago || 'Efectivo'}</p>
        <p><strong>Fecha y hora:</strong> ${window.FechaPedido ? window.FechaPedido.formatear(p.fecha) : '-'}</p>
        <p><strong>Propina:</strong> ${parseFloat(p.propina) > 0 ? `<span style="color:#2A9D8F;font-weight:700;"><i class="fas fa-hand-holding-heart"></i> Sí — ${formatearPrecio(p.propina)}</span>` : 'No'}</p>
        <p><strong>Ref:</strong> ${p.referencias || 'Ninguna'}</p>
    <h4 style="margin-top:1rem">Productos por tienda:</h4>
        <div class="productos-lista">
        ${window.TarjetaBase.agruparProductosPorTienda(productos).map(grupo => `
                <section class="detalle-pedido-tienda">
                    <h4><i class="fas fa-store"></i> ${esc(grupo.nombre)}</h4>
                    ${(grupo.productos.find(p => p && p.direccionRecogida) ? `<div style="font-size:0.8rem;color:#888;margin:-6px 0 6px 2px;"><i class="fas fa-location-dot"></i> Recogida en: ${esc(grupo.productos.find(p => p && p.direccionRecogida).direccionRecogida)}</div>` : '')}
                    ${grupo.productos.map(x => `
                        <div class="producto-item">
                            <span>${x.cantidad}x ${esc(x.nombre)}</span>
                            <span>${formatearPrecio(x.subtotal)}</span>
                        </div>`).join('')}
                </section>`).join('')}
    </div>
    <div class="total-pedido"><strong>Total: ${formatearPrecio(p.total)}</strong></div>
    <div style="margin-top:1rem;display:flex;gap:.5rem"><button class="btn btn-success" style="flex:1" onclick="marcarEntregado(${p.id},'${escapeQuotes(numeroVisible)}');this.closest('.modal').remove()"><i class="fas fa-check"></i> Entregado</button><button class="btn btn-info" style="flex:1" onclick="verMapa('${escapeQuotes(p.clienteDireccion)}')"><i class="fas fa-map"></i> Mapa</button></div></div></div>`;
    document.body.appendChild(m);
    m.addEventListener('click', e => { if (e.target === m) m.remove(); });
}

// ============================================
// ★ CARGAR PERFIL PARA CONFIGURACIÓN ★
// ============================================
async function cargarPerfilConfig() {
    const sesion = obtenerSesion();
    if (!sesion || !sesion.id) return;

    try {
        const res = await fetchConToken(`${API_URL}?action=getPerfilDomiciliario&id=${sesion.id}`);
        const data = await res.json();
        
        if (data.success && data.perfil) {
            const p = data.perfil;
            document.getElementById('config-nombre').value = p.usuario || '';
            document.getElementById('config-nombreCompleto').value = p.nombreCompleto || '';
            document.getElementById('config-apellido').value = p.apellido || '';
            document.getElementById('config-tipoDocumento').value = p.tipoDocumento || '';
            document.getElementById('config-numeroDocumento').value = p.numeroDocumento || '';
            document.getElementById('config-fechaNacimiento').value = p.fechaNacimiento || '';
            document.getElementById('config-telefono').value = p.telefono || '';
            document.getElementById('config-correo').value = p.correo || '';

            // Bloquear campos de identidad si ya están llenos (Regla: Solo 1 vez)
            const camposIdentidad = ['config-nombreCompleto', 'config-apellido', 'config-tipoDocumento', 'config-numeroDocumento', 'config-fechaNacimiento'];
            camposIdentidad.forEach(id => {
                const el = document.getElementById(id);
                if (el.value.trim() !== '') {
                    el.setAttribute('readonly', true);
                    el.style.backgroundColor = '#f5f5f5';
                    el.style.color = 'var(--gray)';
                    if (el.tagName === 'SELECT') {
                        el.setAttribute('disabled', true);
                    }
                }
            });
        }
    } catch (e) {
        console.error('Error cargando perfil:', e);
    }
}

// ============================================
// ★ GUARDAR PERFIL Y CONTRASEÑA ★
// ============================================
async function guardarPerfilDomiciliario(event) {
    if (event) event.preventDefault();
    const sesion = obtenerSesion();
    if (!sesion || !sesion.id) return;

    const nuevoUsuario = document.getElementById('config-nombre').value.trim();
    const nombreCompleto = document.getElementById('config-nombreCompleto').value.trim();
    const apellido = document.getElementById('config-apellido').value.trim();
    const tipoDocumento = document.getElementById('config-tipoDocumento').value;
    const numeroDocumento = document.getElementById('config-numeroDocumento').value.trim();
    const fechaNacimiento = document.getElementById('config-fechaNacimiento').value;
    const telefono = document.getElementById('config-telefono').value.trim();
    const correo = document.getElementById('config-correo').value.trim();
    
    const passActual = document.getElementById('config-pass-actual').value;
    const passNueva = document.getElementById('config-pass-nueva').value;
    const passConfirmar = document.getElementById('config-pass-confirmar').value;

    if (!nuevoUsuario) {
        return mostrarToast('Error', 'El usuario no puede estar vacío.', 'error');
    }

    let requiereCambioPass = false;
    if (passNueva || passActual || passConfirmar) {
        requiereCambioPass = true;
        if (!passActual) return mostrarToast('Error', 'Debes ingresar tu contraseña actual.', 'error');
        if (passNueva.length < 6) return mostrarToast('Error', 'La nueva contraseña debe tener mínimo 6 caracteres.', 'error');
        if (!/[A-Z]/.test(passNueva)) return mostrarToast('Error', 'La nueva contraseña debe tener al menos una mayúscula.', 'error');
        if (passNueva !== passConfirmar) return mostrarToast('Error', 'Las contraseñas nuevas no coinciden.', 'error');
    }

    try {
        const params = new URLSearchParams();
        params.append('action', 'actualizarPerfilDomiciliario');
        params.append('id', sesion.id);
        params.append('usuario', nuevoUsuario);
        
        params.append('nombreCompleto', nombreCompleto);
        params.append('apellido', apellido);
        params.append('tipoDocumento', tipoDocumento);
        params.append('numeroDocumento', numeroDocumento);
        params.append('fechaNacimiento', fechaNacimiento);
        params.append('telefono', telefono);
        params.append('correo', correo);

        if (requiereCambioPass) {
            params.append('passwordActual', passActual);
            params.append('passwordNueva', passNueva);
        }

        const res = await fetchConToken(API_URL, {
            method: 'POST',
            body: params
        });
        
        const data = await res.json();

        if (data.success) {
            mostrarToast('Éxito', data.mensaje || 'Perfil actualizado correctamente', 'success');
            
            // Actualizar sesión local
            sesion.usuario = nuevoUsuario;
            localStorage.setItem('sesion', JSON.stringify(sesion));

            // Actualizar UI
            const elTop = document.getElementById('nombre-usuario-top');
            if (elTop) elTop.textContent = nuevoUsuario;
            const elUser = document.getElementById('user-display');
            if (elUser) elUser.innerHTML = `<i class="fas fa-user-circle"></i> ${nuevoUsuario}`;
            
            // Limpiar contraseñas y recargar perfil para aplicar bloqueos
            document.getElementById('config-pass-actual').value = '';
            document.getElementById('config-pass-nueva').value = '';
            document.getElementById('config-pass-confirmar').value = '';
            cargarPerfilConfig(); 
        } else {
            mostrarToast('Error', data.error || 'No se pudo actualizar el perfil', 'error');
        }
    } catch (e) {
        console.error('Error guardando perfil:', e);
        mostrarToast('Error', 'Fallo de conexión al guardar', 'error');
    }
}

// ============================================
// TABS, FILTROS, BADGES
// ============================================
function cambiarTab(tab) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(`tab-${tab}`).classList.add('active');
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    document.getElementById(`seccion-${tab}`).classList.add('active');
    
    if (tab === 'historial') renderizarHistorial();
    if (tab === 'configuracion') cargarPerfilConfig(); // ★ AGREGADO
}
function actualizarBadges() {
    const b1 = document.getElementById('badge-activos');
    const b2 = document.getElementById('badge-historial');
    if (b1) b1.textContent = pedidosActivosCache.length;
    if (b2) b2.textContent = pedidosHistorialCache.length;
}
function filtrarHistorial(periodo) {
    document.querySelectorAll('.filtro-btn').forEach(b => b.classList.remove('active'));
    const hoy = FiltrosPedidos.obtenerFechaBogota(new Date());
    const desde = document.getElementById('historial-desde');
    const hasta = document.getElementById('historial-hasta');
    const tipo = document.getElementById('historial-tipo');
    if (periodo === 'todos' && tipo) tipo.value = 'todos';
    const fechaActual = new Date(`${hoy}T00:00:00Z`);
    let inicio = '';
    let fin = '';

    if (periodo === 'hoy') {
        inicio = fin = hoy;
    } else if (periodo === 'ayer') {
        fechaActual.setUTCDate(fechaActual.getUTCDate() - 1);
        inicio = fin = fechaActual.toISOString().slice(0, 10);
    } else if (periodo === 'semana') {
        const diaSemana = fechaActual.getUTCDay();
        fechaActual.setUTCDate(fechaActual.getUTCDate() - diaSemana);
        inicio = fechaActual.toISOString().slice(0, 10);
        fin = hoy;
    } else if (periodo === 'mes') {
        const rango = FiltrosPedidos.obtenerRangoMesActual();
        inicio = rango.desde;
        fin = rango.hasta;
    }

    if (periodo !== 'personalizado') {
        if (desde) desde.value = inicio;
        if (hasta) hasta.value = fin;
        const boton = Array.from(document.querySelectorAll('.filtro-btn'))
            .find(elemento => elemento.getAttribute('onclick') === `filtrarHistorial('${periodo}')`);
        if (boton) boton.classList.add('active');
    }
    renderizarHistorial();
}

function leerFiltrosDomiciliario(prefix, mesActualPorDefecto = false) {
    const filtros = {
        desde: document.getElementById(`${prefix}-desde`)?.value || '',
        hasta: document.getElementById(`${prefix}-hasta`)?.value || '',
        busqueda: document.getElementById(`${prefix}-busqueda`)?.value || ''
    };
    if (mesActualPorDefecto && !filtros.desde && !filtros.hasta) {
        Object.assign(filtros, FiltrosPedidos.obtenerRangoMesActual());
    }
    return filtros;
}

function restablecerFiltrosActivos() {
    const rango = FiltrosPedidos.obtenerRangoMesActual();
    const desde = document.getElementById('activos-desde');
    const hasta = document.getElementById('activos-hasta');
    const busqueda = document.getElementById('activos-busqueda');
    if (desde) desde.value = rango.desde;
    if (hasta) hasta.value = rango.hasta;
    if (busqueda) busqueda.value = '';
    renderizarPedidosActivos();
}
function formatearTiempo(fecha) {
    const diff = Date.now() - new Date(fecha).getTime();
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'ahora';
    if (min < 60) return `hace ${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `hace ${h} h`;
    const d = Math.floor(h / 24);
    return d === 1 ? 'ayer' : `hace ${d} días`;
}

// ============================================
// PERMISOS
// ============================================
function verificarEstadoPermisos() {
    const b = document.getElementById('permisos-banner');
    if (!b) return;
    const ok = ('Notification' in window) && Notification.permission === 'granted';
    b.style.display = ok ? 'none' : 'flex';
}

// ============================================
// HELPERS
// ============================================
function escapeQuotes(str) {
    return String(str || "").replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

function formatearPrecio(valor) {
    return '$' + Number(valor || 0).toLocaleString('es-CO');
}

// ============================================
// ACTIVAR PERMISOS (Para el botón del banner)
// ============================================
async function activarPermisos() {
    let permiso = false;
    if ('Notification' in window) {
        permiso = (await Notification.requestPermission()) === 'granted';
    }

    const banner = document.getElementById('permisos-banner');
    if (banner) banner.style.display = 'none';

    if (permiso) {
        const sesion = obtenerSesion();
        if (sesion && sesion.id) {
            // ★ CORREGIDO: Esperar de forma segura a que fcm-manager.js termine de cargar en segundo plano
            const fcmInterval = setInterval(async () => {
                if (typeof window.solicitarPermisoFCM === 'function') {
                    clearInterval(fcmInterval);
                    await window.solicitarPermisoFCM('domiciliario', null, sesion.id);
                }
            }, 100);
        }
        mostrarToast('¡Listo!', 'Notificaciones de asignación activadas.', 'success', 6000);
    } else {
        mostrarToast('Atención', 'Notificaciones del sistema bloqueadas.', 'warning', 6000);
    }
}

// Hacerla accesible globalmente para el onclick del HTML
window.activarPermisos = activarPermisos;
