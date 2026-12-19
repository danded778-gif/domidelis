/* ============================================================
   DOMIDELIS — Aviso de Mantenimiento (archivo independiente)
   ------------------------------------------------------------
   CÓMO USARLO (solo 2 pasos):

   1) Sube este archivo a la MISMA carpeta donde está index.html.
   2) En index.html, agrega esta línea antes de </body>:

      <script src="mantenimiento-modal.js"></script>

   Cuando termines el mantenimiento, para APAGAR el aviso solo
   cambia abajo:  ACTIVO: true  -->  ACTIVO: false
   (puedes dejar la línea del index puesta, el archivo queda
    en silencio cuando ACTIVO está en false).

   MODO NOTIFICACIÓN (BLOQUEAR_APP: false) — el de la app:
      Al cargar aparece una tarjeta de aviso tipo notificación
      debajo del encabezado (no tapa la tienda ni bloquea nada),
      se cierra con la ✕, con Esc o con el botón atrás, y si el
      cliente no la cierra DESAPARECE AUTOMÁTICAMENTE.

   MODO BLOQUEO (BLOQUEAR_APP: true):
      Cubre toda la pantalla (diálogo alerta) y nadie puede pedir
      nada hasta que lo apagues. El botón cambia a "Reintentar".

   ACCESIBILIDAD incluida:
      - role="status" + aria-live="polite": los lectores de pantalla
        leen el aviso sin robarle el foco al cliente.
      - role="alertdialog" + aria-modal en modo bloqueo, con foco
        atrapado dentro del diálogo.
      - Botón de cierre de 44px con aria-label, cierre con Esc y
        botón atrás (DomiBack), estilos :focus-visible y respeto a
        prefers-reduced-motion.
   ============================================================ */

