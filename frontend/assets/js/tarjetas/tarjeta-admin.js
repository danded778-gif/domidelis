/**
 * tarjeta-admin.js
 * -------------------------------------------------------
 * ★ v1.11 — TARJETA COMPACTA DEL PANEL ADMIN (pedidos activos)
 *   - v1.11: rediseño COMPACTO con el mismo lenguaje visual de la
 *     tarjeta del domiciliario (v2.0, mockup del tendero) que ya
 *     estaba en producción: fecha en línea propia, info en GRID de
 *     2 columnas (entrega | dinero), botones Asignar/Estado 50/50 y
 *     "Ver detalle" a lo ancho. Solo cambia el layout: los datos y
 *     las 3 acciones del admin son las mismas.
 *   - v1.10: filas de cliente/dirección solo si traen dato (pedidos
 *     SD- derivados de solicitudes). Se conserva.
 * Carpeta: assets/js/tarjetas/
 *
 * Antes: crearTarjetaPedido(p, { modo: 'admin' }) en pedido-card.js.
 * Ahora: crearTarjetaPedidoAdmin(pedido) — solo lo que usa el admin.
 * La usa ÚNICAMENTE la sección "Pedidos activos" (admin/pedidos.js);
 * el historial del admin pinta sus propias filas (historial.js).
 *
 * Depende de:
 *   - tarjeta-base.js  (TarjetaBase: esc/fmt/fecha/agrupar/complementos/badge)
 *   - estados-pedido.js (badge con icono, con fallback defensivo)
 *   - panel.css (estilos .pedido-card-admin / .pedido-dato — iguales
 *     a los de domiciliario.css para la tarjeta del domiciliario)
 *
 * Acciones (funciones viven en admin/pedidos.js):
 *   asignarDomiciliario(), cambiarEstadoPedidoAdmin(), verDetallePedido()
 * -------------------------------------------------------
 */
