/**
 * tarjeta-tienda.js
 * -------------------------------------------------------
 * ★ v1.11 — TARJETA DE PEDIDO PARA LA PWA DE TIENDAS
 *   - Pedidos SD- en estado "listo": botón "Cancelar domicilio"
 *     (llama a cancelarSolicitudDomi con la solicitudId de la partida).
 *     Desaparece cuando el domiciliario marca "en camino" — la tarjeta
 *     se refresca con el socket estadoActualizado — cumpliendo la regla
 *     v3.5: se puede cancelar HASTA que el domiciliario sale.
 *   - Pedidos SD- (derivados de solicitudes): sin precios por producto
 *     (la partida trae subtotal 0 y el Total es la TARIFA del domicilio;
 *     pintar $0 contradecía el Total — inconsistencia del valor) y
 *     filas de cliente solo si traen dato.
 * Carpeta: assets/js/tarjetas/
 *
 * Antes: crearTarjetaPedido(p, { modo: 'tienda' }) en pedido-card.js.
 * Ahora: crearTarjetaPedidoTienda(pedido) — solo lo que usa la tienda.
 *
 * Depende de:
 *   - tarjeta-base.js  (TarjetaBase: esc/fmt/fecha/complementos/badge)
 *   - estados-pedido.js (renderAccionesTienda → botón Listo)
 *
 * Características del modo tienda:
 * - Badge de estado en MAYÚSCULAS (renderBadgeSeguro mayusculas=true).
 * - ★ v1.6 bloque de productos producto-por-producto: cantidad x
 *   nombre (tipo UND/KG) + precio a la derecha, y debajo el detalle
 *   de complementos en gris con barrita verde.
 * - Datos sucios cubiertos: cantidadTipo numérico (ej: 1) → "UND",
 *   complementos vacíos → no se pinta nada.
 * - Botón [Listo] via renderAccionesTienda() con parche
 *   defensivo: devuelve '' si el componente no cargó o si el estado
 *   no tiene acción (ej: en-camino, entregado).
 * -------------------------------------------------------
 */
