/**
 * tarjeta-domiciliario.js
 * -------------------------------------------------------
 * ★ v2.0 — TARJETA COMPACTA DEL PANEL DOMICILIARIO
 * Carpeta: assets/js/tarjetas/
 *
 * Antes: crearTarjetaPedido(p, { modo: 'domiciliario' | 'historial' })
 * en pedido-card.js. Ahora este panel tiene su propio archivo con
 * las DOS variantes que usa:
 *   - crearTarjetaPedidoDomiciliario(pedido) → pedidos por recoger /
 *     aceptados / pendientes / en camino (lista activa).
 *   - crearTarjetaPedidoHistorial(pedido)    → entregados.
 *
 * ★ Novedad v2.0 (diseño del mockup del tendero):
 *   - Fecha en su propia línea bajo el header (icono calendario).
 *   - Info en GRID de 2 columnas: entrega (dirección + teléfono)
 *     a la izquierda y dinero (total + propina + pago) a la derecha.
 *   - Sin fila "Cliente:" en la tarjeta activa (va en Detalle e historial).
 *   - Teléfono como enlace tel: (un toque llama).
 *   - Botón de estado (En camino / Entregado) a lo ancho y
 *     Mapa + Detalle repartidos 50/50 debajo.
 *   - Clase pedido-card-domi para los estilos compactos
 *     (domiciliario.css) sin afectar las tarjetas de admin/tienda.
 *   - v2.1: sin filas vacías en pedidos SD- (derivados de solicitudes,
 *     que no traen dirección ni nombre) y el botón Mapa cae a la
 *     dirección de recogida cuando no hay dirección de entrega.
 *
 * Depende de:
 *   - tarjeta-base.js  (TarjetaBase: esc/fmt/fecha/agrupar/complementos/badge)
 *   - estados-pedido.js (badge con icono, con fallback defensivo)
 *
 * Historial:
 * - v1.9: migración desde pedido-card.js (base + archivo por panel).
 * - v2.0: layout compacto del mockup (grid 2 columnas + botones).
 * -------------------------------------------------------
 */
