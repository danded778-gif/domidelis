// ============================================
// server.js — Backend completo de Domicilios
// 5 funciones: Static + Proxy + Socket.IO + Push + JWT Auth
// ★ v2.4: Blindaje de acceso (Fase 1)
// ============================================

const express = require('express');
const http = require('http');
const path = require('path');
const socketIo = require('socket.io');
const cors = require('cors');
const axios = require('axios');
const webpush = require('web-push');
require('dotenv').config();

// ★★★ Firebase Admin SDK — opcional en local ★★★
// Si no hay credenciales válidas, el server arranca igual.
// FCM/Firestore se saltan; Socket.IO, JWT, proxy GAS y presencia siguen.
const { initializeApp, cert } = require("firebase-admin/app");
const { getMessaging } = require("firebase-admin/messaging");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");

const COLECCIONES_TOKEN_POR_ROL = {
    cliente: 'tokens_clientes',
    tienda: 'tokens_tiendas',
    admin: 'tokens_usuarios',
    domiciliario: 'tokens_domiciliarios'
};
const COLECCIONES_TOKEN = [...new Set(Object.values(COLECCIONES_TOKEN_POR_ROL))];
const CODIGOS_TOKEN_FCM_INVALIDO = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token'
]);
const LEER_TOKENS_LEGACY = process.env.FCM_LEGACY_READS !== 'false';

let firestoreDb = null;
let firebaseOk = false;

function privateKeyPareceValida(key) {
    if (!key || typeof key !== 'string') return false;
    const k = key.replace(/\\n/g, '\n').trim();
    return k.includes('BEGIN PRIVATE KEY') && k.includes('END PRIVATE KEY');
}

try {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKeyRaw = process.env.FIREBASE_PRIVATE_KEY;

    if (!projectId || !clientEmail || !privateKeyPareceValida(privateKeyRaw)) {
        console.warn("⚠️ Firebase desactivado: faltan credenciales válidas (normal en local).");
    } else {
        initializeApp({
            credential: cert({
                projectId,
                clientEmail,
                privateKey: privateKeyRaw.replace(/\\n/g, '\n')
            })
        });
        firestoreDb = getFirestore();
        firebaseOk = true;
        console.log("✅ Firebase Admin SDK inicializado correctamente desde variables de entorno.");
    }
} catch (error) {
    firestoreDb = null;
    firebaseOk = false;
    console.warn("⚠️ Firebase desactivado:", error.message);
}

const jwt = require('jsonwebtoken');
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
    console.error('❌ Faltan JWT_SECRET en el archivo .env');
    process.exit(1);
}

// ============================================
// ★ v2.4: CONFIGURACIÓN DEL GAS + CLAVE SECRETA
// ============================================
// GAS_URL ahora es opcional por .env (si no está, usa la URL actual).
const GAS_URL = process.env.GAS_URL || 'https://script.google.com/macros/s/AKfycbzB4iptdHrm88sPkzj9ahORv0-hbAgXtXaAujkdmqYP1iwr0OMtI6WOU5teOu5Rdd6O/exec';

// Clave compartida con el Apps Script. OBLIGATORIA: sin ella el GAS rechaza todo.
const GAS_SECRET_KEY = process.env.GAS_SECRET_KEY;
if (!GAS_SECRET_KEY) {
    console.error('❌ Falta GAS_SECRET_KEY en las variables de entorno (.env / Railway)');
    process.exit(1);
}

const app = express();
const server = http.createServer(app);

// ============================================
// CORS
// ============================================
const isDev = process.env.NODE_ENV !== 'production';

const allowedOrigins = [
    'https://www.domidelis.top',
    'https://domidelis.top',
    'http://localhost:5500',
    'http://127.0.0.1:5500',
    'http://localhost:3000',
    'https://net-sensation-carol.ngrok-free.dev', // ★ v2.4: túnel anterior
    'https://cornball-daffodil-placidly.ngrok-free.dev' // túnel activo
];

const io = socketIo(server, {
    cors: {
        origin: allowedOrigins,
        methods: ['GET', 'POST'],
        allowedHeaders: ['Authorization']
    }
});

async function obtenerTokensFCM(rol, filtros = []) {
    if (!firestoreDb) return new Map();
    const coleccionNueva = COLECCIONES_TOKEN_POR_ROL[rol];
    if (!coleccionNueva) throw new Error(`Rol FCM no reconocido: ${rol}`);

    const filtrosLegacy = [['rol', '==', rol], ...filtros];
    const consultas = coleccionNueva === 'tokens_clientes'
        ? [{ coleccion: coleccionNueva, filtros: filtrosLegacy }]
        : [
            { coleccion: coleccionNueva, filtros },
            ...(LEER_TOKENS_LEGACY ? [{ coleccion: 'tokens_clientes', filtros: filtrosLegacy }] : [])
        ];
    const snapshots = await Promise.all(consultas.map(consulta => {
        let query = firestoreDb.collection(consulta.coleccion);
        for (const [campo, operador, valor] of consulta.filtros) {
            query = query.where(campo, operador, valor);
        }
        return query.get();
    }));
    const tokens = new Map();

    for (const snapshot of snapshots) {
        snapshot.forEach(docSnap => {
            const token = docSnap.id;
            tokens.set(token, { token });
        });
    }

    return tokens;
}

async function eliminarTokenFCMInvalido(token) {
    if (!firestoreDb || !token) return;

    const referencias = [...new Set(COLECCIONES_TOKEN)].map(coleccion =>
        firestoreDb.collection(coleccion).doc(token)
    );

    const resultados = await Promise.allSettled(referencias.map(ref => ref.delete()));
    const fallidos = [];
    resultados.forEach(resultado => {
        if (resultado.status === 'rejected') {
            fallidos.push(resultado.reason);
            console.error('❌ No se pudo eliminar un token FCM inválido de Firestore:', resultado.reason.message);
        }
    });
    if (fallidos.length > 0) {
        throw new Error(`No se pudieron eliminar ${fallidos.length} registros del token FCM inválido.`);
    }
    console.warn('🧹 Token FCM inválido eliminado de las colecciones de tokens; los pedidos de Google Apps Script no se modificaron.');
}

function esTokenFCMInvalido(error) {
    return CODIGOS_TOKEN_FCM_INVALIDO.has(error && error.code);
}

app.use(cors({
    origin: function (origin, callback) {
        if (isDev) {
            return callback(null, true);
        }
        if (!origin || allowedOrigins.indexOf(origin) !== -1) {
            callback(null, true);
        } else {
            callback(new Error('No permitido por CORS'));
        }
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['Server-Timing']
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ============================================
// VAPID — Claves para Web Push
// ============================================
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY;
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
const VAPID_EMAIL = process.env.VAPID_EMAIL;

if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    console.error('Faltan claves VAPID en el archivo .env');
    process.exit(1);
}

webpush.setVapidDetails(VAPID_EMAIL, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

// ============================================
// AUTENTICACIÓN JWT - LOGIN
// ★ v2.4: ahora envía las credenciales al GAS por POST (ya no viajan en la URL)
//   y adjunta la clave secreta.
// ============================================
app.post('/api/login', async (req, res) => {
    const { nombre, password } = req.body;

    if (!nombre || !password) {
        return res.status(400).json({ error: 'Nombre de usuario y contraseña son requeridos' });
    }

    try {
        const body = new URLSearchParams({
            action: 'login',
            nombre: nombre,
            password: password,
            key: GAS_SECRET_KEY
        }).toString();

        const response = await axios.post(GAS_URL, body, {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });
        const data = response.data;

        if (data.success) {
            const payload = {
                id: data.id,
                nombre: data.nombre,
                rol: data.rol
            };

            const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '12h' });

            res.json({
                success: true,
                token,
                rol: data.rol,
                nombre: data.nombre,
                id: data.id
            });
        } else {
            res.status(401).json({ success: false, error: data.error || "Credenciales incorrectas" });
        }
    } catch (err) {
        console.error('Error en login:', err.message);
        res.status(500).json({ success: false, error: "Error de conexión con el servidor." });
    }
});

// ============================================
// MIDDLEWARE: Verificar Token JWT
// ============================================
function verificarToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        req.user = null;
        return next();
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    } catch (error) {
        return res.status(403).json({ success: false, error: 'Token inválido o expirado.' });
    }
}

function validarFranjasCategorias(franjas) {
    if (!Array.isArray(franjas) || franjas.length < 1 || franjas.length > 24) {
        return { error: 'Configura entre 1 y 24 franjas horarias.' };
    }

    const cobertura = new Uint8Array(24 * 60);
    const normalizadas = [];

    for (const franja of franjas) {
        if (!franja || typeof franja !== 'object') {
            return { error: 'Hay una franja horaria inválida.' };
        }
        const { inicio, fin } = franja || {};
        const formatoHora = /^([01]\d|2[0-3]):[0-5]\d$/;
        if (typeof inicio !== 'string' || typeof fin !== 'string' ||
            !formatoHora.test(inicio) || !formatoHora.test(fin)) {
            return { error: 'Cada franja debe tener una hora inicial y final válidas.' };
        }

        const [horaInicio, minutoInicio] = inicio.split(':').map(Number);
        const [horaFin, minutoFin] = fin.split(':').map(Number);
        const minutoInicial = horaInicio * 60 + minutoInicio;
        const minutoFinal = horaFin * 60 + minutoFin;
        if (minutoInicial === minutoFinal) {
            return { error: 'La hora inicial y final de una franja no pueden ser iguales.' };
        }

        if (!Array.isArray(franja.categorias) || franja.categorias.length < 1 || franja.categorias.length > 30) {
            return { error: 'Cada franja debe tener entre 1 y 30 categorías.' };
        }

        const categorias = [];
        const categoriasVistas = new Set();
        for (const valor of franja.categorias) {
            if (typeof valor !== 'string') return { error: 'Hay una categoría inválida.' };
            const categoria = valor.trim();
            if (!categoria || categoria.length > 60) return { error: 'Hay una categoría vacía o demasiado larga.' };
            const clave = categoria.toLocaleLowerCase('es-CO');
            if (categoriasVistas.has(clave)) return { error: 'No repitas una categoría dentro de la misma franja.' };
            categoriasVistas.add(clave);
            categorias.push(categoria);
        }

        for (let minuto = minutoInicial; minuto !== minutoFinal; minuto = (minuto + 1) % (24 * 60)) {
            if (cobertura[minuto]) return { error: 'Las franjas se cruzan. Ajusta las horas para que no se superpongan.' };
            cobertura[minuto] = 1;
        }

        normalizadas.push({ inicio, fin, categorias });
    }

    if (cobertura.some(minuto => minuto === 0)) {
        return { error: 'Las franjas deben cubrir todo el día, sin cruces ni espacios vacíos.' };
    }

    normalizadas.sort((a, b) => {
        const [horaA, minutoA] = a.inicio.split(':').map(Number);
        const [horaB, minutoB] = b.inicio.split(':').map(Number);
        return horaA * 60 + minutoA - (horaB * 60 + minutoB);
    });
    return { franjas: normalizadas };
}

