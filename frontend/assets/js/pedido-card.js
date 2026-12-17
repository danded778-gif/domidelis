/**
 * pedido-card.js
 * -------------------------------------------------------
 * Componente reutilizable de tarjetas de pedido
 * Usado por: Panel Domiciliario + Panel Tiendas
 *
 * Uso:
 *   crearTarjetaPedido(pedido, { modo: 'domiciliario' | 'tienda' | 'historial' })
 *
 * ★★★ v1.7 — ESTADOS MODULARIZADOS ★★★
 * - Badges renderizados via renderBadgeEstado() (componente
 *   estados-pedido.js). Parche defensivo: si el componente no
 *   cargó, vuelve al badge original sin icono (no rompe).
 * - Modo 'tienda': botones [Aceptar] y [Listo] via
 *   renderAccionesTienda() (mismo componente).
 *
 * ★★★ v1.6 — COMPLEMENTOS VISIBLES EN MODO TIENDA ★★★
 * - Antes: los productos se pintaban como string plano
 *   ("2x Producto, 1x Otro") — los complementos viajaban en el
 *   JSON pero no se mostraban.
 * - Ahora: bloque producto-por-producto con:
 *     • cantidad x nombre (tipo UND/KG) + precio a la derecha
 *     • debajo, SI el producto tiene, el detalle de complementos
 *       en gris pequeño con barrita verde
 * - El total YA incluye complementos (vienen sumados en cada
 *   p.subtotal que arma tiendaRoutes.js) — solo presentación.
 * - Datos sucios cubiertos: cantidadTipo numérico (ej: 1) → "UND",
 *   complementos vacíos → no se pinta nada.
 * - Modos 'domiciliario' e 'historial': SIN CAMBIOS en layout.
 * -------------------------------------------------------
 */
