/* ==========================================================
   DOMIDELIS - FEEDBACK DEL CARRITO (ARCHIVO ACTIVO / COMUN)
   ----------------------------------------------------------
   Version 2 de este archivo. La antigua "guia del carrito"
   (halo + mensajito con boton "Entendido", mostrada una sola
   vez) se convirtio en FEEDBACK estandar de app de delivery.

   Que cambio respecto a la version anterior:
   - Sin boton "Entendido": el aviso se va solo. Nadie tiene
     que tocar nada para cerrarlo.
   - Sin memoria (localStorage): ya no existe el "una sola
     vez". Es confirmacion de la accion, no una leccion, y
     aparece en CADA cambio del carrito.
   - Dura ~2.6 segundos (estandar delivery: 2-3 s). El halo
     pulsante sobre el carrito se queda un poco mas (~4 s)
     como refuerzo de ubicacion.
   - pointer-events: none en TODO (toast y halo): no roban
     ningun tap y no estorban para abrir el carrito,
     scrollear ni tocar productos.
   - Sigue cancelandose al instante si se abre el panel del
     carrito, el buscador, el menu movil o el chat de DOMI IA
     (algo que tape el icono o mueva el foco).

   Este archivo vive separado del archivo archivado
   domidelis-recorrido-guia-ia.js (recorrido inicial + guia
   del chat de DOMI IA, sin ruta que lo active).

   Comportamiento actual:
   1. Un observador vigila #cart-items. CUALQUIER cambio con
      productos dentro (agregar, quitar, cambiar cantidades)
      dispara el feedback: toast breve + halo pulsante sobre
      #header-cart.
   2. El toast desaparece solo a los 2.6 s y el halo a los
      4 s. Con cada nuevo cambio del carrito se reinician.
   3. No interfiere con ningun toque: toast y halo son
      pointer-events: none. Abrir el modal del carrito sigue
      funcionando exactamente igual.
   4. Si la pagina no tiene carrito, el archivo no hace nada:
      no interfiere con la aplicacion.
   ========================================================== */