function validarZonasEnvio(zonas) {
    if (!Array.isArray(zonas) || zonas.length < 1 || zonas.length > 200) {
        return { error: 'Debe haber entre 1 y 200 zonas.' };
    }

    const ids = new Set();
    const nombres = new Set();
    const normalizadas = [];
    for (const zona of zonas) {
        if (!zona || typeof zona !== 'object') return { error: 'Hay una zona inválida.' };
        const { id, nombre, envio, activo } = zona;
        if (typeof id !== 'string' || !/^[\p{L}\p{N}_-]{1,60}$/u.test(id)) {
            return { error: 'Cada zona debe tener un identificador válido.' };
        }
        if (typeof nombre !== 'string' || !nombre.trim() || nombre.trim().length > 80) {
            return { error: 'Cada zona debe tener un nombre de 1 a 80 caracteres.' };
        }
        if (typeof envio !== 'number' || !Number.isSafeInteger(envio) || envio < 0 || envio > 100000) {
            return { error: 'Cada tarifa debe ser un valor entero entre 0 y 100000.' };
        }
        if (typeof activo !== 'boolean') return { error: 'El estado de cada zona debe ser activo o inactivo.' };

        const idNormalizado = id.toLocaleLowerCase('es-CO');
        const nombreNormalizado = nombre.trim().toLocaleLowerCase('es-CO');
        if (ids.has(idNormalizado)) return { error: 'No puede haber identificadores de zona repetidos.' };
        if (nombres.has(nombreNormalizado)) return { error: 'No puede haber nombres de zona repetidos.' };
        ids.add(idNormalizado);
        nombres.add(nombreNormalizado);
        normalizadas.push({ id, nombre: nombre.trim(), envio, activo });
    }

    if (!normalizadas.some(zona => zona.activo)) return { error: 'Debe quedar al menos una zona activa.' };
    return { zonas: normalizadas };
}

app.get('/api/app-config', async (req, res) => {
    if (!firestoreDb) {
        return res.status(503).json({ success: false, error: 'El almacenamiento de configuración no está disponible.' });
    }

    try {
        const snapshot = await firestoreDb.collection('app_config').doc('delivery_zones').get();
        res.set('Cache-Control', 'no-store');
        return res.json({
            success: true,
            zonas: snapshot.exists && Array.isArray(snapshot.data().zones) ? snapshot.data().zones : null
        });
    } catch (error) {
        console.error('Error leyendo las zonas de envío:', error.message);
        return res.status(500).json({ success: false, error: 'No se pudieron cargar las zonas de envío.' });
    }
});

app.put('/api/app-config/zones', verificarToken, async (req, res) => {
    if (!req.user || req.user.rol !== 'admin') {
        return res.status(403).json({ success: false, error: 'Solo un administrador puede cambiar las zonas.' });
    }
    if (!firestoreDb) {
        return res.status(503).json({ success: false, error: 'El almacenamiento de configuración no está disponible.' });
    }

    const resultado = validarZonasEnvio(req.body && req.body.zonas);
    if (resultado.error) return res.status(400).json({ success: false, error: resultado.error });

    try {
        await firestoreDb.collection('app_config').doc('delivery_zones').set({
            zones: resultado.zonas,
            updatedAt: FieldValue.serverTimestamp(),
            updatedBy: String(req.user.id || '')
        });
        return res.json({ success: true, zonas: resultado.zonas });
    } catch (error) {
        console.error('Error guardando las zonas de envío:', error.message);
        return res.status(500).json({ success: false, error: 'No se pudieron guardar las zonas de envío.' });
    }
});

app.get('/api/category-schedule', async (req, res) => {
    if (!firestoreDb) {
        return res.status(503).json({ success: false, error: 'El almacenamiento de horarios no está disponible.' });
    }

    try {
        const snapshot = await firestoreDb.collection('app_config').doc('category_schedule').get();
        res.set('Cache-Control', 'no-store');
        return res.json({
            success: true,
            slots: snapshot.exists && Array.isArray(snapshot.data().slots) ? snapshot.data().slots : null,
            templates: snapshot.exists && Array.isArray(snapshot.data().templates) ? snapshot.data().templates : []
        });
    } catch (error) {
        console.error('Error leyendo los horarios de categorías:', error.message);
        return res.status(500).json({ success: false, error: 'No se pudieron cargar los horarios de categorías.' });
    }
});

app.put('/api/category-schedule', verificarToken, async (req, res) => {
    if (!req.user || req.user.rol !== 'admin') {
        return res.status(403).json({ success: false, error: 'Solo un administrador puede cambiar estos horarios.' });
    }
    if (!firestoreDb) {
        return res.status(503).json({ success: false, error: 'El almacenamiento de horarios no está disponible.' });
    }

    const resultado = validarFranjasCategorias(req.body && req.body.slots);
    if (resultado.error) {
        return res.status(400).json({ success: false, error: resultado.error });
    }

    try {
        await firestoreDb.collection('app_config').doc('category_schedule').set({
            slots: resultado.franjas,
            updatedAt: FieldValue.serverTimestamp(),
            updatedBy: String(req.user.id || '')
        });
        return res.json({ success: true, slots: resultado.franjas });
    } catch (error) {
        console.error('Error guardando los horarios de categorías:', error.message);
        return res.status(500).json({ success: false, error: 'No se pudieron guardar los horarios de categorías.' });
    }
});

app.post('/api/category-schedule/templates', verificarToken, async (req, res) => {
    if (!req.user || req.user.rol !== 'admin') {
        return res.status(403).json({ success: false, error: 'Solo un administrador puede guardar plantillas.' });
    }
    if (!firestoreDb) {
        return res.status(503).json({ success: false, error: 'El almacenamiento de horarios no está disponible.' });
    }

    const body = req.body || {};
    const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
    if (!nombre || nombre.length > 50) {
        return res.status(400).json({ success: false, error: 'El nombre de la plantilla debe tener entre 1 y 50 caracteres.' });
    }
    const resultado = validarFranjasCategorias(body.slots);
    if (resultado.error) return res.status(400).json({ success: false, error: resultado.error });

    try {
        const referencia = firestoreDb.collection('app_config').doc('category_schedule');
        const plantilla = {
            id: require('crypto').randomUUID(),
            nombre,
            slots: resultado.franjas
        };
        const templates = await firestoreDb.runTransaction(async transaction => {
            const snapshot = await transaction.get(referencia);
            const actuales = snapshot.exists && Array.isArray(snapshot.data().templates)
                ? snapshot.data().templates
                : [];
            if (actuales.length >= 20) {
                const error = new Error('Ya hay 20 plantillas. Elimina una antes de agregar otra.');
                error.status = 400;
                throw error;
            }
            if (actuales.some(actual =>
                String(actual && actual.nombre || '').toLocaleLowerCase('es-CO') === nombre.toLocaleLowerCase('es-CO')
            )) {
                const error = new Error('Ya existe una plantilla con ese nombre.');
                error.status = 400;
                throw error;
            }
            const actualizadas = [...actuales, plantilla];
            transaction.set(referencia, {
                templates: actualizadas,
                updatedAt: FieldValue.serverTimestamp(),
                updatedBy: String(req.user.id || '')
            }, { merge: true });
            return actualizadas;
        });
        return res.json({ success: true, templates });
    } catch (error) {
        if (error.status === 400) {
            return res.status(400).json({ success: false, error: error.message });
        }
        console.error('Error guardando la plantilla de horarios:', error.message);
        return res.status(500).json({ success: false, error: 'No se pudo guardar la plantilla.' });
    }
});

app.delete('/api/category-schedule/templates/:templateId', verificarToken, async (req, res) => {
    if (!req.user || req.user.rol !== 'admin') {
        return res.status(403).json({ success: false, error: 'Solo un administrador puede eliminar plantillas.' });
    }
    if (!firestoreDb) {
        return res.status(503).json({ success: false, error: 'El almacenamiento de horarios no está disponible.' });
    }

    try {
        const referencia = firestoreDb.collection('app_config').doc('category_schedule');
        const templates = await firestoreDb.runTransaction(async transaction => {
            const snapshot = await transaction.get(referencia);
            if (!snapshot.exists || !Array.isArray(snapshot.data().templates)) {
                const error = new Error('No se encontró la plantilla.');
                error.status = 404;
                throw error;
            }
            const actuales = snapshot.data().templates;
            const actualizadas = actuales.filter(plantilla => plantilla.id !== req.params.templateId);
            if (actualizadas.length === actuales.length) {
                const error = new Error('No se encontró la plantilla.');
                error.status = 404;
                throw error;
            }
            transaction.set(referencia, {
                templates: actualizadas,
                updatedAt: FieldValue.serverTimestamp(),
                updatedBy: String(req.user.id || '')
            }, { merge: true });
            return actualizadas;
        });
        return res.json({ success: true, templates });
    } catch (error) {
        if (error.status === 404) {
            return res.status(404).json({ success: false, error: error.message });
        }
        console.error('Error eliminando la plantilla de horarios:', error.message);
        return res.status(500).json({ success: false, error: 'No se pudo eliminar la plantilla.' });
    }
});

