/* ============================================================
   Menú off-canvas de cliente (DOMI DELIS)
   Ruta: assets/js/cliente/menu/menu-cliente.js
   ------------------------------------------------------------
   Responsabilidades de ESTE módulo:
   - Cargar el marcado del menú desde assets/js/cliente/menu/menu-principal.html
     e inyectarlo en #montaje-menu-principal (index.html queda limpio).
   - Abrir/cerrar el menú deslizante (☰, X, fondo oscuro, ESC,
     botón atrás del celular vía DomiBack).
   - «Pregúntale a DOMI IA»: delega en el asistente
     (domi-ia/asistente-ia.js expone window.AsistenteIA).
   - Accesos visuales (Tiendas, Categorías, Promociones): navegan
     dentro de la página principal. «Mi pedido» abre el diálogo de
     seguimiento por número de factura.
   - Diálogo de seguimiento: recibe el número de factura (p. ej.
     MXLZI60JKC3); la consulta real aún está en desarrollo, así que
     por ahora informa que la función llega muy pronto.
   - Aviso «Próximamente».

   NO gestiona el video «¿Cómo pedir?»: eso vive en
   cliente/video/video-como-pedir.js (window.VideoComoPedir).
   ============================================================ */
(function () {
    'use strict';

    var menu;
    var btnHamburguesa;
    var modalProximamente;
    var modalSeguimiento;
    var notaSeguimiento;
    var inputFactura;
    var bodyOverflowAnterior = '';
    var elementoQueAbrioMenu = null;
    var opcionQueAbrioAviso = null;
    var elementoQueAbrioSeguimiento = null;

    /* Destinos de los accesos visuales dentro de la página principal. */
    var DESTINOS_SECCION = {
        tiendas: 'stores-grid',
        categorias: 'categories-wrapper',
        promociones: 'contenedor-anuncios'
    };

    /* ----- Carga del fragmento assets/js/cliente/menu/menu-principal.html ----- */
    function cargarMenu() {
        var montaje = document.getElementById('montaje-menu-principal');
        if (!montaje) {
            preparar();
            return;
        }
        fetch('assets/js/cliente/menu/menu-principal.html')
            .then(function (respuesta) {
                if (!respuesta.ok) throw new Error('HTTP ' + respuesta.status);
                return respuesta.text();
            })
            .then(function (html) {
                montaje.innerHTML = html;
                preparar();
            })
            .catch(function (error) {
                console.error('[Menú DOMI DELIS] No se pudo cargar assets/js/cliente/menu/menu-principal.html:', error);
            });
    }

    function preparar() {
        menu = document.getElementById('menu-principal');
        if (!menu) return;

        btnHamburguesa = document.getElementById('mobile-menu');
        modalProximamente = document.getElementById('modal-funcion-menu');
        modalSeguimiento = document.getElementById('modal-seguimiento-menu');
        notaSeguimiento = document.getElementById('nota-seguimiento-menu');
        inputFactura = document.getElementById('input-factura-seguimiento');

        var imagen = document.getElementById('menu-imagen-temporada');
        if (window.ImagenTemporadaMenu) {
            window.ImagenTemporadaMenu.aplicar(imagen);
            pintarCampania(imagen);
        }

        conectar('btn-como-pedir', abrir);
        conectar('btn-cerrar-menu', cerrar);
        conectar('btn-ia-menu', preguntarADomiIA);
        conectar('btn-video-como-pedir', abrirVideo);
        conectar('btn-seguir-pedido', abrirSeguimiento);
        conectar('btn-cerrar-seguimiento-menu', cerrarSeguimiento);
        conectar('btn-cerrar-funcion-menu', cerrarProximamente);
        conectar('btn-entendido-funcion-menu', cerrarProximamente);
        conectar('btn-solicitar-domiciliario', function () {
            mostrarProximamente('Solicitar un domiciliario', 'Muy pronto podrás solicitar un domiciliario directamente desde DOMIDELIS.');
        });

        var formulario = document.getElementById('form-seguimiento-menu');
        if (formulario) formulario.addEventListener('submit', consultarSeguimiento);

        conectarAccesos();

        if (btnHamburguesa) {
            btnHamburguesa.setAttribute('aria-haspopup', 'dialog');
            btnHamburguesa.setAttribute('aria-controls', 'menu-principal');
            btnHamburguesa.setAttribute('aria-label', 'Abrir menú principal');
        }

        // Tocar el fondo oscurecido (fuera del panel) cierra el menú.
        menu.addEventListener('click', function (evento) {
            if (evento.target === menu) cerrar();
        });
        [modalProximamente, modalSeguimiento].forEach(function (modal) {
            if (modal) {
                modal.addEventListener('click', function (evento) {
                    if (evento.target === modal) {
                        if (modal === modalSeguimiento) cerrarSeguimiento();
                        else cerrarProximamente();
                    }
                });
            }
        });
        document.addEventListener('keydown', function (evento) {
            if (evento.key === 'Escape') {
                if (modalSeguimiento && !modalSeguimiento.hidden) cerrarSeguimiento();
                else if (modalProximamente && !modalProximamente.hidden) cerrarProximamente();
                else if (menu.classList.contains('abierto')) cerrar();
            }
        });

        if (window.DomiBack && typeof window.DomiBack.registrarCapa === 'function') {
            window.DomiBack.registrarCapa('menu-principal', {
                estaAbierta: function () { return menu.classList.contains('abierto'); },
                cerrar: cerrar
            });
            window.DomiBack.registrarCapa('aviso-menu-proximamente', {
                estaAbierta: function () { return modalProximamente && !modalProximamente.hidden; },
                cerrar: cerrarProximamente
            });
            window.DomiBack.registrarCapa('seguimiento-menu', {
                estaAbierta: function () { return modalSeguimiento && !modalSeguimiento.hidden; },
                cerrar: cerrarSeguimiento
            });
        }
    }

    function conectar(id, accion) {
        var boton = document.getElementById(id);
        if (boton) boton.addEventListener('click', accion);
    }

    /* Los accesos visuales navegan a su sección al cerrarse el menú. */
    function conectarAccesos() {
        var accesos = menu.querySelectorAll('.menu-acceso[data-destino]');
        for (var i = 0; i < accesos.length; i++) {
            accesos[i].addEventListener('click', function (evento) {
                irADestino(evento.currentTarget.dataset.destino);
            });
        }
    }

    function irADestino(destino) {
        if (destino === 'pedido') {
            // «Mi pedido» abre el seguimiento por número de factura.
            abrirSeguimiento();
            return;
        }
        cerrar();
        var id = DESTINOS_SECCION[destino];
        if (!id) return;
        setTimeout(function () {
            var seccion = document.getElementById(id);
            if (seccion) seccion.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
    }

    /* ★ «Pregúntale a DOMI IA»: el asistente lo abre y enfoca el chat. */
    function preguntarADomiIA() {
        cerrar();
        if (window.AsistenteIA && typeof window.AsistenteIA.abrir === 'function') {
            window.AsistenteIA.abrir();
        }
    }

    /* ★ El video vive en cliente/video/video-como-pedir.js. */
    function abrirVideo() {
        if (window.VideoComoPedir && typeof window.VideoComoPedir.abrir === 'function') {
            window.VideoComoPedir.abrir({ origen: document.getElementById('btn-video-como-pedir') });
        }
    }

    /* ----- Diálogo de seguimiento por número de factura ----- */
    function abrirSeguimiento() {
        if (!modalSeguimiento) return;
        if (modalProximamente && !modalProximamente.hidden) cerrarProximamente();
        elementoQueAbrioSeguimiento = document.activeElement;
        if (notaSeguimiento) notaSeguimiento.hidden = true;
        modalSeguimiento.hidden = false;
        if (inputFactura) inputFactura.focus();
        if (window.DomiBack) window.DomiBack.capaAbierta('seguimiento-menu');
    }

    function cerrarSeguimiento() {
        if (!modalSeguimiento || modalSeguimiento.hidden) return;
        modalSeguimiento.hidden = true;
        if (window.DomiBack) window.DomiBack.capaCerrada('seguimiento-menu');
        if (elementoQueAbrioSeguimiento && typeof elementoQueAbrioSeguimiento.focus === 'function') {
            elementoQueAbrioSeguimiento.focus();
        }
        elementoQueAbrioSeguimiento = null;
    }

    /* La consulta real está en desarrollo: por ahora se informa y
       se deja listo el punto de integración con la API de pedidos. */
    function consultarSeguimiento(evento) {
        evento.preventDefault();
        if (!modalSeguimiento || modalSeguimiento.hidden) return;
        var numero = inputFactura ? inputFactura.value.trim().toUpperCase() : '';
        if (numero) {
            try { window.sessionStorage.setItem('domidelis_factura_consultada', numero); } catch (e) { /* sin sesión */ }
        }
        if (notaSeguimiento) notaSeguimiento.hidden = false;
        if (typeof window.gtag === 'function') {
            window.gtag('event', 'seguimiento_consulta', { event_category: 'engagement' });
        }
    }

    function pintarCampania(imagen) {
        var configuracion = window.ImagenTemporadaMenu.obtenerConfiguracion();
        var saludo = document.getElementById('saludo-menu-temporada');
        var descripcion = document.getElementById('descripcion-menu-temporada');
        if (saludo) saludo.textContent = configuracion.saludo;
        if (descripcion) descripcion.textContent = configuracion.descripcion;
        if (imagen) imagen.dataset.temporada = configuracion.temporada || 'activa';
    }

    function abrir(evento) {
        if (evento) evento.preventDefault();
        if (!menu || menu.classList.contains('abierto')) return;
        elementoQueAbrioMenu = evento && evento.currentTarget ? evento.currentTarget : document.activeElement;

        if (typeof window.cerrarMenuHamburguesa === 'function') window.cerrarMenuHamburguesa();
        cerrarProximamente();
        cerrarSeguimiento();
        bodyOverflowAnterior = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        document.body.classList.add('menu-cliente-abierto');
        menu.hidden = false;
        requestAnimationFrame(function () {
            menu.classList.add('abierto');
            document.getElementById('btn-cerrar-menu')?.focus();
        });
        if (btnHamburguesa) {
            btnHamburguesa.classList.add('active');
            btnHamburguesa.setAttribute('aria-expanded', 'true');
            btnHamburguesa.setAttribute('aria-label', 'Cerrar menú principal');
        }
        if (window.DomiBack) window.DomiBack.capaAbierta('menu-principal');
        if (elementoQueAbrioMenu && elementoQueAbrioMenu.setAttribute) elementoQueAbrioMenu.setAttribute('aria-expanded', 'true');
    }

    function cerrar() {
        if (!menu || !menu.classList.contains('abierto')) return;
        cerrarProximamente();
        cerrarSeguimiento();
        menu.classList.remove('abierto');
        menu.hidden = true;
        document.body.classList.remove('menu-cliente-abierto');
        document.body.style.overflow = bodyOverflowAnterior;
        if (btnHamburguesa) {
            btnHamburguesa.classList.remove('active');
            btnHamburguesa.setAttribute('aria-expanded', 'false');
            btnHamburguesa.setAttribute('aria-label', 'Abrir menú principal');
        }
        if (elementoQueAbrioMenu && elementoQueAbrioMenu.setAttribute) elementoQueAbrioMenu.setAttribute('aria-expanded', 'false');
        if (window.DomiBack) window.DomiBack.capaCerrada('menu-principal');
        if (elementoQueAbrioMenu && typeof elementoQueAbrioMenu.focus === 'function') elementoQueAbrioMenu.focus();
        elementoQueAbrioMenu = null;
    }

    function mostrarProximamente(titulo, mensaje) {
        if (!modalProximamente) return;
        opcionQueAbrioAviso = document.activeElement;
        var tituloModal = document.getElementById('titulo-funcion-menu');
        var mensajeModal = document.getElementById('mensaje-funcion-menu');
        if (tituloModal) tituloModal.textContent = titulo;
        if (mensajeModal) mensajeModal.textContent = mensaje;
        modalProximamente.hidden = false;
        document.getElementById('btn-entendido-funcion-menu')?.focus();
        if (window.DomiBack) window.DomiBack.capaAbierta('aviso-menu-proximamente');
    }

    function cerrarProximamente() {
        if (!modalProximamente || modalProximamente.hidden) return;
        modalProximamente.hidden = true;
        if (window.DomiBack) window.DomiBack.capaCerrada('aviso-menu-proximamente');
        if (opcionQueAbrioAviso && typeof opcionQueAbrioAviso.focus === 'function') opcionQueAbrioAviso.focus();
        opcionQueAbrioAviso = null;
    }

    var api = { abrir: abrir, cerrar: cerrar, alternar: function () {
        if (menu && menu.classList.contains('abierto')) cerrar();
        else abrir();
    } };
    window.MenuCliente = api;

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', cargarMenu);
    else cargarMenu();
})();
