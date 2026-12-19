/* ==========================================================
   DOMIDELIS - RECORRIDO INICIAL + GUIA DEL CHAT DE DOMI IA
   (ACTIVO: se carga desde index.html -> assets/js/)
   ----------------------------------------------------------
     - Sin tarjeta de recorrido ni botones (Siguiente / Anterior /
     Saltar / "Entendido" eliminados): nada bloquea la pantalla
     ni roba un tap. Toast y halo son pointer-events: none.
   - Cada aviso se va SOLO: toast ~3 s, halo de refuerzo ~4 s.
   - El recorrido ya no arrastra la pantalla (nada de
     scrollIntoView): cada tip aparece cuando el usuario PASA
     POR su seccion (la primera vez que esta a la vista),
     en el orden del recorrido y una sola vez por persona.

   Comportamiento:
   1. TIPS DEL RECORRIDO (una vez, en orden): categorias ->
      destacados -> tiendas -> DOMI IA. Se arman cuando el
      catalogo esta listo y el usuario interactua por primera
      vez (scroll o toque). Cada tip dispara al pasar por su
      seccion; los banners de instalacion los aplazan.
   2. Un solo toast a la vez. Si se abre el carrito, el
      buscador, el menu movil o el chat, el tip se retira sin
      quedar como visto: cuando ese algo se cierra, vuelve a
      salir al pasar de nuevo por la seccion.
   3. Al mostrarse los 4 tips (o saltarse los que no aplican)
      queda guardado como recorrido visto y no vuelve.
   4. GUIA DEL CHAT: la primera vez que se abre el chat de
      DOMI IA sale el toast junto al panel y queda marcado
      como visto SOLO al desvanecerse solo. Si se cerro el
      chat antes de tiempo, vuelve en la proxima apertura.
      Nunca se marca solo por abrir el chat.
   5. En paginas sin catalogo (no hay secciones del inicio)
      solo funciona la guia del chat; el archivo no estorba.
   6. IDs de DOMI IA centralizados en SELECTOR_IA_*: si tu IA
      usa otros IDs, cambialos ahi y todo se ajusta solo.

   El recorrido antiguo (tarjeta con botones, halos que
   arrastraban la pantalla con scrollIntoView y guardado de
   paso en sessionStorage) fue reemplazado a pedido del
   usuario para unificar todo con el estandar del toast del
   carrito; el codigo original queda en su respaldo.
   ========================================================== */