app.post('/api/fcm/token', async (req, res) => {
    if (!firestoreDb) {
        return res.status(503).json({ success: false, error: 'El servicio de notificaciones no está disponible.' });
    }

    const { token, rol } = req.body || {};
    const coleccion = COLECCIONES_TOKEN_POR_ROL[rol];
    if (!coleccion || typeof token !== 'string' || token.length < 20 || token.length > 4096) {
        return res.status(400).json({ success: false, error: 'Token FCM o rol inválido.' });
    }

    let usuario = null;
    if (rol !== 'cliente') {
        const authHeader = req.headers.authorization || '';
        const jwtToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
        if (!jwtToken) {
            return res.status(401).json({ success: false, error: 'Inicia sesión con el rol correspondiente.' });
        }

        try {
            usuario = jwt.verify(jwtToken, JWT_SECRET);
        } catch (error) {
            return res.status(401).json({ success: false, error: 'La sesión es inválida o expiró.' });
        }

        if (usuario.rol !== rol || !usuario.id) {
            return res.status(403).json({ success: false, error: 'La sesión no corresponde a ese rol.' });
        }
    }

    const datosToken = {
        token,
        rol,
        plataforma: 'web',
        creadoEn: FieldValue.serverTimestamp(),
        ultimaActividad: FieldValue.serverTimestamp()
    };

    if (rol === 'tienda' || rol === 'domiciliario') {
        const id = Number(usuario.id);
        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({ success: false, error: 'El identificador de la cuenta no es válido.' });
        }
        datosToken[rol === 'tienda' ? 'tiendaId' : 'usuarioId'] = id;
    }

    try {
        await firestoreDb.collection(coleccion).doc(token).set(datosToken, { merge: true });
        return res.json({ success: true, rol });
    } catch (error) {
        console.error(`Error registrando token FCM para rol ${rol}:`, error.message);
        return res.status(500).json({ success: false, error: 'No se pudo registrar el token de notificaciones.' });
    }
});

// ============================================
// SUSCRIPCIONES PUSH (Web Push Estándar)
// ============================================
const suscripciones = new Map();

// ============================================
// PRESENCIA (admin + domiciliario) en memoria
// Verde = online, Amarillo = away, Gris = offline
// ============================================
const presencia = new Map();

function clavePresencia(rol, id) {
    return `${rol}:${String(id)}`;
}

function snapshotPresencia() {
    return Array.from(presencia.values()).map(p => ({
        rol: p.rol,
        id: String(p.id),
        nombre: p.nombre || '',
        estado: p.estado,
        lastSeen: p.lastSeen,
        sockets: p.sockets ? p.sockets.size : 0
    }));
}

function emitirPresencia() {
    io.to('admin_room').emit('presencia:lista', snapshotPresencia());
}

function upsertPresencia(rol, id, patch) {
    const key = clavePresencia(rol, id);
    const prev = presencia.get(key) || {
        rol,
        id,
        nombre: '',
        estado: 'offline',
        lastSeen: Date.now(),
        sockets: new Set(),
        _offlineTimer: null
    };
    Object.assign(prev, patch);
    presencia.set(key, prev);
    emitirPresencia();
    return prev;
}


// ============================================
// ENDPOINTS DE SUSCRIPCIÓN PUSH
// ============================================
app.post('/api/suscripciones', (req, res) => {
    const { subscription, usuarioId, rol } = req.body;
    if (!subscription || !subscription.endpoint) {
        return res.status(400).json({ error: 'Suscripción inválida' });
    }
    suscripciones.set(subscription.endpoint, {
        subscription,
        usuarioId: usuarioId || 'anon',
        rol: rol || 'desconocido',
        fecha: new Date()
    });
    console.log(`✅ Push suscrito: user=${usuarioId} rol=${rol} total=${suscripciones.size}`);
    res.json({ success: true, total: suscripciones.size });
});

app.post('/api/suscripciones/eliminar', (req, res) => {
    const { endpoint } = req.body;
    if (endpoint) suscripciones.delete(endpoint);
    res.json({ success: true });
});

app.get('/api/vapid-public-key', (req, res) => {
    res.json({ publicKey: VAPID_PUBLIC_KEY });
});

// ★ v2.4: enviar-push ahora exige token de ADMIN (antes era de acceso libre)
app.post('/api/enviar-push', verificarToken, async (req, res) => {
    if (!req.user || req.user.rol !== 'admin') {
        return res.status(403).json({ success: false, error: 'Acceso denegado. Se requiere rol de administrador.' });
    }

    const { titulo, mensaje, url = '/', tipo = 'general', roles = ['admin'], pedidoId = null } = req.body;
    const payload = JSON.stringify({
        title: titulo, body: mensaje, url, tipo, pedidoId,
        icon: '/assets/img/icon-192x192.png',
        badge: '/assets/img/icon-192x192.png',
        tag: `domicilio-${tipo}-${Date.now()}`,
        requireInteraction: true,
        vibrate: [200, 100, 200],
        data: { url, pedidoId, tipo }
    });
    const resultados = { exitosos: 0, fallidos: 0, eliminados: 0 };
    for (const [endpoint, data] of suscripciones) {
        if (!roles.includes(data.rol)) continue;
        try {
            await webpush.sendNotification(data.subscription, payload);
            resultados.exitosos++;
        } catch (error) {
            resultados.fallidos++;
            if (error.statusCode === 410 || error.statusCode === 404) {
                suscripciones.delete(endpoint);
                resultados.eliminados++;
            }
        }
    }
    res.json({ success: true, ...resultados, totalActivos: suscripciones.size });
});

// ============================================
// FUNCIÓN GENÉRICA: Enviar push a un usuario por id+rol (Web Push)
// ============================================
async function enviarPushAUsuario(usuarioId, rol, payloadObj) {
    const payload = JSON.stringify(payloadObj);
    for (const [endpoint, subData] of suscripciones) {
        if (String(subData.usuarioId) !== String(usuarioId)) continue;
        if (subData.rol !== rol) continue;
        try {
            await webpush.sendNotification(subData.subscription, payload);
            console.log(`📱 Push Web enviado → ${rol} ${usuarioId}`);
        } catch (error) {
            console.error(`❌ Push Web falló → ${rol} ${usuarioId}: ${error.message}`);
            if (error.statusCode === 410 || error.statusCode === 404) {
                suscripciones.delete(endpoint);
            }
        }
    }
}

// ============================================
// FUNCIÓN INTERNA: Enviar push a UN domiciliario
// ============================================
async function enviarPushADomiciliario(domiciliarioId, pedidoId, pedidoDetalle) {
    const numeroPedido = String((pedidoDetalle && pedidoDetalle.numeroPedido) || pedidoId);
    const cuerpo = pedidoDetalle
        ? `Pedido #${numeroPedido} - ${pedidoDetalle.clienteNombre || ''} - $${parseInt(pedidoDetalle.total || 0).toLocaleString('es-CO')}`
        : `Pedido #${numeroPedido} asignado`;

    await enviarPushAUsuario(domiciliarioId, 'domiciliario', {
        title: '🛵 Nuevo pedido asignado',
        body: cuerpo,
        url: '/domiciliario.html',
        tipo: 'asignacion',
        pedidoId: String(pedidoId),
        icon: '/assets/img/icon-192x192.png',
        badge: '/assets/img/icon-192x192.png',
        tag: `asignacion-${pedidoId}-${Date.now()}`,
        requireInteraction: true,
        vibrate: [200, 100, 200, 100, 200],
        data: { url: '/domiciliario.html', pedidoId: String(pedidoId), numeroPedido, tipo: 'asignacion' }
    });

    if (!firestoreDb) return;

    try {
        const domiId = Number(domiciliarioId);
        const tokensDomi = await obtenerTokensFCM('domiciliario', [
            ['usuarioId', 'in', [domiId, String(domiId)]]
        ]);

        if (tokensDomi.size > 0) {
            console.log(`🔔 Enviando push FCM a domiciliario ID: ${domiId} (${tokensDomi.size} dispositivos)...`);
            await Promise.all([...tokensDomi.keys()].map(domiToken =>
                enviarNotificacionFCM(
                    domiToken,
                    '🛵 ¡Nuevo pedido asignado!',
                    cuerpo,
                    { url: '/domiciliario.html', pedidoId: String(pedidoId), numeroPedido }
                )
            ));
        } else {
            console.log(`⚠️ No se encontraron tokens FCM registrados para el domiciliario ID: ${domiId}`);
        }
    } catch (dbError) {
        console.error("❌ Error domiciliario FCM:", dbError.message);
    }
}

// ============================================
// FUNCIÓN: Enviar push a UNA tienda (Web Push Legacy)
// ============================================
async function enviarPushATienda(tiendaId, pedidoId, pedidoDetalle) {
    const numeroPedido = String((pedidoDetalle && pedidoDetalle.numeroPedido) || pedidoId);
    const cuerpo = pedidoDetalle
        ? `Pedido #${numeroPedido} - ${pedidoDetalle.clienteNombre || ''} - $${parseInt(pedidoDetalle.total || 0).toLocaleString('es-CO')}`
        : `Nuevo pedido #${numeroPedido}`;

    await enviarPushAUsuario(tiendaId, 'tienda', {
        title: '🛍️ Nuevo pedido recibido',
        body: cuerpo,
        url: '/app-tiendas/index-tienda.html',
        tipo: 'nuevo-pedido-tienda',
        pedidoId: String(pedidoId),
        icon: '/app-tiendas/assets/img/icon-192x192.png',
        badge: '/app-tiendas/assets/img/icon-192x192.png',
        tag: `pedido-tienda-${pedidoId}-${tiendaId}-${Date.now()}`,
        requireInteraction: true,
        vibrate: [200, 100, 200, 100, 200],
        data: { url: '/app-tiendas/index-tienda.html', pedidoId: String(pedidoId), numeroPedido, tipo: 'nuevo-pedido-tienda' }
    });
}

