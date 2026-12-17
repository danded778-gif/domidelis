/**
 * tarjeta-base.js
 * -------------------------------------------------------
 * ★ v1.9 — BASE COMPARTIDA DE LAS TARJETAS DE PEDIDO
 * Carpeta: assets/js/tarjetas/
 *
 * Contiene SOLO helpers de formato/escape/badge que usan
 * todos los paneles. NO tiene ramas por panel: cada panel
 * carga además su propio archivo:
 *   - tarjeta-admin.js         → crearTarjetaPedidoAdmin()
 *   - tarjeta-domiciliario.js  → crearTarjetaPedidoDomiciliario()
 *                                 + crearTarjetaPedidoHistorial()
 *   - tarjeta-tienda.js        → crearTarjetaPedidoTienda()
 *
 * Uso desde cualquier archivo del panel:
 *   TarjetaBase.esc(x)
 *   TarjetaBase.fmt(valor)
 *   TarjetaBase.agruparProductosPorTienda(productos)
 *   TarjetaBase.complementosHtml(texto)
 *   TarjetaBase.renderBadgeSeguro(estado, clase, texto, mayus)
 *   TarjetaBase.headerPanel(numero, fecha, estadoRaw, clase)
 *
 * Historial de migración (ex pedido-card.js v1.8):
 * - v1.6: complementos visibles producto por producto (modo tienda).
 * - v1.7: badges via renderBadgeEstado() (estados-pedido.js) con
 *   parche defensivo si el componente no cargó.
 * - v1.9: los helpers se extraen aquí para que cada panel tenga
 *   SU archivo de tarjeta y un fix de formato se aplique una sola vez.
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
  // COMPLEMENTOS DE UN PRODUCTO (ex v1.6)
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
            ${lineas.map(l => `<div><span class="comp-check">✔</span> ${_esc(l)}</div>`).join('')}
        </div>`;
  }

  // ============================================
  // HELPER DEFENSIVO PARA BADGE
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
  // HEADER COMÚN DE ADMIN Y DOMICILIARIO
  // (ex rama "else" del header en pedido-card.js):
  // h3 con número + badge + hora.
  // estadoOriginal se pasa CRUDO (pedido.estado), igual que hacía
  // el original; estadoClase es el estado normalizado (con guiones).
  // ============================================
  function _headerPanel(numeroPedido, fechaFormateada, estadoOriginal, estadoClase) {
    const badgeHtml = _renderBadgeSeguro(estadoOriginal, estadoClase, estadoOriginal, false);
    return `
            <div class="pedido-header">
                <h3>Pedido #${_esc(numeroPedido)}</h3>
                ${badgeHtml}
                <span class="pedido-fecha-hora"><i class="fas fa-clock"></i> ${fechaFormateada}</span>
            </div>`;
  }

  global.TarjetaBase = {
    fmt: _fmt,
    esc: _esc,
    escapeQuotes: _escapeQuotes,
    formatearFechaPedido: _formatearFechaPedido,
    parseProductos: _parseProductos,
    agruparProductosPorTienda: _agruparProductosPorTienda,
    complementosHtml: _complementosHtml,
    renderBadgeSeguro: _renderBadgeSeguro,
    headerPanel: _headerPanel
  };

})(typeof window !== 'undefined' ? window : this);
