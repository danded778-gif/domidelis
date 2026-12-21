// ============================================
// solicitudes-domi.js — ★ v3.7 "Solicitar domiciliario"
// PWA Tienda: pestaña propia "Solicitudes" (v3.1) con botón + modal + lista
// Flujo: tienda → POST /api?action=crearSolicitud → hoja
// "solicitudes_dom" (GAS) → backend notifica a domiciliarios y admin.
// El pedido real se crea cuando un domiciliario ACEPTA (anti-carrera
// con LockService en el GAS); entonces aparece en la pestaña Pedidos.
//
// ★ v3.4 formulario minimalista (evaluado en campo con las tiendas:
//   entre menos campos, mejor). El domiciliario coordina la entrega
//   con el cliente por el teléfono de contacto.
//
// ★ v3.5 CANCELACIÓN: el botón Cancelar queda visible también en la
//   tarjeta ASIGNADA — la tienda puede cancelar el domicilio HASTA que
//   el domiciliario marque "en camino" (el GAS rechaza después con
//   code EN_CAMINO y el toast muestra el motivo). Al cancelar una
//   tomada, el GAS cancela también el pedido derivado y el backend
//   notifica al domiciliario para que no lo recoja.
//
// ★ v3.5 FIX "entregadas sin Cancelar": el GAS manda pedidoEstado en
//   getSolicitudes (estado real del pedido derivado). Si el pedido ya
//   va "en camino" o fue ENTREGADO, la tarjeta muestra ese estado y
//   ya NO ofrece "Cancelar domicilio" (antes quedaba el botón para
//   siempre porque la solicitud nunca deja de estar "asignada").
//
// ★ v3.7 CIERRE REAL DEL CICLO (dos mecanismos, uno respalda al otro):
//   1) El GAS escribe el estado final: cuando el pedido derivado se marca
//      "entregado", la solicitud pasa de "asignada" a "entregada"
//      (marcarSolicitudEntregadaSiExiste_); si el pedido derivado se
//      CANCELA desde fuera (p. ej. el admin cancela el pedido), la
//      solicitud vuelve a "pendiente" — la tarjeta regresa a
//      "Buscando domiciliario…" hasta que un domiciliario la acepte.
//   2) El GAS también manda pedidoEstado en cada lectura, así las
//      solicitudes VIEJAS atascadas en "asignada" (entregadas antes de la
//      corrección) se muestran con su estado real y sin Cancelar.
// ============================================

let zonasDomiCache = [];
let cargandoSolicitudesDomi = false;
let refrescoSolicitudesDomiPendiente = false;
let promesaCargaSolicitudesDomi = null;
const INTERVALO_REFRESCO_SOLICITUDES_DOMI_MS = 15000;

function refrescarSolicitudesDomiSiActivas() {
    const tabSolicitudes = document.getElementById('tab-solicitudes');
    if (document.visibilityState === 'hidden' || !tabSolicitudes || !tabSolicitudes.classList.contains('active')) return;
    cargarSolicitudesDomi();
}

// ============================================
// ★ v3.4 FORMULARIO MINIMALISTA
// La tienda evaluó en campo: entre menos datos se llenen, mejor.
// Quedan visibles SOLO: valor del domicilio (prellenado con la tarifa
// estándar), ¿qué se lleva? (opcional) y teléfono de contacto.
//
// FORMULARIO_EXTENDIDO = false "desconecta" nombre, dirección de
// entrega, zona y método de pago. Los campos SIGUEN en el HTML (dentro
// de #sd-campos-extendidos, no se borraron) porque el sistema de
// catálogo estático + contabilidad del negocio los reactivará.
//   false → esos datos NO se suben (viajan vacíos en la solicitud).
//   true  → vuelven a mostrarse, validarse y enviarse como antes.
// ============================================
const FORMULARIO_EXTENDIDO = false;

// Tarifa estándar del domicilio (la paga la tienda al domiciliario).
// Estandarizada en $5.000 para casi todos los domicilios. Las tarifas
// especiales de lugares alejados se definirán después como tabla por
// zona; mientras tanto el tendero puede ajustar el valor a mano.
const TARIFA_ESTANDAR_DOMI = 5000;
const MINIMO_DOMICILIO_SOLICITUD = 5000;
const INCREMENTO_DOMICILIO_SOLICITUD = 500;
const MAXIMO_DOMICILIO_SOLICITUD = 500000;

