// ============================================
// tiendaRoutes.js — API exclusiva de la PWA Tienda
// Rutas REST con JWT propio (tienda_token)
//
// ★ v2.4: UNA SOLA fuente de verdad
// Misma URL y MISMA clave que server.js (variables de entorno de Railway)
// - Login va por POST al GAS (las credenciales ya no viajan en la URL)
// - Blindaje /pedidos: si el GAS rechazó, responde array y no objeto
// - BUG ANTIGUO CORREGIDO en /perfil: se conserva "promovida" al editar
//
// ★★★ v2.5 TURBO — GET /pedidos EN PARALELO ★★★
// - Los 2 viajes al GAS (getPedidosTienda + getDomiciliarios) viajan
//   a la vez con Promise.allSettled. Antes iban en fila:
//     espera total = SUMA de ambos        (~2-6s)
//   Ahora:
//     espera total = el MÁS LENTO de los dos (~1-3s) → ~50% más rápido
// - getPedidosTienda sigue siendo OBLIGATORIO: si falla, el error se
//   propaga igual que siempre (→ 500 "Error obteniendo pedidos.")
// - getDomiciliarios sigue siendo OPCIONAL: misma tolerancia que tenía
//   el try/catch original (warn en consola, pedidos sin nombre de domi)
// - El resto del enriquecimiento (filtro por tiendaId, subtotal,
//   domiciliarioNombre) queda intacto.
// - Pareja de trabajo: index-tienda.html v2.5 (listeners
//   estadoActualizado / pedidoAsignado → tabla de pedidos en vivo).
// - Server-Timing separa la latencia de GAS, domiciliarios y procesamiento.
// ============================================

const express = require('express');
const jwt = require('jsonwebtoken');
const axios = require('axios');
const router = express.Router();

const GAS_URL = process.env.GAS_URL || 'https://script.google.com/macros/s/AKfycbwXwz0minTh2RHYTp8Lr67gp8B3hzddjUZBqJFvZ-FQ1x0efuSlqypz1EKSB33nv8f7/exec';
const JWT_SECRET = process.env.JWT_SECRET;
const GAS_SECRET_KEY = process.env.GAS_SECRET_KEY;
const DOMICILIARIOS_CACHE_TTL_MS = 60 * 1000;
let domiciliariosCache = null;
let domiciliariosCacheExpira = 0;
let domiciliariosRequest = null;

if (!JWT_SECRET) {
    console.error('❌ Falta JWT_SECRET');
    process.exit(1);
}
if (!GAS_SECRET_KEY) {
    console.error('❌ Falta GAS_SECRET_KEY (la MISMA variable que usa server.js)');
    process.exit(1);
}

// ★ v2.4: helper — construye URL al GAS SIEMPRE con la clave
function gasUrl(action, extra = {}) {
    const params = new URLSearchParams({ action, key: GAS_SECRET_KEY, ...extra });
    return `${GAS_URL}?${params.toString()}`;
}

// ★ v2.4: helper — POST al GAS SIEMPRE con la clave incluida
async function obtenerDomiciliariosCacheados() {
    if (domiciliariosCache && Date.now() < domiciliariosCacheExpira) {
        return domiciliariosCache;
    }
    if (domiciliariosRequest) return domiciliariosRequest;

    domiciliariosRequest = axios.get(gasUrl('getDomiciliarios'))
        .then(response => {
            if (!Array.isArray(response.data)) {
                throw new Error('La respuesta de domiciliarios no contiene una lista.');
            }
            domiciliariosCache = response.data;
            domiciliariosCacheExpira = Date.now() + DOMICILIARIOS_CACHE_TTL_MS;
            return domiciliariosCache;
        })
        .finally(() => {
            domiciliariosRequest = null;
        });

    return domiciliariosRequest;
}

async function gasPost(paramsObj) {
    const body = new URLSearchParams({ key: GAS_SECRET_KEY, ...paramsObj }).toString();
    return axios.post(GAS_URL, body, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });
}

// ============================================
// MIDDLEWARE: Verificar Token JWT de Tienda
// ============================================
function verifyTienda(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Acceso denegado. Token requerido.' });

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        if (decoded.rol !== 'tienda') return res.status(403).json({ error: 'Acceso exclusivo para establecimientos.' });
        req.tienda = decoded;
        next();
    } catch (err) {
        return res.status(401).json({ error: 'Token inválido o expirado.' });
    }
}