(() => {
    'use strict';

    // =========================================================
    // SECCION 1: IDENTIFICADORES, TIEMPOS Y CLAVES
    // =========================================================

    const ESTILO_ID = 'domidelis-recorrido-ia-estilos';
    const MENSAJE_ID = 'domidelis-recorrido-ia-mensaje';
    const RECORRIDO_HALO_ID = 'domidelis-recorrido-halo';

    // Mismo estandar delivery del toast del carrito: el toast
    // se va solo (aqui ~3 s, textos de guia un poco mas largos
    // que el del carrito) y el halo de refuerzo se queda ~4 s.
    const DURACION_TOAST_GUIA = 3000;
    const DURACION_HALO_GUIA = 4000;

    // La guia del chat queda como vista al desvanecerse sola.
    const CLAVE_VISTA_IA = 'domidelis_guia_ia_v2_vista';
    // El recorrido completo queda como visto al mostrar sus tips.
    const CLAVE_RECORRIDO = 'domidelis_recorrido_inicio_v2_visto';

    const TEXTO_GUIA_IA =
        'Este es DOMI IA. Pídele lo que necesitas: recomendaciones, armar tu pedido o resolver tus dudas.';

    // =========================================================
    // SECCION 2: SELECTORES, CAPAS Y TIPS DEL RECORRIDO
    // =========================================================

    // DOMI IA — IDs centralizados. Si tu boton o panel usan
    // otros IDs, cambia SOLO estas tres constantes.
    const SELECTOR_IA_FLOTANTE = '#ia-float';
    const SELECTOR_IA_PANEL = '#ia-panel';
    const SELECTOR_IA_OVERLAY = '#ia-overlay';

    // Capas que aplazan tips y guias al abrirse. El menu movil
    // (header .nav-links) tambien: lo tapa todo.
    const SELECTORES_CAPAS = [
        ['#cart-panel', 'active'],
        ['#cart-overlay', 'active'],
        ['#search-panel', 'active'],
        ['#search-overlay', 'active'],
        ['#header-search-dropdown', 'active'],
        ['header .nav-links', 'active'],
        ['#menu-principal', 'abierto'],
        ['#modal-como-pedir', 'active'],
        [SELECTOR_IA_PANEL, 'abierta'],
        [SELECTOR_IA_OVERLAY, 'visible']
    ];

    // Banners de instalacion: mientras uno este visible, los
    // tips del recorrido esperan (mismos IDs y clase "mostrar"
    // que la app real).
    const SELECTORES_BANNERS = [
        '#install-banner',
        '#install-manual-banner'
    ];

    // Tips del recorrido, EN ORDEN. alFinal: solo cuando todos
    // los anteriores ya pasaron (el boton de DOMI IA es fijo,
    // no se "pasa por el" scrolleando).
    const TIPS_RECORRIDO = [
        {
            selector: '#categories-wrapper',
            titulo: 'Explora por categorías',
            texto: 'Elige una categoría y desliza para descubrir más.'
        },
        {
            selector: '#productos-destacados-grid',
            titulo: 'Productos estrella',
            texto: 'Mira aquí algunas opciones destacadas para empezar.'
        },
        {
            selector: '#stores-grid',
            titulo: 'Encuentra una tienda',
            texto: 'Explora las tiendas y toca una para ver su menú.'
        },
        {
            selector: SELECTOR_IA_FLOTANTE,
            titulo: 'Pide ayuda a DOMI IA',
            texto: 'Tócala para pedir recomendaciones o armar tu pedido.',
            alFinal: true
        }
    ];

    // =========================================================
    // SECCION 3: UTILIDADES GENERALES
    // =========================================================

    // Espera a que un elemento inyectado por otro script
    // aparezca en el DOM. Entrega el elemento por callback;
    // si no llega a tiempo, entrega null y no interfiere.
    function esperarElemento(selector, callback, tiempoMax = 3500) {
        const directo = document.querySelector(selector);
        if (directo) {
            callback(directo);
            return;
        }
        const plazo = setTimeout(() => {
            observador.disconnect();
            callback(null);
        }, tiempoMax);
        const observador = new MutationObserver(() => {
            const elemento = document.querySelector(selector);
            if (!elemento) return;
            clearTimeout(plazo);
            observador.disconnect();
            callback(elemento);
        });
        observador.observe(document.documentElement, {
            childList: true,
            subtree: true
        });
    }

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

    // =========================================================
    // SECCION 4: INICIALIZACION
    // =========================================================

    function iniciarGuias() {
        // Evitar inicializar dos veces (doble carga del script).
        // A diferencia de la version antigua, NO exige carrito:
        // este archivo ya no depende de el.
        if (document.getElementById(ESTILO_ID)) return;

        // =====================================================
        // SECCION 5: ESTILOS (halo de recorrido + toast Opcion B)
        // =====================================================

        const estilos = document.createElement('style');
        estilos.id = ESTILO_ID;

        estilos.textContent = `
            #${RECORRIDO_HALO_ID} {
                position: fixed;
                z-index: 99997;
                display: none;
                pointer-events: none;
                border: 3px solid #E63946;
                border-radius: 14px;
                box-shadow:
                    0 0 0 6px rgba(230,57,70,.16),
                    0 0 22px rgba(230,57,70,.4);
                animation: domidelisRecorridoPulso 1.2s ease-in-out infinite;
            }

            #${RECORRIDO_HALO_ID}.activo {
                display: block;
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
                animation: domidelisRecorridoEntra 0.22s ease-out;
            }

            #${MENSAJE_ID} strong {
                color: #C62828;
            }

            @keyframes domidelisRecorridoPulso {
                0%, 100% { transform: scale(.94); }
                50% { transform: scale(1.08); }
            }

            @keyframes domidelisRecorridoEntra {
                from { opacity: 0; transform: translateY(-6px); }
                to { opacity: 1; transform: translateY(0); }
            }

            @media (prefers-reduced-motion: reduce) {
                #${RECORRIDO_HALO_ID},
                #${MENSAJE_ID}.activo {
                    animation: none;
                }
            }
        `;

        document.head.appendChild(estilos);

        // =====================================================
        // SECCION 6: ELEMENTOS DE INTERFAZ
        // =====================================================
        // Un solo halo (de recorrido, rectangular) y un solo
        // toast compartidos por tips y guia del chat. El toast
        // NO lleva boton y NO recibe toques (pointer-events:
        // none). role="status" + aria-live para lectores de
        // pantalla, igual que el toast del carrito.

        const recorridoHalo = document.createElement('div');
        recorridoHalo.id = RECORRIDO_HALO_ID;
        recorridoHalo.setAttribute('aria-hidden', 'true');
        document.body.appendChild(recorridoHalo);

        const mensaje = document.createElement('div');
        mensaje.id = MENSAJE_ID;
        mensaje.setAttribute('role', 'status');
        mensaje.setAttribute('aria-live', 'polite');

        const textoToast = document.createElement('span');
        mensaje.appendChild(textoToast);
        document.body.appendChild(mensaje);

        // =====================================================
        // SECCION 7: ESTADO
        // =====================================================

        let tipActivo = -1;          // indice del tip mostrandose
        let guiaIAVisible = false;   // toast del chat mostrandose
        let temporizadorToast = null;
        let temporizadorHalo = null;
        let recorridoArmado = false;
        let observadorCapas = null;
        let intervaloVisibilidad = null;

        // Estado de cada tip: mostrado (leido completo) o
        // saltado (no aplica: seccion sin contenido o boton de
        // IA ausente).
        const tipMostrado = TIPS_RECORRIDO.map(() => false);
        const tipSaltado = TIPS_RECORRIDO.map(() => false);

        // =====================================================
        // SECCION 8: CONSULTAS DE CAPAS, BANNERS Y VISIBILIDAD
        // =====================================================

        function capaIAAbierta() {
            const panel = document.querySelector(SELECTOR_IA_PANEL);
            if (panel && panel.classList.contains('abierta')) return true;
            const overlay = document.querySelector(SELECTOR_IA_OVERLAY);
            return !!(overlay && overlay.classList.contains('visible'));
        }

        function hayCapaAbierta() {
            return SELECTORES_CAPAS.some(([selector, clase]) => {
                const elemento = document.querySelector(selector);
                return elemento && elemento.classList.contains(clase);
            });
        }

        // Capas distintas al chat de DOMI IA: tapan el toast del
        // chat mientras esten abiertas.
        function hayOtraCapaAbierta() {
            return SELECTORES_CAPAS.some(([selector, clase]) => {
                if (selector === SELECTOR_IA_PANEL) return false;
                if (selector === SELECTOR_IA_OVERLAY) return false;
                const elemento = document.querySelector(selector);
                return elemento && elemento.classList.contains(clase);
            });
        }

        function bannerVisible() {
            return SELECTORES_BANNERS.some(selector => {
                const banner = document.querySelector(selector);
                return banner && banner.classList.contains('mostrar');
            });
        }

        // "Pasar por" la seccion: materialmente a la vista, no
        // basta con que asome un borde.
        function seccionEnPantalla(elemento) {
            if (!elemento || !elemento.isConnected) return false;
            const rect = elemento.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return false;
            return rect.top < window.innerHeight - 90 && rect.bottom > 90;
        }

        // =====================================================
        // SECCION 9: MONITOREO PERMANENTE
        // =====================================================
        // Observador (respuesta inmediata al abrir/cerrar capas)
        // + intervalo liviano de respaldo que cubre capas
        // inyectadas tarde (panel y overlay de DOMI IA), los
        // banners y el paso del usuario por las secciones. Vive
        // todo el tiempo; cuando no hay nada activo solo hace
        // unas lecturas de DOM.

        function iniciarMonitoreo() {
            observadorCapas = new MutationObserver(refrescarTodo);
            SELECTORES_CAPAS.forEach(([selector]) => {
                const elemento = document.querySelector(selector);
                if (elemento) {
                    observadorCapas.observe(elemento, {
                        attributes: true,
                        attributeFilter: ['class']
                    });
                }
            });

            // El panel y el overlay de DOMI IA pueden inyectarse
            // despues: se observan en cuanto aparezcan.
            [SELECTOR_IA_PANEL, SELECTOR_IA_OVERLAY].forEach(selector => {
                esperarElemento(selector, elemento => {
                    if (elemento && observadorCapas) {
                        observadorCapas.observe(elemento, {
                            attributes: true,
                            attributeFilter: ['class']
                        });
                    }
                }, 8000);
            });

            intervaloVisibilidad = setInterval(refrescarTodo, 450);
        }

        // =====================================================
        // SECCION 10: TOAST COMPARTIDO (estandar Opcion B)
        // =====================================================

        function pintarTextoToast(titulo, texto) {
            textoToast.textContent = '';
            if (titulo) {
                const fuerte = document.createElement('strong');
                fuerte.textContent = titulo + '. ';
                textoToast.appendChild(fuerte);
            }
            textoToast.appendChild(document.createTextNode(texto));
        }

        function limpiarTemporizadoresToast() {
            if (temporizadorToast) {
                clearTimeout(temporizadorToast);
                temporizadorToast = null;
            }
            if (temporizadorHalo) {
                clearTimeout(temporizadorHalo);
                temporizadorHalo = null;
            }
        }

        // tipo = 'seccion' (tip del recorrido) | 'ia' (guia del
        // chat, junto al panel abierto).
        function posicionarToast(objetivo, tipo) {
            const rect = objetivo.getBoundingClientRect();
            const anchoToast = Math.min(270, window.innerWidth - 24);
            const altoToast = mensaje.offsetHeight || 80;

            if (tipo === 'ia') {
                // Caso normal: hay sitio ENCIMA del panel y el
                // toast queda apenas indentado respecto a su borde.
                let izquierda = rect.left + 16;
                let arriba = rect.top - altoToast - 12;

                if (arriba < 12) {
                    // Respaldo para paneles de altura completa (un
                    // cajon lateral): el toast pasa a la IZQUIERDA
                    // del panel; dentro quedaria tapado por el. Si
                    // ahi tampoco cabe (pantalla angosta), se pega
                    // al borde libre que quede.
                    if (rect.left - anchoToast - 24 >= 12) {
                        izquierda = rect.left - anchoToast - 12;
                        arriba = Math.max(12, Math.min(
                            rect.top + 16,
                            window.innerHeight - altoToast - 12
                        ));
                    } else {
                        izquierda = Math.max(12, rect.left - anchoToast - 12);
                        arriba = rect.bottom + 12;
                        if (arriba + altoToast > window.innerHeight - 12) {
                            arriba = 12;
                        }
                    }
                }

                izquierda = Math.max(12, Math.min(
                    izquierda,
                    window.innerWidth - anchoToast - 12
                ));

                mensaje.style.left = izquierda + 'px';
                mensaje.style.top = arriba + 'px';
                return;
            }

            // Tip de seccion: debajo del elemento (o encima si no
            // cabe), siempre dentro de la pantalla.
            let izquierda = Math.max(12, Math.min(
                rect.left,
                window.innerWidth - anchoToast - 12
            ));

            let arriba = rect.bottom + 14;
            if (arriba + altoToast > window.innerHeight - 12) {
                arriba = rect.top - altoToast - 14;
            }
            if (arriba < 12) arriba = 12;

            mensaje.style.left = izquierda + 'px';
            mensaje.style.top = Math.max(12, Math.min(
                arriba,
                window.innerHeight - altoToast - 12
            )) + 'px';
        }

        function posicionarHaloSeccion(objetivo) {
            const rect = objetivo.getBoundingClientRect();
            recorridoHalo.style.left = Math.max(4, rect.left - 6) + 'px';
            recorridoHalo.style.top = Math.max(4, rect.top - 6) + 'px';
            recorridoHalo.style.width = Math.max(36, rect.width + 12) + 'px';
            recorridoHalo.style.height = Math.max(36, rect.height + 12) + 'px';
        }

        // Reposicionar lo que este visible al scrollear o
        // cambiar el tamano de la pantalla.
        function reposicionarLoActivo() {
            if (guiaIAVisible) {
                const panel = document.querySelector(SELECTOR_IA_PANEL);
                if (panel) posicionarToast(panel, 'ia');
            } else if (tipActivo >= 0) {
                const objetivo = document.querySelector(TIPS_RECORRIDO[tipActivo].selector);
                if (objetivo) {
                    posicionarHaloSeccion(objetivo);
                    posicionarToast(objetivo, 'seccion');
                }
            }
        }

        // =====================================================
        // SECCION 11: GUIA DEL CHAT DE DOMI IA (Opcion B)
        // =====================================================
        // La primera vez que se abre el chat sale el toast junto
        // al panel. Queda como vista SOLO cuando se desvanece
        // solo; si el chat u otra capa lo tapa antes, vuelve a
        // intentar en cuanto pueda.

        function intentarGuiaIA() {
            const panel = document.querySelector(SELECTOR_IA_PANEL);
            if (!panel) return;

            limpiarTemporizadoresToast();
            guiaIAVisible = true;
            recorridoHalo.classList.remove('activo');
            pintarTextoToast('', TEXTO_GUIA_IA);
            mensaje.classList.add('activo');
            posicionarToast(panel, 'ia');

            temporizadorToast = setTimeout(() => {
                temporizadorToast = null;
                mensaje.classList.remove('activo');
                guiaIAVisible = false;
                // Leido completo: no vuelve a salir.
                guardarVista(CLAVE_VISTA_IA);
            }, DURACION_TOAST_GUIA);
        }

        function apagarGuiaIA() {
            limpiarTemporizadoresToast();
            mensaje.classList.remove('activo');
            guiaIAVisible = false;
            // Sin marcar: si no llego a verse completo, la
            // proxima apertura lo vuelve a mostrar.
        }

        // =====================================================
        // SECCION 12: TIPS DEL RECORRIDO (Opcion B, por cercania)
        // =====================================================

        function comprobarCompletado() {
            const quedanPendientes = TIPS_RECORRIDO.some((_, i) =>
                !tipMostrado[i] && !tipSaltado[i]
            );
            if (quedanPendientes) return;
            guardarVista(CLAVE_RECORRIDO);
            recorridoArmado = false;
        }

        function marcarTipVisto(indice) {
            tipMostrado[indice] = true;
            comprobarCompletado();
        }

        function saltarTip(indice) {
            tipSaltado[indice] = true;
            comprobarCompletado();
        }

        function cancelarTipActivo() {
            limpiarTemporizadoresToast();
            mensaje.classList.remove('activo');
            recorridoHalo.classList.remove('activo');
            tipActivo = -1;
            // Sin marcar: si no llego a leerse, vuelve a salir
            // al pasar de nuevo por la seccion.
        }

        // Siguiente tip disparable, en orden. Si su seccion no
        // existe se salta; si el usuario todavia no pasa por ella,
        // no se avanza a la siguiente (el recorrido respeta orden).
        function siguienteTipDisparable() {
            for (let i = 0; i < TIPS_RECORRIDO.length; i++) {
                if (tipMostrado[i] || tipSaltado[i]) continue;

                const tip = TIPS_RECORRIDO[i];
                if (tip.alFinal) {
                    const quedanAnteriores = TIPS_RECORRIDO.some((_, j) =>
                        j < i && !tipMostrado[j] && !tipSaltado[j]
                    );
                    if (quedanAnteriores) return -1;
                }

                const objetivo = document.querySelector(tip.selector);
                if (!objetivo || !objetivo.isConnected) {
                    saltarTip(i);
                    continue;
                }
                // El boton de DOMI IA es FIJO (siempre a la vista,
                // abajo a la derecha): no se le exige el paso por
                // pantalla; a los demas tips si, son secciones que
                // se cruzan scrolleando.
                if (!tip.alFinal && !seccionEnPantalla(objetivo)) return -1;
                return i;
            }
            return -1;
        }

        function dispararTip(indice) {
            const tip = TIPS_RECORRIDO[indice];
            const objetivo = document.querySelector(tip.selector);
            if (!objetivo) return;

            limpiarTemporizadoresToast();
            tipActivo = indice;
            pintarTextoToast(tip.titulo, tip.texto);
            recorridoHalo.classList.add('activo');
            posicionarHaloSeccion(objetivo);
            mensaje.classList.add('activo');
            posicionarToast(objetivo, 'seccion');

            temporizadorToast = setTimeout(() => {
                temporizadorToast = null;
                mensaje.classList.remove('activo');
                marcarTipVisto(indice);
            }, DURACION_TOAST_GUIA);

            temporizadorHalo = setTimeout(() => {
                temporizadorHalo = null;
                recorridoHalo.classList.remove('activo');
                tipActivo = -1;
            }, DURACION_HALO_GUIA);
        }

        // =====================================================
        // SECCION 13: ORQUESTADOR (capas, banners, IA y tips)
        // =====================================================
        // Orden fijo: primero retirar lo que algo tapo, despues
        // dar prioridad al chat (si esta abierto, los tips ya
        // quedaron aplazados por la capa) y al final los tips
        // por cercania.

        function refrescarTodo() {
            const capaAbierta = hayCapaAbierta();
            const chatAbierto = capaIAAbierta();

            // --- Tip activo: retirar si algo lo tapa, aparece un
            // banner, su seccion dejo de estar a la vista o el
            // elemento desaparecio. El tip "alFinal" (boton FIJO
            // de DOMI IA) no se cancela por posicion: siempre
            // esta a la vista aunque viva abajo de todo.
            if (tipActivo >= 0) {
                const tip = TIPS_RECORRIDO[tipActivo];
                const objetivo = document.querySelector(tip.selector);
                const objetivoPerdido = !objetivo || !objetivo.isConnected;
                const salioDeVista = !tip.alFinal && !seccionEnPantalla(objetivo);
                if (capaAbierta || bannerVisible() || objetivoPerdido || salioDeVista) {
                    cancelarTipActivo();
                }
            }

            // --- Guia del chat: retirar si el chat se cerro o
            // otra capa la tapo (sin quedar como vista).
            if (guiaIAVisible && (!chatAbierto || hayOtraCapaAbierta())) {
                apagarGuiaIA();
            }

            // --- Disparo de la guia del chat.
            if (
                !guiaIAVisible &&
                chatAbierto &&
                !hayOtraCapaAbierta() &&
                !yaVista(CLAVE_VISTA_IA)
            ) {
                intentarGuiaIA();
            }

            // --- Reposicion del toast del chat mientras siga
            // abierto: el panel puede estar aun animando su
            // entrada cuando el toast se dispara, y solo con los
            // listeners de scroll/resize no basta para seguirlo.
            if (guiaIAVisible) {
                const panel = document.querySelector(SELECTOR_IA_PANEL);
                if (panel) posicionarToast(panel, 'ia');
            }

            // --- Disparo de tips: solo con el recorrido armado,
            // slot libre, sin capas ni banners de instalacion.
            if (
                recorridoArmado &&
                tipActivo === -1 &&
                !guiaIAVisible &&
                !capaAbierta &&
                !bannerVisible()
            ) {
                const indice = siguienteTipDisparable();
                if (indice >= 0) dispararTip(indice);
            }
        }

        // =====================================================
        // SECCION 14: ARMADO DEL RECORRIDO
        // =====================================================

        function iniciarRecorrido() {
            const categorias = document.getElementById('categories-scroll');
            const destacados = document.getElementById('productos-destacados-grid');
            const tiendas = document.getElementById('stores-grid');

            // Sin catalogo (otra pagina distinta al inicio): no
            // hay recorrido; la guia del chat sigue funcionando.
            if (!categorias || !destacados || !tiendas) return;

            // Quien ya vio el recorrido completo no lo ve de nuevo.
            // La guia del chat no depende de esto.
            if (yaVista(CLAVE_RECORRIDO)) return;

            let catalogoListo = false;
            let interaccionVista = false;
            const observadorCatalogo = new MutationObserver(comprobarCatalogo);

            function intentarArmar() {
                if (!catalogoListo || !interaccionVista || recorridoArmado) return;
                quitarEscuchaInteraccion();
                armarTips(destacados);
            }

            // Primera interaccion real del usuario (scroll o toque).
            function marcarInteraccion() {
                if (interaccionVista) return;
                interaccionVista = true;
                intentarArmar();
            }

            function quitarEscuchaInteraccion() {
                window.removeEventListener('scroll', marcarInteraccion, true);
                window.removeEventListener('pointerdown', marcarInteraccion, true);
            }

            window.addEventListener('scroll', marcarInteraccion, {
                passive: true,
                capture: true
            });
            window.addEventListener('pointerdown', marcarInteraccion, {
                passive: true,
                capture: true
            });

            function armarTips(destacadosGrid) {
                recorridoArmado = true;

                // Destacados sin contenido u ocultos: ese tip no
                // aplica y no bloquea el resto del recorrido.
                const indiceDestacados = TIPS_RECORRIDO.findIndex(
                    tip => tip.selector === '#productos-destacados-grid'
                );
                if (
                    indiceDestacados >= 0 &&
                    (
                        destacadosGrid.style.display === 'none' ||
                        !destacadosGrid.querySelector('.destacado-card')
                    )
                ) {
                    saltarTip(indiceDestacados);
                }

                // DOMI IA: el boton puede inyectarse despues del
                // catalogo. Se espera maximo 3 s antes de decidir
                // si el tip aplica (es el ultimo, no apura a nadie).
                esperarElemento(SELECTOR_IA_FLOTANTE, existe => {
                    if (!existe && recorridoArmado) {
                        const indiceIA = TIPS_RECORRIDO.findIndex(
                            tip => tip.selector === SELECTOR_IA_FLOTANTE
                        );
                        if (indiceIA >= 0) saltarTip(indiceIA);
                    }
                }, 3000);
            }

            function comprobarCatalogo() {
                if (catalogoListo) return;

                const categoriasListas = categorias.querySelector('.category-item');
                const destacadosListos = destacados.style.display === 'none' ||
                    destacados.querySelector('.destacado-card');
                const tiendasListas = tiendas.querySelector('.store-card, .empty-state');

                if (!categoriasListas || !destacadosListos || !tiendasListas) return;

                catalogoListo = true;
                observadorCatalogo.disconnect();
                intentarArmar();
            }

            [categorias, destacados, tiendas].forEach(elemento => {
                observadorCatalogo.observe(elemento, {
                    childList: true,
                    subtree: true,
                    attributes: true
                });
            });

            comprobarCatalogo();
        }

        // =====================================================
        // SECCION 15: LISTENERS
        // =====================================================

        window.addEventListener('resize', () => {
            reposicionarLoActivo();
        }, {
            passive: true
        });

        window.addEventListener('scroll', () => {
            reposicionarLoActivo();
        }, {
            passive: true,
            capture: true
        });

        // =====================================================
        // SECCION 16: ENCENDIDO
        // =====================================================

        iniciarMonitoreo();
        iniciarRecorrido();
    }

    // =========================================================
    // SECCION 17: ARRANQUE
    // =========================================================

    if (document.readyState === 'loading') {
        document.addEventListener(
            'DOMContentLoaded',
            iniciarGuias,
            { once: true }
        );
    } else {
        iniciarGuias();
    }
})();