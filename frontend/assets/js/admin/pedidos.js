// ============================================
// pedidos.js — Pedidos activos, asignación y detalle
// ============================================

// Carga simple de domiciliarios (para el cache usado en asignación)
async function cargarDomiciliarios() {
    try {
        const res = await fetchConToken(`${API_URL}?action=getDomiciliarios`);
        const domiciliarios = await res.json();
        domiciliariosCache = domiciliarios;
    } catch (error) {
        console.error(error);
    }
}

// ============================================
// PEDIDOS ACTIVOS
// ============================================
async function cargarPedidosAdmin() {
    try {
        const res = await fetchConToken(`${API_URL}?action=getPedidos`);
        const pedidos = await res.json();
        const contenedor = document.getElementById("pedidos-admin");
        if (!contenedor) return;
        const activos = pedidos.filter(p => p.estado !== 'entregado' && p.estado !== 'cancelado');

        const badge = document.getElementById('badge-pedidos-activos');
        if (badge) {
            badge.textContent = activos.length;
            badge.style.display = activos.length > 0 ? 'inline-flex' : 'none';
        }

        if (activos.length === 0) {
            contenedor.innerHTML = "<div class='panel-card empty-state'>No hay pedidos activos</div>";
            return;
        }
        contenedor.innerHTML = activos.map(p => {
            const domi = domiciliariosCache.find(d => d.id == p.domiciliarioId);
            return crearTarjetaPedidoAdmin({
                ...p,
                domiciliarioNombre: domi ? domi.nombre : '',
                domiciliarioIndicador: domi ? badgePresencia('domiciliario', domi.id) : ''
            });
        }).join('');
        actualizarTiempoPedidosAdmin();
        if (!window.__relojPedidosAdmin) {
            window.__relojPedidosAdmin = setInterval(actualizarTiempoPedidosAdmin, 1000);
        }
    } catch (error) {
        console.error(error);
        mostrarNotificacion("Error cargando pedidos", "error");
    }
}

function actualizarTiempoPedidosAdmin() {
    document.querySelectorAll('[data-pedido-creado]').forEach(elemento => {
        const inicio = Number(elemento.dataset.pedidoCreado);
        if (!Number.isFinite(inicio) || inicio <= 0) {
            elemento.textContent = 'Sin fecha';
            return;
        }
        const totalSegundos = Math.max(0, Math.floor((Date.now() - inicio) / 1000));
        const horas = Math.floor(totalSegundos / 3600);
        const minutos = Math.floor((totalSegundos % 3600) / 60);
        const segundos = totalSegundos % 60;
        elemento.textContent = horas > 0
            ? `${horas} h ${String(minutos).padStart(2, '0')} min ${String(segundos).padStart(2, '0')} s`
            : `${minutos} min ${String(segundos).padStart(2, '0')} s`;
    });
}

// ============================================
// ASIGNACIÓN DE DOMICILIARIOS
// ============================================
function asignarDomiciliario(pedidoId, numeroPedido) {
    if (domiciliariosCache.length === 0) {
        mostrarNotificacion("No hay domiciliarios", "error");
        return;
    }
    pedidoIdAsignar = pedidoId;
    pedidoNumeroAsignar = numeroPedido || pedidoId;
    document.getElementById("asignarPedidoId").textContent = pedidoNumeroAsignar;
    document.getElementById("buscarDomiciliario").value = "";
    renderizarDomiciliarios(domiciliariosCache);
    document.getElementById("modalAsignarDomiciliario").classList.add("active");
}

function cerrarModalAsignarDomiciliario() {
    document.getElementById("modalAsignarDomiciliario").classList.remove("active");
    pedidoIdAsignar = null;
    pedidoNumeroAsignar = null;
    window.__asignarDesdeSolicitud = null;
}