// ============================================
// RUTA: Login Tienda (Genera JWT)
// ★ v2.4: ahora va por POST al GAS (las credenciales ya no viajan en la URL)
// ============================================
router.post('/login', async (req, res) => {
    const { nombre, password } = req.body;
    if (!nombre || !password) return res.status(400).json({ error: 'Credenciales requeridas.' });

    try {
        const response = await gasPost({ action: 'login', nombre, password });
        const data = response.data;

        if (data.success && data.rol === 'tienda') {
            const comisionConfigurada = data.comision !== undefined &&
                data.comision !== null && String(data.comision).trim() !== '';
            const porcentajeComision = comisionConfigurada && Number.isFinite(Number(data.comision))
                ? Number(data.comision)
                : 20;
            const tiendaData = {
                id: data.id,
                nombre: data.nombre,
                comision: porcentajeComision,
                direccion: data.direccion || '',
                descripcion: data.descripcion || '',
                horario: data.horario || '{"mon":"08:00-22:00","tue":"08:00-22:00","wed":"08:00-22:00","thu":"08:00-22:00","fri":"08:00-22:00","sat":"08:00-22:00","sun":"Cerrado"}'
            };

            const token = jwt.sign({ id: data.id, nombre: data.nombre, rol: 'tienda', comision: porcentajeComision }, JWT_SECRET, { expiresIn: '12h' });
            res.json({ token, tienda: tiendaData });
        } else {
            // ★ v2.4: si el GAS dijo "no autorizado", es un problema de configuración, no de credenciales
            if (data.error && String(data.error).includes('no autorizado')) {
                console.error('🚨 GAS rechazó la clave en login de tienda. Revisa GAS_SECRET_KEY.');
            }
            res.status(401).json({ error: 'Credenciales de establecimiento incorrectas.' });
        }
    } catch (err) {
        console.error('Error en login tienda (GAS):', err.message);
        res.status(500).json({ error: 'Error de conexión con el servidor de datos.' });
    }
});

// ============================================
// RUTA: Obtener Productos (Solo Lectura)
// ============================================
router.get('/productos', verifyTienda, async (req, res) => {
    try {
        const response = await axios.get(gasUrl('getProductos', { tiendaId: req.tienda.id }));
        if (!Array.isArray(response.data)) {
            console.error('GAS/getProductos respondió un formato inválido para la tienda.');
            return res.status(502).json({ error: 'No se pudieron cargar los productos de la tienda.' });
        }
        res.json(response.data);
    } catch (err) {
        console.error('Error obteniendo productos de la tienda:', err.message);
        res.status(500).json({ error: 'Error obteniendo productos.' });
    }
});

// ============================================
// RUTA: Obtener Pedidos de la Tienda
// ★★★ v2.5 TURBO: los 2 viajes al GAS van EN PARALELO ★★★
// - Promise.allSettled dispara ambos a la vez; la espera total es el
//   más lento, no la suma (antes: pedidos → luego domiciliarios).
// - Pedidos = obligatorio (rejected → throw, mismo flujo de error de siempre)
// - Domiciliarios = opcional (rejected → warn en consola, como el
//   try/catch original; los pedidos salen sin domiciliarioNombre)
// ============================================
router.get('/pedidos', verifyTienda, async (req, res) => {
    const inicio = Date.now();
    let demoraPedidos = 0;
    let demoraDomiciliarios = 0;
    let demoraProcesamiento = 0;
    try {
        const medir = (promesa, guardarDuracion) => {
            const inicioSolicitud = Date.now();
            return promesa.finally(() => {
                guardarDuracion(Date.now() - inicioSolicitud);
            });
        };

        const [pedidosRes, domisRes] = await Promise.allSettled([
            medir(
                axios.get(gasUrl('getPedidosTienda', { tiendaId: req.tienda.id })),
                duracion => { demoraPedidos = duracion; }
            ),
            medir(
                obtenerDomiciliariosCacheados(),
                duracion => { demoraDomiciliarios = duracion; }
            )
        ]);

        // Pedidos es el viaje obligatorio: si falló, propagamos el error
        // (termina en el catch de abajo → 500, igual que antes)
        if (pedidosRes.status === 'rejected') throw pedidosRes.reason;
        const response = pedidosRes.value;
        const inicioProcesamiento = Date.now();

        // ★ v2.4: blindaje — si el GAS rechazó, responde objeto y no array
        const pedidos = Array.isArray(response.data) ? response.data : [];

        // Domiciliarios sigue siendo OPCIONAL (misma tolerancia que antes)
        let domiciliarios = [];
        if (domisRes.status === 'fulfilled') {
            domiciliarios = domisRes.value;
        } else {
            console.warn('No se pudieron cargar domiciliarios para enriquecer pedidos:', domisRes.reason.message);
        }

        const pedidosProcesados = pedidos.map(pedido => {
            let productosDeTienda = [];
            let subtotalTienda = 0;

            try {
                const todosLosProductos = JSON.parse(pedido.productosJson || '[]');
                productosDeTienda = todosLosProductos.filter(p => String(p.tiendaId) === String(req.tienda.id));

                if (productosDeTienda.some(p => p.solicitudId !== undefined && p.solicitudId !== null)) {
                    // El pedido derivado de una solicitud registra la tarifa en pedido.total,
                    // mientras su única partida tiene subtotal 0 para fines de liquidación.
                    subtotalTienda = Number(pedido.total) || 0;
                } else {
                    subtotalTienda = productosDeTienda.reduce((suma, p) => {
                        if (p.subtotal !== undefined && p.subtotal !== null) {
                            return suma + parseFloat(p.subtotal);
                        } else {
                            const precio = parseFloat(p.precioUnitario || p.precio || 0);
                            const cantidad = parseInt(p.cantidad || 1);
                            return suma + (precio * cantidad);
                        }
                    }, 0);
                }
            } catch (e) {
                productosDeTienda = [];
                subtotalTienda = 0;
            }

            let domiciliarioNombre = null;
            if (pedido.domiciliarioId) {
                const domi = domiciliarios.find(d => String(d.id) === String(pedido.domiciliarioId));
                if (domi) domiciliarioNombre = domi.nombre;
            }

            const pedidoSinContactoCliente = Object.fromEntries(
                Object.entries(pedido).filter(([campo]) =>
                    !['clienteDireccion', 'clienteTelefono', 'propina', 'fcmToken'].includes(campo)
                )
            );

            return {
                ...pedidoSinContactoCliente,
                productosJson: JSON.stringify(productosDeTienda),
                total: subtotalTienda,
                domiciliarioNombre
            };
        });

        demoraProcesamiento = Date.now() - inicioProcesamiento;
        res.set(
            'Server-Timing',
            `orders;dur=${Date.now() - inicio}, gas_orders;dur=${demoraPedidos}, domiciliarios;dur=${demoraDomiciliarios}, processing;dur=${demoraProcesamiento}`
        );
        res.set('Access-Control-Expose-Headers', 'Server-Timing');
        res.json(pedidosProcesados);
    } catch (err) {
        res.set(
            'Server-Timing',
            `orders;dur=${Date.now() - inicio}, gas_orders;dur=${demoraPedidos}, domiciliarios;dur=${demoraDomiciliarios}, processing;dur=${demoraProcesamiento}`
        );
        res.set('Access-Control-Expose-Headers', 'Server-Timing');
        console.error(`Error obteniendo pedidos de tienda (${Date.now() - inicio} ms):`, err.message);
        res.status(500).json({ error: 'Error obteniendo pedidos.' });
    }
});