// ============================================
// FUNCIÓN: Enviar notificación FCM a UN TOKEN específico
// ============================================
async function enviarNotificacionFCM(token, titulo, cuerpo, datosExtra = {}) {
    if (!firebaseOk) return;
    if (!token) {
        console.warn("⚠️ No se proporcionó token FCM, no se puede enviar notificación.");
        return;
    }

    const message = {
        token: token,
        notification: { title: titulo, body: cuerpo },
        data: datosExtra,
        android: { priority: 'high' },
        webpush: { headers: { Urgency: 'high' } }
    };

    try {
        const response = await getMessaging().send(message);
        console.log('✅ Notificación FCM enviada con éxito a token individual:', response);
    } catch (error) {
        console.error('❌ Error al enviar notificación FCM individual:', error.message);
        if (esTokenFCMInvalido(error)) {
            await eliminarTokenFCMInvalido(token);
        }
    }
}

// ============================================
// FUNCIÓN: Enviar FCM a TODOS los ADMINISTRADORES
// ============================================
async function enviarNotificacionAdminsFCM(titulo, cuerpo, datosExtra = {}) {
    if (!firestoreDb) return;
    try {
        const tokensAdmin = await obtenerTokensFCM('admin');

        if (tokensAdmin.size === 0) {
            console.log('ℹ️ No hay administradores con tokens FCM registrados en Firestore.');
            return;
        }

        const entries = [...tokensAdmin.values()];
        for (let inicio = 0; inicio < entries.length; inicio += 500) {
            const lote = entries.slice(inicio, inicio + 500);
            const response = await getMessaging().sendEachForMulticast({
                notification: { title: titulo, body: cuerpo },
                data: datosExtra,
                android: { priority: 'high' },
                webpush: { headers: { Urgency: 'high' } },
                tokens: lote.map(entrada => entrada.token)
            });

            const tokensInvalidos = [];
            response.responses.forEach((resultado, indice) => {
                if (!resultado.success && esTokenFCMInvalido(resultado.error)) {
                    tokensInvalidos.push(lote[indice].token);
                }
            });
            await Promise.all(tokensInvalidos.map(eliminarTokenFCMInvalido));
            console.log(`✅ Notificación FCM Admins enviada: ${response.successCount} exitosas, ${response.failureCount} fallidas.`);
        }

    } catch (error) {
        console.error('❌ Error al enviar FCM masivo a admins:', error.message);
    }
}

// ============================================
// ★ v3.0 SOLICITUDES DE DOMICILIARIO — helpers
// ============================================
// FCM a TODOS los domiciliarios (creación / reenvío de una solicitud)
async function enviarNotificacionDomiciliariosFCM(titulo, cuerpo, datosExtra = {}) {
    if (!firestoreDb) return;
    try {
        const tokensDomi = await obtenerTokensFCM('domiciliario');

        if (tokensDomi.size === 0) {
            console.log('ℹ️ No hay domiciliarios con tokens FCM registrados en Firestore.');
            return;
        }

        const entries = [...tokensDomi.values()];
        for (let inicio = 0; inicio < entries.length; inicio += 500) {
            const lote = entries.slice(inicio, inicio + 500);
            const response = await getMessaging().sendEachForMulticast({
                notification: { title: titulo, body: cuerpo },
                data: datosExtra,
                android: { priority: 'high' },
                webpush: { headers: { Urgency: 'high' } },
                tokens: lote.map(entrada => entrada.token)
            });

            const tokensInvalidos = [];
            response.responses.forEach((resultado, indice) => {
                if (!resultado.success && esTokenFCMInvalido(resultado.error)) {
                    tokensInvalidos.push(lote[indice].token);
                }
            });
            await Promise.all(tokensInvalidos.map(eliminarTokenFCMInvalido));
            console.log(`✅ Notificación FCM Domiciliarios enviada: ${response.successCount} exitosas, ${response.failureCount} fallidas.`);
        }

    } catch (error) {
        console.error('❌ Error al enviar FCM masivo a domiciliarios:', error.message);
    }
}

// Lee una solicitud desde el GAS (para validar propiedad de la tienda)
async function obtenerSolicitudPorId(solicitudId) {
    const response = await axios.get(`${GAS_URL}?action=getSolicitudes&key=${encodeURIComponent(GAS_SECRET_KEY)}`);
    const solicitudes = response.data;
    if (!Array.isArray(solicitudes)) {
        throw new Error('La respuesta de GAS no contiene una lista de solicitudes.');
    }
    return solicitudes.find(s => String(s.id) === String(solicitudId)) || null;
}

// Datos autoritativos de la tienda (nombre + dirección de recogida), cache 60s
const TIENDAS_CACHE_TTL_MS = 60 * 1000;
let tiendasCache = null;
let tiendasCacheExpira = 0;
let tiendasCacheRequest = null;

async function obtenerTiendaPorId(tiendaId) {
    if (!(tiendasCache && Date.now() < tiendasCacheExpira)) {
        if (!tiendasCacheRequest) {
            tiendasCacheRequest = axios.get(`${GAS_URL}?action=getTiendas&key=${encodeURIComponent(GAS_SECRET_KEY)}`)
                .then(response => {
                    if (!Array.isArray(response.data)) {
                        throw new Error('La respuesta de tiendas no contiene una lista.');
                    }
                    tiendasCache = response.data;
                    tiendasCacheExpira = Date.now() + TIENDAS_CACHE_TTL_MS;
                    return tiendasCache;
                })
                .finally(() => { tiendasCacheRequest = null; });
        }
        await tiendasCacheRequest;
    }
    return (tiendasCache || []).find(t => String(t.id) === String(tiendaId)) || null;
}

// Resumen seguro de una solicitud para Socket/FCM
function resumenSolicitudDomi(solicitud) {
    if (!solicitud) return null;
    return {
        id: solicitud.id,
        numeroPedido: solicitud.numeroPedido || ('SD-' + solicitud.id),
        tiendaId: solicitud.tiendaId,
        tiendaNombre: solicitud.tiendaNombre || '',
        tiendaDireccion: solicitud.tiendaDireccion || '',
        clienteNombre: solicitud.clienteNombre || '',
        clienteDireccion: solicitud.clienteDireccion || '',
        clienteTelefono: solicitud.clienteTelefono || '',
        zona: solicitud.zona || '',
        zonaNombre: solicitud.zonaNombre || '',
        detalle: solicitud.detalle || '',
        valorDomicilio: solicitud.valorDomicilio || 0,
        metodoPago: solicitud.metodoPago || '',
        estado: solicitud.estado || 'pendiente',
        fecha: solicitud.fecha || '',
        reenvios: solicitud.reenvios || 0
    };
}

function textoSolicitudDomi(solicitud, prefijo) {
    const valor = parseInt((solicitud && solicitud.valorDomicilio) || 0, 10).toLocaleString('es-CO');
    // ★ v3.4: la dirección de entrega puede venir vacía (formulario
    // minimalista) — el mensaje queda "Tienda ($5.000)".
    const destino = solicitud && solicitud.clienteDireccion ? ` → ${solicitud.clienteDireccion}` : '';
    return `${prefijo} ${solicitud.tiendaNombre || ''}${destino} ($${valor})`;
}

// ============================================
// FUNCIÓN: Obtener pedido completo desde GAS
// ★ v2.4: adjunta la clave secreta
// ============================================
async function obtenerPedidoPorId(pedidoId) {
    const response = await axios.get(`${GAS_URL}?action=getPedidos&key=${encodeURIComponent(GAS_SECRET_KEY)}`);
    const pedidos = response.data;
    if (!Array.isArray(pedidos)) {
        throw new Error('La respuesta de GAS no contiene una lista de pedidos.');
    }
    return pedidos.find(p => String(p.id) === String(pedidoId)) || null;
}

function normalizarEstadoPedido(estado) {
    return String(estado || '').toLowerCase().trim().replace(/-/g, ' ').replace(/\s+/g, ' ');
}

// ============================================
// SERVIR FRONTEND ESTÁTICO — Solo en desarrollo
// ============================================
if (isDev) {
    const frontendPath = path.join(__dirname, '../frontend');
    console.log(`📂 Sirviendo frontend desde: ${frontendPath}`);
    app.use(express.static(frontendPath));

    const tiendasPath = path.join(__dirname, '../app-tiendas');
    console.log(`📂 Sirviendo app-tiendas desde: ${tiendasPath}`);
    app.use('/app-tiendas', express.static(tiendasPath));
}

app.get('/api/status', (req, res) => {
    res.json({ status: 'online', modo: isDev ? 'development' : 'production' });
});

// ============================================
// ★ v2.4: MATRIZ DE PERMISOS DEL PROXY
// Por defecto TODO requiere sesión. Solo lo listado como público es abierto.
// ============================================
const ACCIONES_PUBLICAS = new Set([
    'login', 'crearPedido', 'getAnunciosActivos', 'getCatalogo',
    'getTiendas', 'getProductos', 'getComplementos' // datos públicos (idénticos al catálogo estático)
]);

