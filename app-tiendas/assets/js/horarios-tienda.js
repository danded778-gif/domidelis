// Editor semanal compacto. Conserva los valores horario-<día> que ya usa la API.
(function (global) {
    'use strict';

    const DIAS = [
        ['mon', 'Lunes'], ['tue', 'Martes'], ['wed', 'Miércoles'],
        ['thu', 'Jueves'], ['fri', 'Viernes'], ['sat', 'Sábado'], ['sun', 'Domingo']
    ];
    let listo = false;

    function obtenerCampo(id) {
        return document.getElementById(id);
    }

    function normalizarHora(texto) {
        const coincidencia = String(texto || '').trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/i);
        if (!coincidencia) return null;
        let hora = Number(coincidencia[1]);
        const minuto = Number(coincidencia[2] || 0);
        const meridiano = (coincidencia[3] || '').toLowerCase().replace(/\./g, '');
        if (minuto > 59) return null;
        if (meridiano) {
            if (hora < 1 || hora > 12) return null;
            if (meridiano === 'pm' && hora < 12) hora += 12;
            if (meridiano === 'am' && hora === 12) hora = 0;
        } else if (hora > 23) return null;
        return `${String(hora).padStart(2, '0')}:${String(minuto).padStart(2, '0')}`;
    }

    function normalizarHorarioDia(valor, fallback = '08:00 - 22:00') {
        const texto = String(valor || '').trim();
        if (!texto || /^cerrado$/i.test(texto)) return 'cerrado';
        const hasta = texto.match(/^abierto\s+hasta(?:\s+las)?\s+(.+)$/i);
        if (hasta) {
            const cierre = normalizarHora(hasta[1]);
            return cierre ? `08:00 - ${cierre}` : fallback;
        }
        const partes = texto.match(/^(.+?)\s*[-–—]\s*(.+)$/);
        if (!partes) return fallback;
        const abre = normalizarHora(partes[1]);
        const cierra = normalizarHora(partes[2]);
        return abre && cierra ? `${abre} - ${cierra}` : fallback;
    }

    function separarHorario(valor) {
        const texto = String(valor || '').trim();
        if (!texto || /^cerrado$/i.test(texto)) return { abierto: false, abre: '08:00', cierra: '22:00' };
        const normalizado = normalizarHorarioDia(texto, '');
        if (normalizado && normalizado !== 'cerrado') {
            const [abre, cierra] = normalizado.split(' - ');
            return { abierto: true, abre, cierra };
        }
        const partes = texto.match(/^(.+?)\s*[-–]\s*(.+)$/);
        if (!partes) return { abierto: true, abre: '08:00', cierra: '22:00', invalido: true };
        const abre = normalizarHora(partes[1]);
        const cierra = normalizarHora(partes[2]);
        if (!abre || !cierra) return { abierto: true, abre: '08:00', cierra: '22:00', invalido: true };
        return { abierto: true, abre, cierra };
    }

    function inicializarEditorHorariosTienda() {
        const editor = obtenerCampo('editor-horarios-tienda');
        if (!editor) return;

        const valoresIniciales = Object.fromEntries(DIAS.map(([dia]) => {
            const campo = obtenerCampo(`horario-${dia}`);
            return [dia, campo ? campo.value : ''];
        }));

        editor.removeAttribute('style');
        editor.innerHTML = DIAS.map(([dia, nombre]) => `
            <div class="horario-dia" data-dia="${dia}">
                <strong class="horario-dia-nombre">${nombre}</strong>
                <label class="horario-dia-toggle" for="horario-abierto-${dia}">
                    <input type="checkbox" id="horario-abierto-${dia}">
                    <span>Abierto</span>
                </label>
                <div class="horario-dia-horas">
                    <label for="horario-abre-${dia}">Abre
                        <input type="time" id="horario-abre-${dia}" step="900" disabled>
                    </label>
                    <label for="horario-cierra-${dia}">Cierra
                        <input type="time" id="horario-cierra-${dia}" step="900" disabled>
                    </label>
                </div>
                <input type="hidden" id="horario-${dia}">
            </div>`).join('');

        DIAS.forEach(([dia]) => {
            const oculto = obtenerCampo(`horario-${dia}`);
            const estado = separarHorario(valoresIniciales[dia]);
            const toggle = obtenerCampo(`horario-abierto-${dia}`);
            const abre = obtenerCampo(`horario-abre-${dia}`);
            const cierra = obtenerCampo(`horario-cierra-${dia}`);
            const fila = editor.querySelector(`[data-dia="${dia}"]`);

            oculto.value = normalizarHorarioDia(valoresIniciales[dia], dia === 'sun' ? 'cerrado' : '08:00 - 22:00');
            oculto.defaultValue = oculto.value;
            toggle.checked = estado.abierto;
            abre.value = estado.abre;
            cierra.value = estado.cierra;
            abre.disabled = cierra.disabled = !estado.abierto;
            abre.required = cierra.required = estado.abierto;
            if (estado.invalido) fila.classList.add('horario-dia-revisar');

            toggle.addEventListener('change', () => {
                abre.disabled = cierra.disabled = !toggle.checked;
                abre.required = cierra.required = toggle.checked;
                fila.classList.toggle('horario-dia-cerrado', !toggle.checked);
                fila.classList.remove('horario-dia-revisar');
            });
            [abre, cierra].forEach(campo => campo.addEventListener('input', () => {
                fila.classList.remove('horario-dia-revisar');
            }));
            fila.classList.toggle('horario-dia-cerrado', !estado.abierto);
        });
        listo = true;
    }

    function sincronizarEditorHorariosTienda() {
        if (!listo) inicializarEditorHorariosTienda();
        DIAS.forEach(([dia]) => {
            const oculto = obtenerCampo(`horario-${dia}`);
            const toggle = obtenerCampo(`horario-abierto-${dia}`);
            const abre = obtenerCampo(`horario-abre-${dia}`);
            const cierra = obtenerCampo(`horario-cierra-${dia}`);
            if (!oculto || !toggle || !abre || !cierra) return;
            const estado = separarHorario(oculto.value);
            const fila = toggle.closest('.horario-dia');
            toggle.checked = estado.abierto;
            abre.value = estado.abre;
            cierra.value = estado.cierra;
            abre.disabled = cierra.disabled = !estado.abierto;
            abre.required = cierra.required = estado.abierto;
            if (fila) fila.classList.toggle('horario-dia-cerrado', !estado.abierto);
            if (fila) fila.classList.toggle('horario-dia-revisar', !!estado.invalido);
        });
    }

    function actualizarValoresHorariosTienda() {
        if (!listo) inicializarEditorHorariosTienda();
        for (const [dia, nombre] of DIAS) {
            const toggle = obtenerCampo(`horario-abierto-${dia}`);
            const abre = obtenerCampo(`horario-abre-${dia}`);
            const cierra = obtenerCampo(`horario-cierra-${dia}`);
            const oculto = obtenerCampo(`horario-${dia}`);
            const fila = toggle && toggle.closest('.horario-dia');
            if (!toggle || !abre || !cierra || !oculto) continue;
            if (fila && fila.classList.contains('horario-dia-revisar')) {
                return { ok: false, error: `Revisa el horario de ${nombre}.` };
            }
            if (toggle.checked && (!abre.value || !cierra.value)) {
                return { ok: false, error: `Selecciona apertura y cierre para ${nombre}.` };
            }
            oculto.value = toggle.checked ? normalizarHorarioDia(`${abre.value} - ${cierra.value}`) : 'cerrado';
        }
        return { ok: true };
    }

    global.inicializarEditorHorariosTienda = inicializarEditorHorariosTienda;
    global.sincronizarEditorHorariosTienda = sincronizarEditorHorariosTienda;
    global.actualizarValoresHorariosTienda = actualizarValoresHorariosTienda;
    global.normalizarHorarioDia = normalizarHorarioDia;
    inicializarEditorHorariosTienda();
})(window);
