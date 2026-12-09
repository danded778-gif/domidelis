(function () {
    'use strict';

    const PROMPT_ID = 'fcm-soft-prompt';
    const GUIAS_ACTIVAS = [
        'domidelis-carrito-mensaje',
        'domidelis-recorrido-ia-mensaje'
    ];
    let temporizador = null;

    function cancelarTemporizador() {
        if (temporizador !== null) {
            clearTimeout(temporizador);
            temporizador = null;
        }
    }

    function hayGuiaVisible() {
        return GUIAS_ACTIVAS.some(id => {
            const guia = document.getElementById(id);
            return guia && guia.classList.contains('activo');
        });
    }

    function intentarMostrar() {
        temporizador = null;
        if (typeof window.debeMostrarPromptFCM !== 'function' || !window.debeMostrarPromptFCM()) return;

        if (hayGuiaVisible()) {
            temporizador = setTimeout(intentarMostrar, 500);
            return;
        }

        const prompt = document.getElementById(PROMPT_ID);
        if (prompt) prompt.hidden = false;
    }

    window.cerrarSoftPrompt = function () {
        cancelarTemporizador();
        const prompt = document.getElementById(PROMPT_ID);
        if (prompt) prompt.hidden = true;
        if (typeof window.descartarPromptFCMSesion === 'function') {
            window.descartarPromptFCMSesion();
        }
    };

    window.aceptarSoftPrompt = async function () {
        window.cerrarSoftPrompt();
        if (typeof window.solicitarPermisoFCM !== 'function') return;

        console.log('Solicitando permiso FCM para el cliente...');
        const token = await window.solicitarPermisoFCM('cliente');
        if (token) console.log('Token FCM del cliente registrado.');
    };

    window.programarPromptFCM = function (demora = 1500) {
        cancelarTemporizador();
        temporizador = setTimeout(intentarMostrar, demora);
    };
})();