// El teléfono se recuerda en este dispositivo (como los datos del
// check) para no volverlo a escribir en cada solicitud.
const LLAVE_TELEFONO_SOLICITUD = 'tienda_solicitud_telefono';

function telefonoGuardadoSolicitudDomi() {
    try { return localStorage.getItem(LLAVE_TELEFONO_SOLICITUD) || ''; } catch (e) { return ''; }
}

function guardarTelefonoSolicitudDomi(telefono) {
    try { localStorage.setItem(LLAVE_TELEFONO_SOLICITUD, telefono); } catch (e) { /* modo privado */ }
}

// Aplica el estado del formulario: conecta/desconecta los campos
// extendidos y deja el hint de tarifa estándar.
function aplicarFormularioExtendidoSolicitudDomi() {
    const bloque = document.getElementById('sd-campos-extendidos');
    if (bloque) bloque.hidden = !FORMULARIO_EXTENDIDO;
    ['sd-nombre', 'sd-direccion', 'sd-zona', 'sd-metodo'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.required = FORMULARIO_EXTENDIDO;
    });
    const hint = document.getElementById('sd-hint-tarifa');
    if (hint) hint.textContent = 'Mínimo $5.000; puedes escribir un valor en pasos de $500.';
}

function estadoSolicitudDomiLabel(estado) {
    const map = {
        'pendiente': { texto: 'Buscando domiciliario…', clase: 'solicitud-domi-pendiente', icono: 'fa-hourglass-half' },
        'asignada': { texto: 'Tomada por un domiciliario', clase: 'solicitud-domi-asignada', icono: 'fa-check-circle' },
        // ★ v3.7: estado final — el pedido derivado fue entregado. Verde,
        // sin botón Cancelar (puedeCancelar no la cubre).
        'entregada': { texto: 'Entregada', clase: 'solicitud-domi-entregada', icono: 'fa-circle-check' },
        'cancelada': { texto: 'Cancelada', clase: 'solicitud-domi-cancelada', icono: 'fa-ban' }
    };
    return map[estado] || { texto: estado || '—', clase: '', icono: 'fa-info-circle' };
}

// ============================================
// ZONAS DE ENTREGA (Firestore via /api/app-config)
// Al elegir una zona se sugiere la tarifa guardada por el admin.
// ============================================
async function cargarZonasSolicitudDomi() {
    if (zonasDomiCache.length > 0) return zonasDomiCache;
    try {
        const res = await fetch(`${BASE_API_URL}/api/app-config`);
        const data = await res.json();
        const zonas = data && Array.isArray(data.zonas) ? data.zonas : [];
        zonasDomiCache = zonas.filter(z => z && z.nombre && z.activo !== false);
    } catch (e) {
        console.warn('[Solicitud Domi] No se pudieron cargar las zonas de envío:', e.message);
        zonasDomiCache = [];
    }
    renderDatalistZonasDomi();
    return zonasDomiCache;
}

function renderDatalistZonasDomi() {
    const datalist = document.getElementById('sd-zonas-list');
    if (!datalist) return;
    datalist.innerHTML = zonasDomiCache.map(z =>
        `<option value="${escapeQuotes(z.nombre)}">${escapeQuotes(z.nombre)}</option>`
    ).join('');
}

function zonaSeleccionadaSolicitudDomi() {
    const input = document.getElementById('sd-zona');
    if (!input) return null;
    const texto = input.value.trim().toLowerCase();
    if (!texto) return null;
    return zonasDomiCache.find(z => String(z.nombre).toLowerCase() === texto) || null;
}

// Sugerir la tarifa de la zona (el tendero puede ajustarla)
function zonaInputCambiadaSolicitudDomi() {
    const zona = zonaSeleccionadaSolicitudDomi();
    const inputValor = document.getElementById('sd-valor');
    if (zona && inputValor && inputValor.value === '') {
        inputValor.value = zona.envio;
    }
    const inputZona = document.getElementById('sd-zona');
    const errorZona = document.getElementById('sd-zona-error');
    if (inputZona) inputZona.classList.remove('input-error');
    if (errorZona) errorZona.style.display = 'none';
}