(function () {
    "use strict";

    /* ===== CONFIGURACIÓN (edita solo esto) ===== */
    var CONFIG = {
        ACTIVO: true,                  // true = mostrar el aviso | false = no mostrar nada
        BLOQUEAR_APP: false,           // false = notificación | true = bloquear toda la app
        TITULO: "Aviso importante",    // título rojo de la tarjeta
        ETIQUETA: "Informativo",       // texto de la pastilla verde
        SUBTITULO: "Estamos en mantenimiento",
        MENSAJE: "Estamos haciendo mejoras en la aplicación.",
        MENSAJE_BLOQUEO: "En estos momentos estamos haciendo mejoras en la aplicación. Por favor, ten un poco de paciencia e intenta de nuevo en unos minutos. Gracias por tu comprensión.",
        SEGUNDOS_AUTO: 8,              // "Desaparece automáticamente" (0 = solo se cierra con la ✕)
        UNA_VEZ_POR_SESION: false      // true = tras cerrarlo no vuelve hasta la próxima visita
    };

    /* ===== Evitar cargar el aviso dos veces ===== */
    if (window.__DOMIDELIS_MANTENIMIENTO__) { return; }
    window.__DOMIDELIS_MANTENIMIENTO__ = true;

    if (!CONFIG.ACTIVO) { return; }

    var BLOQUEO = CONFIG.BLOQUEAR_APP === true;
    var CLAVE_SESION = "domidelis_aviso_mantenimiento";

    if (!BLOQUEO && CONFIG.UNA_VEZ_POR_SESION) {
        try {
            if (window.sessionStorage.getItem(CLAVE_SESION)) { return; }
        } catch (err) { /* sin sesión disponible */ }
    }

    /* ===== Estilos (van incluidos aquí para no tocar el CSS de la app) ===== */
    var css = ""
        + ".mntn-aviso{position:fixed;left:12px;right:12px;z-index:2147483000;display:flex;justify-content:center;"
        + "pointer-events:none;font-family:'Poppins',system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;"
        + "animation:mntn-bajar .35s cubic-bezier(.2,1,.4,1) both}"
        + ".mntn-card{pointer-events:auto;position:relative;overflow:hidden;background:#fdf7ec;border-radius:22px;"
        + "width:100%;max-width:560px;box-shadow:0 16px 44px rgba(0,0,0,.22);animation:mntn-pop .3s cubic-bezier(.2,1.3,.4,1) both}"
        + ".mntn-card::before{content:\"\";position:absolute;left:-60px;bottom:-108px;width:140px;height:140px;border-radius:50%;background:#E63946}"
        + ".mntn-card::after{content:\"\";position:absolute;left:34px;bottom:-130px;width:140px;height:140px;border-radius:50%;"
        + "border:9px solid rgba(230,57,70,.85);background:transparent}"
        + ".mntn-tarjeta{position:relative;padding:16px 52px 12px 20px}"
        + ".mntn-cuerpo{display:grid;grid-template-columns:auto minmax(0,1fr);gap:13px;align-items:start}"
        + ".mntn-icono-i{width:48px;height:48px;flex:none}"
        + ".mntn-icono-i svg{width:100%;height:100%}"
        + ".mntn-fila{display:flex;align-items:center;gap:10px;flex-wrap:wrap}"
        + ".mntn-titulo{margin:0;font-size:clamp(1.15rem,4.5vw,1.4rem);font-weight:800;color:#E63946;line-height:1.2}"
        + ".mntn-pill{display:inline-flex;align-items:center;gap:6px;background:#2F8F46;color:#fff;border-radius:999px;"
        + "padding:6px 13px;font-size:.78rem;font-weight:700;letter-spacing:.01em;white-space:nowrap}"
        + ".mntn-pill svg{width:14px;height:14px;flex:none}"
        + ".mntn-subtitulo{margin:4px 0 2px;font-size:clamp(1.02rem,4vw,1.22rem);font-weight:800;color:#5D4037;line-height:1.3}"
        + ".mntn-texto{margin:0;font-size:.88rem;line-height:1.5;color:#7a6a60}"
        + ".mntn-auto{position:relative;display:flex;justify-content:flex-end;align-items:center;gap:7px;margin:8px 16px 0 0;"
        + "color:#E63946;font-size:.82rem;font-weight:700}"
        + ".mntn-auto svg{width:16px;height:16px}"
        + ".mntn-cerrar{position:absolute;top:10px;right:10px;z-index:3;display:grid;place-items:center;width:44px;height:44px;"
        + "padding:0;margin:0;border:0;border-radius:12px;background:transparent;color:#8d8d8d;cursor:pointer;"
        + "pointer-events:auto;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:background .15s,color .15s}"
        + ".mntn-cerrar:hover{background:rgba(93,64,55,.08);color:#5D4037}"
        + ".mntn-cerrar svg{width:22px;height:22px;pointer-events:none}"
        + ".mntn-cerrar:focus-visible,.mntn-btn:focus-visible{outline:3px solid #E63946;outline-offset:2px}"
        + ".mntn-velo{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;"
        + "background:rgba(93,64,55,.92);-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px);"
        + "font-family:'Poppins',system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;animation:mntn-fade .25s ease both}"
        + ".mntn-velo .mntn-card{max-width:380px;overflow:visible;animation:mntn-pop .3s cubic-bezier(.2,1.4,.4,1) both}"
        + ".mntn-velo .mntn-card::before,.mntn-velo .mntn-card::after{display:none}"
        + ".mntn-velo .mntn-tarjeta{padding:30px 26px 24px;text-align:center}"
        + ".mntn-velo .mntn-cuerpo{display:block}"
        + ".mntn-velo .mntn-icono-i{margin:0 auto 16px}"
        + ".mntn-velo .mntn-fila{justify-content:center;margin-bottom:6px}"
        + ".mntn-velo .mntn-texto{margin:0 0 22px}"
        + ".mntn-btn{display:block;width:100%;border:0;border-radius:12px;padding:14px 18px;cursor:pointer;"
        + "background:#E63946;color:#fff;font-family:inherit;font-size:1rem;font-weight:700;transition:background .2s,transform .1s}"
        + ".mntn-btn:hover{background:#d12b37}"
        + ".mntn-btn:active{transform:scale(.97)}"
        + "@keyframes mntn-bajar{from{opacity:0;transform:translateY(-18px)}to{opacity:1;transform:translateY(0)}}"
        + "@keyframes mntn-fade{from{opacity:0}to{opacity:1}}"
        + "@keyframes mntn-pop{from{opacity:0;transform:scale(.9)}to{opacity:1;transform:scale(1)}}"
        + "@media (prefers-reduced-motion:reduce){.mntn-aviso,.mntn-velo,.mntn-card,.mntn-card::before,.mntn-card::after{animation:none}}"
        + "@media (max-width:400px){.mntn-aviso{left:10px;right:10px}.mntn-tarjeta{padding:14px 48px 10px 14px}"
        + ".mntn-icono-i{width:42px;height:42px}.mntn-pill{font-size:.72rem;padding:5px 10px}.mntn-texto{font-size:.84rem}}";

    /* ===== Iconos SVG (decorativos, con aria-hidden) ===== */
    var svgIconoI = '<svg viewBox="0 0 52 52" fill="none" aria-hidden="true">'
        + '<g stroke="#E63946" stroke-width="3.6" stroke-linecap="round">'
        + '<path d="M9 13.5 L14.5 16.5"></path><path d="M14.5 6 L18.5 11"></path><path d="M22.5 3.5 L23.5 9"></path></g>'
        + '<circle cx="29" cy="30" r="17" fill="#E63946"></circle>'
        + '<circle cx="29" cy="24" r="2.7" fill="#fdf7ec"></circle>'
        + '<rect x="26.8" y="28" width="4.4" height="11" rx="2.2" fill="#fdf7ec"></rect></svg>';

    var svgMegafono = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" '
        + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
        + '<path d="m3 11 18-5v12L3 14v-3z"></path><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"></path></svg>';

    var svgReloj = '<svg viewBox="0 0 24 24" fill="none" stroke="#E63946" stroke-width="2" '
        + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
        + '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>';

    var svgX = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" '
        + 'stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>';

    var svgEngranaje = '<svg viewBox="0 0 52 52" fill="none" stroke="#E63946" stroke-width="3" '
        + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
        + '<circle cx="26" cy="26" r="7"></circle><path d="M41 29a15 15 0 0 0 0-6l4-3-4-7-4.6 2a15 15 0 0 0-5-3L30 7h-8l-1.4 5a15 15 0 0 0-5 3L11 13l-4 7 4 3a15 15 0 0 0 0 6l-4 3 4 7 4.6-2a15 15 0 0 0 5 3L22 45h8l1.4-5a15 15 0 0 0 5-3l4.6 2 4-7-4-3z"></path></svg>';

    /* ===== Armar la tarjeta (una sola estructura, dos presentaciones) ===== */
    function armarTarjeta(bloqueo) {
        var tarjeta = document.createElement("section");
        tarjeta.className = "mntn-card";
        if (bloqueo) {
            tarjeta.setAttribute("role", "alertdialog");
            tarjeta.setAttribute("aria-modal", "true");
        } else {
            tarjeta.setAttribute("role", "status");
            tarjeta.setAttribute("aria-live", "polite");
            tarjeta.setAttribute("aria-atomic", "true");
        }
        tarjeta.setAttribute("aria-labelledby", "mntn-titulo-id");
        tarjeta.setAttribute("aria-describedby", "mntn-subtitulo-id mntn-texto-id");

        var cuerpo = ""
            + (bloqueo ? "" : '<button type="button" class="mntn-cerrar" aria-label="Cerrar aviso">' + svgX + '</button>')
            + '<div class="mntn-tarjeta">'
            + '<div class="mntn-cuerpo">'
            + '<span class="mntn-icono-i">' + (bloqueo ? svgEngranaje : svgIconoI) + '</span>'
            + '<div>'
            + '<div class="mntn-fila"><h2 class="mntn-titulo" id="mntn-titulo-id"></h2>'
            + '<span class="mntn-pill">' + svgMegafono + '<span></span></span></div>'
            + '<p class="mntn-subtitulo" id="mntn-subtitulo-id"></p>'
            + '<p class="mntn-texto" id="mntn-texto-id"></p>'
            + '</div></div>'
            + (bloqueo ? '<button type="button" class="mntn-btn"></button>' : '')
            + '</div>'
            + (!bloqueo && CONFIG.SEGUNDOS_AUTO > 0
                ? '<p class="mntn-auto">' + svgReloj + '<span>Desaparece automáticamente</span></p>'
                : '');

        tarjeta.innerHTML = cuerpo;
        tarjeta.querySelector(".mntn-titulo").textContent = CONFIG.TITULO;
        tarjeta.querySelector(".mntn-pill span").textContent = CONFIG.ETIQUETA;
        tarjeta.querySelector(".mntn-subtitulo").textContent = CONFIG.SUBTITULO;
        tarjeta.querySelector(".mntn-texto").textContent = bloqueo ? CONFIG.MENSAJE_BLOQUEO : CONFIG.MENSAJE;
        return tarjeta;
    }

    function mostrar() {
        /* Estilos */
        var style = document.createElement("style");
        style.id = "mntn-estilos";
        style.textContent = css;
        document.head.appendChild(style);

        var contenedor, tarjeta, btnCerrar, btnPrincipal;
        var temporizador = null;
        var cerrado = false;

        function cerrar() {
            if (cerrado) { return; }
            cerrado = true;
            if (CONFIG.UNA_VEZ_POR_SESION) {
                try { window.sessionStorage.setItem(CLAVE_SESION, "1"); } catch (err) { /* sin sesión */ }
            }
            if (temporizador) { clearTimeout(temporizador); temporizador = null; }
            document.removeEventListener("keydown", alTocarTecla);
            contenedor.remove();
            style.remove();
            document.documentElement.style.overflow = "";
            document.body.style.overflow = "";
            if (!BLOQUEO && window.DomiBack && typeof window.DomiBack.capaCerrada === "function") {
                window.DomiBack.capaCerrada("mntn-aviso");
            }
        }

        function programarAuto() {
            if (BLOQUEO || !CONFIG.SEGUNDOS_AUTO || temporizador) { return; }
            temporizador = setTimeout(cerrar, CONFIG.SEGUNDOS_AUTO * 1000);
        }

        function alTocarTecla(e) {
            if (e.key === "Escape" && !BLOQUEO) { cerrar(); return; }
            if (BLOQUEO && e.key === "Tab" && btnPrincipal) {
                /* Un solo elemento enfocable: mantener el foco dentro del diálogo */
                e.preventDefault();
                btnPrincipal.focus();
            }
        }

        if (BLOQUEO) {
            /* Modo bloqueo: diálogo alerta centrado que no se puede ignorar */
            contenedor = document.createElement("div");
            contenedor.id = "mntn-overlay";
            contenedor.className = "mntn-velo";
            tarjeta = armarTarjeta(true);
            contenedor.appendChild(tarjeta);
            document.body.appendChild(contenedor);

            btnPrincipal = tarjeta.querySelector(".mntn-btn");
            btnPrincipal.textContent = "Reintentar";
            btnPrincipal.addEventListener("click", function () { window.location.reload(); });
            contenedor.addEventListener("click", function (e) { if (e.target === contenedor) { e.stopPropagation(); } });

            document.documentElement.style.overflow = "hidden";
            document.body.style.overflow = "hidden";
            document.addEventListener("keydown", alTocarTecla);
            try { btnPrincipal.focus(); } catch (err) { /* sin importancia */ }
        } else {
            /* Modo notificación: tarjeta arriba, la app sigue usable */
            contenedor = document.createElement("div");
            contenedor.id = "mntn-overlay";
            contenedor.className = "mntn-aviso";
            tarjeta = armarTarjeta(false);
            contenedor.appendChild(tarjeta);
            document.body.appendChild(contenedor);

            /* Debajo del encabezado real de la app (como en el diseño) */
            var header = document.querySelector("header");
            var tope = 12;
            if (header) {
                var abajo = header.getBoundingClientRect().bottom;
                if (abajo > 30) { tope = Math.min(abajo + 10, 150); }
            }
            contenedor.style.top = tope + "px";

            btnCerrar = tarjeta.querySelector(".mntn-cerrar");
            if (btnCerrar) {
                btnCerrar.addEventListener("click", function (e) {
                    e.preventDefault();
                    e.stopPropagation();
                    cerrar();
                });
            }

            /* Pausar la cuenta mientras el cliente la lee con el mouse o el teclado */
            contenedor.addEventListener("mouseenter", function () { if (temporizador) { clearTimeout(temporizador); temporizador = null; } });
            contenedor.addEventListener("mouseleave", programarAuto);
            tarjeta.addEventListener("focusin", function () { if (temporizador) { clearTimeout(temporizador); temporizador = null; } });
            tarjeta.addEventListener("focusout", programarAuto);

            document.addEventListener("keydown", alTocarTecla);
            programarAuto();

            if (window.DomiBack && typeof window.DomiBack.registrarCapa === "function") {
                window.DomiBack.registrarCapa("mntn-aviso", {
                    estaAbierta: function () { return !!document.getElementById("mntn-overlay"); },
                    cerrar: cerrar
                });
            }
        }
    }

    /* Funciona aunque se cargue en el <head> o al final del <body> */
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", mostrar);
    } else {
        mostrar();
    }
})();
