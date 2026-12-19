// ============================================
// complementos.js — Modal de salsas / extras
// ============================================

async function abrirModalComplementos(productoId) {
    const producto = productosCache.find(p => p.id == productoId);
    if (!producto) return;

    document.getElementById('complementoProductoId').value = productoId;
    document.getElementById('complementoProductoNombre').textContent = producto.nombre;
    cancelarEdicionComplemento();

    document.getElementById('modalComplementos').classList.add('active');
    await cargarComplementos(productoId);
}

function cerrarModalComplementos() {
    cancelarEdicionComplemento();
    document.getElementById('modalComplementos').classList.remove('active');
}

function prepararFormComplemento(editando) {
    const titulo = document.getElementById('complementoFormTitulo');
    const btn = document.querySelector("#formComplemento button[type='submit']");
    const btnCancelar = document.getElementById('btnCancelarEdicionComplemento');

    titulo.innerHTML = editando
        ? '<i class="fas fa-edit"></i> Editar Complemento'
        : '<i class="fas fa-plus-circle"></i> Agregar Nuevo Complemento';
    btn.innerHTML = editando
        ? '<i class="fas fa-save"></i> Guardar Cambios'
        : '<i class="fas fa-plus"></i> Agregar Complemento';
    btnCancelar.style.display = editando ? '' : 'none';
}

function fijarValorSelect(select, valor, etiqueta) {
    const v = String(valor);
    if (![...select.options].some(o => o.value === v)) {
        const opt = document.createElement('option');
        opt.value = v;
        opt.textContent = etiqueta;
        opt.dataset.temporal = '1';
        select.appendChild(opt);
    }
    select.value = v;
}

function limpiarOpcionesTemporales() {
    document.querySelectorAll('#formComplemento option[data-temporal]').forEach(o => o.remove());
}

function editarComplemento(id) {
    const c = complementosCache.find(x => String(x.id) === String(id));
    if (!c) return;

    limpiarOpcionesTemporales();
    document.getElementById('complementoId').value = c.id;
    document.getElementById('complementoGrupo').value = c.grupo || '';
    fijarValorSelect(document.getElementById('complementoTipo'), c.tipo || 'extra', c.tipo || 'extra');
    document.getElementById('complementoNombre').value = c.nombre || '';
    document.getElementById('complementoPrecio').value = c.precio || 0;
    fijarValorSelect(document.getElementById('complementoObligatorio'), c.min || 0, `Mínimo ${c.min}`);
    fijarValorSelect(document.getElementById('complementoMaximo'),
        c.max === null || c.max === undefined ? '' : c.max, `${c.max} (Hasta ${c.max} opciones)`);

    prepararFormComplemento(true);
    document.getElementById('complementoNombre').focus();
}

function cancelarEdicionComplemento() {
    document.getElementById('formComplemento').reset();
    document.getElementById('complementoId').value = '';
    limpiarOpcionesTemporales();
    prepararFormComplemento(false);
}

async function cargarComplementos(productoId) {
    const container = document.getElementById('listaComplementosContainer');
    container.innerHTML = '<p style="text-align:center; color:#999;">Cargando...</p>';

    try {
        const res = await fetchConToken(`${API_URL}?action=getComplementos&productoId=${productoId}`);
        const data = await res.json();

        if (data.success && data.complementos) {
            complementosCache = data.complementos;
            if (data.complementos.length === 0) {
                container.innerHTML = '<p style="text-align:center; color:#999;">Este producto no tiene complementos aún.</p>';
                return;
            }

            container.innerHTML = data.complementos.map(c => `
                <div style="display:flex; justify-content:space-between; align-items:center; padding:10px; border:1px solid #eee; border-radius:8px; margin-bottom:8px;">
                    <div>
                        <strong>${esc(c.nombre)}</strong> <small>(${esc(c.grupo || c.tipo)})</small><br>
                        <small>Precio: ${formatearPrecio(c.precio)} | ${c.min > 0 ? 'Obligatorio' : 'Opcional'} | Max: ${c.max || '∞'}</small>
                    </div>
                    <div style="display:flex; gap:6px;">
                        <button class="btn btn-secondary btn-sm" onclick="editarComplemento(${c.id})" title="Editar"><i class="fas fa-edit"></i></button>
                        <button class="btn btn-danger btn-sm" onclick="eliminarComplemento(${c.id})" title="Eliminar"><i class="fas fa-trash"></i></button>
                    </div>
                </div>
            `).join('');
        } else {
            container.innerHTML = '<p style="text-align:center; color:#999;">No hay complementos.</p>';
        }
    } catch (error) {
        container.innerHTML = '<p style="text-align:center; color:red;">Error al cargar.</p>';
    }
}

async function guardarComplemento() {
    const btn = document.querySelector("#formComplemento button[type='submit']");
    const productoId = document.getElementById('complementoProductoId').value;
    const complementoId = document.getElementById('complementoId').value;
    const editando = !!complementoId;

    const datos = {
        action: editando ? 'actualizarComplemento' : 'crearComplemento',
        id_producto: productoId,
        grupo: document.getElementById('complementoGrupo').value.trim(),
        tipo: document.getElementById('complementoTipo').value,
        nombre: document.getElementById('complementoNombre').value.trim(),
        precio: document.getElementById('complementoPrecio').value || 0,
        min: document.getElementById('complementoObligatorio').value,
        max: document.getElementById('complementoMaximo').value
    };
    if (editando) datos.id = complementoId;

    if (!datos.nombre) {
        mostrarNotificacion('El nombre es obligatorio', 'error');
        return;
    }

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando...';

    try {
        const response = await fetchConToken(API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams(datos)
        });
        const data = await response.json();

        if (data.success) {
            mostrarNotificacion(editando ? 'Complemento actualizado' : 'Complemento agregado');
            cancelarEdicionComplemento();
            await cargarComplementos(productoId);
        } else {
            mostrarNotificacion('Error: ' + (data.error || 'No se pudo guardar'), 'error');
        }
    } catch (error) {
        mostrarNotificacion('Error de conexión', 'error');
    } finally {
        btn.disabled = false;
        prepararFormComplemento(!!document.getElementById('complementoId').value);
    }
}

async function eliminarComplemento(id) {
    if (!confirm('¿Eliminar este complemento?')) return;
    const productoId = document.getElementById('complementoProductoId').value;

    try {
        // Al estar en el bloque doPost del servidor, se envía por POST
        const response = await fetchConToken(API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                action: 'eliminarComplemento',
                id: id
            })
        });
        const data = await response.json();
        
        if (data.success) {
            mostrarNotificacion('Complemento eliminado');
            if (String(document.getElementById('complementoId').value) === String(id)) cancelarEdicionComplemento();
            await cargarComplementos(productoId);
        } else {
            mostrarNotificacion('Error al eliminar: ' + (data.error || 'No se pudo completar'), 'error');
        }
    } catch (error) {
        mostrarNotificacion('Error de conexión', 'error');
    }
}