const ACCIONES_SOLO_ADMIN = new Set([
    'crearTienda', 'actualizarTienda', 'eliminarTienda',
    'crearProducto', 'actualizarProducto', 'eliminarProducto',
    'crearDomiciliario', 'actualizarDomiciliario', 'eliminarDomiciliario',
    'eliminarPedido', 'eliminarPedidos', 'asignarDomiciliario',
    'getDomiciliarios', 'getUsuariosTienda', 'crearUsuarioTienda', 'actualizarUsuarioTienda', 'eliminarUsuarioTienda',
    'guardarAnuncio', 'cambiarEstadoAnuncio', 'getAnunciosAdmin',
    'crearComplemento', 'actualizarComplemento', 'eliminarComplemento', 'eliminarComplementos',
    'getLiquidaciones', 'registrarMovimientoLiquidacion', 'asignarDestinoLiquidacion',
    'getMensualidades', 'crearMensualidad', 'registrarPagoMensualidad',
    'reenviarSolicitud', 'asignarSolicitudAdmin',
    'getPedidosPendientesAntiguos' // ★ v4.0: alerta de pedidos sin "listo"
]);

const ACCIONES_FINANZAS_ADMIN = new Set([
    'registrarMovimientoLiquidacion', 'asignarDestinoLiquidacion',
    'crearMensualidad', 'registrarPagoMensualidad'
]);

const ACCIONES_DOMI_O_ADMIN = new Set([
    'getPedidos',
    'getPerfilDomiciliario', 'actualizarPerfilDomiciliario',
    'aceptarSolicitud',
    'getPedidosDisponibles', 'tomarPedido', 'soltarPedido' // ★ v4.0
]);

const ACCIONES_TIENDA_O_ADMIN = new Set([
    'getPedidosTienda', 'actualizarPasswordTienda',
    'crearSolicitud', 'cancelarSolicitud'
]);

// ★ NUEVO: acciones permitidas para domiciliario, tienda Y admin.
// Antes 'actualizarEstado' solo lo podía usar domi+admin; la tienda
// necesitaba cambiar el estado de SUS pedidos y el proxy la bloqueaba.
const ACCIONES_DOMI_TIENDA_O_ADMIN = new Set([
    'actualizarEstado', 'getSolicitudes'
]);

// ★ v2.4: límite simple anti-spam de pedidos (por IP, 5 pedidos cada 10 min)
const registroPedidosPorIP = new Map();
function limitePedidosAlcanzado(ip) {
    const ahora = Date.now();
    const ventana = 10 * 60 * 1000;
    const marcas = (registroPedidosPorIP.get(ip) || []).filter(t => ahora - t < ventana);
    if (marcas.length >= 5) {
        registroPedidosPorIP.set(ip, marcas);
        return true;
    }
    marcas.push(ahora);
    registroPedidosPorIP.set(ip, marcas);
    return false;
}

// ★ v3.0: límite anti-spam compartido (por IP). Las solicitudes de
// domiciliario usan la misma ventana de 10 minutos.
function excedeLimitePorIP(registro, ip, maximo) {
    const ahora = Date.now();
    const ventana = 10 * 60 * 1000;
    const marcas = (registro.get(ip) || []).filter(t => ahora - t < ventana);
    if (marcas.length >= maximo) {
        registro.set(ip, marcas);
        return true;
    }
    marcas.push(ahora);
    registro.set(ip, marcas);
    return false;
}

const registroSolicitudesPorIP = new Map();
function limiteSolicitudesAlcanzado(ip) {
    return excedeLimitePorIP(registroSolicitudesPorIP, ip, 5);
}

// ★ v4.0: avisa a los domiciliarios que un pedido del catálogo está listo para recoger.
// Tiempo real a todos los conectados + push a los domiciliarios con token registrado.
async function notificarPedidosDisponibles(pedidoId, numeroPedido) {
    io.emit('pedidoDisponible', { pedidoId: String(pedidoId), numeroPedido: String(numeroPedido), motivo: 'listo' });
    if (!firestoreDb) return;
    try {
        const tokens = await obtenerTokensFCM('domiciliario');
        await Promise.all([...tokens.keys()].map(token => enviarNotificacionFCM(
            token,
            '🛵 Pedido listo para recoger',
            `El pedido #${numeroPedido} ya está listo en la tienda. ¡Tómalo!`,
            { url: '/domiciliario.html', pedidoId: String(pedidoId), numeroPedido: String(numeroPedido), tipo: 'pedido-disponible' }
        )));
    } catch (error) {
        console.error('❌ Push pedido disponible:', error.message);
    }
}

