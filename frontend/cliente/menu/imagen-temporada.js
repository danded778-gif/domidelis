/*
 * Imagen principal del menú: cambiar aquí la temporada o su recurso visual.
 * Los archivos de temporada se pueden guardar en /assets/img/menu/temporadas/.
 */
(function () {
    'use strict';

    var imagenBase = 'assets/img/ia/Mascota%20IA%20con%20aud%C3%ADfonos%20rojos_80kb.jpg';
    var temporadas = {
        navidad: {
            temporada: 'navidad',
            saludo: '¡Hola, domidelis!',
            // Cambia esta ruta por /assets/img/menu/temporadas/navidad.webp
            // al agregar una pieza gráfica navideña propia.
            imagen: imagenBase,
            descripcion: 'La magia de pedir algo rico está a un clic.'
        },
        amorYAmistad: {
            temporada: 'amor-y-amistad',
            saludo: '¡Comparte algo rico!',
            // Cambia esta ruta por /assets/img/menu/temporadas/amor-y-amistad.webp
            // al agregar una pieza gráfica de la temporada.
            imagen: imagenBase,
            descripcion: 'Un antojo sabe mejor cuando se comparte.'
        },
        halloween: {
            temporada: 'halloween',
            saludo: '¡Un antojo de miedo!',
            // Cambia esta ruta por /assets/img/menu/temporadas/halloween.webp
            // al agregar una pieza gráfica de la temporada.
            imagen: imagenBase,
            descripcion: 'Encuentra algo delicioso para disfrutar.'
        },
        predeterminada: {
            temporada: 'predeterminada',
            saludo: '¡Hola, domidelis!',
            imagen: imagenBase,
            descripcion: 'Tu antojo, a un clic.'
        }
    };

    // Edita esta clave para cambiar la campaña visual activa.
    var temporadaActual = 'navidad';

    function obtenerConfiguracion() {
        return temporadas[temporadaActual] || temporadas.predeterminada;
    }

    function aplicar(elemento) {
        if (!elemento) return;
        var configuracion = obtenerConfiguracion();
        elemento.src = configuracion.imagen;
        elemento.alt = 'DOMIDELIS — ' + configuracion.saludo;
        elemento.dataset.temporada = configuracion.temporada;
        elemento.onerror = function () {
            if (elemento.dataset.fallbackCargado !== 'true' && elemento.src !== new URL(imagenBase, window.location.origin).href) {
                elemento.dataset.fallbackCargado = 'true';
                elemento.src = imagenBase;
            } else {
                elemento.hidden = true;
            }
        };
    }

    window.ImagenTemporadaMenu = {
        obtenerConfiguracion: obtenerConfiguracion,
        aplicar: aplicar
    };
})();