(function (global) {
  'use strict';

  const B = global.TarjetaBase;
  if (!B) {
    console.warn('tarjeta-domiciliario.js requiere tarjeta-base.js (cárgalo antes)');
    return;
  }

  // ============================================
  // FILA COMPACTA: icono + texto (una línea del grid)
  // ============================================
  function datoHtml(icono, contenido, variante) {
    const clase = variante ? ` pedido-dato-${variante}` : '';
    return `<div class="pedido-dato${clase}"><i class="fas ${icono}"></i><span>${contenido}</span></div>`;
  }

  // ============================================
  // HEADER COMPACTO (ex headerPanel de la base):
  // número + badge en la misma fila y la fecha
  // debajo en línea propia (así lo pide el mockup).
  // ============================================
  function headerCompacto(numeroPedido, fechaFormateada, estadoOriginal, estadoClase) {
    const badgeHtml = B.renderBadgeSeguro(estadoOriginal, estadoClase, estadoOriginal, false);
    return `
            <div class="pedido-header">
                <h3>Pedido #${B.esc(numeroPedido)}</h3>
                ${badgeHtml}
            </div>
            <div class="pedido-fecha-linea"><i class="fas fa-calendar-days"></i> ${fechaFormateada}</div>`;
  }

  // ============================================
  // CUERPO COMPARTIDO por domiciliario e historial:
  //   grid 2 columnas — entrega/cliente | dinero —
  //   + productos agrupados por tienda.
  // ============================================
  function cuerpoPanel(pedido, esHistorial) {
    const propina = parseFloat(pedido.propina) || 0;

    let izquierda = '';
    let derecha = '';

    // ★ v2.1: los pedidos derivados de solicitudes (SD-) vienen sin
    // dirección ni nombre — no se pintan filas vacías.
    if (!esHistorial) {
      if (pedido.clienteDireccion) {
        izquierda += datoHtml('fa-location-dot', B.esc(pedido.clienteDireccion));
      }
      if (pedido.clienteTelefono) {
        izquierda += datoHtml('fa-phone', `<a href="tel:${B.esc(pedido.clienteTelefono)}">${B.esc(pedido.clienteTelefono)}</a>`);
      }
    } else if (pedido.clienteNombre) {
      izquierda += datoHtml('fa-user', B.esc(pedido.clienteNombre));
    } else if (pedido.clienteTelefono) {
      izquierda += datoHtml('fa-phone', `<a href="tel:${B.esc(pedido.clienteTelefono)}">${B.esc(pedido.clienteTelefono)}</a>`);
    }

    derecha += datoHtml('fa-sack-dollar', B.fmt(pedido.total), 'total');

    if (propina > 0) {
      derecha += datoHtml('fa-hand-holding-heart', `Propina: ${B.fmt(propina)}`, 'propina-alta');
    } else {
      derecha += datoHtml('fa-hand-holding-heart', 'Propina: No', 'propina-cero');
    }

    if (!esHistorial) {
      derecha += datoHtml('fa-credit-card', `Pago: ${B.esc(pedido.metodoPago || 'Efectivo')}`);
    }

    const productos = B.parseProductos(pedido);
    const grupos = B.agruparProductosPorTienda(productos);
    const gruposHtml = grupos.length
      ? grupos.map(grupo => `
            <section class="pedido-recogida-tienda">
                <h4><i class="fas fa-store"></i> ${B.esc(grupo.nombre)}</h4>
                ${(grupo.productos.find(p => p && p.direccionRecogida) ? `<div style="font-size:0.78rem;color:var(--gray);margin:-4px 0 6px 2px;"><i class="fas fa-location-dot"></i> Recogida en: ${B.esc(grupo.productos.find(p => p && p.direccionRecogida).direccionRecogida)}</div>` : '')}
                ${grupo.productos.map(producto => {
                  const cantidad = parseInt(producto.cantidad) || 1;
                  const tipo = typeof producto.cantidadTipo === 'string' && producto.cantidadTipo.trim()
                    ? ` <small>(${B.esc(producto.cantidadTipo.trim())})</small>`
                    : '';
                  return `
                    <div class="pedido-recogida-producto">
                        <div class="pedido-recogida-producto-nombre"><i class="fas fa-utensils"></i> ${cantidad}x ${B.esc(producto.nombre || 'Producto')}${tipo}</div>
                        ${B.complementosHtml(producto.complementos)}
                    </div>`;
                }).join('')}
            </section>`).join('')
      : '<p style="color:var(--gray); margin:0;">Sin detalles</p>';

    return `
            <div class="pedido-info-grid">
                <div class="pedido-info-col">${izquierda}</div>
                <div class="pedido-info-col">${derecha}</div>
            </div>
            <div class="productos-resumen productos-resumen-tiendas">
                <strong><i class="fas fa-box"></i> ${esHistorial ? 'Entregados:' : 'Productos por recoger:'}</strong>
                ${gruposHtml}
            </div>`;
  }

  function crearTarjetaPedidoDomiciliario(pedido) {
    const estadoRaw = (pedido.estado || '').toLowerCase().trim();
    const estado = estadoRaw.replace(/\s+/g, '-');
    const esListo = estado === 'listo';
    const esEnCamino = estado === 'en-camino';
    const numeroPedido = String(pedido.numeroPedido || pedido.id);
    const fechaPedido = B.formatearFechaPedido(pedido.fecha);

    const headerHtml = headerCompacto(numeroPedido, fechaPedido, pedido.estado, estado);
    const bodyHtml = cuerpoPanel(pedido, false);

    // Botones de estado solo en los estados que tienen acción:
    // listo → En camino; en-camino → Entregado. La clase
    // btn-accion-principal lo pone a todo lo ancho (mockup).
    let btnEstado = '';
    let btnSoltar = '';
    if (esListo) {
      btnEstado = `<button class="btn btn-warning btn-sm btn-accion-principal" onclick="cambiarEstadoPedido(${pedido.id},'en camino','${B.escapeQuotes(numeroPedido)}')"><i class="fas fa-motorcycle"></i> En camino</button>`;
      btnSoltar = `<button class="btn btn-danger btn-sm" onclick="soltarPedidoDomiciliario(${pedido.id},'${B.escapeQuotes(numeroPedido)}')"><i class="fas fa-rotate-left"></i> Soltar pedido</button>`;
    } else if (esEnCamino) {
      btnEstado = `<button class="btn btn-success btn-sm btn-accion-principal" onclick="marcarEntregado(${pedido.id},'${B.escapeQuotes(numeroPedido)}')"><i class="fas fa-check"></i> Entregado</button>`;
    }

    // ★ v2.1: si el pedido es de una solicitud (sin dirección de entrega),
    // el mapa cae a la dirección de recogida de la tienda.
    let dirMapa = String(pedido.clienteDireccion || '').trim();
    if (!dirMapa) {
      const conRecogida = B.parseProductos(pedido).find(p => p && p.direccionRecogida);
      dirMapa = conRecogida ? String(conRecogida.direccionRecogida) : '';
    }
    const dirEscapada = B.escapeQuotes(dirMapa);

    const accionesHtml = `
            <div class="estado-botones">
                ${btnEstado}
                ${btnSoltar}
                <button class="btn btn-info btn-sm" onclick="verMapa('${dirEscapada}')"><i class="fas fa-map"></i> Mapa</button>
                <button class="btn btn-secondary btn-sm" onclick="verDetallePedidoDomiciliario(${pedido.id},'${B.escapeQuotes(numeroPedido)}')"><i class="fas fa-eye"></i> Detalle</button>
            </div>`;

    return `
            <div class="panel-card pedido-card pedido-card-domi ${estado}">
                ${headerHtml}
                ${bodyHtml}
                ${accionesHtml}
            </div>`;
  }

  function crearTarjetaPedidoHistorial(pedido) {
    const estadoRaw = (pedido.estado || '').toLowerCase().trim();
    const estado = estadoRaw.replace(/\s+/g, '-');
    const numeroPedido = String(pedido.numeroPedido || pedido.id);
    const fechaTexto = B.formatearFechaPedido(pedido.fechaEntrega || pedido.fechaEntregaLocal || pedido.fecha);

    const headerHtml = `
            <div class="pedido-header">
                <h3>Pedido #${B.esc(numeroPedido)}</h3>
                <span class="fecha-entrega"><i class="fas fa-calendar-check"></i> ${fechaTexto}</span>
            </div>`;

    const bodyHtml = cuerpoPanel(pedido, true);

    // Tiempo transcurrido desde la entrega ("ahora", "hace 5 min",
    // "hace 2 h", "ayer", "hace 3 días").
    const fe = new Date(pedido.fechaEntrega || pedido.fechaEntregaLocal || pedido.fecha);
    const diff = Date.now() - fe.getTime();
    const min = Math.floor(diff / 60000);
    let tiempoTexto = 'ahora';
    if (min >= 1 && min < 60) tiempoTexto = `hace ${min} min`;
    else if (min >= 60) {
      const h = Math.floor(min / 60);
      if (h < 24) tiempoTexto = `hace ${h} h`;
      else {
        const d = Math.floor(h / 24);
        tiempoTexto = d === 1 ? 'ayer' : `hace ${d} días`;
      }
    }

    const accionesHtml = `
            <div class="historial-acciones">
                <span class="tiempo-entrega"><i class="fas fa-clock"></i> ${tiempoTexto}</span>
            </div>`;

    return `
            <div class="panel-card pedido-card pedido-card-domi ${estado} historial-card entregado">
                ${headerHtml}
                ${bodyHtml}
                ${accionesHtml}
            </div>`;
  }

  global.crearTarjetaPedidoDomiciliario = crearTarjetaPedidoDomiciliario;
  global.crearTarjetaPedidoHistorial = crearTarjetaPedidoHistorial;

})(typeof window !== 'undefined' ? window : this);
