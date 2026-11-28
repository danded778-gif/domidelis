/* ==========================================================
   DOMIDELIS - GUIA DEL CARRITO (ARCHIVO ACTIVO / COMUN)
   ----------------------------------------------------------
    Solo contiene la guia del carrito.

   
   Comportamiento de la guia del carrito (identico al que
   tenia en el archivo original):
   1. Un observador vigila #cart-items. CUALQUIER cambio con
      productos dentro (agregar, quitar, cambiar cantidades)
      dispara la guia: halo pulsante sobre #header-cart +
      mensaje "¡Producto agregado! ☝️ ..." durante 8 s.
   2. Queda como vista SOLO al pulsar "Entendido" o al tocar
      el carrito. Los 8 segundos NO la marcan como vista; y
      una vez vista ya no vuelve nunca.
   3. Si se abre el panel del carrito, el buscador, el menu
      movil o el chat de DOMI IA (algo que tape el icono),
      la guia se cancela y espera al proximo cambio.
   4. Si la pagina no tiene carrito, el archivo no hace nada:
      no interfiere con la aplicacion.
   ========================================================== */

(() => {
    'use strict';

    // =========================================================
    // SECCION 1: IDENTIFICADORES Y CLAVES
    // =========================================================

    const ESTILO_ID = 'domidelis-guia-carrito-estilos';
    const HALO_ID = 'domidelis-carrito-halo';
    const MENSAJE_ID = 'domidelis-carrito-mensaje';

    // Memoria de "ya vista" en localStorage: solo se marca al
    // pulsar "Entendido" o al tocar el carrito.
    const CLAVE_VISTA = 'domidelis_guia_carrito_v1_vista';

    const DURACION_GUIA_CARRITO = 8000;

    const TEXTO_GUIA_CARRITO =
        '¡Producto agregado! ☝️ Mira el carrito en la parte superior.';

    // Capas que cancelan la guia al abrirse porque tapan el
    // icono del carrito. El menu movil (header .nav-links)
    // tambien: lo tapa todo. Los selectores del chat de DOMI
    // IA van aqui como texto plano: las constantes
    // SELECTOR_IA_* del archivo original quedaron en el
    // archivo archivado (domidelis-recorrido-guia-ia.js).
    const SELECTORES_CAPAS = [
        ['#cart-panel', 'active'],
        ['#cart-overlay', 'active'],
        ['#search-panel', 'active'],
        ['#search-overlay', 'active'],
        ['#header-search-dropdown', 'active'],
        ['header .nav-links', 'active'],
        ['#ia-panel', 'abierta'],
        ['#ia-overlay', 'visible']
    ];

    // =========================================================
    // SECCION 2: UTILIDADES DE ALMACENAMIENTO
    // =========================================================

    function yaVista(clave) {
        try {
            return localStorage.getItem(clave) === '1';
        } catch (_) {
            return false;
        }
    }

    function guardarVista(clave) {
        try {
            localStorage.setItem(clave, '1');
        } catch (_) {}
    }

    function iniciarGuiaCarrito() {
        const carrito = document.querySelector('#header-cart');
        const listaCarrito = document.querySelector('#cart-items');

        // Evitar inicializar dos veces. Si la pagina no tiene
        // carrito, no interferimos con la aplicacion.
        if (document.getElementById(HALO_ID)) return;
        if (!carrito || !listaCarrito) return;

        // =====================================================
        // SECCION 3: ESTILOS (halo + mensaje)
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
            }

            #${MENSAJE_ID} button {
                display: block;
                margin: 9px auto 0;
                padding: 7px 13px;
                border: 0;
                border-radius: 8px;
                background: #E63946;
                color: #fff;
                font: 600 12px system-ui, sans-serif;
                cursor: pointer;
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
                #${HALO_ID}::after {
                    animation: none;
                }
            }
        `;

        document.head.appendChild(estilos);

        // =====================================================
        // SECCION 4: ELEMENTOS DE INTERFAZ
        // =====================================================
        // Halo alrededor del icono del carrito y mensajito con
        // el boton "Entendido".

        const halo = document.createElement('div');
        halo.id = HALO_ID;
        document.body.appendChild(halo);

        const mensaje = document.createElement('div');
        mensaje.id = MENSAJE_ID;

        const textoGuia = document.createElement('span');
        mensaje.appendChild(textoGuia);

        const botonCerrar = document.createElement('button');
        botonCerrar.type = 'button';
        botonCerrar.textContent = 'Entendido';
        mensaje.appendChild(botonCerrar);
        document.body.appendChild(mensaje);

        // =====================================================
        // SECCION 5: ESTADO
        // =====================================================

        let guiaFlotante = null;
        let temporizador = null;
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
        // DOMI IA). Vive todo el tiempo: cuando no hay guia
        // activa solo hace unas lecturas de DOM.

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
        // SECCION 8: GUIA FLOTANTE (halo + mensaje)
        // =====================================================

        function posicionarGuiaFlotante() {
            if (!guiaFlotante || guiaFlotante.pausada) return;

            const objetivo = guiaFlotante.objetivo;
            if (!objetivo || !objetivo.isConnected) return;

            const rect = objetivo.getBoundingClientRect();

            // Halo alrededor del icono del carrito.
            halo.style.left = Math.max(2, rect.left - 7) + 'px';
            halo.style.top = Math.max(2, rect.top - 7) + 'px';
            halo.style.width = Math.max(36, rect.width + 14) + 'px';
            halo.style.height = Math.max(36, rect.height + 14) + 'px';

            // Mensaje debajo del icono (o encima si no cabe),
            // siempre dentro de la pantalla.
            const anchoMensaje = Math.min(270, window.innerWidth - 24);
            let izquierda = rect.right - anchoMensaje;
            izquierda = Math.max(12, Math.min(
                izquierda,
                window.innerWidth - anchoMensaje - 12
            ));

            let arriba = rect.bottom + 20;

            if (arriba + 100 > window.innerHeight) {
                arriba = Math.max(12, rect.top - 105);
            }

            mensaje.style.left = izquierda + 'px';
            mensaje.style.top = arriba + 'px';
        }

        function programarTemporizador() {
            if (temporizador) {
                clearTimeout(temporizador);
                temporizador = null;
            }
            if (!guiaFlotante) return;
            temporizador = setTimeout(() => {
                temporizador = null;
                if (guiaFlotante) ocultarGuiaFlotante(guiaFlotante.marcarAlExpirar);
            }, guiaFlotante.duracion);
        }

        function ocultarGuiaFlotante(marcarVista) {
            if (!guiaFlotante) return;

            if (temporizador) {
                clearTimeout(temporizador);
                temporizador = null;
            }

            if (marcarVista && guiaFlotante.clave) {
                guardarVista(guiaFlotante.clave);
            }

            halo.classList.remove('activo');
            mensaje.classList.remove('activo');
            guiaFlotante = null;
        }

        function mostrarGuiaFlotante(tipo, objetivo, texto, clave, duracion, marcarAlExpirar) {
            if (!objetivo || !objetivo.isConnected) return;

            if (guiaFlotante) {
                if (guiaFlotante.tipo === tipo) {
                    posicionarGuiaFlotante();
                    return;
                }
                ocultarGuiaFlotante(false);
            }

            guiaFlotante = {
                tipo,
                objetivo,
                clave,
                marcarAlExpirar,
                duracion,
                pausada: false
            };

            textoGuia.textContent = texto;
            halo.classList.toggle('activo', tipo !== 'ia');
            mensaje.classList.add('activo');
            posicionarGuiaFlotante();
            programarTemporizador();
            refrescarVisibilidad();
        }

        // =====================================================
        // SECCION 9: VISIBILIDAD
        // =====================================================
        // La guia del carrito se cancela si se abre una capa
        // (carrito, buscador, menu movil, chat de DOMI IA) o si
        // el icono deja de verse en pantalla. En ese caso vuelve
        // con el proximo cambio del carrito, mientras no este
        // marcada como vista.

        function refrescarVisibilidad() {
            if (!guiaFlotante) return;

            const visible = !hayCapaAbierta() && objetivoVisible(guiaFlotante.objetivo);
            if (!visible) {
                ocultarGuiaFlotante(false);
            }
        }

        // =====================================================
        // SECCION 10: GUIA DEL CARRITO
        // =====================================================

        function mostrarGuiaCarrito() {
            // (En el archivo original esta funcion esperaba al
            // recorrido inicial si estaba activo; ese chequeo
            // desaparecio junto con el recorrido, que ahora vive
            // en el archivo archivado.)
            if (yaVista(CLAVE_VISTA)) return;

            mostrarGuiaFlotante(
                'carrito',
                carrito,
                TEXTO_GUIA_CARRITO,
                CLAVE_VISTA,
                DURACION_GUIA_CARRITO,
                false
            );
        }

        // =====================================================
        // SECCION 11: LISTENERS
        // =====================================================

        botonCerrar.addEventListener('click', () => {
            ocultarGuiaFlotante(true);
        });

        // Al tocar el carrito, desaparece su guia (y queda como
        // vista). El evento original del carrito sigue funcionando.
        carrito.addEventListener('click', () => {
            if (guiaFlotante && guiaFlotante.tipo === 'carrito') {
                guardarVista(CLAVE_VISTA);
                ocultarGuiaFlotante(false);
            }
        }, true);

        window.addEventListener('resize', () => {
            posicionarGuiaFlotante();
        }, {
            passive: true
        });

        window.addEventListener('scroll', () => {
            posicionarGuiaFlotante();
        }, {
            passive: true,
            capture: true
        });

        // =====================================================
        // SECCION 12: DISPARADOR - CAMBIOS EN EL CARRITO
        // =====================================================
        // Detectar cambios en el contenido del carrito sin
        // modificar la funcion que agrega productos: cualquier
        // cambio de #cart-items habiendo productos dispara la
        // guia (agregar, quitar o cambiar cantidades).

        let estadoAnterior = listaCarrito.innerHTML;

        const observador = new MutationObserver(() => {
            const estadoNuevo = listaCarrito.innerHTML;
            const tieneProductos = listaCarrito.children.length > 0;

            if (tieneProductos && estadoNuevo !== estadoAnterior) {
                mostrarGuiaCarrito();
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
        // SECCION 13: ENCENDIDO DEL MONITOREO
        // =====================================================

        iniciarMonitoreo();
    }

    // =========================================================
    // SECCION 14: ARRANQUE
    // =========================================================

    if (document.readyState === 'loading') {
        document.addEventListener(
            'DOMContentLoaded',
            iniciarGuiaCarrito,
            { once: true }
        );
    } else {
        iniciarGuiaCarrito();
    }
})();