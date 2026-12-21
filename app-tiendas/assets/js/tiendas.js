// ============================================
// LÓGICA PRINCIPAL - PWA TIENDA (COMPLETO Y ACTUALIZADO) tiendas.js
// ============================================

// --- UTILIDADES ---
function formatearPesosTienda(n) {
    return '$' + Math.round(n).toLocaleString('es-CO');
}

function getMiComision() {
    const sesion = obtenerSesionTienda();
    const comision = sesion.info && sesion.info.comision;
    if (comision === undefined || comision === null || String(comision).trim() === '') return 20;
    const porcentaje = Number(comision);
    return Number.isFinite(porcentaje) ? porcentaje : 20;
}

function calcularResumenVentasTienda(pedidosEntregados, comisionPct) {
    const resumen = {
        totalVentas: 0,
        totalComision: 0,
        totalNeto: 0,
        totalPedidos: 0,
        pedidos: []
    };

    pedidosEntregados.forEach(pedido => {
        const ventaProductos = Number(pedido.total) || 0;
        const comisionCalculada = ventaProductos * (comisionPct / 100);
        const netoEstimado = ventaProductos - comisionCalculada;

        resumen.totalVentas += ventaProductos;
        resumen.totalComision += comisionCalculada;
        resumen.totalNeto += netoEstimado;
        resumen.totalPedidos++;
        resumen.pedidos.push({
            pedido,
            ventaProductos,
            comisionCalculada,
            netoEstimado
        });
    });

    return resumen;
}

// --- TABS ---
function cambiarTab(tab) {
    document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('active'));
    
    document.getElementById('tab-' + tab).classList.add('active');
    event.currentTarget.classList.add('active');

    // Cargar datos dinámicos al cambiar de tab
    if(tab === 'productos') cargarProductos();
    if(tab === 'pedidos') cargarPedidos('cambio de pestaña');
    if(tab === 'solicitudes' && typeof cargarSolicitudesDomi === 'function') cargarSolicitudesDomi();
    if(tab === 'comision') cargarDatosComision('cambio a pestaña Comisión');
    if(tab === 'configuracion') cargarConfiguracion();
}

// ============================================
// LÓGICA PARA LA PESTAÑA DE PRODUCTOS
// ============================================
async function cargarProductos() {
    try {
        const res = await fetch(`${API_URL}/productos`, { headers: authHeaders() });
        if (!res.ok) throw new Error('Error cargando productos');
        const productos = await res.json();
        
        const grid = document.getElementById('lista-productos');
        if (!grid) return;

        if (productos.length === 0) {
            grid.innerHTML = '<p style="text-align:center; color:var(--gray); grid-column:1/-1; padding:2rem;">No tienes productos registrados.</p>';
            return;
        }

        grid.innerHTML = productos.map(p => `
            <div class="product-admin-card">
                <div class="product-admin-img" style="background-image: url('${escapeQuotes(p.imagen_url || '')}');">
                    ${!p.imagen_url ? '<i class="fas fa-box-open default-icon"></i>' : ''}
                </div>
                <div class="product-admin-info">
                    <h4>${escapeQuotes(p.nombre)}</h4>
                    ${p.badge ? `<span class="product-admin-badge">${escapeQuotes(p.badge)}</span>` : ''}
                    <p class="product-admin-price">${formatearPrecio(p.precio)}</p>
                </div>
            </div>
        `).join('');
    } catch (err) {
        console.error('Error cargando productos:', err);
    }
}

// ============================================
// LÓGICA PARA LA PESTAÑA DE PEDIDOS
// ============================================
let solicitudPedidosEnCurso = null;
let cargaPedidosEnCurso = null;
let pedidosTiendaCache = null;
let pedidosTiendaCacheTimestamp = 0;
let pedidosTiendaCacheVersion = 0;
const PEDIDOS_TIENDA_CACHE_TTL_MS = 30 * 1000;
let pedidosEntregadosTiendaCache = [];
let graficoPedidosEntregadosTienda = null;

function invalidarCachePedidosTienda() {
    pedidosTiendaCache = null;
    pedidosTiendaCacheTimestamp = 0;
    pedidosTiendaCacheVersion++;
}