(() => {
    'use strict';

    // =========================================================
    // SECCION 1: IDENTIFICADORES Y TIEMPOS
    // =========================================================

    const ESTILO_ID = 'domidelis-guia-carrito-estilos';
    const HALO_ID = 'domidelis-carrito-halo';
    const MENSAJE_ID = 'domidelis-carrito-mensaje';

    // Estandar delivery: el toast dura ~2.6 s (rango 2-3 s) y
    // se va solo. El halo (refuerzo de ubicacion) se queda
    // un poco mas, ~4 s.
    const DURACION_TOAST_CARRITO = 2600;
    const DURACION_HALO_CARRITO = 4000;

    const TEXTO_FEEDBACK_CARRITO =
        '¡Producto agregado! ☝️ Mira el carrito en la parte superior.';

    // Capas que cancelan el feedback al abrirse porque tapan
    // el icono del carrito o mueven el foco. El menu movil
    // (header .nav-links) tambien: lo tapa todo. Los
    // selectores del chat de DOMI IA van aqui como texto
    // plano: las constantes SELECTOR_IA_* viven en el archivo
    // archivado (domidelis-recorrido-guia-ia.js).
    const SELECTORES_CAPAS = [
        ['#cart-panel', 'active'],
        ['#cart-overlay', 'active'],
        ['#search-panel', 'active'],
        ['#search-overlay', 'active'],
        ['#header-search-dropdown', 'active'],
        ['header .nav-links', 'active'],
        ['#menu-principal', 'abierto'],
        ['#modal-como-pedir', 'active'],
        ['#ia-panel', 'abierta'],
        ['#ia-overlay', 'visible']
    ];

    // =========================================================
    // SECCION 2: LO QUE SE ELIMINO DE LA VERSION ANTERIOR
    // =========================================================
    // - yaVista / guardarVista / CLAVE_VISTA (localStorage):
    //   el feedback es confirmacion de la accion, no una
    //   leccion, asi que se muestra en CADA cambio del
    //   carrito y no guarda memoria de "una sola vez".
    // - El boton "Entendido" y su listener: el toast se va
    //   solo, nadie tiene que cerrarlo.
    // - El listener que marcaba la guia como vista al tocar
    //   el carrito: ya no hay nada que confirmar. Abrir el
    //   modal del carrito sigue funcionando igual, y el
    //   feedback se cancela solo cuando el panel se abre.

    function iniciarFeedbackCarrito() {
        const carrito = document.querySelector('#header-cart');
        const listaCarrito = document.querySelector('#cart-items');

        // Evitar inicializar dos veces. Si la pagina no tiene
        // carrito, no interferimos con la aplicacion.
        if (document.getElementById(HALO_ID)) return;
        if (!carrito || !listaCarrito) return;

        // =====================================================
        // SECCION 3: ESTILOS (halo + toast)
        // =====================================================

        const estilos = document.createElement('style');
        estilos.id = ESTILO_ID;

        estilos.textContent = `
            #${HALO_ID} {
                position: fixed;
                z-index: 99998;
                pointer-events: none;
                border: 3px solid #E63946;
                border-radius: 50%;
                box-shadow:
                    0 0 0 7px rgba(230,57,70,.22),
                    0 0 24px rgba(230,57,70,.55);
                animation: domidelisPulso 1.2s ease-in-out infinite;
                display: none;
            }

            #${HALO_ID}.activo {
                display: block;
            }

            #${HALO_ID}::after {
                content: '☝️';
                position: absolute;
                right: -12px;
                bottom: -29px;
                font-size: 29px;
                filter: drop-shadow(0 2px 3px rgba(0,0,0,.25));
                animation: domidelisDedo 0.7s ease-in-out infinite alternate;
            }

            #${MENSAJE_ID} {
                position: fixed;
                z-index: 99999;
                pointer-events: none;
                width: max-content;
                max-width: min(270px, calc(100vw - 24px));
                padding: 12px 14px;
                border-radius: 12px;
                background: #fff;
                color: #252525;
                border: 1px solid rgba(230,57,70,.2);
                box-shadow: 0 8px 28px rgba(0,0,0,.2);
                font: 600 13px/1.45 system-ui, sans-serif;
                text-align: center;
                display: none;
            }

            #${MENSAJE_ID}.activo {
                display: block;
                animation: domidelisToastEntra 0.22s ease-out;
            }

            @keyframes domidelisToastEntra {
                from { opacity: 0; transform: translateY(-6px); }
                to { opacity: 1; transform: translateY(0); }
            }

            @keyframes domidelisPulso {
                0%, 100% { transform: scale(.94); }
                50% { transform: scale(1.08); }
            }

            @keyframes domidelisDedo {
                from { transform: translateY(0); }
                to { transform: translateY(-5px); }
            }

            @media (prefers-reduced-motion: reduce) {
                #${HALO_ID},
                #${HALO_ID}::after,
                #${MENSAJE_ID}.activo {
                    animation: none;
                }
            }
        `;

        document.head.appendChild(estilos);

        // =====================================================
        // SECCION 4: ELEMENTOS DE INTERFAZ
        // =====================================================
        // Halo alrededor del icono del carrito y toast de
        // feedback. El toast NO lleva boton y NO recibe toques
        // (pointer-events: none en los estilos): solo informa.
        // role="status" + aria-live para que lectores de
        // pantalla lo anuncien sin robar el foco.

        const halo = document.createElement('div');
        halo.id = HALO_ID;
        document.body.appendChild(halo);

        const mensaje = document.createElement('div');
        mensaje.id = MENSAJE_ID;
        mensaje.setAttribute('role', 'status');
        mensaje.setAttribute('aria-live', 'polite');

        const textoFeedback = document.createElement('span');
        mensaje.appendChild(textoFeedback);
        document.body.appendChild(mensaje);

        // =====================================================
        // SECCION 5: ESTADO
        // =====================================================

        let feedbackVisible = false;
        let temporizadorToast = null;
        let temporizadorHalo = null;
        let observadorCapas = null;
        let intervaloVisibilidad = null;

        // =====================================================
        // SECCION 6: CONSULTAS DE CAPAS Y VISIBILIDAD
        // =====================================================

        function objetivoVisible(elemento) {
            if (!elemento || !elemento.isConnected) return false;
            const rect = elemento.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        }

        function hayCapaAbierta() {
            return SELECTORES_CAPAS.some(([selector, clase]) => {
                const elemento = document.querySelector(selector);
                return elemento && elemento.classList.contains(clase);
            });
        }

        // =====================================================
        // SECCION 7: MONITOREO PERMANENTE DE CAPAS
        // =====================================================
        // Observador (respuesta inmediata al abrir/cerrar capas)
        // + intervalo liviano de respaldo que cubre capas
        // inyectadas tarde (por ejemplo el panel y el overlay de
        // DOMI IA). Vive todo el tiempo: cuando no hay feedback
        // activo solo hace unas lecturas de DOM.

        function iniciarMonitoreo() {
            observadorCapas = new MutationObserver(refrescarVisibilidad);
            SELECTORES_CAPAS.forEach(([selector]) => {
                const elemento = document.querySelector(selector);
                if (elemento) {
                    observadorCapas.observe(elemento, {
                        attributes: true,
                        attributeFilter: ['class']
                    });
                }
            });

            intervaloVisibilidad = setInterval(refrescarVisibilidad, 450);
        }

        // =====================================================
        // SECCION 8: FEEDBACK FLOTANTE (halo + toast)
        // =====================================================

        function posicionarFeedback() {
            if (!feedbackVisible) return;

            const rect = carrito.getBoundingClientRect();

            // Halo alrededor del icono del carrito.
            halo.style.left = Math.max(2, rect.left - 7) + 'px';
            halo.style.top = Math.max(2, rect.top - 7) + 'px';
            halo.style.width = Math.max(36, rect.width + 14) + 'px';
            halo.style.height = Math.max(36, rect.height + 14) + 'px';

            // Toast debajo del icono (o encima si no cabe),
            // siempre dentro de la pantalla.
            const anchoToast = Math.min(270, window.innerWidth - 24);
            let izquierda = rect.right - anchoToast;
            izquierda = Math.max(12, Math.min(
                izquierda,
                window.innerWidth - anchoToast - 12
            ));

            let arriba = rect.bottom + 20;

            if (arriba + 100 > window.innerHeight) {
                arriba = Math.max(12, rect.top - 105);
            }

            mensaje.style.left = izquierda + 'px';
            mensaje.style.top = arriba + 'px';
        }

        function limpiarTemporizadores() {
            if (temporizadorToast) {
                clearTimeout(temporizadorToast);
                temporizadorToast = null;
            }
            if (temporizadorHalo) {
                clearTimeout(temporizadorHalo);
                temporizadorHalo = null;
            }
        }

        function ocultarFeedback() {
            limpiarTemporizadores();
            halo.classList.remove('activo');
            mensaje.classList.remove('activo');
            feedbackVisible = false;
        }

        function mostrarFeedback() {
            feedbackVisible = true;
            textoFeedback.textContent = TEXTO_FEEDBACK_CARRITO;
            halo.classList.add('activo');
            mensaje.classList.add('activo');
            posicionarFeedback();
            refrescarVisibilidad();

            // Dos temporizadores: el toast se va primero
            // (estandar delivery, 2-3 s); el halo de refuerzo
            // se queda un poco mas. Un cambio nuevo del carrito
            // reinicia ambos tiempos.
            if (temporizadorToast) {
                clearTimeout(temporizadorToast);
            }
            if (temporizadorHalo) {
                clearTimeout(temporizadorHalo);
            }
            temporizadorToast = setTimeout(() => {
                temporizadorToast = null;
                mensaje.classList.remove('activo');
            }, DURACION_TOAST_CARRITO);
            temporizadorHalo = setTimeout(() => {
                temporizadorHalo = null;
                halo.classList.remove('activo');
                feedbackVisible = false;
            }, DURACION_HALO_CARRITO);
        }

        // =====================================================
        // SECCION 9: VISIBILIDAD
        // =====================================================
        // El feedback se cancela si se abre una capa (panel del
        // carrito, buscador, menu movil, chat de DOMI IA) o si
        // el icono del carrito deja de verse en pantalla. No
        // hay nada que "reanudar": el proximo cambio del
        // carrito lo vuelve a mostrar.

        function refrescarVisibilidad() {
            if (!feedbackVisible) return;

            const visible = !hayCapaAbierta() && objetivoVisible(carrito);
            if (!visible) {
                ocultarFeedback();
            }
        }

        // =====================================================
        // SECCION 10: LISTENERS
        // =====================================================
        // (La version anterior tenia aqui el listener del boton
        // "Entendido" y el que marcaba la guia como vista al
        // tocar el carrito: eliminados, ya no hay nada que
        // confirmar ni memoria que guardar.)

        window.addEventListener('resize', () => {
            posicionarFeedback();
        }, {
            passive: true
        });

        window.addEventListener('scroll', () => {
            posicionarFeedback();
        }, {
            passive: true,
            capture: true
        });

        // =====================================================
        // SECCION 11: DISPARADOR - CAMBIOS EN EL CARRITO
        // =====================================================
        // Detectar cambios en el contenido del carrito sin
        // modificar la funcion que agrega productos: cualquier
        // cambio de #cart-items habiendo productos dispara el
        // feedback (agregar, quitar o cambiar cantidades).

        let estadoAnterior = listaCarrito.innerHTML;

        const observador = new MutationObserver(() => {
            const estadoNuevo = listaCarrito.innerHTML;
            const tieneProductos = listaCarrito.children.length > 0;

            if (tieneProductos && estadoNuevo !== estadoAnterior) {
                mostrarFeedback();
            }

            estadoAnterior = estadoNuevo;
        });

        observador.observe(listaCarrito, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true
        });

        // =====================================================
        // SECCION 12: ENCENDIDO DEL MONITOREO
        // =====================================================

        iniciarMonitoreo();
    }

    // =========================================================
    // SECCION 13: ARRANQUE
    // =========================================================

    if (document.readyState === 'loading') {
        document.addEventListener(
            'DOMContentLoaded',
            iniciarFeedbackCarrito,
            { once: true }
        );
    } else {
        iniciarFeedbackCarrito();
    }
})();