// ============================================
// PROXY PRINCIPAL — Todas las llamadas a /api
// ============================================
app.all('/api', verificarToken, async (req, res) => {
    try {
        const action = req.query.action || req.body.action;
        console.log(`📥 [${req.method}] action=${action} (User: ${req.user ? `${req.user.nombre} [${req.user.rol}]` : 'Público'})`);
        let estadoActualizacion = null;

        if (!action) {
            return res.status(400).json({ success: false, error: 'Falta action' });
        }

        // ─────────────────────────────────────────────
        // ★ v2.4: CONTROL DE ACCESO POR DEFECTO CERRADO
        // ─────────────────────────────────────────────
        if (!req.user) {
            if (!ACCIONES_PUBLICAS.has(action)) {
                return res.status(401).json({ success: false, error: 'Debes iniciar sesión para realizar esta acción.' });
            }
        } else {
            const rol = req.user.rol;
            const esAdmin = rol === 'admin';

            if (ACCIONES_SOLO_ADMIN.has(action) && !esAdmin) {
                return res.status(403).json({ success: false, error: 'Acceso denegado. Se requiere rol de administrador.' });
            }
            if (ACCIONES_DOMI_O_ADMIN.has(action) && rol !== 'domiciliario' && !esAdmin) {
                return res.status(403).json({ success: false, error: 'Acceso denegado. Se requiere rol de domiciliario o administrador.' });
            }
            if (ACCIONES_TIENDA_O_ADMIN.has(action) && rol !== 'tienda' && !esAdmin) {
                return res.status(403).json({ success: false, error: 'Acceso denegado. Se requiere rol de tienda o administrador.' });
            }
            if (ACCIONES_DOMI_TIENDA_O_ADMIN.has(action) && rol !== 'domiciliario' && rol !== 'tienda' && !esAdmin) {
    return res.status(403).json({ success: false, error: 'Acceso denegado. Se requiere rol de domiciliario, tienda o administrador.' });
}
        }

        // ★ v2.4: anti-spam solo para crearPedido
        if (action === 'crearPedido') {
            const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'desconocida';
            if (limitePedidosAlcanzado(ip)) {
                return res.status(429).json({ success: false, error: 'Demasiados pedidos desde esta conexión. Intenta más tarde.' });
            }
        }

        // ★ v3.0: anti-spam para solicitudes de domiciliario (5 cada 10 min por IP)
        if (action === 'crearSolicitud') {
            const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'desconocida';
            if (limiteSolicitudesAlcanzado(ip)) {
                return res.status(429).json({ success: false, error: 'Demasiadas solicitudes desde esta conexión. Intenta más tarde.' });
            }
        }

        // ─────────────────────────────────────────────
        // ★ v2.4: CADA QUIEN SOLO SUS PROPIOS DATOS
        // (si el rol es tienda/domiciliario, se fuerza el id del token,
        //  ignorando el que venga en la petición)
        // ─────────────────────────────────────────────
        if (req.user) {
            const uid = String(req.user.id);

            if (req.user.rol === 'tienda') {
                if (action === 'getPedidosTienda') {
                    req.query.tiendaId = uid;
                    if (req.body) req.body.tiendaId = uid;
                }
                if (action === 'actualizarPasswordTienda') {
                    if (req.body) req.body.id = uid;
                    req.query.id = uid;
                }

                // ★ v3.0 SOLICITUDES: la tienda solo actúa sobre lo suyo
                if (action === 'crearSolicitud') {
                    req.body = req.body && typeof req.body === 'object' ? req.body : {};
                    req.body.tiendaId = uid;
                    try {
                        const tiendaSolicitante = await obtenerTiendaPorId(uid);
                        if (!tiendaSolicitante) {
                            return res.status(403).json({ success: false, error: 'No se encontró la tienda solicitante.' });
                        }
                        req.body.tiendaNombre = tiendaSolicitante.nombre || req.user.nombre || '';
                        req.body.tiendaDireccion = tiendaSolicitante.direccion || '';
                    } catch (errorTienda) {
                        return res.status(502).json({ success: false, error: 'No se pudieron validar los datos de la tienda.' });
                    }
                }
                if (action === 'cancelarSolicitud') {
                    const solicitudIdCancel = (req.body && req.body.solicitudId) || req.query.solicitudId;
                    try {
                        const solicitudCancel = await obtenerSolicitudPorId(solicitudIdCancel);
                        if (!solicitudCancel) {
                            return res.status(404).json({ success: false, error: 'No se encontró la solicitud.' });
                        }
                        if (String(solicitudCancel.tiendaId) !== String(uid)) {
                            return res.status(403).json({ success: false, error: 'La solicitud no pertenece a esta tienda.' });
                        }
                    } catch (errorCancel) {
                        return res.status(502).json({ success: false, error: 'No se pudo validar la solicitud.' });
                    }
                }
            }

            // ★ v3.0 SOLICITUDES: un domiciliario solo puede aceptar como sí mismo
            // ★ v4.0: el domiciliario siempre actúa con su propio id (token)
            if (req.user.rol === 'domiciliario' && (action === 'tomarPedido' || action === 'soltarPedido')) {
                req.body = req.body && typeof req.body === 'object' ? req.body : {};
                req.body.domiciliarioId = uid;
                delete req.body.esAdmin;
            }
            if (req.user.rol === 'admin' && action === 'soltarPedido') {
                req.body = req.body && typeof req.body === 'object' ? req.body : {};
                req.body.esAdmin = 'true';
            }
            if (req.user.rol === 'domiciliario') {
                if (action === 'aceptarSolicitud') {
                    req.body = req.body && typeof req.body === 'object' ? req.body : {};
                    req.body.domiciliarioId = uid;
                    req.query.domiciliarioId = uid;
                }
            }

            if (req.user.rol === 'domiciliario') {
                if (action === 'getPedidos') {
                    req.query.domiciliario = uid;
                }
                if (action === 'getPerfilDomiciliario' || action === 'actualizarPerfilDomiciliario') {
                    req.query.id = uid;
                    if (req.body) req.body.id = uid;
                }
            }
        }

        if (action === 'actualizarEstado') {
            const pedidoId = (req.body && req.body.pedidoId) || req.query.pedidoId;
            const estadoSolicitado = (req.body && req.body.estado) || req.query.estado;

            if (!pedidoId || !estadoSolicitado) {
                return res.status(400).json({ success: false, error: 'Faltan pedidoId o estado.' });
            }

            const nuevoEstado = normalizarEstadoPedido(estadoSolicitado);
            const pedidoActual = await obtenerPedidoPorId(pedidoId);
            if (!pedidoActual) {
                return res.status(404).json({ success: false, error: 'No se encontró el pedido.' });
            }

            const estadoActual = normalizarEstadoPedido(pedidoActual.estado);
            const rol = req.user.rol;
            let transicionPermitida = false;

            if (rol === 'admin') {
                transicionPermitida = ['pendiente', 'en camino', 'entregado', 'cancelado'].includes(nuevoEstado);
            } else if (rol === 'tienda') {
                let productos;
                try {
                    productos = Array.isArray(pedidoActual.productosJson)
                        ? pedidoActual.productosJson
                        : JSON.parse(pedidoActual.productosJson || '[]');
                } catch (error) {
                    console.error(`productosJson inválido en pedido #${pedidoId}:`, error.message);
                    return res.status(500).json({ success: false, error: 'No se pudieron verificar los productos del pedido.' });
                }

                if (!Array.isArray(productos)) {
                    return res.status(500).json({ success: false, error: 'No se pudieron verificar los productos del pedido.' });
                }
                if (!productos.some(producto =>
                    producto.tiendaId !== undefined &&
                    producto.tiendaId !== null &&
                    String(producto.tiendaId) === String(req.user.id)
                )) {
                    return res.status(403).json({ success: false, error: 'La tienda no tiene acceso a este pedido.' });
                }

                transicionPermitida =
                    (estadoActual === 'pendiente' && nuevoEstado === 'listo') ||
                    (estadoActual === 'aceptado' && nuevoEstado === 'listo');
            } else if (rol === 'domiciliario') {
                if (String(pedidoActual.domiciliarioId) !== String(req.user.id)) {
                    return res.status(403).json({ success: false, error: 'El pedido no está asignado a este domiciliario.' });
                }

                transicionPermitida =
                    (estadoActual === 'listo' && nuevoEstado === 'en camino') ||
                    (estadoActual === 'en camino' && nuevoEstado === 'entregado');
            }

            if (!transicionPermitida) {
                return res.status(409).json({
                    success: false,
                    error: `Transición no permitida: ${estadoActual || 'sin estado'} → ${nuevoEstado}.`
                });
            }

            if (req.body) req.body.estado = nuevoEstado;
            estadoActualizacion = nuevoEstado;
        }

        // ─────────────────────────────────────────────
        // REENVÍO AL GAS (ahora siempre con la clave secreta)
        // ─────────────────────────────────────────────
        let gasUrl = `${GAS_URL}?action=${encodeURIComponent(action)}&key=${encodeURIComponent(GAS_SECRET_KEY)}`;
        for (const key in req.query) {
            if (key !== 'action' && key !== 'key') {
                const value = key === 'estado' && estadoActualizacion ? estadoActualizacion : req.query[key];
                gasUrl += `&${key}=${encodeURIComponent(value)}`;
            }
        }
        if (action === 'actualizarEstado' && req.method === 'GET' && !Object.prototype.hasOwnProperty.call(req.query, 'estado')) {
            gasUrl += `&estado=${encodeURIComponent(estadoActualizacion)}`;
        }

        let response;
        if (req.method === 'GET') {
            response = await axios.get(gasUrl);
        } else {
            const params = new URLSearchParams(req.body);
            if (ACCIONES_FINANZAS_ADMIN.has(action)) {
                const registradoPor = `${req.user.id || ''} - ${req.user.nombre || 'admin'}`.trim();
                params.set('registradoPor', registradoPor);
            }
            response = await axios.post(gasUrl, params.toString(), {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
            });
        }

        let data = response.data;
        console.log(`📤 GAS: success=${data.success ?? (Array.isArray(data) ? `array[${data.length}]` : '?')}`);

        if (
            data && data.success === true &&
            (action === 'crearProducto' || action === 'actualizarProducto') &&
            typeof catalogoRoutes.limpiarCache === 'function'
        ) {
            catalogoRoutes.limpiarCache();
        }

        // ★ v3.0: la tienda solo ve SUS solicitudes (el GAS devuelve todas)
        if (action === 'getSolicitudes' && req.user && req.user.rol === 'tienda' && Array.isArray(data)) {
            data = data.filter(sol => String(sol.tiendaId) === String(req.user.id));
        }

        if (
            action === 'crearPedido' &&
            data.success === true &&
            req.body &&
            req.body.numeroPedido &&
            String(data.numeroPedido || '') !== String(req.body.numeroPedido)
        ) {
            console.error('Apps Script no confirmó el número público del pedido; despliega la versión actualizada antes de aceptar nuevos pedidos.');
            return res.status(502).json({
                success: false,
                code: 'NUMERO_PEDIDO_NO_CONFIRMADO',
                error: 'Apps Script no confirmó el número del pedido. Verifica si quedó registrado antes de volver a enviarlo.'
            });
        }

        // ★ v4.0: el token FCM del cliente solo lo usa el servidor para avisarle;
        // no se entrega al domiciliario que toma el pedido.
        if (action === 'tomarPedido' && data && data.pedido) {
            req.fcmClienteTomado = data.pedido.fcmToken || '';
            delete data.pedido.fcmToken;
        }

        // ★ v2.4: si la llamada es anónima, se oculta la comisión de cada tienda
        // (dato comercial sensible). Usuarios con sesión sí la reciben.
        if (action === 'getTiendas' && !req.user && Array.isArray(data)) {
            data = data.map(t => {
                const copia = { ...t };
                delete copia.comision;
                return copia;
            });
        }

        res.json(data);

        if (!data.success) return;

        // ─────────────────────────────────────────────
        // EVENTOS SOCKET / PUSH (sin cambios funcionales)
        // ─────────────────────────────────────────────
        try {
            switch (action) {
                case 'crearPedido': {
                    const pedido = await obtenerPedidoPorId(data.id);
                    const numeroPedido = String(
                        (pedido && pedido.numeroPedido) || data.numeroPedido || req.body.numeroPedido || data.id
                    );
                    const resumenPedido = {
                        id: data.id,
                        numeroPedido,
                        clienteNombre: pedido?.clienteNombre || '',
                        total: pedido?.total || 0
                    };
                    io.to('admin_room').emit('nuevoPedido', {
                        pedido: resumenPedido,
                        mensaje: `Nuevo pedido #${numeroPedido}`
                    });
                    console.log(`📦 Emitido nuevoPedido #${data.id}`);

                    const fcmTokenCliente = req.body.fcmToken;
                    if (fcmTokenCliente) {
                        await enviarNotificacionFCM(
                            fcmTokenCliente,
                            '✅ Pedido Recibido',
                            `Tu pedido #${numeroPedido} ha sido confirmado por Domidelis.`,
                            { url: '/confirmacion.html', pedidoId: String(data.id), numeroPedido }
                        );
                    }

                    await enviarNotificacionAdminsFCM(
                        '🛒 ¡NUEVO PEDIDO!',
                        `Cliente: ${pedido?.clienteNombre || 'Desconocido'} - Total: $${parseInt(pedido?.total || 0).toLocaleString('es-CO')}`,
                        { url: '/admin.html', pedidoId: String(data.id), numeroPedido }
                    );

                    try {
                        let productos = [];
                        try { productos = JSON.parse((pedido && pedido.productosJson) || '[]'); } catch (e) { productos = []; }
                        const tiendaIds = [...new Set(productos.map(p => p.tiendaId).filter(Boolean))];

                        for (const tId of tiendaIds) {
                            io.to(`tienda_${tId}`).emit('nuevoPedidoTienda', {
                                pedido: resumenPedido,
                                mensaje: `Nuevo pedido #${numeroPedido}`
                            });
                            console.log(`📦 Emitido nuevoPedidoTienda → tienda_${tId}`);

                            if (!firestoreDb) continue;
                            const tokensTienda = await obtenerTokensFCM('tienda', [
                                ['tiendaId', 'in', [tId, String(tId), Number(tId)]]
                            ]);

                            if (tokensTienda.size > 0) {
                                console.log(`🔔 Enviando notificaciones push a tienda ID: ${tId} (${tokensTienda.size} dispositivos)...`);
                                
                                await Promise.all([...tokensTienda.keys()].map(tiendaToken =>
                                    enviarNotificacionFCM(
                                        tiendaToken,
                                        '🛍️ ¡Nuevo pedido para tu tienda!',
                                        `Has recibido el pedido #${numeroPedido}. Revisa los detalles en tu panel.`,
                                        { url: '/app-tiendas/index-tienda.html', pedidoId: String(data.id), numeroPedido }
                                    )
                                ));
                            } else {
                                console.log(`⚠️ No se encontraron tokens FCM registrados para la tienda ID: ${tId}`);
                            }
                        }
                    } catch (dbError) {
                        console.error("❌ Error tienda FCM:", dbError.message);
                    }

                    break;
                }

                case 'tomarPedido': {
                    if (!data || !data.success || data.idempotente) break;
                    const tomado = data.pedido || {};
                    const pid = String(tomado.id || req.body.pedidoId || '');
                    const numero = String(tomado.numeroPedido || pid);
                    const domiId = String(req.body.domiciliarioId || '');
                    io.emit('pedidoTomado', { pedidoId: pid, numeroPedido: numero, domiciliarioId: domiId });
                    io.to('admin_room').emit('pedidoTomadoAdmin', { pedidoId: pid, numeroPedido: numero, domiciliarioId: domiId });
                    if (req.fcmClienteTomado && firestoreDb) {
                        try {
                            await enviarNotificacionFCM(
                                req.fcmClienteTomado,
                                '🛵 Tu pedido ya tiene domiciliario',
                                `El pedido #${numero} ya va en camino a recogerse.`,
                                { url: '/confirmacion.html', pedidoId: pid, numeroPedido: numero }
                            );
                        } catch (error) {
                            console.error('❌ Push cliente (pedido tomado):', error.message);
                        }
                    }
                    break;
                }

                case 'soltarPedido': {
                    if (!data || !data.success) break;
                    io.emit('pedidoDisponible', { pedidoId: String(req.body.pedidoId || ''), motivo: 'liberado' });
                    break;
                }

                case 'actualizarEstado': {
                    const pedidoId = (req.body && req.body.pedidoId) || req.query.pedidoId;
                    const nuevoEstado = estadoActualizacion || (req.body && req.body.estado) || req.query.estado;
                    const pedidoActualizado = await obtenerPedidoPorId(pedidoId);
                    const numeroPedido = String((pedidoActualizado && pedidoActualizado.numeroPedido) || pedidoId);

                    io.emit('estadoActualizado', { pedidoId, numeroPedido, nuevoEstado });
                    console.log(`🔄 Emitido estadoActualizado #${pedidoId} → ${nuevoEstado}`);
                    const estadoNuevoMin = String(nuevoEstado || '').toLowerCase();
                    const estadoPrevioMin = String(data.estadoAnterior || '').toLowerCase();
                    if (data.success && estadoNuevoMin === 'listo' && estadoPrevioMin !== 'listo') {
                        // Ya se puede recoger: socket + push a domiciliarios
                        await notificarPedidosDisponibles(pedidoId, numeroPedido);
                    }

                    if (nuevoEstado === 'entregado') {
                        const payload = JSON.stringify({
                            title: '✅ Pedido entregado',
                            body: `Pedido #${numeroPedido} fue entregado`,
                            url: '/admin.html',
                            icon: '/assets/img/icon-192x192.png',
                            badge: '/assets/img/icon-192x192.png',
                            tag: `entregado-${pedidoId}-${Date.now()}`,
                            requireInteraction: false,
                            data: { url: '/admin.html', pedidoId, numeroPedido, tipo: 'entregado' }
                        });

                        for (const [endpoint, subData] of suscripciones) {
                            if (subData.rol !== 'admin') continue;
                            try {
                                await webpush.sendNotification(subData.subscription, payload);
                            } catch (error) {
                                if (error.statusCode === 410 || error.statusCode === 404) {
                                    suscripciones.delete(endpoint);
                                }
                            }
                        }
                    }

                    try {
                        const pedido = pedidoActualizado;
                        
                        if (pedido && pedido.fcmToken) {
                            let tituloNotif = '';
                            let cuerpoNotif = '';

                            if (nuevoEstado === 'en camino') {
                                tituloNotif = '🛵 ¡Tu pedido va en camino!';
                                cuerpoNotif = `El domiciliario ya lleva tu pedido #${numeroPedido}. ¡Prepárate para recibirlo!`;
                            } else if (nuevoEstado === 'entregado') {
                                tituloNotif = '🎉 ¡Pedido Entregado!';
                                cuerpoNotif = `Tu pedido #${numeroPedido} ha sido entregado con éxito. ¡Que lo disfrutes!`;
                            } else if (nuevoEstado === 'cancelado') {
                                tituloNotif = '❌ Pedido Cancelado';
                                cuerpoNotif = `Tu pedido #${numeroPedido} ha sido cancelado por el sistema.`;
                            }

                            if (tituloNotif && cuerpoNotif) {
                                console.log(`🔔 Enviando push de estado "${nuevoEstado}" al cliente del pedido #${pedidoId}...`);
                                await enviarNotificacionFCM(
                                    pedido.fcmToken,
                                    tituloNotif,
                                    cuerpoNotif,
                                    { url: '/confirmacion.html', pedidoId: String(pedidoId), numeroPedido, estado: nuevoEstado }
                                );
                            }
                        } else {
                            console.log(`⚠️ El pedido #${pedidoId} no cuenta con un fcmToken de cliente registrado.`);
                        }
                    } catch (fcmError) {
                        console.error("❌ Error enviando FCM de cambio de estado al cliente:", fcmError.message);
                    }

                    break;
                }

                case 'asignarDomiciliario': {
                    const pedidoId = (req.body && req.body.pedidoId) || req.query.pedidoId;
                    const domiciliarioId = (req.body && req.body.domiciliarioId) || req.query.domiciliarioId;

                    if (!pedidoId || !domiciliarioId) {
                        console.error('❌ Faltan parámetros para asignarDomiciliario');
                        break;
                    }

                    console.log(`🎯 ASIGNAR: pedido #${pedidoId} → domiciliario ${domiciliarioId}`);

                    const pedidoDetalle = await obtenerPedidoPorId(pedidoId);
                    const numeroPedido = String((pedidoDetalle && pedidoDetalle.numeroPedido) || pedidoId);
                    const mensaje = pedidoDetalle
                        ? `Pedido #${numeroPedido} asignado - ${pedidoDetalle.clienteNombre || ''}`
                        : `Pedido #${numeroPedido} asignado`;

                    const roomName = `domiciliario_${domiciliarioId}`;
                    const roomSockets = io.sockets.adapter.rooms.get(roomName);
                    console.log(`🏠 Room ${roomName}: ${roomSockets ? roomSockets.size : 0} socket(s)`);

                    io.to(roomName).emit('nuevoPedidoAsignado', {
                        pedidoId: String(pedidoId),
                        numeroPedido,
                        pedido: pedidoDetalle,
                        mensaje: mensaje
                    });
                    console.log(`✅ Socket emitido → ${roomName}`);

                    await enviarPushADomiciliario(domiciliarioId, pedidoId, pedidoDetalle);

                    io.emit('pedidoAsignado', {
                        pedidoId: String(pedidoId),
                        numeroPedido,
                        domiciliarioId: String(domiciliarioId)
                    });

                    break;
                }

                // ─────────────────────────────────────────
                // ★ v3.0 SOLICITUDES DE DOMICILIARIO
                // ─────────────────────────────────────────
                case 'crearSolicitud':
                case 'reenviarSolicitud': {
                    const solicitud = resumenSolicitudDomi(data.solicitud || {});
                    if (!solicitud || !solicitud.id) break;
                    const esReenvio = action === 'reenviarSolicitud';
                    const tituloDomi = esReenvio ? '🔁 Solicitud reenviada' : '🛵 ¡Nueva solicitud de domicilio!';
                    const mensajeDomi = textoSolicitudDomi(solicitud, 'Recoges en:');
                    const dataPush = {
                        url: '/domiciliario.html',
                        solicitudId: String(solicitud.id),
                        numeroPedido: String(solicitud.numeroPedido || ''),
                        tipo: 'solicitud-domi'
                    };

                    // Tiempo real: todos los domiciliarios + admin room + la tienda dueña
                    io.emit(esReenvio ? 'solicitudReenviada' : 'nuevaSolicitudDomiciliario', {
                        solicitud,
                        mensaje: mensajeDomi
                    });
                    io.to('admin_room').emit('nuevaSolicitudAdmin', {
                        solicitud,
                        mensaje: mensajeDomi,
                        reenvio: esReenvio
                    });
                    if (solicitud.tiendaId) {
                        io.to(`tienda_${solicitud.tiendaId}`).emit('solicitudTiendaActualizada', { solicitud });
                    }

                    // Push FCM: TODOS los domiciliarios (creación y reenvío) + admins
                    await enviarNotificacionDomiciliariosFCM(tituloDomi, mensajeDomi, dataPush);
                    await enviarNotificacionAdminsFCM(
                        esReenvio ? '🔁 Solicitud reenviada a domiciliarios' : '📋 Nueva solicitud de domiciliario',
                        mensajeDomi,
                        { url: '/admin.html', solicitudId: String(solicitud.id), tipo: 'solicitud-domi-admin' }
                    );
                    break;
                }

                case 'aceptarSolicitud':
                case 'asignarSolicitudAdmin': {
                    const solicitud = data.solicitud || {};
                    const pedidoId = (data.pedido && data.pedido.id) || solicitud.pedidoId;
                    const numeroPedido = String((data.pedido && data.pedido.numeroPedido) || solicitud.numeroPedido || pedidoId || '');
                    const domiciliarioId = (req.body && req.body.domiciliarioId) || req.query.domiciliarioId;
                    const esAsignacionAdmin = action === 'asignarSolicitudAdmin';

                    // Todos los paneles actualizan sus listas de solicitudes y pedidos
                    io.emit('solicitudAsignada', {
                        solicitudId: String(solicitud.id || ''),
                        pedidoId: String(pedidoId || ''),
                        numeroPedido,
                        domiciliarioId: String(domiciliarioId || ''),
                        tiendaId: solicitud.tiendaId,
                        tiendaNombre: solicitud.tiendaNombre || '',
                        valorDomicilio: solicitud.valorDomicilio || 0
                    });

                    // La tienda dueña se entera al instante (socket + FCM)
                    if (solicitud.tiendaId) {
                        io.to(`tienda_${solicitud.tiendaId}`).emit('solicitudTiendaActualizada', { solicitud });
                        try {
                            if (firestoreDb) {
                                const tokensTiendaSol = await obtenerTokensFCM('tienda', [
                                    ['tiendaId', 'in', [solicitud.tiendaId, String(solicitud.tiendaId), Number(solicitud.tiendaId)]]
                                ]);
                                await Promise.all([...tokensTiendaSol.keys()].map(tokenTienda =>
                                    enviarNotificacionFCM(
                                        tokenTienda,
                                        '✅ ¡Tu solicitud fue tomada!',
                                        `Un domiciliario aceptó la solicitud ${numeroPedido}. Revisa tu panel.`,
                                        { url: '/app-tiendas/index-tienda.html', pedidoId: String(pedidoId || ''), numeroPedido, tipo: 'solicitud-asignada' }
                                    )
                                ));
                            }
                        } catch (errorTiendaSol) {
                            console.error('❌ Error FCM tienda (solicitud asignada):', errorTiendaSol.message);
                        }
                    }

                    await enviarNotificacionAdminsFCM(
                        esAsignacionAdmin ? '🫱 Solicitud asignada por el admin' : '🛵 Solicitud tomada por un domiciliario',
                        `Solicitud ${numeroPedido} — ${solicitud.tiendaNombre || ''} ($${parseInt(solicitud.valorDomicilio || 0, 10).toLocaleString('es-CO')})`,
                        { url: '/admin.html', pedidoId: String(pedidoId || ''), numeroPedido, tipo: 'solicitud-asignada-admin' }
                    );

                    // Asignación manual del admin: el domiciliario elegido recibe
                    // el pedido por su room + push (mismo comportamiento que asignarDomiciliario)
                    if (esAsignacionAdmin && pedidoId && domiciliarioId) {
                        try {
                            const pedidoDetalle = await obtenerPedidoPorId(pedidoId);
                            io.to(`domiciliario_${domiciliarioId}`).emit('nuevoPedidoAsignado', {
                                pedidoId: String(pedidoId),
                                numeroPedido,
                                pedido: pedidoDetalle,
                                mensaje: `Solicitud ${numeroPedido} asignada por el admin`
                            });
                            await enviarPushADomiciliario(domiciliarioId, pedidoId, pedidoDetalle);
                        } catch (errorDomiSol) {
                            console.error('❌ Error notificando al domiciliario asignado:', errorDomiSol.message);
                        }
                    }
                    break;
                }

                case 'cancelarSolicitud': {
                    const solicitudIdCancelada = (req.body && req.body.solicitudId) || req.query.solicitudId;
                    io.emit('solicitudCancelada', { solicitudId: String(solicitudIdCancelada || '') });
                    io.to('admin_room').emit('solicitudCanceladaAdmin', { solicitudId: String(solicitudIdCancelada || '') });

                    // ★ v3.5: si la solicitud cancelada estaba TOMADA, el GAS también
                    // canceló el pedido derivado → avisar al domiciliario asignado
                    // (socket + push) para que no salga a recogerlo y su panel lo
                    // quite de la lista activa (los cancelados se filtran).
                    const pedidoCanceladoDomi = (data && data.pedido) ? data.pedido : null;
                    if (pedidoCanceladoDomi && pedidoCanceladoDomi.id) {
                        const numeroPedidoCancelado = String(pedidoCanceladoDomi.numeroPedido || pedidoCanceladoDomi.id);
                        io.emit('estadoActualizado', {
                            pedidoId: String(pedidoCanceladoDomi.id),
                            numeroPedido: numeroPedidoCancelado,
                            nuevoEstado: 'cancelado'
                        });
                        const idDomiCancelado = pedidoCanceladoDomi.domiciliarioId;
                        if (idDomiCancelado) {
                            try {
                                await enviarPushAUsuario(idDomiCancelado, 'domiciliario', {
                                    title: 'Domicilio cancelado por la tienda',
                                    body: `El pedido #${numeroPedidoCancelado} fue cancelado. No lo recojas.`,
                                    url: '/domiciliario.html',
                                    tipo: 'pedido-cancelado',
                                    pedidoId: String(pedidoCanceladoDomi.id),
                                    icon: '/assets/img/icon-192x192.png',
                                    badge: '/assets/img/icon-192x192.png',
                                    tag: `cancelado-domi-${pedidoCanceladoDomi.id}-${Date.now()}`,
                                    data: { url: '/domiciliario.html', pedidoId: String(pedidoCanceladoDomi.id), numeroPedido: numeroPedidoCancelado, tipo: 'pedido-cancelado' }
                                });
                            } catch (errorPushCancel) {
                                console.error('Error push domiciliario (domicilio cancelado):', errorPushCancel.message);
                            }
                        }
                    }
                    break;
                }
            }
        } catch (socketError) {
            console.error('❌ Error Socket/Push (no afecta al cliente):', socketError.message);
        }

    } catch (error) {
        console.error('❌ Error proxy:', error.message);
        if (!res.headersSent) {
            res.status(500).json({ success: false, error: error.message });
        }
    }
});