// ============================================
// MODAL
// ============================================
function abrirModalSolicitudDomi() {
    const sesion = obtenerSesionTienda();
    if (!sesion.token) { cerrarSesionTienda(); return; }

    // ★ v3.4: las zonas solo se cargan si el formulario extendido está activo
    if (FORMULARIO_EXTENDIDO) cargarZonasSolicitudDomi();

    const form = document.getElementById('form-solicitud-domi');
    if (form) form.reset();
    const inputZona = document.getElementById('sd-zona');
    const errorZona = document.getElementById('sd-zona-error');
    if (inputZona) inputZona.classList.remove('input-error');
    if (errorZona) errorZona.style.display = 'none';

    // ★ v3.4: campos desconectados + valor prellenado + teléfono guardado
    aplicarFormularioExtendidoSolicitudDomi();
    const elValor = document.getElementById('sd-valor');
    if (elValor) elValor.value = TARIFA_ESTANDAR_DOMI;
    const elTelefono = document.getElementById('sd-telefono');
    if (elTelefono) elTelefono.value = telefonoGuardadoSolicitudDomi();

    // Datos de recogida de ESTA tienda (se muestran al domiciliario que la tome)
    const elRecogida = document.getElementById('sd-tienda-recogida');
    if (elRecogida) {
        const info = sesion.info || {};
        elRecogida.textContent = [info.nombre, info.direccion].filter(Boolean).join(' — ') || 'tu tienda';
    }

    const modal = document.getElementById('modalSolicitudDomi');
    if (modal) modal.classList.add('active');
}

function cerrarModalSolicitudDomi() {
    const modal = document.getElementById('modalSolicitudDomi');
    if (modal) modal.classList.remove('active');
}

// ============================================
// ENVIAR SOLICITUD
// ============================================
async function enviarSolicitudDomi(event) {
    event.preventDefault();
    const sesion = obtenerSesionTienda();
    if (!sesion.token) { cerrarSesionTienda(); return; }

    const val = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };

    const clienteNombre = val('sd-nombre');
    const clienteTelefono = val('sd-telefono').replace(/\D/g, '');
    const clienteDireccion = val('sd-direccion');
    const zonaInput = document.getElementById('sd-zona');
    const errorZona = document.getElementById('sd-zona-error');
    const detalle = val('sd-detalle');
    const valorDomicilio = Number(val('sd-valor'));
    const metodoPago = val('sd-metodo');

    // ★ v3.4: con el formulario minimalista solo se piden teléfono y valor;
    // los demás campos solo se validan si FORMULARIO_EXTENDIDO los activó.
    if (FORMULARIO_EXTENDIDO && !clienteNombre) return mostrarToastTienda('Falta el nombre', '¿Quién recibe el domicilio?', 'error', 4000);
    if (!/^\d{7,10}$/.test(clienteTelefono)) return mostrarToastTienda('Teléfono inválido', 'Ingresa un teléfono de contacto válido (7 a 10 dígitos).', 'error', 4000);
    if (FORMULARIO_EXTENDIDO && !clienteDireccion) return mostrarToastTienda('Falta la dirección', '¿A dónde debe entregar el domiciliario?', 'error', 4000);
    if (FORMULARIO_EXTENDIDO && !val('sd-zona')) {
        if (zonaInput) zonaInput.classList.add('input-error');
        if (errorZona) errorZona.style.display = 'block';
        return mostrarToastTienda('Falta la zona', 'Selecciona la zona de entrega.', 'error', 4000);
    }
    // ★ v3.4: el teléfono queda guardado en el dispositivo (como los datos
    // del check) para que la próxima solicitud no lo vuelva a pedir.
    guardarTelefonoSolicitudDomi(clienteTelefono);
    if (!Number.isInteger(valorDomicilio)
        || valorDomicilio < MINIMO_DOMICILIO_SOLICITUD
        || valorDomicilio > MAXIMO_DOMICILIO_SOLICITUD
        || (valorDomicilio - MINIMO_DOMICILIO_SOLICITUD) % INCREMENTO_DOMICILIO_SOLICITUD !== 0) {
        return mostrarToastTienda('Valor inválido', 'El domicilio debe ser de al menos $5.000 y aumentar en pasos de $500 (máximo $500.000).', 'error', 4000);
    }

    const zona = zonaSeleccionadaSolicitudDomi();

    const boton = document.querySelector('#form-solicitud-domi button[type="submit"]');
    if (boton) { boton.disabled = true; boton.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Enviando…'; }

    try {
        const res = await fetch(`${BASE_API_URL}/api?action=crearSolicitud`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({
                // ★ v3.4: los campos desconectados viajan vacíos (no se suben);
                // el GAS los acepta opcionales y la hoja conserva sus columnas.
                clienteNombre: FORMULARIO_EXTENDIDO ? clienteNombre : '',
                clienteTelefono,
                clienteDireccion: FORMULARIO_EXTENDIDO ? clienteDireccion : '',
                zona: FORMULARIO_EXTENDIDO ? ((zona && zona.id) || val('sd-zona')) : '',
                zonaNombre: FORMULARIO_EXTENDIDO ? ((zona && zona.nombre) || val('sd-zona')) : '',
                detalle,
                valorDomicilio,
                metodoPago: FORMULARIO_EXTENDIDO ? metodoPago : ''
            })
        });
        const data = await res.json();

        if (res.ok && data.success) {
            cerrarModalSolicitudDomi();
            mostrarToastTienda('🛵 Solicitud enviada', 'Estamos avisando a todos los domiciliarios. Aquí verás cuando alguien la tome.', 'success', 6000);
            // Espera la lectura posterior al appendRow para que la nueva
            // solicitud aparezca antes de dar por terminada la acción.
            if (data.solicitud) renderizarSolicitudesDomi([data.solicitud]);
            await cargarSolicitudesDomi();
        } else {
            const error = data.error || `Error HTTP ${res.status}`;
            console.error('[Solicitud Domi] El servidor rechazó la solicitud:', JSON.stringify({ status: res.status, error }));
            mostrarToastTienda('No se pudo enviar', error, 'error', 5000);
        }
    } catch (err) {
        const diagnostico = { message: err.message || String(err) };
        console.error('[Solicitud Domi] Error creando solicitud:', JSON.stringify(diagnostico));
        mostrarToastTienda('Error de conexión', `Tu solicitud no salió: ${diagnostico.message}. Revisa internet e intenta de nuevo.`, 'error', 5000);
    } finally {
        if (boton) { boton.disabled = false; boton.innerHTML = '<i class="fas fa-paper-plane"></i> Enviar solicitud'; }
    }
}

