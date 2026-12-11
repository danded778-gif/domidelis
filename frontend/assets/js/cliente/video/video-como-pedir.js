/* ============================================================
   ★ DOMIDELIS — VIDEO "CÓMO PEDIR" (YouTube) ★
   ------------------------------------------------------------
   Conecta el botón "Cómo pedir" (#btn-como-pedir) del menú con
   el video tutorial de YouTube (oculto / no listado).

   Comportamiento:
   - El cliente toca el botón → se abre el modal #modal-como-pedir
     y AHÍ se carga el video (no antes, para no gastar datos).
   - El video usa el reproductor de YouTube: se puede pausar,
     adelantar, silenciar y poner pantalla completa.
   - Se cierra con la ✕, tocando el fondo oscuro o con la tecla
     ESC, y al cerrarse el video se DETIENE (no queda sonando).
   - No interfiere con nada más de la página.

   Ruta: frontend/assets/js/cliente/video/video-como-pedir.js

   ★ Para cambiar el video más adelante: solo cambia VIDEO_ID
     (lo que aparece después de /shorts/ en el link de YouTube).
   ============================================================ */

(function () {
    'use strict';

    /* ★★★ CONFIGURACIÓN — SOLO TOCAR AQUÍ ★★★ */
    var VIDEO_ID = 'OaBwHwGdbBM'; // ← ID del video (YouTube Shorts)
    var VIDEO_URL = 'https://www.youtube.com/shorts/' + VIDEO_ID; // Link directo
    var EMBED_URL = 'https://www.youtube.com/embed/' + VIDEO_ID +
        '?autoplay=1&rel=0&playsinline=1'; // arranca solo al abrir el modal

    var modal = null;
    var contenedor = null;
    var iframe = null;

    /* ----- Estilos del video (se inyectan una sola vez) -----
       Caja vertical formato Shorts 9:16, pero controlada en altura
       para que NUNCA se vuelva un video gigante que no se vea completo. */
    function inyectarEstilos() {
        if (document.getElementById('estilos-video-como-pedir')) return;
        var css = [
            '#contenedor-video-como-pedir{position:relative;',
            'width:min(100%,calc((100vh - 230px)*.5625),380px);',
            'width:min(100%,calc((100dvh - 230px)*.5625),380px);',
            'margin:0 auto;background:#000;border-radius:14px;overflow:hidden;',
            'box-shadow:0 4px 18px rgba(0,0,0,.25);}',
            '#contenedor-video-como-pedir::before{content:"";display:block;padding-top:177.78%;}',
            '#contenedor-video-como-pedir iframe{position:absolute;top:0;left:0;',
            'width:100%;height:100%;border:0;display:block;}',
            'body.video-como-pedir-activo #ia-float,',
            'body.video-como-pedir-activo #ia-panel,',
            'body.video-como-pedir-activo #ia-overlay,',
            'body.video-como-pedir-activo .ia-teaser,',
            'body.video-como-pedir-activo #install-banner,',
            'body.video-como-pedir-activo #install-manual-banner{display:none!important;}',
            '@media(max-width:600px),(max-height:500px){',
            '#modal-como-pedir{padding:8px;}',
            '#modal-como-pedir .modal-content{width:100%;max-width:none!important;',
            'max-height:calc(100dvh - 16px);padding:12px!important;',
            'margin:0!important;border-radius:14px;overflow-y:auto;}',
            '#modal-como-pedir .modal-header{margin-bottom:8px;}',
            '#modal-como-pedir .modal-body{padding:0!important;}',
            '#contenedor-video-como-pedir{',
            'width:min(100%,calc((100dvh - 96px)*.5625),420px);}',
            '}'
        ].join('');
        var style = document.createElement('style');
        style.id = 'estilos-video-como-pedir';
        style.textContent = css;
        document.head.appendChild(style);
    }

    /* ----- Conectar el botón y los cierres del modal ----- */
    function conectar() {
        var btn = document.getElementById('btn-como-pedir');
        modal = document.getElementById('modal-como-pedir');
        contenedor = document.getElementById('contenedor-video-como-pedir');
        var btnCerrar = document.getElementById('close-como-pedir');

        if (!btn || !modal || !contenedor) return; // Página sin el modal: no hace nada

        btn.addEventListener('click', abrir);
        if (btnCerrar) btnCerrar.addEventListener('click', cerrar);
        if (window.DomiBack && typeof window.DomiBack.registrarCapa === 'function') {
            window.DomiBack.registrarCapa('modal-como-pedir', {
                estaAbierta: function () {
                    return modal.classList.contains('active');
                },
                cerrar: cerrar
            });
        }

        // Cerrar al tocar el fondo oscuro (fuera del recuadro blanco)
        modal.addEventListener('click', function (e) {
            if (e.target === modal) cerrar();
        });

        // Cerrar con la tecla ESC
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') cerrar();
        });
    }

    /* ----- ABRIR: el video carga recién aquí ----- */
    function abrir(e) {
        if (e) e.preventDefault();

        inyectarEstilos();

        // Evita dejar la conversación de DOMI IA abierta detrás del modal.
        var panelIAAbierto = document.querySelector('#ia-panel.abierta');
        var btnCerrarIA = panelIAAbierto &&
            panelIAAbierto.querySelector('button[aria-label="Cerrar asistente"]');
        if (btnCerrarIA) btnCerrarIA.click();

        document.body.classList.add('video-como-pedir-activo');

        // El iframe se crea cada vez que se abre (así arranca de cero)
        iframe = document.createElement('iframe');
        iframe.title = 'Video tutorial: Cómo pedir en DOMIDELIS';
        iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
        iframe.setAttribute('allowfullscreen', '');
        contenedor.appendChild(iframe);
        iframe.src = EMBED_URL;

        modal.classList.add('active');
        if (window.DomiBack && typeof window.DomiBack.capaAbierta === 'function') {
            window.DomiBack.capaAbierta('modal-como-pedir');
        }

        // Igual que antes: cerrar el menú hamburguesa avisando a DomiBack
        if (typeof cerrarMenuHamburguesa === 'function') cerrarMenuHamburguesa();

        // ★ ANALYTICS: cuántos clientes ven el video
        if (typeof gtag === 'function') {
            gtag('event', 'video_como_pedir', { event_category: 'engagement' });
        }
    }

    /* ----- CERRAR: el video se DETIENE (corta también el audio) ----- */
    function cerrar() {
        if (!modal || !modal.classList.contains('active')) return;
        modal.classList.remove('active');
        document.body.classList.remove('video-como-pedir-activo');
        // Se elimina el iframe por completo: el video y su audio se cortan al instante
        if (iframe && iframe.parentNode) iframe.parentNode.removeChild(iframe);
        iframe = null;
        if (window.DomiBack && typeof window.DomiBack.capaCerrada === 'function') {
            window.DomiBack.capaCerrada('modal-como-pedir');
        }
    }

    /* ----- Arranque ----- */
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', conectar);
    } else {
        conectar();
    }
})();