// ============================================
// SOCKET.IO — Conexiones y Rooms
// ============================================
io.on('connection', (socket) => {
    console.log(`🔗 Conectado: ${socket.id}`);

    socket.on('identificar', ({ rol, id, nombre }) => {
        if (!rol) return;

        socket.data.rol = rol;
        socket.data.id = id;
        socket.data.nombre = nombre || '';

        if (rol === 'domiciliario' && id) {
            socket.join(`domiciliario_${id}`);
            console.log(`✅ ${socket.id} → room domiciliario_${id}`);
        } else if (rol === 'admin') {
            socket.join('admin_room');
            console.log(`✅ ${socket.id} → room admin_room`);
        } else if (rol === 'tienda' && id) {
            socket.join(`tienda_${id}`);
            console.log(`✅ ${socket.id} → room tienda_${id}`);
        }

        if ((rol === 'admin' || rol === 'domiciliario') && id != null && id !== '') {
            const key = clavePresencia(rol, id);
            const prev = presencia.get(key) || {
                rol, id, nombre: nombre || '', estado: 'offline',
                lastSeen: Date.now(), sockets: new Set(), _offlineTimer: null
            };
            if (nombre) prev.nombre = nombre;
            prev.sockets.add(socket.id);
            prev.estado = 'online';
            prev.lastSeen = Date.now();
            if (prev._offlineTimer) {
                clearTimeout(prev._offlineTimer);
                prev._offlineTimer = null;
            }
            presencia.set(key, prev);
            emitirPresencia();
        }

        if (rol === 'admin') {
            socket.emit('presencia:lista', snapshotPresencia());
        }
    });

    socket.on('presencia:ping', () => {
        const { rol, id } = socket.data || {};
        if (!rol || id == null || id === '') return;
        const rec = presencia.get(clavePresencia(rol, id));
        if (!rec) return;
        rec.estado = 'online';
        rec.lastSeen = Date.now();
        presencia.set(clavePresencia(rol, id), rec);
        emitirPresencia();
    });

    socket.on('presencia:away', () => {
        const { rol, id } = socket.data || {};
        if (!rol || id == null || id === '') return;
        const rec = presencia.get(clavePresencia(rol, id));
        if (!rec || rec.sockets.size === 0) return;
        rec.estado = 'away';
        rec.lastSeen = Date.now();
        presencia.set(clavePresencia(rol, id), rec);
        emitirPresencia();
    });

    socket.on('disconnect', () => {
        console.log(`⚠️ Desconectado: ${socket.id}`);
        const { rol, id } = socket.data || {};
        if (!rol || id == null || id === '') return;
        const key = clavePresencia(rol, id);
        const rec = presencia.get(key);
        if (!rec) return;
        rec.sockets.delete(socket.id);
        if (rec.sockets.size === 0) {
            rec._offlineTimer = setTimeout(() => {
                if (rec.sockets.size === 0) {
                    rec.estado = 'offline';
                    rec.lastSeen = Date.now();
                    presencia.set(key, rec);
                    emitirPresencia();
                }
            }, 10000);
        }
        presencia.set(key, rec);
    });
});