// ============================================
// LISTA DE MIS SOLICITUDES (activas primero)
// ============================================
async function cargarSolicitudesDomi() {
    if (!obtenerSesionTienda().token) return;
    if (cargandoSolicitudesDomi) {
        refrescoSolicitudesDomiPendiente = true;
        return promesaCargaSolicitudesDomi;
    }
    cargandoSolicitudesDomi = true;

    const contenedor = document.getElementById('solicitudes-domi-activas');
    if (!contenedor) { cargandoSolicitudesDomi = false; return; }

    promesaCargaSolicitudesDomi = (async () => { try {
        do {
            refrescoSolicitudesDomiPendiente = false;
            const res = await fetch(`${BASE_API_URL}/api?action=getSolicitudes`, { headers: authHeaders() });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const solicitudes = await res.json();
            renderizarSolicitudesDomi(Array.isArray(solicitudes) ? solicitudes : []);
        } while (refrescoSolicitudesDomiPendiente);
    } catch (err) {
        console.warn('[Solicitud Domi] No se pudieron cargar las solicitudes:', err.message);
    } finally {
        cargandoSolicitudesDomi = false;
        promesaCargaSolicitudesDomi = null;
        if (refrescoSolicitudesDomiPendiente) {
            refrescoSolicitudesDomiPendiente = false;
            cargarSolicitudesDomi();
        }
    } })();
    return promesaCargaSolicitudesDomi;
}

function renderizarSolicitudesDomi(solicitudes) {
    const contenedor = document.getElementById('solicitudes-domi-activas');
    if (!contenedor) return;

    const fechaHoy = FiltrosPedidos.obtenerFechaBogota(new Date());
    const activas = solicitudes.filter(s =>
        String(s.estado || '').trim().toLowerCase() === 'pendiente' &&
        !s.domiciliarioId && !s.pedidoId
    );
    // Mostrar todas las solicitudes cerradas del día; antes se limitaban
    // a las últimas 10 y las anteriores desaparecían de la bandeja.
    const cerradas = solicitudes.filter(s =>
        (String(s.estado || '').trim().toLowerCase() !== 'pendiente' || s.domiciliarioId || s.pedidoId) &&
        FiltrosPedidos.obtenerFechaBogota(s.fecha) === fechaHoy
    );

    // ★ v3.1: contador de pendientes en la pestaña Solicitudes
    actualizarBadgeSolicitudesDomi(activas.length);

    let html = '';
    if (activas.length > 0) {
        html += `<h3 class="solicitud-domi-titulo"><i class="fas fa-bullhorn"></i> Últimas solicitudes buscando domiciliario (${activas.length})</h3>`;
        html += activas.map(s => tarjetaSolicitudDomi(s, true)).join('');
    }
    if (cerradas.length > 0) {
        html += `<h3 class="solicitud-domi-titulo solicitud-domi-titulo-sec"><i class="fas fa-clock-rotate-left"></i> Solicitudes de hoy</h3>`;
        html += cerradas.map(s => tarjetaSolicitudDomi(s, false)).join('');
    }
    if (!html) {
        html = '<p class="solicitud-domi-vacio">No tienes solicitudes. Usa el botón «Solicitar domiciliario» para pedir uno.</p>';
    }
    contenedor.innerHTML = html;
}