function obtenerPedidosTienda(origen = 'consumidor de pedidos') {
    if (solicitudPedidosEnCurso) {
        console.info(`[Tienda] ${origen} reutiliza una petición de pedidos en curso.`);
        return solicitudPedidosEnCurso;
    }

    if (pedidosTiendaCache &&
        Date.now() - pedidosTiendaCacheTimestamp < PEDIDOS_TIENDA_CACHE_TTL_MS) {
        console.info(`[Tienda] ${origen} reutiliza pedidos cargados recientemente.`);
        return Promise.resolve(pedidosTiendaCache);
    }

    const versionCache = pedidosTiendaCacheVersion;
    solicitudPedidosEnCurso = (async () => {
        const inicio = performance.now();
        console.info(`[Tienda] GET /pedidos solicitado por: ${origen}.`);
        try {
            const res = await fetch(`${API_URL}/pedidos`, { headers: authHeaders() });
            const tiempoCabeceras = Math.round(performance.now() - inicio);
            const medicionServidor = res.headers.get('Server-Timing');
            let resultado;
            try {
                resultado = await res.json();
            } catch (error) {
                if (res.ok) throw new Error('El servidor devolvió una respuesta de pedidos inválida.');
                resultado = {};
            }
            console.info(
                `[Tienda] GET /pedidos: cabeceras=${tiempoCabeceras} ms; total=${Math.round(performance.now() - inicio)} ms; servidor=${medicionServidor || 'no disponible'}`
            );
            if (!res.ok) {
                throw new Error((resultado && resultado.error) || `Error cargando pedidos (HTTP ${res.status})`);
            }
            if (!Array.isArray(resultado)) throw new Error('El servidor devolvió un formato de pedidos inválido.');
            if (versionCache === pedidosTiendaCacheVersion) {
                pedidosTiendaCache = resultado;
                pedidosTiendaCacheTimestamp = Date.now();
            }
            return resultado;
        } catch (error) {
            console.info(`[Tienda] GET /pedidos falló tras ${Math.round(performance.now() - inicio)} ms.`);
            throw error;
        }
    })().finally(() => {
        solicitudPedidosEnCurso = null;
    });

    return solicitudPedidosEnCurso;
}

function cargarPedidos(origen = 'reintento') {
    if (cargaPedidosEnCurso) return cargaPedidosEnCurso;

    cargaPedidosEnCurso = Promise.resolve().then(async () => {
        const inicio = performance.now();
        console.info(`[Tienda] Solicitando carga de pedidos: ${origen}.`);
        const grid = document.getElementById('lista-pedidos');
        if (!grid) return;

        const yaTieneDatos = grid.dataset.cargado === 'true';
        if (!navigator.onLine) {
            const mensaje = 'Sin conexión a internet. Revisa tu conexión para actualizar los pedidos.';
            if (yaTieneDatos) {
                EstadoCargaTienda.mostrarConexion('offline', mensaje, cargarPedidos);
            } else {
                EstadoCargaTienda.mostrarPedidos(grid, 'offline', mensaje, cargarPedidos);
            }
            return;
        }

        if (!yaTieneDatos) {
            EstadoCargaTienda.mostrarPedidos(grid, 'cargando', 'Cargando tus pedidos…');
        } else {
            EstadoCargaTienda.mostrarConexion('cargando', 'Actualizando pedidos…');
        }

        try {
            const pedidos = await obtenerPedidosTienda(origen);

            if (pedidos.length === 0) {
                EstadoCargaTienda.mostrarPedidos(grid, 'vacio', 'No tienes pedidos aún.');
                grid.dataset.cargado = 'true';
                EstadoCargaTienda.mostrarConexion('', '');
                return;
            }

            renderizarPedidosTienda(pedidos);
            grid.dataset.cargado = 'true';
            EstadoCargaTienda.mostrarConexion('', '');
        } catch (err) {
            console.error('Error cargando pedidos:', err);
            const sinConexion = !navigator.onLine ||
                err instanceof TypeError ||
                /sin conexión al servidor/i.test(err.message);
            const mensaje = sinConexion
                ? 'No se pudo conectar al servidor. Verifica internet e inténtalo de nuevo.'
                : 'No pudimos cargar los pedidos. Inténtalo de nuevo.';
            if (yaTieneDatos) {
                EstadoCargaTienda.mostrarConexion(
                    sinConexion ? 'offline' : 'error',
                    `${mensaje} Se conservan los pedidos mostrados anteriormente.`,
                    cargarPedidos
                );
            } else {
                EstadoCargaTienda.mostrarPedidos(
                    grid,
                    sinConexion ? 'offline' : 'error',
                    mensaje,
                    cargarPedidos
                );
            }
        } finally {
            console.info(`Carga de pedidos completada en ${Math.round(performance.now() - inicio)} ms.`);
        }
    }).finally(() => {
        cargaPedidosEnCurso = null;
    });

    return cargaPedidosEnCurso;
}