(function (global) {
  'use strict';

  function _fmt(valor) {
    if (typeof formatearPrecio === 'function') return formatearPrecio(valor);
    return '$' + Number(valor || 0).toLocaleString('es-CO');
  }

  function _esc(str) {
    if (str === null || str === undefined) return '';
    if (typeof esc === 'function') return esc(str);
    const d = document.createElement('div');
    d.appendChild(document.createTextNode(String(str)));
    return d.innerHTML;
  }

  function _escapeQuotes(str) {
    return String(str || '')
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/"/g, '&quot;');
  }

  function _formatearFechaPedido(fecha) {
    return global.FechaPedido ? global.FechaPedido.formatear(fecha) : '-';
  }

  function _parseProductos(pedido) {
    try { return JSON.parse(pedido.productosJson || '[]'); } catch (e) { return []; }
  }

  function _agruparProductosPorTienda(productos) {
    const grupos = new Map();
    productos.forEach(producto => {
      const tiendaId = producto.tiendaId === undefined || producto.tiendaId === null
        ? ''
        : String(producto.tiendaId).trim();
      const nombre = String(producto.tiendaNombre || '').trim() || 'Tienda sin identificar';
      const key = tiendaId ? `id:${tiendaId}` : `nombre:${nombre.toLowerCase()}`;
      if (!grupos.has(key)) grupos.set(key, { nombre, productos: [] });
      grupos.get(key).productos.push(producto);
    });
    return Array.from(grupos.values());
  }

  // ============================================
  // ★ v1.6 — COMPLEMENTOS DE UN PRODUCTO
  // El texto llega como: "✦ Grupo: A, B | ✦ Grupo2: C"
  // (así lo arma el checkout). Se parte por "|" y cada
  // línea se pinta con ✔ — mismo estilo del detalle del
  // admin (formatearComplementosDetalle en admin/pedidos.js),
  // pero con implementación local para no depender de que
  // ese archivo esté cargado en este panel.
  // Estilos inline → cero cambios en tiendas.css.
  // ============================================
  function _complementosHtml(textoComplementos) {
    if (!textoComplementos || String(textoComplementos).trim() === '') return '';

    const lineas = String(textoComplementos)
      .split('|')
      .map(l => l.trim())
      .filter(l => l !== '');

    if (lineas.length === 0) return '';

    return `
        <div style="font-size:0.78rem; color:var(--gray); padding:4px 10px; border-left:2px solid var(--accent); margin:4px 0 6px 12px; line-height:1.5;">
            ${lineas.map(l => `<div>✔ ${_esc(l)}</div>`).join('')}
        </div>`;
  }

  // ============================================
  // ★ v1.7 — HELPER DEFENSIVO PARA BADGE
  // Si estados-pedido.js no cargó (404, path mal, etc),
  // vuelve al badge original sin icono. Así la app nunca
  // se rompe aunque falte el componente.
  // ============================================
  function _renderBadgeSeguro(estado, estadoClase, textoOriginal, mayusculas) {
    if (typeof renderBadgeEstado === 'function') {
      return renderBadgeEstado(estado, { mayusculas: mayusculas === true });
    }
    const texto = mayusculas ? String(textoOriginal || '').toUpperCase() : (textoOriginal || '');
    return `<span class="estado-badge estado-${estadoClase}">${_esc(texto)}</span>`;
  }

  // ============================================
  // ★ v1.7 — HELPER DEFENSIVO PARA ACCIONES TIENDA
  // Si estados-pedido.js no cargó o no hay función, devuelve ''.
  // ============================================
  function _renderAccionesTiendaSeguro(estadoRaw, pedidoId, numeroPedido) {
    if (typeof renderAccionesTienda !== 'function') return '';
    try {
      return renderAccionesTienda(estadoRaw, pedidoId, numeroPedido) || '';
    } catch (e) {
      console.warn('renderAccionesTienda falló:', e);
      return '';
    }
  }

  /**
   * Crea el HTML de una tarjeta de pedido
   * @param {Object} pedido
   * @param {Object} [options]
   * @param {'admin'|'domiciliario'|'tienda'|'historial'} [options.modo='tienda']
   * @returns {string} HTML
   */
  function crearTarjetaPedido(pedido, options = {}) {
    const modo = options.modo || 'tienda';
    const productos = _parseProductos(pedido);
    const estadoRaw = (pedido.estado || '').toLowerCase().trim();
    const estado = estadoRaw.replace(/\s+/g, '-');
    const esListo = estado === 'listo';
    const esEnCamino = estado === 'en-camino';
    const esHistorial = modo === 'historial';
    const esAdmin = modo === 'admin';
    const propina = parseFloat(pedido.propina) || 0;
    const numeroPedido = String(pedido.numeroPedido || pedido.id);
    const fechaPedido = _formatearFechaPedido(pedido.fecha);
    const tienda = productos.find(producto => producto.tiendaId || producto.tiendaNombre);
    const tiendaNombre = (tienda && tienda.tiendaNombre) || pedido.tiendaNombre || 'Tienda';

    let headerHtml = '';

    if (esHistorial) {
      const fechaTexto = _formatearFechaPedido(pedido.fechaEntregaLocal || pedido.fecha);
      headerHtml = `
                <div class="pedido-header">
                    <h3>Pedido #${_esc(numeroPedido)}</h3>
                    <span class="fecha-entrega"><i class="fas fa-calendar-check"></i> ${fechaTexto}</span>
                </div>`;
    } else if (modo === 'tienda') {
      const badgeHtml = _renderBadgeSeguro(pedido.estado, estado, pedido.estado, true);
      headerHtml = `
                <div class="pedido-header">
                    <div class="pedido-header-principal">
                        <span class="pedido-id">Pedido #${_esc(numeroPedido)}</span>
                        <span class="pedido-fecha-hora"><i class="fas fa-clock"></i> ${fechaPedido}</span>
                    </div>
                    ${badgeHtml}
                </div>`;
    } else {
      const badgeHtml = _renderBadgeSeguro(pedido.estado, estado, pedido.estado, false);
      headerHtml = `
                <div class="pedido-header">
                    <h3>Pedido #${_esc(numeroPedido)}</h3>
                    ${badgeHtml}
                    <span class="pedido-fecha-hora"><i class="fas fa-clock"></i> ${fechaPedido}</span>
                </div>`;
    }

    let bodyHtml = '';

    if (modo === 'tienda') {
      // ============================================
      // ★ v1.6 — BLOQUE DE PRODUCTOS REESTRUCTURADO
      // Producto por producto: cantidad x nombre (tipo) +
      // precio a la derecha, y debajo (si tiene) su detalle
      // de complementos en gris. Antes era un string plano
      // separado por comas sin precios ni complementos.
      // ============================================
      const productosBloque = productos.length
        ? productos.map(pr => {
            const cant = parseInt(pr.cantidad) || 1;
            const nombre = _esc(pr.nombre || 'Producto');
            // Datos sucios: cantidadTipo puede venir como número (ej: 1)
            const tipo = (typeof pr.cantidadTipo === 'string' && pr.cantidadTipo.trim() !== '')
              ? pr.cantidadTipo.trim()
              : 'UND';
            // Precio del producto: subtotal si viene; si no, precioUnitario*cantidad
            const precioProd = pr.solicitudId !== undefined && pr.solicitudId !== null
              ? (parseFloat(pedido.total) || 0)
              : (pr.subtotal !== undefined && pr.subtotal !== null)
                ? parseFloat(pr.subtotal)
                : (parseFloat(pr.precioUnitario || pr.precio || 0) * cant);

            return `
            <div style="margin-bottom:6px;">
                <div style="display:flex; justify-content:space-between; align-items:baseline; gap:8px;">
                    <span style="font-weight:500; color:var(--dark);">${cant}x ${nombre} <small style="color:var(--gray); font-size:0.72rem;">(${_esc(tipo)})</small></span>
                    <span style="font-weight:600; color:var(--dark); white-space:nowrap;">${_fmt(precioProd)}</span>
                </div>
                ${_complementosHtml(pr.complementos)}
            </div>`;
          }).join('')
        : '<p style="color:var(--gray); margin:0;">Sin detalles</p>';

      const nombreDomi = pedido.domiciliarioNombre || pedido.nombreDomiciliario || null;
      const referencias = String(pedido.referencias || '').trim();

      bodyHtml = `
                <div class="pedido-detalles">
            <p><strong>Tienda:</strong> ${_esc(tiendaNombre)}</p>
            <p><strong>Cliente:</strong> ${_esc(pedido.clienteNombre)}</p>
            ${nombreDomi
          ? `<p><strong><i class="fas fa-motorcycle" style="color:var(--secondary);margin-right:4px"></i>Domiciliario:</strong> ${_esc(nombreDomi)}</p>`
          : `<p style="color:var(--gray);"><i class="fas fa-motorcycle" style="margin-right:4px"></i>Domiciliario: Sin asignar</p>`
        }
            ${referencias ? `<p><strong>Referencias:</strong> ${_esc(referencias)}</p>` : ''}
        </div>
        <div class="pedido-productos">${productosBloque}</div>
        <div style="text-align:right; margin-top:10px; font-weight:bold; font-size:1.1rem; color:var(--primary);">
            Total: ${_fmt(pedido.total)}
        </div>`;
    } else if (esAdmin) {
      const grupos = _agruparProductosPorTienda(productos);
      const productosHtml = grupos.length
            ? grupos.map(grupo => `
                <section class="pedido-recogida-tienda">
                    <h4><i class="fas fa-store"></i> ${_esc(grupo.nombre)}</h4>
                    ${grupo.productos.map(producto => `
                        <div class="pedido-recogida-producto">
                            <div>${parseInt(producto.cantidad) || 1}x ${_esc(producto.nombre || 'Producto')}</div>
                            ${_complementosHtml(producto.complementos)}
                        </div>`).join('')}
                </section>`).join('')
            : '<p style="color:var(--gray); margin:0;">Sin detalles</p>';
      bodyHtml = `
            <div class="pedido-info">
                <p><strong>Cliente:</strong> ${_esc(pedido.clienteNombre)}</p>
                <p><strong>Teléfono:</strong> ${_esc(pedido.clienteTelefono)}</p>
                <p><strong>Dirección:</strong> ${_esc(pedido.clienteDireccion)}</p>
                <p><strong>Pago:</strong> ${_esc(pedido.metodoPago || 'Efectivo')}</p>
                <p><strong>Domiciliario:</strong> ${_esc(pedido.domiciliarioNombre || 'Sin asignar')} ${pedido.domiciliarioIndicador || ''}</p>
                <p><strong>Total:</strong> ${_fmt(pedido.total)}</p>
                <p><strong>Propina:</strong> ${propina > 0 ? _fmt(propina) : 'No'}</p>
            </div>
            <div class="productos-resumen productos-resumen-tiendas">
                <strong>Productos por tienda:</strong>
                ${productosHtml}
            </div>`;
    } else {
      let info = '';

      if (!esHistorial) {
        info += `<p><strong><i class="fas fa-clock" style="color:var(--secondary);margin-right:4px"></i>Pedido:</strong> ${fechaPedido}</p>`;
      }
      info += `<p><strong>Cliente:</strong> ${_esc(pedido.clienteNombre)}</p>`;

      if (!esHistorial) {
        info += `<p><strong>Dirección:</strong> ${_esc(pedido.clienteDireccion)}</p>`;
        info += `<p><strong>Teléfono:</strong> ${_esc(pedido.clienteTelefono)}</p>`;
      }

      info += `<p><strong>Total:</strong> ${_fmt(pedido.total)}</p>`;

      if (propina > 0) {
        info += `<p style="color:#2A9D8F;font-weight:700;"><i class="fas fa-hand-holding-heart"></i> Propina: ${_fmt(propina)}</p>`;
      } else {
        info += `<p style="color:var(--gray);"><i class="fas fa-hand-holding-heart"></i> Propina: No</p>`;
      }

      if (!esHistorial) {
        info += `<p><strong>Pago:</strong> ${_esc(pedido.metodoPago || 'Efectivo')}</p>`;
      }

      if (modo === 'domiciliario' || esHistorial) {
        const grupos = _agruparProductosPorTienda(productos);
        const gruposHtml = grupos.length
          ? grupos.map(grupo => `
                <section class="pedido-recogida-tienda">
                    <h4><i class="fas fa-store"></i> ${_esc(grupo.nombre)}</h4>
                    ${(grupo.productos.find(p => p && p.direccionRecogida) ? `<div style="font-size:0.78rem;color:var(--gray);margin:-4px 0 6px 2px;"><i class="fas fa-location-dot"></i> Recogida en: ${_esc(grupo.productos.find(p => p && p.direccionRecogida).direccionRecogida)}</div>` : '')}
                    ${grupo.productos.map(producto => {
              const cantidad = parseInt(producto.cantidad) || 1;
              const tipo = typeof producto.cantidadTipo === 'string' && producto.cantidadTipo.trim()
                ? ` <small>(${_esc(producto.cantidadTipo.trim())})</small>`
                : '';
              return `
                    <div class="pedido-recogida-producto">
                        <div>${cantidad}x ${_esc(producto.nombre || 'Producto')}${tipo}</div>
                        ${_complementosHtml(producto.complementos)}
                    </div>`;
            }).join('')}
                </section>`).join('')
          : '<p style="color:var(--gray); margin:0;">Sin detalles</p>';

        info += `
                <div class="productos-resumen productos-resumen-tiendas">
                    <strong>${esHistorial ? 'Entregados:' : 'Productos por recoger:'}</strong>
                    ${gruposHtml}
                </div>`;
      } else {
        const lista = productos.slice(0, 3)
          .map(x => `<li>${x.cantidad}x ${_esc(x.nombre)}</li>`)
          .join('');
        const mas = productos.length > 3 ? `<li>... y ${productos.length - 3} más</li>` : '';
        info += `
                <div class="productos-resumen">
                    <strong>Productos:</strong>
                    <ul>${lista}${mas}</ul>
                </div>`;
      }

      bodyHtml = `<div class="pedido-info">${info}</div>`;
    }

    let accionesHtml = '';

    if (modo === 'domiciliario' && !esHistorial) {
      let btnEstado = '';
      if (esListo) {
        btnEstado = `<button class="btn btn-warning btn-sm" onclick="cambiarEstadoPedido(${pedido.id},'en camino','${_escapeQuotes(numeroPedido)}')"><i class="fas fa-motorcycle"></i> En camino</button>`;
      } else if (esEnCamino) {
        btnEstado = `<button class="btn btn-success btn-sm" onclick="marcarEntregado(${pedido.id},'${_escapeQuotes(numeroPedido)}')"><i class="fas fa-check"></i> Entregado</button>`;
      }

      const dirEscapada = _escapeQuotes(pedido.clienteDireccion);

      accionesHtml = `
                <div class="estado-botones">
                    ${btnEstado}
                    <button class="btn btn-info btn-sm" onclick="verMapa('${dirEscapada}')"><i class="fas fa-map"></i> Mapa</button>
                    <button class="btn btn-secondary btn-sm" onclick="verDetallePedidoDomiciliario(${pedido.id},'${_escapeQuotes(numeroPedido)}')"><i class="fas fa-eye"></i> Detalle</button>
                </div>`;
    } else if (esHistorial) {
      const fe = new Date(pedido.fechaEntregaLocal || pedido.fecha);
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

      accionesHtml = `
                <div class="historial-acciones">
                    <span class="tiempo-entrega"><i class="fas fa-clock"></i> ${tiempoTexto}</span>
                </div>`;
    } else if (modo === 'tienda') {
      // ★ v1.7 — BOTONES [Aceptar] y [Listo] para la tienda.
      // renderAccionesTienda() devuelve '' si el componente no
      // cargó o si no hay acción disponible para el estado
      // actual (ej: en-camino, entregado, etc).
      accionesHtml = _renderAccionesTiendaSeguro(estadoRaw, pedido.id, numeroPedido);
    } else if (esAdmin) {
      accionesHtml = `
        <div class="estado-botones pedido-acciones-admin">
            <button class="btn btn-info btn-sm" onclick="verDetallePedido(${pedido.id})"><i class="fas fa-eye"></i> Ver</button>
            <button class="btn btn-primary btn-sm" onclick="asignarDomiciliario(${pedido.id},'${_escapeQuotes(numeroPedido)}')"><i class="fas fa-user-plus"></i> Asignar</button>
            <button class="btn btn-warning btn-sm" onclick="cambiarEstadoPedidoAdmin(${pedido.id},'${_escapeQuotes(numeroPedido)}')"><i class="fas fa-exchange-alt"></i> Estado</button>
        </div>`;
    }

    let cardClass = '';
    if (modo === 'tienda') {
      cardClass = `pedido-card-tienda ${estado}`;
    } else {
      cardClass = `panel-card pedido-card ${estado}`;
      if (esHistorial) cardClass += ' historial-card entregado';
    }

    return `
            <div class="${cardClass}">
                ${headerHtml}
                ${bodyHtml}
                ${accionesHtml}
            </div>`;
  }

  global.crearTarjetaPedido = crearTarjetaPedido;
  global.agruparProductosPorTiendaPedido = _agruparProductosPorTienda;

})(typeof window !== 'undefined' ? window : this);