app.get('/api/presencia', verificarToken, (req, res) => {
    if (!req.user || req.user.rol !== 'admin') {
        return res.status(403).json({ success: false, error: 'Solo admin' });
    }
    res.json({ success: true, presencia: snapshotPresencia() });
});

app.get('/api/suscripciones/estado', (req, res) => {
    const lista = Array.from(suscripciones.values()).map(s => ({
        usuarioId: s.usuarioId,
        rol: s.rol,
        fecha: s.fecha
    }));
    res.json({ total: suscripciones.size, suscripciones: lista });
});

const tiendaRoutes = require('./routes/tiendaRoutes');
app.use('/api/tienda', tiendaRoutes);
const trabajaRoutes = require('./routes/trabajaRoutes');
app.use('/api/trabaja', trabajaRoutes);
// ★ TEMA 2 — catálogo fresco:
const catalogoRoutes = require('./routes/catalogoRoutes');
app.use('/api/catalogo', catalogoRoutes);
// IA
const iaRoutes = require('./routes/iaRoutes');
app.use('/api/ia', iaRoutes);                         // ★ NUEVO

// ============================================
// INICIAR SERVIDOR
// ============================================
const PORT = process.env.PORT || 80;
server.listen(PORT, '0.0.0.0', () => {
    console.log('');
    console.log('═══════════════════════════════════════════════');
    console.log(`  🚀 Servidor en puerto ${PORT}`);
    console.log(`  📍 Local:   http://localhost:${PORT}`);
    console.log(`  🔧 Modo:    ${isDev ? 'DESARROLLO (frontend incluido)' : 'PRODUCCIÓN (solo API)'}`);
    console.log(`  🔐 Auth:    JWT Habilitado`);
    console.log(`  🛡️  v2.4:   Proxy por defecto cerrado + clave GAS`);
    console.log(`  📡 Push:    ${suscripciones.size} suscripciones Web Push`);
    console.log(`  🔥 Firebase: FCM Admin SDK Activo`);
    console.log('═══════════════════════════════════════════════');
    console.log('');
    if (isDev) {
        console.log('  ⏳ Abre otra terminal y ejecuta:');
        console.log('     ngrok http 80');
        console.log('');
    }
});