(function (global) {
  'use strict';

  const B = global.TarjetaBase;
  if (!B) {
    console.warn('tarjeta-tienda.js requiere tarjeta-base.js (cárgalo antes)');
    return;
  }

  // Parche defensivo para las acciones de la tienda:
  // si estados-pedido.js no cargó o no hay función, devuelve ''.
  function renderAccionesTiendaSeguro(estadoRaw, pedidoId, numeroPedido) {
    if (typeof renderAccionesTienda !== 'function') return '';
    try {
      return renderAccionesTienda(estadoRaw, pedidoId, numeroPedido) || '';
    } catch (e) {
      console.warn('renderAccionesTienda falló:', e);
      return '';
    }
  }

  // ============================================
  // ★ v1.11 — BOTÓN CANCELAR DOMICILIO (solo pedidos SD-)
  // La regla v3.5: la tienda puede cancelar el domicilio mientras el
  // domiciliario NO haya marcado "en camino". En la tarjeta de pedido
  // eso significa estado "listo": button visible; "en camino"/
  // "entregado"/"cancelado": sin botón. El botón llama a
  // cancelarSolicitudDomi(solicitudId, true) — el GAS cancela solicitud
  // + pedido y el backend notifica al domiciliario.
  // NOTA: los pedidos normales de la app NO cambian (sin cancelar).
  // ============================================
  function renderCancelarDomicilioTienda(productos, estadoRaw, esSolicitudDomi) {
    if (!esSolicitudDomi) return '';
    const estado = String(estadoRaw || '').toLowerCase().trim();
    if (estado !== 'listo') return '';
    const partidaSolicitud = productos.find(pr => pr && pr.solicitudId) || {};
    const solicitudId = parseInt(partidaSolicitud.solicitudId, 10);
    if (!Number.isSafeInteger(solicitudId) || solicitudId <= 0) return '';
    if (typeof cancelarSolicitudDomi !== 'function') return '';
    return `<div class="estado-botones">\n        <button class="btn btn-danger btn-sm" onclick="cancelarSolicitudDomi(${solicitudId}, true)">\n          <i class="fas fa-xmark"></i> Cancelar domicilio\n        </button>\n      </div>`;
  }

  // ============================================
  // ★ v1.6 — BLOQUE DE PRODUCTOS REESTRUCTURADO
  // Producto por producto: cantidad x nombre (tipo) +
  // precio a la derecha, y debajo (si tiene) su detalle
  // de complementos en gris. Antes era un string plano
  // separado por comas sin precios ni complementos.
  // ============================================
  // ★ v1.10: mostrarPrecios=false para pedidos SD- (sin el precio $0
  // de la partida de la solicitud junto a un Total de $5.000).
  function productosBloqueHtml(productos, mostrarPrecios) {
    if (!productos.length) {
      return '<p style="color:var(--gray); margin:0;">Sin detalles</p>';
    }
    return productos.map(pr => {
      const cant = parseInt(pr.cantidad) || 1;
      const nombre = B.esc(pr.nombre || 'Producto');
      // Datos sucios: cantidadTipo puede venir como número (ej: 1)
      const tipo = (typeof pr.cantidadTipo === 'string' && pr.cantidadTipo.trim() !== '')
        ? pr.cantidadTipo.trim()
        : 'UND';
      // Precio del producto: subtotal si viene; si no, precioUnitario*cantidad
      const precioProd = (pr.subtotal !== undefined && pr.subtotal !== null)
        ? parseFloat(pr.subtotal)
        : (parseFloat(pr.precioUnitario || pr.precio || 0) * cant);

      const precioHtml = mostrarPrecios
        ? `<span style="font-weight:600; color:var(--dark); white-space:nowrap;">${B.fmt(precioProd)}</span>`
        : '';
      return `
            <div style="margin-bottom:6px;">
                <div style="display:flex; justify-content:space-between; align-items:baseline; gap:8px;">
                    <span style="font-weight:500; color:var(--dark);">${cant}x ${nombre} <small style="color:var(--gray); font-size:0.72rem;">(${B.esc(tipo)})</small></span>
                    ${precioHtml}
                </div>
                ${B.complementosHtml(pr.complementos)}
            </div>`;
    }).join('');
  }

  function crearTarjetaPedidoTienda(pedido) {
    const productos = B.parseProductos(pedido);
    const estadoRaw = (pedido.estado || '').toLowerCase().trim();
    const estado = estadoRaw.replace(/\s+/g, '-');
    const numeroPedido = String(pedido.numeroPedido || pedido.id);
    const fechaPedido = B.formatearFechaPedido(pedido.fecha);
    const fechaCreacion = global.FechaPedido && typeof global.FechaPedido.parsear === 'function'
      ? global.FechaPedido.parsear(pedido.fecha)
      : new Date(pedido.fecha);
    const creadoEn = fechaCreacion && !Number.isNaN(fechaCreacion.getTime()) ? fechaCreacion.getTime() : '';
    const tienda = productos.find(producto => producto.tiendaId || producto.tiendaNombre);
    const tiendaNombre = (tienda && tienda.tiendaNombre) || pedido.tiendaNombre || 'Tienda';
    // ★ v1.10: pedidos derivados de una solicitud de domiciliario (SD-):
    // una sola partida con subtotal 0 y total = tarifa → sin precios por producto.
    const esSolicitudDomi = numeroPedido.indexOf('SD-') === 0
      || productos.some(producto => producto && producto.solicitudId);

    const headerHtml = `
            <div class="pedido-header">
                <div class="pedido-header-principal">
                    <span class="pedido-id">Pedido #${B.esc(numeroPedido)}</span>
                    <span class="pedido-fecha-hora"><i class="fas fa-clock"></i> ${fechaPedido}</span>
                </div>
                ${B.renderBadgeSeguro(pedido.estado, estado, pedido.estado, true)}
            </div>
            ${!['en-camino', 'entregado', 'cancelado'].includes(estado) ? `<div class="pedido-tiempo-activo"><i class="fas fa-stopwatch"></i> Lleva <strong data-pedido-creado="${creadoEn}">--</strong></div>` : ''}`;

    const nombreDomi = pedido.domiciliarioNombre || pedido.nombreDomiciliario || null;
    const referencias = String(pedido.referencias || '').trim();

    const bodyHtml = `
            <div class="pedido-detalles">
                <p><strong>Tienda:</strong> ${B.esc(tiendaNombre)}</p>
                ${pedido.clienteNombre ? `<p><strong>Cliente:</strong> ${B.esc(pedido.clienteNombre)}</p>` : ''}
                ${nombreDomi
                    ? `<p><strong><i class="fas fa-motorcycle" style="color:var(--secondary);margin-right:4px"></i>Domiciliario:</strong> ${B.esc(nombreDomi)}</p>`
                    : `<p style="color:var(--gray);"><i class="fas fa-motorcycle" style="margin-right:4px"></i>Domiciliario: Sin asignar</p>`
                }
                ${referencias ? `<p><strong>Referencias:</strong> ${B.esc(referencias)}</p>` : ''}
            </div>
            <div class="pedido-productos">${productosBloqueHtml(productos, !esSolicitudDomi)}</div>
            <div style="text-align:right; margin-top:10px; font-weight:bold; font-size:1.1rem; color:var(--primary);">
                Total: ${B.fmt(pedido.total)}
            </div>`;

    const accionesHtml = renderAccionesTiendaSeguro(estadoRaw, pedido.id, numeroPedido)
      + renderCancelarDomicilioTienda(productos, estadoRaw, esSolicitudDomi);

    return `
            <div class="pedido-card-tienda ${estado}">
                ${headerHtml}
                ${bodyHtml}
                ${accionesHtml}
            </div>`;
  }

  global.crearTarjetaPedidoTienda = crearTarjetaPedidoTienda;

})(typeof window !== 'undefined' ? window : this);