function renderizarDomiciliarios(domiciliarios) {
    const contenedor = document.getElementById("listaDomiciliarios");
    const sinResultados = document.getElementById("sinResultados");
    if (!contenedor) return;
    if (domiciliarios.length === 0) {
        contenedor.innerHTML = "";
        if (sinResultados) sinResultados.style.display = "block";
        return;
    }
    if (sinResultados) sinResultados.style.display = "none";
    const orden = { online: 0, away: 1, offline: 2 };
    const ordenados = [...domiciliarios].sort((a, b) =>
        (orden[estadoPresencia('domiciliario', a.id)] ?? 2) - (orden[estadoPresencia('domiciliario', b.id)] ?? 2)
    );
    contenedor.innerHTML = ordenados.map(d => {
        const estado = estadoPresencia('domiciliario', d.id);
        return `
        <div class="domiciliario-item ${estado === 'offline' ? 'is-offline' : ''}" onclick="confirmarAsignacion(${d.id}, '${escapeQuotes(d.nombre)}')"
             style="display: flex; align-items: center; padding: 16px; margin-bottom: 12px; background: #fff; border: 2px solid #e0e0e0; border-radius: 16px; cursor: pointer;">
            <div style="width: 50px; height: 50px; background: linear-gradient(135deg, var(--dark), var(--accent)); border-radius: 50%; display: flex; align-items: center; justify-content: center; color: white; font-weight: 700; font-size: 1.3rem; margin-right: 16px; position: relative;">
                ${esc(String(d.nombre || '?').charAt(0).toUpperCase())}
            </div>
            <div style="flex: 1;">
                <div style="font-weight: 600; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    ${esc(d.nombre)}
                    ${badgePresencia('domiciliario', d.id)}
                </div>
                <div style="font-size: 0.85rem; color: var(--gray);"><i class="fas fa-phone"></i> ${esc(d.telefono || 'Sin teléfono')} | ID: ${d.id}</div>
            </div>
            <div style="color: var(--primary);"><i class="fas fa-chevron-right"></i></div>
        </div>`;
    }).join('');
}

function filtrarDomiciliarios() {
    const busqueda = document.getElementById("buscarDomiciliario").value.toLowerCase().trim();
    const filtrados = domiciliariosCache.filter(d =>
        d.nombre.toLowerCase().includes(busqueda) ||
        d.id.toString().includes(busqueda) ||
        (d.telefono && d.telefono.includes(busqueda))
    );
    renderizarDomiciliarios(filtrados);
}

async function confirmarAsignacion(domiciliarioId, domiciliarioNombre) {
    // ★ v3.0: si el modal se abrió desde una SOLICITUD de domiciliario,
    // la asignación va por asignarSolicitudAdmin (solicitudes.js)
    // y no por asignarDomiciliario.
    if (window.__asignarDesdeSolicitud && typeof confirmarAsignacionSolicitud === 'function') {
        return confirmarAsignacionSolicitud(domiciliarioId, domiciliarioNombre);
    }
    if (!pedidoIdAsignar) return;
    if (!confirm(`¿Asignar pedido #${pedidoNumeroAsignar} a ${domiciliarioNombre}?`)) return;
    try {
        const response = await fetchConToken(`${API_URL}?action=asignarDomiciliario&pedidoId=${pedidoIdAsignar}&domiciliarioId=${domiciliarioId}`);
        const data = await response.json();
        if (data.success) {
            mostrarNotificacion(`✅ Pedido #${pedidoNumeroAsignar} asignado a ${domiciliarioNombre}`);
            cerrarModalAsignarDomiciliario();
            await cargarPedidosAdmin();
        } else {
            mostrarNotificacion(data.error || "Error al asignar", "error");
        }
    } catch (error) {
        mostrarNotificacion("Error de conexión", "error");
    }
}

async function cambiarEstadoPedidoAdmin(pedidoId, numeroPedido) {
    const numeroVisible = numeroPedido || pedidoId;
    const estados = ["pendiente", "en camino", "entregado", "cancelado"];
    const nuevoEstado = prompt(`Nuevo estado para el pedido #${numeroVisible} (${estados.join(', ')}):`);
    if (!nuevoEstado || !estados.includes(nuevoEstado)) {
        mostrarNotificacion("Estado no válido", "error");
        return;
    }
    try {
        const response = await fetchConToken(`${API_URL}?action=actualizarEstado&pedidoId=${pedidoId}&estado=${encodeURIComponent(nuevoEstado)}`);
        const data = await response.json();
        if (data.success) {
            mostrarNotificacion(`Estado actualizado para el pedido #${numeroVisible}`);
            if (nuevoEstado === 'entregado') await cargarHistorialPedidos();
            invalidarCacheGetPedidos();
            await cargarPedidosAdmin();
        } else {
            mostrarNotificacion(data.error || "Error al actualizar", "error");
        }
    } catch (error) {
        mostrarNotificacion("Error de conexión", "error");
    }
}