function leerFiltrosPedido(prefix, mesActualPorDefecto = false) {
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

function renderizarPedidosTienda(pedidos = pedidosTiendaCache || []) {
    const grid = document.getElementById('lista-pedidos');
    if (!grid) return;
    const filtrados = FiltrosPedidos.filtrar(pedidos, leerFiltrosPedido('pedidos-tienda', true));
    grid.innerHTML = filtrados.length
        ? filtrados.map(p => crearTarjetaPedidoTienda(p)).join('')
        : '<div class="panel-card empty-state">No hay pedidos para las fechas o búsqueda seleccionadas.</div>';
    actualizarTiempoPedidosTienda();
    if (grid.querySelector('[data-pedido-creado]') && !window.__relojPedidosTienda) {
        window.__relojPedidosTienda = setInterval(actualizarTiempoPedidosTienda, 1000);
    }
}

function actualizarTiempoPedidosTienda() {
    const contadores = document.querySelectorAll('#lista-pedidos [data-pedido-creado]');
    if (contadores.length === 0) {
        if (window.__relojPedidosTienda) clearInterval(window.__relojPedidosTienda);
        window.__relojPedidosTienda = null;
        return;
    }
    contadores.forEach(elemento => {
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

function filtrarPedidosTienda() {
    renderizarPedidosTienda();
}

function restablecerFiltrosPedidosTienda() {
    const rango = FiltrosPedidos.obtenerRangoMesActual();
    document.getElementById('pedidos-tienda-desde').value = rango.desde;
    document.getElementById('pedidos-tienda-hasta').value = rango.hasta;
    document.getElementById('pedidos-tienda-busqueda').value = '';
    renderizarPedidosTienda();
}

// ============================================
// LÓGICA PARA EL RESUMEN DE VENTAS E HISTORIAL
// ============================================
async function cargarDatosComision(origen = 'pestaña Ventas e historial') {
    const comisionPct = getMiComision();
    
    const pctText = document.getElementById('comision-pct-text');
    if (pctText) pctText.innerText = comisionPct;

    try {
        const todosPedidos = await obtenerPedidosTienda(origen);
        
        pedidosEntregadosTiendaCache = todosPedidos.filter(p => p.estado === 'entregado');
        renderizarHistorialTienda(comisionPct);
    } catch (error) {
        console.error('Error cargando comisiones:', error);
    }
}

function aplicarFiltrosHistorialTienda() {
    renderizarHistorialTienda(getMiComision());
}

function restablecerFiltrosHistorialTienda() {
    const rango = FiltrosPedidos.obtenerRangoMesActual();
    document.getElementById('historial-tienda-desde').value = rango.desde;
    document.getElementById('historial-tienda-hasta').value = rango.hasta;
    document.getElementById('historial-tienda-busqueda').value = '';
    aplicarFiltrosHistorialTienda();
}

function renderizarHistorialTienda(comisionPct) {
    const opciones = leerFiltrosPedido('historial-tienda', true);
    const pedidosFiltrados = FiltrosPedidos.filtrar(pedidosEntregadosTiendaCache, opciones);
    const resumen = calcularResumenVentasTienda(pedidosFiltrados, comisionPct);
    const filasHTML = resumen.pedidos.map(({ pedido, ventaProductos, comisionCalculada, netoEstimado }) => {
        const fechaFormateada = window.FechaPedido
            ? window.FechaPedido.formatear(pedido.fecha)
            : FiltrosPedidos.obtenerFechaBogota(pedido.fecha);
        return `
            <tr style="border-bottom: 1px solid rgba(0,0,0,0.05);">
                <td style="padding: 10px; text-align: center;">${escapeQuotes(pedido.numeroPedido || pedido.id)}</td>
                <td style="padding: 10px; text-align: center;">${fechaFormateada}</td>
                <td style="padding: 10px; text-align: center;">${escapeQuotes(pedido.metodoPago || 'N/A')}</td>
                <td style="padding: 10px; text-align: right;">${formatearPesosTienda(ventaProductos)}</td>
                <td style="padding: 10px; text-align: right; color: #F4A261;">${formatearPesosTienda(comisionCalculada)}</td>
                <td style="padding: 10px; text-align: right; color: #2A9D8F; font-weight: bold;">${formatearPesosTienda(netoEstimado)}</td>
            </tr>`;
    }).join('');

    const elVentas = document.getElementById('comision-ventas-total');
    const elDescontada = document.getElementById('comision-descontada');
    const elNeta = document.getElementById('comision-ganancia-neta');
    const elPedidos = document.getElementById('comision-pedidos-total');
    const elContadorHistorial = document.getElementById('historial-tienda-contador');
    if (elVentas) elVentas.textContent = formatearPesosTienda(resumen.totalVentas);
    if (elDescontada) elDescontada.textContent = formatearPesosTienda(resumen.totalComision);
    if (elNeta) elNeta.textContent = formatearPesosTienda(resumen.totalNeto);
    if (elPedidos) elPedidos.textContent = resumen.totalPedidos.toLocaleString('es-CO');
    if (elContadorHistorial) {
        elContadorHistorial.textContent = `${resumen.totalPedidos} pedido${resumen.totalPedidos === 1 ? '' : 's'}`;
    }

    const tbody = document.getElementById('tbody-comisiones');
    if (tbody) {
        tbody.innerHTML = resumen.totalPedidos === 0
            ? '<tr><td colspan="6" style="text-align:center; padding:20px; color:#888;">No hay pedidos entregados para este período o búsqueda.</td></tr>'
            : `${filasHTML}
                <tr style="background: #5D4037; color: white; font-weight: bold; border-top: 2px solid #E63946;">
                    <td colspan="3" style="padding: 12px; text-align: right;">TOTALES:</td>
                    <td style="padding: 12px; text-align: right;">${formatearPesosTienda(resumen.totalVentas)}</td>
                    <td style="padding: 12px; text-align: right;">${formatearPesosTienda(resumen.totalComision)}</td>
                    <td style="padding: 12px; text-align: right;">${formatearPesosTienda(resumen.totalNeto)}</td>
                </tr>`;
    }

    renderizarGraficoPedidosTienda(pedidosFiltrados);
}

function renderizarGraficoPedidosTienda(pedidos) {
    const canvas = document.getElementById('grafico-pedidos-entregados');
    if (!canvas) return;
    if (typeof Chart === 'undefined') {
        const aviso = document.getElementById('chart-historial-aviso');
        if (aviso) {
            aviso.hidden = false;
            aviso.textContent = 'No se pudo cargar Chart.js. Los datos del historial siguen disponibles en la tabla.';
        }
        console.error('Chart.js no está disponible; el historial tabular sigue disponible.');
        return;
    }
    const aviso = document.getElementById('chart-historial-aviso');
    if (aviso) aviso.hidden = true;

    const pedidosPorDia = new Map();
    pedidos.forEach(pedido => {
        const dia = FiltrosPedidos.obtenerFechaBogota(pedido.fecha);
        if (dia) pedidosPorDia.set(dia, (pedidosPorDia.get(dia) || 0) + 1);
    });
    const dias = Array.from(pedidosPorDia.keys()).sort();

    if (graficoPedidosEntregadosTienda) graficoPedidosEntregadosTienda.destroy();
    graficoPedidosEntregadosTienda = new Chart(canvas, {
        type: 'bar',
        data: {
            labels: dias,
            datasets: [{
                label: 'Pedidos entregados',
                data: dias.map(dia => pedidosPorDia.get(dia)),
                backgroundColor: 'rgba(42, 157, 143, 0.75)',
                borderColor: '#2A9D8F',
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
            plugins: { legend: { display: false } }
        }
    });
}

// ============================================
// LÓGICA PARA LA PESTAÑA DE CONFIGURACIÓN (ACTUALIZADA CON HORARIOS)
// ============================================
async function cargarConfiguracion() {
    try {
        const sesion = obtenerSesionTienda();
        const info = sesion.info;
        
        const elNombre = document.getElementById('conf-nombre');
        const elComision = document.getElementById('conf-comision');
        const elDescripcion = document.getElementById('conf-descripcion');
        const elDireccion = document.getElementById('conf-direccion');

        if (info) {
            if(elNombre) elNombre.textContent = info.nombre || 'Sin nombre';
            if(elComision) elComision.textContent = getMiComision() + '%';
            if(elDescripcion) elDescripcion.value = info.descripcion || '';
            if(elDireccion) elDireccion.value = info.direccion || '';

            // ★ NUEVO: Desempaquetar JSON de horarios para mostrarlo en los inputs
            let horarioObj = {};
            try {
                if (info.horario && typeof info.horario === 'string' && info.horario.trim().startsWith('{')) {
                    // Limpiar el JSON por si tiene comillas raras o sin comillas en las claves
                    let cleanHorario = info.horario.replace(/([{,]\s*)(\w+)\s*:/g, '$1"$2":').replace(/'/g, '"');
                    horarioObj = JSON.parse(cleanHorario);
                } else {
                    // Si es texto viejo, lo asignamos a todos los días por defecto
                    const horarioViejo = info.horario || '08:00-22:00';
                    horarioObj = { mon: horarioViejo, tue: horarioViejo, wed: horarioViejo, thu: horarioViejo, fri: horarioViejo, sat: horarioViejo, sun: 'Cerrado' };
                }
            } catch (e) {
                horarioObj = { mon: '08:00-22:00', tue: '08:00-22:00', wed: '08:00-22:00', thu: '08:00-22:00', fri: '08:00-22:00', sat: '08:00-22:00', sun: 'Cerrado' };
            }

            const setVal = (id, val) => { const el = document.getElementById(id); if(el) el.value = val || '08:00-22:00'; };
            setVal('horario-mon', horarioObj.mon);
            setVal('horario-tue', horarioObj.tue);
            setVal('horario-wed', horarioObj.wed);
            setVal('horario-thu', horarioObj.thu);
            setVal('horario-fri', horarioObj.fri);
            setVal('horario-sat', horarioObj.sat);
            setVal('horario-sun', horarioObj.sun);
            if (typeof sincronizarEditorHorariosTienda === 'function') sincronizarEditorHorariosTienda();

        } else {
            if(elNombre) elNombre.textContent = 'Error al cargar';
        }
    } catch (e) {
        console.error('Error cargando configuración:', e);
    }
}

async function guardarDatosTienda(event) {
    event.preventDefault();
    const sesion = obtenerSesionTienda();

    if (typeof actualizarValoresHorariosTienda === 'function') {
        const validacionHorario = actualizarValoresHorariosTienda();
        if (!validacionHorario.ok) return alert(validacionHorario.error);
    }
    
    const direccion = document.getElementById('conf-direccion').value;
    const descripcion = document.getElementById('conf-descripcion').value;

    // ★ NUEVO: Empaquetar los 7 inputs en un solo string JSON
    const horarioJSON = JSON.stringify({
        mon: document.getElementById("horario-mon").value.trim(),
        tue: document.getElementById("horario-tue").value.trim(),
        wed: document.getElementById("horario-wed").value.trim(),
        thu: document.getElementById("horario-thu").value.trim(),
        fri: document.getElementById("horario-fri").value.trim(),
        sat: document.getElementById("horario-sat").value.trim(),
        sun: document.getElementById("horario-sun").value.trim()
    });

    try {
        const res = await fetch(`${API_URL}/perfil`, { 
            method: 'PUT',
            headers: authHeaders(),
            body: JSON.stringify({ descripcion, direccion, horario: horarioJSON }) // ★ Enviamos el horario
        });
        const data = await res.json();
        
        if (data.success) {
            alert('✅ Datos y horarios actualizados correctamente');
            sesion.info.direccion = direccion;
            sesion.info.descripcion = descripcion;
            sesion.info.horario = horarioJSON; // ★ Actualizamos la sesión local
            guardarSesionTienda(sesion.token, sesion.info);
        } else {
            alert('❌ Error: ' + (data.error || 'No se pudo actualizar'));
        }
    } catch (e) {
        alert('❌ Error de conexión');
    }
}

async function cambiarPasswordTienda(event) {
    event.preventDefault();
    const actual = document.getElementById('conf-pass-actual').value;
    const nueva = document.getElementById('conf-pass-nueva').value;
    const confirmar = document.getElementById('conf-pass-confirmar').value;

    if (nueva !== confirmar) return alert('❌ Las contraseñas nuevas no coinciden.');
    if (nueva.length < 4) return alert('❌ La contraseña debe tener al menos 4 caracteres.');

    try {
        const res = await fetch(`${API_URL}/cambiar-password`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({ passwordActual: actual, passwordNueva: nueva })
        });
        const data = await res.json();
        
        if (data.success) {
            alert('✅ Contraseña actualizada correctamente');
            document.getElementById('form-password-tienda').reset();
        } else {
            alert('❌ Error: ' + (data.error || 'No se pudo actualizar'));
        }
    } catch (e) {
        alert('❌ Error de conexión');
    }
}

// ============================================
// INICIALIZACIÓN AL CARGAR LA PÁGINA
// ★ v2.6: PEDIDOS PRIMERO — la pestaña inicial ahora es Pedidos
//   (cambio de pareja en index-tienda.html v1.0), así que el
//   arranque debe pedir los PEDIDOS, no los productos.
//   Si sigue cargando productos, la pestaña Pedidos abre VACÍA.
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    restablecerFiltrosPedidosTienda();
    restablecerFiltrosHistorialTienda();

    // Cargar la información de la tienda en el título
    const sesion = obtenerSesionTienda();
    const titulo = document.getElementById('titulo-tienda');
    if (titulo && sesion.info && sesion.info.nombre) {
        titulo.innerHTML = `<i class="fas fa-store"></i> ${sesion.info.nombre}`;
    }

    // ★ v1.0: cargar los PEDIDOS por defecto (pestaña inicial)
    cargarPedidos('inicio de la aplicación');
});

// ============================================
// ★ NUEVO: CAMBIAR ESTADO DEL PEDIDO (PRIORIDAD 1)
// Llamado por los botones [Aceptar] y [Listo] que renderiza
// renderAccionesTienda() en estados-pedido.js y genera la
// tarjeta-tienda.js. Llama al proxy /api?action=actualizarEstado — el backend
// ya emite el socket 'estadoActualizado' a todos los paneles.
// ============================================
async function cambiarEstadoPedido(pedidoId, nuevoEstado, numeroPedido) {
  if (!pedidoId || !nuevoEstado) return;
  const numeroVisible = numeroPedido || pedidoId;

  try {
    const url = `${BASE_API_URL}/api?action=actualizarEstado&pedidoId=${pedidoId}&estado=${encodeURIComponent(nuevoEstado)}`;
    const res = await fetch(url, { headers: authHeaders() });
    const data = await res.json();

    if (data.success) {
      mostrarToastTienda(
        '✅ Estado actualizado',
        `Pedido #${numeroVisible} → ${nuevoEstado.toUpperCase()}`,
        'success',
        4000
      );
      // Refrescar la lista inmediatamente. El backend también emite
      // 'estadoActualizado' por socket (que dispara pedirRefrescoPedidos
      // con debounce 2s), pero la tienda debe ver el cambio YA.
      invalidarCachePedidosTienda();
      cargarPedidos('cambio de estado del pedido');
    } else {
      mostrarToastTienda(
        '❌ Error',
        data.error || 'No se pudo actualizar el estado.',
        'error',
        5000
      );
    }
  } catch (err) {
    console.error('cambiarEstadoPedido:', err);
    mostrarToastTienda(
      '❌ Error de conexión',
      'Intenta de nuevo en un momento.',
      'error',
      5000
    );
  }
}