// ★ v3.1: contador junto al nombre de la pestaña (se oculta si es 0)
function actualizarBadgeSolicitudesDomi(cantidad) {
    const badge = document.getElementById('badge-solicitudes-domi');
    if (!badge) return;
    if (cantidad > 0) {
        badge.textContent = String(cantidad);
        badge.hidden = false;
    } else {
        badge.hidden = true;
    }
}

function tarjetaSolicitudDomi(s, esActiva) {
    const numero = s.numeroPedido || ('SD-' + s.id);
    const detalle = s.detalle ? `<p class="solicitud-domi-detalle"><i class="fas fa-box"></i> ${escapeQuotes(s.detalle)}</p>` : '';
    const zonaTxt = s.zonaNombre ? ` · Zona: ${escapeQuotes(s.zonaNombre)}` : '';
    // ★ v3.4: con los campos desconectados la dirección puede venir vacía
    const lugarTxt = (s.clienteDireccion || s.zonaNombre)
        ? `<p class="solicitud-domi-lugar"><i class="fas fa-location-dot"></i> ${escapeQuotes(s.clienteDireccion || 'Entrega se coordina por teléfono')}${zonaTxt}</p>`
        : '';
    // ★ v3.5 FIX "entregadas sin Cancelar": el GAS ahora manda pedidoEstado
    //   (el estado REAL del pedido derivado). La solicitud queda "asignada"
    //   para siempre aunque el domiciliario ya entregó, así que el estado
    //   y el botón se deciden con el pedido:
    //     listo / desconocido → Cancelar sigue visible (regla: hasta "en camino")
    //     en camino / entregado / cancelado → SIN botón y etiqueta del estado real.
    const estadoSolicitud = String(s.estado || '').trim().toLowerCase();
    const esAsignada = estadoSolicitud === 'asignada' ||
        (estadoSolicitud === 'pendiente' && Boolean(s.domiciliarioId || s.pedidoId));
    const pedidoEstado = String(s.pedidoEstado || '').toLowerCase().trim().replace(/\s+/g, '-');
    // Si el pedido asignado no trae estado, no asumir que sigue cancelable:
    // podría estar en camino/entregado y el dato aún no haberse sincronizado.
    const pedidoVivo = pedidoEstado === 'listo';
    let info = estadoSolicitudDomiLabel(esAsignada ? 'asignada' : estadoSolicitud);
    if (esAsignada && !pedidoVivo) {
        if (pedidoEstado === 'en-camino') info = { texto: 'En camino', clase: 'solicitud-domi-asignada', icono: 'fa-motorcycle' };
        // ★ v3.7: mismas píldora y verde que la solicitud "entregada" escrita
        // por el GAS — cubre las solicitudes VIEJAS atascadas en "asignada"
        // cuyo pedido ya fue entregado (se corrigen solo al leer).
        else if (pedidoEstado === 'entregado') info = { texto: 'Entregada', clase: 'solicitud-domi-entregada', icono: 'fa-circle-check' };
        else if (pedidoEstado === 'cancelado') info = { texto: 'Cancelado', clase: 'solicitud-domi-cancelada', icono: 'fa-ban' };
    }
    const puedeCancelar = (esActiva && !esAsignada) || (esAsignada && pedidoVivo);
    const acciones = puedeCancelar
        ? `<button class="btn-solicitud-cancelar" onclick="cancelarSolicitudDomi(${s.id}, ${esAsignada ? 'true' : 'false'})"><i class="fas fa-xmark"></i> ${esAsignada ? 'Cancelar domicilio' : 'Cancelar'}</button>`
        : '';
    // Texto del pie según el estado real del pedido (no siempre "creado")
    let asignadaTxt = '';
    // ★ v3.7: pie de la solicitud ENTREGADA (estado final escrito por el GAS)
    if (estadoSolicitud === 'entregada' && s.pedidoId) {
        asignadaTxt = `<p class="solicitud-domi-asignada-info"><i class="fas fa-circle-check"></i> Pedido #${escapeQuotes(s.numeroPedido || s.id)} entregado.</p>`;
    } else if (esAsignada && s.pedidoId) {
        const numTxt = escapeQuotes(s.numeroPedido || s.id);
        if (pedidoEstado === 'entregado') asignadaTxt = `<p class="solicitud-domi-asignada-info"><i class="fas fa-circle-check"></i> Pedido #${numTxt} entregado.</p>`;
        else if (pedidoEstado === 'en-camino') asignadaTxt = `<p class="solicitud-domi-asignada-info"><i class="fas fa-motorcycle"></i> Pedido #${numTxt} en camino.</p>`;
        else if (pedidoEstado === 'cancelado') asignadaTxt = `<p class="solicitud-domi-asignada-info"><i class="fas fa-ban"></i> Pedido #${numTxt} cancelado.</p>`;
        else asignadaTxt = `<p class="solicitud-domi-asignada-info"><i class="fas fa-motorcycle"></i> Pedido #${numTxt} creado en tu lista de pedidos.</p>`;
    }

    return `
        <div class="solicitud-domi-card ${info.clase}">
            <div class="solicitud-domi-card-header">
                <span class="solicitud-domi-num">Solicitud ${escapeQuotes(numero)}</span>
                <span class="solicitud-domi-estado ${info.clase}"><i class="fas ${info.icono}"></i> ${info.texto}</span>
            </div>
            ${lugarTxt}
            ${detalle}
            <div class="solicitud-domi-card-footer">
                <span><i class="fas fa-coins"></i> ${formatearPrecio(s.valorDomicilio || 0)}${s.metodoPago ? ' · ' + escapeQuotes(s.metodoPago) : ''}</span>
                ${acciones}
            </div>
            ${asignadaTxt}
        </div>`;
}