async function verDetallePedido(pedidoId) {
    try {
        const res = await fetchConToken(`${API_URL}?action=getPedidos`);
        const pedidos = await res.json();
        const pedido = pedidos.find(p => p.id == pedidoId);
        if (!pedido) return;
        let productos = [];
        try { productos = JSON.parse(pedido.productosJson); } catch (e) { }
        const productosPorTienda = agruparProductosPorTienda(productos);
        const contenido = document.getElementById("detallePedidoContenido");
        contenido.innerHTML = `
            <div class="detalle-pedido">
                <p><strong>Pedido:</strong> #${esc(pedido.numeroPedido || pedido.id)}</p>
                <p><strong>Cliente:</strong> ${pedido.clienteNombre}</p>
                <p><strong>Dirección:</strong> ${pedido.clienteDireccion}</p>
                <p><strong>Teléfono:</strong> ${pedido.clienteTelefono}</p>
                <p><strong>Pago:</strong> ${esc(pedido.metodoPago || '—')}</p>
                ${pedido.referencias ? `<p><strong>Referencias:</strong> ${esc(pedido.referencias)}</p>` : ''}
                <p><strong>Propina:</strong> ${renderPropinaBadge(pedido)}</p>
                <p><strong>Fecha y hora:</strong> ${formatearFecha(pedido.fecha)}</p>
                <p><strong>Estado:</strong> <span class="badge badge-${pedido.estado.replace(/\s/g, '-')}">${pedido.estado}</span></p>
                <h4>Productos:</h4>
                <div class="productos-lista">
                    ${productosPorTienda.map(grupo => `
                        <section class="detalle-pedido-tienda">
                            <h4><i class="fas fa-store"></i> ${esc(grupo.nombre)}</h4>
                            ${grupo.productos.map(prod => `
                                <div class="producto-item" style="flex-direction:column; align-items:stretch; gap:4px;">
                                    <div style="display:flex; justify-content:space-between;">
                                        <span>${parseInt(prod.cantidad) || 1}x ${esc(prod.nombre)} (${esc(prod.cantidadTipo || 'UND')})</span>
                                        <span>${formatearPrecio(calcularSubtotalProductoPedido(prod))}</span>
                                    </div>
                                    ${formatearComplementosDetalle(prod.complementos)}
                                </div>
                            `).join('')}
                            <p class="detalle-pedido-subtotal"><strong>Subtotal de la tienda:</strong> ${formatearPrecio(grupo.subtotal)}</p>
                        </section>
                    `).join('')}
                </div>
                <div class="total-pedido"><strong>Total: ${formatearPrecio(pedido.total)}</strong></div>
            </div>
        `;
        document.getElementById("modalPedido").classList.add("active");
    } catch (error) {
        mostrarNotificacion("Error al cargar detalle", "error");
    }
}

function cerrarModalPedido() {
    document.getElementById("modalPedido").classList.remove("active");
}

// ============================================
// HELPERS DE TIENDAS EN PEDIDOS (usados también por historial)
// ============================================
function obtenerTiendasPedido(pedido) {
    let productos = [];
    try { productos = JSON.parse(pedido.productosJson || '[]'); } catch (e) { productos = []; }

    const tiendasMap = new Map();

    productos.forEach(p => {
        if (p.tiendaId) {
            const id = String(p.tiendaId);
            const nombre = p.tiendaNombre || tiendasCache.find(t => t.id == p.tiendaId)?.nombre || 'Tienda sin identificar';
            tiendasMap.set(id, nombre);
        }
    });

    if (pedido.tiendaId) {
        const id = String(pedido.tiendaId);
        const nombre = pedido.tiendaNombre || tiendasCache.find(t => t.id == pedido.tiendaId)?.nombre || 'Tienda sin identificar';
        tiendasMap.set(id, nombre);
    }

    return tiendasMap;
}

