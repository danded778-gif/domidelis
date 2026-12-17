/* ============================================================
   ★ DOMIDELIS — VIDEO "CÓMO PEDIR" (YouTube) ★
   Ruta: frontend/assets/js/cliente/video/video-como-pedir.js
   ------------------------------------------------------------
   Este módulo es el ÚNICO responsable del video tutorial:
   - Crea su propio modal (#modal-como-pedir) si la página no
     lo tiene: se puede cargar en cualquier página de cliente.
   - El iframe de YouTube se crea SOLO al abrir (no gasta
     datos) y se elimina al cerrar (corta video y audio).
   - Expone la API pública window.VideoComoPedir para que el
     menú (cliente/menu/menu-cliente.js) u otras vistas lo
     invoquen sin duplicar lógica:
         VideoComoPedir.abrir() / cerrar() / estaAbierta()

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
    var elementoQueAbrio = null;

    /* ----- Estilos del modal (se inyectan una sola vez) -----
       Caja vertical formato Shorts 9:16, controlada en altura
       para que el video SIEMPRE se vea completo. */
    function inyectarEstilos() {
        if (document.getElementById('estilos-video-como-pedir')) return;
        var css = [
            '#modal-como-pedir{position:fixed;z-index:9600;inset:0;display:grid;',
            'place-items:center;padding:clamp(10px,2.4vw,30px);',
            'background:rgba(28,19,15,.72);backdrop-filter:blur(7px);}',
            '#modal-como-pedir[hidden]{display:none!important;}',
            '#modal-como-pedir .vcp-dialogo{display:flex;width:min(96vw,460px);',
            'max-height:100%;flex-direction:column;gap:.6rem;padding:clamp(.75rem,2vw,1.25rem);',
            'border:1px solid rgba(255,255,255,.7);border-radius:clamp(18px,2.5vw,26px);',
            'background:linear-gradient(145deg,#fffaf2,#ffefd7);',
            'box-shadow:0 26px 90px rgba(0,0,0,.42);}',
            /* El header global del sitio es position:fixed; aquí lo
               devolvemos a su lugar dentro del diálogo. */
            '#modal-como-pedir .vcp-cabecera{position:static;width:auto;',
            'top:auto;inset:auto;z-index:auto;background:transparent;padding:0;',
            'box-shadow:none;display:flex;flex:0 0 auto;',
            'align-items:center;justify-content:space-between;gap:1rem;}',
            '#modal-como-pedir h2{margin:0;color:#532b1c;',
            'font-size:clamp(1rem,2vw,1.3rem);font-weight:850;}',
            '#modal-como-pedir .vcp-cerrar{display:grid;width:38px;height:38px;',
            'place-items:center;border:0;border-radius:50%;background:#e72a3a;',
            'color:#fff;font-size:1rem;cursor:pointer;}',
            '#modal-como-pedir .vcp-cerrar:hover{background:#c91f30;}',
            '#contenedor-video-como-pedir{position:relative;width:min(100%,',
            'calc((100dvh - 150px)*.5625),380px);margin:0 auto;background:#000;',
            'border-radius:14px;overflow:hidden;box-shadow:0 4px 18px rgba(0,0,0,.25);}',
            '#contenedor-video-como-pedir::before{content:"";display:block;padding-top:177.78%;}',
            '#contenedor-video-como-pedir iframe{position:absolute;top:0;left:0;',
            'width:100%;height:100%;border:0;display:block;}',
            /* Mientras el video está abierto no se ve nada flotante detrás. */
            'body.video-como-pedir-activo #ia-float,',
            'body.video-como-pedir-activo #ia-panel,',
            'body.video-como-pedir-activo #ia-overlay,',
            'body.video-como-pedir-activo .ia-teaser,',
            'body.video-como-pedir-activo #install-banner,',
            'body.video-como-pedir-activo #install-manual-banner{display:none!important;}',
            '@media(max-width:600px),(max-height:560px){',
            '#modal-como-pedir{padding:8px;}',
            '#modal-como-pedir .vcp-dialogo{width:100%;max-width:none;gap:.4rem;',
            'padding:.65rem;border-radius:16px;}',
            '#contenedor-video-como-pedir{',
            'width:min(100%,calc((100dvh - 104px)*.5625),420px);}}'
        ].join('');
        var style = document.createElement('style');
        style.id = 'estilos-video-como-pedir';
        style.textContent = css;
        document.head.appendChild(style);
    }

    /* ----- Modal propio: se crea si la página no lo incluye ----- */
    function asegurarModal() {
        if (modal) return;
        modal = document.getElementById('modal-como-pedir');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'modal-como-pedir';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.setAttribute('aria-labelledby', 'titulo-video-menu');
            modal.hidden = true;
            modal.innerHTML =
                '<div class="vcp-dialogo">' +
                '<header class="vcp-cabecera">' +
                '<h2 id="titulo-video-menu">¿Cómo pedir?</h2>' +
                '<button class="vcp-cerrar" id="close-como-pedir" type="button" aria-label="Cerrar video">' +
                '<i class="fas fa-times" aria-hidden="true"></i></button>' +
                '</header>' +
                '<div id="contenedor-video-como-pedir"></div>' +
                '</div>';
            document.body.appendChild(modal);
        }
        contenedor = document.getElementById('contenedor-video-como-pedir');
        var btnCerrar = document.getElementById('close-como-pedir');
        if (btnCerrar) btnCerrar.addEventListener('click', cerrar);
        modal.addEventListener('click', function (evento) {
            if (evento.target === modal) cerrar(); // tocar el fondo oscuro cierra
        });
        document.addEventListener('keydown', function (evento) {
            if (evento.key === 'Escape') cerrar();
        });
        if (window.DomiBack && typeof window.DomiBack.registrarCapa === 'function') {
            window.DomiBack.registrarCapa('modal-como-pedir', {
                estaAbierta: estaAbierta,
                cerrar: cerrar
            });
        }
    }

    /* ----- ABRIR: el video carga recién aquí ----- */
    function abrir(opcion) {
        var origen = opcion && opcion.origen ? opcion.origen : document.activeElement;
        asegurarModal();
        if (estaAbierta()) return;
        elementoQueAbrio = origen;

        // Evita dejar la conversación de DOMI IA abierta detrás del modal.
        var panelIAAbierto = document.querySelector('#ia-panel.abierta');
        var btnCerrarIA = panelIAAbierto &&
            panelIAAbierto.querySelector('button[aria-label="Cerrar asistente"]');
        if (btnCerrarIA) btnCerrarIA.click();

        inyectarEstilos();
        document.body.classList.add('video-como-pedir-activo');

        // El iframe se crea cada vez que se abre (así arranca de cero)
        iframe = document.createElement('iframe');
        iframe.title = 'Video tutorial: cómo pedir en DOMIDELIS';
        iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
        iframe.setAttribute('allowfullscreen', '');
        contenedor.appendChild(iframe);
        iframe.src = EMBED_URL;

        modal.hidden = false;
        modal.classList.add('active');
        document.getElementById('close-como-pedir')?.focus();
        if (window.DomiBack && typeof window.DomiBack.capaAbierta === 'function') {
            window.DomiBack.capaAbierta('modal-como-pedir');
        }

        // ★ ANALYTICS: cuántos clientes ven el video
        if (typeof window.gtag === 'function') {
            window.gtag('event', 'video_como_pedir', { event_category: 'engagement' });
        }
    }

    /* ----- CERRAR: el video se DETIENE (corta también el audio) ----- */
    function cerrar() {
        if (!modal || !estaAbierta()) return;
        modal.classList.remove('active');
        modal.hidden = true;
        document.body.classList.remove('video-como-pedir-activo');
        // Se elimina el iframe por completo: el video y su audio se cortan al instante
        if (iframe && iframe.parentNode) iframe.parentNode.removeChild(iframe);
        iframe = null;
        if (window.DomiBack && typeof window.DomiBack.capaCerrada === 'function') {
            window.DomiBack.capaCerrada('modal-como-pedir');
        }
        if (elementoQueAbrio && typeof elementoQueAbrio.focus === 'function') {
            elementoQueAbrio.focus();
        }
        elementoQueAbrio = null;
    }

    function estaAbierta() {
        return Boolean(modal && modal.classList.contains('active'));
    }

    /* ----- API pública + arranque ----- */
    window.VideoComoPedir = { abrir: abrir, cerrar: cerrar, estaAbierta: estaAbierta };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', asegurarModal, { once: true });
    } else {
        asegurarModal();
    }
})();
