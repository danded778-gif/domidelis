/* ============================================================
   Menú off-canvas de cliente (DOMI DELIS)
   ------------------------------------------------------------
   Responsabilidades de ESTE módulo (menu/menu-cliente.js):
   - Abrir/cerrar el menú deslizante (☰, X, fondo oscuro, ESC,
     botón atrás del celular vía DomiBack).
   - «Pregúntale a DOMI IA»: delega en el asistente
     (domi-ia/asistente-ia.js expone window.AsistenteIA).
   - Accesos visuales (Tiendas, Categorías, Promociones, Mi
     pedido): navegan dentro de la página principal.
   - Avisos «Próximamente».

   NO gestiona el video «¿Cómo pedir?»: eso vive en
   cliente/video/video-como-pedir.js (window.VideoComoPedir).
   ============================================================ */
(function () {
    'use strict';

    var menu;
    var btnHamburguesa;
    var modalProximamente;
    var bodyOverflowAnterior = '';
    var elementoQueAbrioMenu = null;
    var opcionQueAbrioAviso = null;

    /* Destinos de los accesos visuales dentro de la página principal. */
    var DESTINOS_SECCION = {
        tiendas: 'stores-grid',
        categorias: 'categories-wrapper',
        promociones: 'contenedor-anuncios'
    };

    function preparar() {
        menu = document.getElementById('menu-principal');
        if (!menu) return;

        btnHamburguesa = document.getElementById('mobile-menu');
        modalProximamente = document.getElementById('modal-funcion-menu');

        var imagen = document.getElementById('menu-imagen-temporada');
        if (window.ImagenTemporadaMenu) {
            window.ImagenTemporadaMenu.aplicar(imagen);
            pintarCampania(imagen);
        }

        conectar('btn-como-pedir', abrir);
        conectar('btn-cerrar-menu', cerrar);
        conectar('btn-ia-menu', preguntarADomiIA);
        conectar('btn-video-como-pedir', abrirVideo);
        conectar('btn-cerrar-funcion-menu', cerrarProximamente);
        conectar('btn-entendido-funcion-menu', cerrarProximamente);
        conectar('btn-solicitar-domiciliario', function () {
            mostrarProximamente('Solicitar un domiciliario', 'Muy pronto podrás solicitar un domiciliario directamente desde DOMIDELIS.');
        });
        conectar('btn-seguir-pedido', function () {
            mostrarProximamente('Hacer seguimiento a mi pedido', 'Estamos preparando una forma sencilla de consultar el estado de tu pedido desde aquí.');
        });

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
        document.addEventListener('keydown', function (evento) {
            if (evento.key === 'Escape') {
                if (modalProximamente && !modalProximamente.hidden) cerrarProximamente();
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
        cerrar();
        if (destino === 'pedido') {
            // El carrito lo gestiona client.js (window.abrirCarrito).
            if (typeof window.abrirCarrito === 'function') window.abrirCarrito();
            return;
        }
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

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', preparar);
    else preparar();
})();