function obtenerTextoTiendas(pedido) {
    const tiendas = obtenerTiendasPedido(pedido);
    if (tiendas.size === 0) return '—';
    return Array.from(tiendas.values()).join(', ');
}

function agruparProductosPorTienda(productos) {
    const grupos = new Map();
    productos.forEach(producto => {
        const id = producto.tiendaId ? String(producto.tiendaId) : '';
        const tienda = id ? tiendasCache.find(t => String(t.id) === id) : null;
        const nombre = producto.tiendaNombre || (tienda && tienda.nombre) || 'Tienda sin identificar';
        const key = id || `nombre:${nombre}`;
        if (!grupos.has(key)) {
            grupos.set(key, { id, nombre, productos: [], subtotal: 0 });
        }
        const grupo = grupos.get(key);
        const subtotal = calcularSubtotalProductoPedido(producto);
        grupo.productos.push(producto);
        grupo.subtotal += subtotal;
    });
    return Array.from(grupos.values());
}

function calcularSubtotalProductoPedido(producto) {
    if (producto.subtotal !== undefined && producto.subtotal !== null) {
        return parseFloat(producto.subtotal) || 0;
    }
    const cantidad = parseInt(producto.cantidad) || 1;
    return (parseFloat(producto.precioUnitario || producto.precio) || 0) * cantidad;
}

// ============================================
// HELPER: COMPLEMENTOS EN DETALLE DE PEDIDO
// El texto llega como: "✦ Grupo: A, B | ✦ Grupo2: C"
// (así lo arma getExtrasTexto del checkout). Se parte por "|"
// y se pinta cada línea debajo del producto.
// ============================================
function formatearComplementosDetalle(textoComplementos) {
    if (!textoComplementos || String(textoComplementos).trim() === '') return '';

    const lineas = String(textoComplementos)
        .split('|')
        .map(l => l.trim())
        .filter(l => l !== '');

    if (lineas.length === 0) return '';

    return `
        <div style="font-size:0.8rem; color:var(--gray); padding:4px 10px; border-left:2px solid var(--accent); margin:2px 0 4px 0; line-height:1.5;">
            ${lineas.map(l => `<div>✔ ${esc(l)}</div>`).join('')}
        </div>
    `;
}

// ★ v4.0: alerta al admin de pedidos que siguen "pendiente" (la tienda no los marcó "listo")
function escAlertaAdmin(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function cargarAlertasPedidosPendientes() {
    const contenedor = document.getElementById('pedidos-admin');
    if (!contenedor || !contenedor.parentNode) return;
    let alerta = document.getElementById('alerta-pedidos-pendientes');
    try {
        const res = await fetchConToken(`${API_URL}?action=getPedidosPendientesAntiguos`);
        const lista = await res.json();
        if (!Array.isArray(lista) || lista.length === 0) {
            if (alerta) alerta.remove();
            return;
        }
        if (!alerta) {
            alerta = document.createElement('div');
            alerta.id = 'alerta-pedidos-pendientes';
            alerta.style.cssText = 'background:#fff3cd;border:1px solid #ffc107;padding:12px;border-radius:8px;margin:8px 0';
            contenedor.parentNode.insertBefore(alerta, contenedor);
        }
        alerta.innerHTML = `
            <strong><i class="fas fa-triangle-exclamation"></i> ${lista.length} pedido(s) requieren atención</strong>
            <ul>${lista.map(p => `<li>#${escAlertaAdmin(p.numeroPedido)} · ${escAlertaAdmin(p.clienteNombre)} · ${p.tipo === 'atrasado' ? 'sin entregar' : 'sin marcar "listo" por la tienda'} hace ${Number(p.minutos) || 0} min</li>`).join('')}</ul>`;
    } catch (error) {
        console.warn('[ADMIN] No se pudieron cargar las alertas de pedidos:', error.message);
    }
}

function iniciarAlertasPedidosPendientes() {
    if (window.__alertasPedidosPendientesIniciadas) return;
    window.__alertasPedidosPendientesIniciadas = true;
    cargarAlertasPedidosPendientes();
    setInterval(cargarAlertasPedidosPendientes, 60000);
}
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciarAlertasPedidosPendientes);
} else {
    iniciarAlertasPedidosPendientes();
}