// ============================================
// RUTA: Actualizar Perfil (Dirección, Descripción y Horario)
// ★ NOTA v2.5: los 2 viajes aquí van en SERIE A PROPÓSITO — son
//   dependientes: el GET lee el estado actual (promovida, rating,
//   imagen) y el POST lo reenvía para no perderlo. Paralelizar
//   aquí arriesgaría datos. No tocar.
// ============================================
router.put('/perfil', verifyTienda, async (req, res) => {
    try {
        const { descripcion, direccion, horario } = req.body;
        const tiendaId = req.tienda.id;

        const currentRes = await axios.get(gasUrl('getTiendas'));
        const tiendas = Array.isArray(currentRes.data) ? currentRes.data : [];
        const current = tiendas.find(t => String(t.id) === String(tiendaId));

        if (!current) return res.status(404).json({ error: 'Tienda no encontrada en la base de datos.' });

        // ★ v2.4: POST con clave — Y se incluye "promovida" (BUG ANTIGUO CORREGIDO:
        //   antes, cada vez que la tienda editaba su perfil, perdía el estado promovida)
        await gasPost({
            action: 'actualizarTienda',
            id: tiendaId,
            nombre: current.nombre,
            descripcion: descripcion !== undefined ? descripcion : current.descripcion,
            direccion: direccion !== undefined ? direccion : current.direccion,
            horario: horario !== undefined ? horario : current.horario,
            rating: current.rating,
            imagen: current.imagen,
            comision: current.comision,
            promovida: current.promovida || 0
        });

        res.json({
            success: true,
            tienda: {
                id: tiendaId,
                descripcion,
                direccion,
                horario
            }
        });
    } catch (err) {
        console.error('Error actualizando perfil:', err.message);
        res.status(500).json({ error: 'Error actualizando el perfil.' });
    }
});

// ============================================
// RUTA: Cambiar Contraseña
// ============================================
router.post('/cambiar-password', verifyTienda, async (req, res) => {
    try {
        const { passwordActual, passwordNueva } = req.body;
        const tiendaId = req.tienda.id;

        const response = await gasPost({
            action: 'actualizarPasswordTienda',
            id: tiendaId,
            passwordActual: passwordActual,
            passwordNueva: passwordNueva
        });
        const data = response.data;

        if (data.success) {
            res.json({ success: true, mensaje: data.mensaje });
        } else {
            res.status(400).json({ error: data.error || 'No se pudo actualizar la contraseña.' });
        }
    } catch (err) {
        console.error('Error cambiando contraseña:', err.message);
        res.status(500).json({ error: 'Error en el servidor al cambiar contraseña.' });
    }
});

module.exports = router;