(function (global) {
  'use strict';

  const B = global.TarjetaBase;
  if (!B) {
    console.warn('tarjeta-admin.js requiere tarjeta-base.js (cárgalo antes)');
    return;
  }

  // FILA COMPACTA del grid: icono + texto (misma estructura que la
  // tarjeta del domiciliario — pedido-dato en panel.css).
  function datoHtml(icono, contenido, variante) {
    const clase = variante ? ` pedido-dato-${variante}` : '';
    return `<div class="pedido-dato${clase}"><i class="fas ${icono}"></i><span>${contenido}</span></div>`;
  }

  // HEADER COMPACTO: número + badge en la misma fila y la fecha
  // debajo en línea propia (igual que el mockup del domiciliario).
  function headerCompacto(numeroPedido, fechaFormateada, estadoOriginal, estadoClase) {
    const badgeHtml = B.renderBadgeSeguro(estadoOriginal, estadoClase, estadoOriginal, false);
    return `
            <div class="pedido-header">
                <h3>Pedido #${B.esc(numeroPedido)}</h3>
                ${badgeHtml}
            </div>
            <div class="pedido-fecha-linea"><i class="fas fa-calendar-days"></i> ${fechaFormateada}</div>`;
  }

  function crearTarjetaPedidoAdmin(pedido) {
    const productos = B.parseProductos(pedido);
    const estadoRaw = (pedido.estado || '').toLowerCase().trim();
    const estado = estadoRaw.replace(/\s+/g, '-');
    const propina = parseFloat(pedido.propina) || 0;
    const numeroPedido = String(pedido.numeroPedido || pedido.id);
    const fechaPedido = B.formatearFechaPedido(pedido.fecha);
    const fechaCreacion = global.FechaPedido && typeof global.FechaPedido.parsear === 'function'
      ? global.FechaPedido.parsear(pedido.fecha)
      : new Date(pedido.fecha);
    const creadoEn = fechaCreacion && !Number.isNaN(fechaCreacion.getTime()) ? fechaCreacion.getTime() : '';

    const headerHtml = `${headerCompacto(numeroPedido, fechaPedido, pedido.estado, estado)}
            <div class="pedido-tiempo-activo"><i class="fas fa-stopwatch"></i> Lleva <strong data-pedido-creado="${creadoEn}">--</strong></div>`;

    // ─── GRID 2 COLUMNAS (entrega | dinero) ───
    // ★ v1.10 se conserva: los pedidos SD- vienen sin cliente ni
    // dirección — no se pintan filas vacías.
    let izquierda = '';
    if (pedido.clienteNombre) {
      izquierda += datoHtml('fa-user', B.esc(pedido.clienteNombre));
    }
    if (pedido.clienteDireccion) {
      izquierda += datoHtml('fa-location-dot', B.esc(pedido.clienteDireccion));
    }
    if (pedido.clienteTelefono) {
      izquierda += datoHtml('fa-phone', `<a href="tel:${B.esc(pedido.clienteTelefono)}">${B.esc(pedido.clienteTelefono)}</a>`);
    }

    let derecha = '';
    derecha += datoHtml('fa-sack-dollar', B.fmt(pedido.total), 'total');
    if (propina > 0) {
      derecha += datoHtml('fa-hand-holding-heart', `Propina: ${B.fmt(propina)}`, 'propina-alta');
    } else {
      derecha += datoHtml('fa-hand-holding-heart', 'Propina: No', 'propina-cero');
    }
    derecha += datoHtml('fa-credit-card', `Pago: ${B.esc(pedido.metodoPago || 'Efectivo')}`);
    derecha += datoHtml(
      'fa-motorcycle',
      `${B.esc(pedido.domiciliarioNombre || 'Sin asignar')} ${pedido.domiciliarioIndicador || ''}`,
      'domiciliario'
    );

    // ─── PRODUCTOS POR TIENDA (de dónde sale cada producto) ───
    const grupos = B.agruparProductosPorTienda(productos);
    const productosHtml = grupos.length
      ? grupos.map(grupo => `
            <section class="pedido-recogida-tienda">
                <h4><i class="fas fa-store"></i> ${B.esc(grupo.nombre)}</h4>
                ${grupo.productos.map(producto => `
                    <div class="pedido-recogida-producto">
                        <div>${parseInt(producto.cantidad) || 1}x ${B.esc(producto.nombre || 'Producto')}</div>
                        ${B.complementosHtml(producto.complementos)}
                    </div>`).join('')}
            </section>`).join('')
      : '<p style="color:var(--gray); margin:0;">Sin detalles</p>';

    const bodyHtml = `
        <div class="pedido-info-grid">
            <div class="pedido-info-col">${izquierda}</div>
            <div class="pedido-info-col">${derecha}</div>
        </div>
        <div class="productos-resumen productos-resumen-tiendas">
            <strong><i class="fas fa-box"></i> Productos por tienda:</strong>
            ${productosHtml}
        </div>`;

    // ─── ACCIONES (las 3 de siempre, layout compacto):
    //     [Asignar][Estado] 50/50 y "Ver detalle" a lo ancho.
    const accionesHtml = `
        <div class="estado-botones pedido-acciones-admin">
            <button class="btn btn-primary btn-sm" onclick="asignarDomiciliario(${pedido.id},'${B.escapeQuotes(numeroPedido)}')"><i class="fas fa-user-plus"></i> Asignar</button>
            <button class="btn btn-warning btn-sm" onclick="cambiarEstadoPedidoAdmin(${pedido.id},'${B.escapeQuotes(numeroPedido)}')"><i class="fas fa-exchange-alt"></i> Estado</button>
            <button class="btn btn-info btn-sm btn-ver-detalle" onclick="verDetallePedido(${pedido.id})"><i class="fas fa-eye"></i> Ver detalle</button>
        </div>`;

    return `
            <div class="panel-card pedido-card pedido-card-admin ${estado}">
                ${headerHtml}
                ${bodyHtml}
                ${accionesHtml}
            </div>`;
  }

  global.crearTarjetaPedidoAdmin = crearTarjetaPedidoAdmin;

})(typeof window !== 'undefined' ? window : this);