async function cancelarSolicitudDomi(solicitudId, estabaTomada) {
    // ★ v3.5: si la solicitud ya fue tomada, el mensaje avisa que el
    // domiciliario será notificado; el GAS rechaza si ya va "en camino".
    const mensaje = estabaTomada
        ? '¿Cancelar este domicilio? El domiciliario asignado será notificado para que no lo recoja.'
        : '¿Cancelar esta solicitud de domiciliario?';
    if (!confirm(mensaje)) return;
    try {
        const res = await fetch(`${BASE_API_URL}/api?action=cancelarSolicitud`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({ solicitudId: String(solicitudId) })
        });
        const data = await res.json();
        if (data.success) {
            mostrarToastTienda(
                estabaTomada ? 'Domicilio cancelado' : 'Solicitud cancelada',
                estabaTomada
                    ? 'El domiciliario fue notificado y el pedido quedó cancelado en tu lista.'
                    : 'Ya no buscamos domiciliario para esta solicitud.',
                estabaTomada ? 'warning' : 'info',
                5000
            );
        } else {
            mostrarToastTienda('No se pudo cancelar', data.error || 'Intenta de nuevo.', 'error', 4000);
        }
        cargarSolicitudesDomi();
    } catch (err) {
        mostrarToastTienda('Error de conexión', 'Intenta de nuevo en un momento.', 'error', 4000);
    }
}

// ============================================
// INICIALIZACIÓN
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    if (!obtenerSesionTienda().token) return;
    aplicarFormularioExtendidoSolicitudDomi();
    cargarSolicitudesDomi();
    if (FORMULARIO_EXTENDIDO) cargarZonasSolicitudDomi();

    // Socket.IO da actualizaciones inmediatas cuando está disponible; el
    // sondeo recupera solicitudes si el dispositivo perdió un evento o quedó
    // desconectado. Solo consulta mientras la pestaña está abierta y visible.
    window.setInterval(refrescarSolicitudesDomiSiActivas, INTERVALO_REFRESCO_SOLICITUDES_DOMI_MS);
    document.addEventListener('visibilitychange', refrescarSolicitudesDomiSiActivas);
    window.addEventListener('online', refrescarSolicitudesDomiSiActivas);
});
