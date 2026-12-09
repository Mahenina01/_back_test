import { createHash, randomUUID } from 'node:crypto';
import { ensureDatabase, query, rlsStatus, withTenant } from '../server/db.js';
import { claimIncubator } from '../server/claim.js';
import { addDefaultProfiles } from '../server/defaultProfiles.js';
import { gatewaySync } from '../server/gateway.js';
import { handleUserRoute } from '../server/userRoutes.js';
import {
  createAccessToken,
  hashPassword,
  readAccessToken,
  verifyPassword,
} from '../server/security.js';
import { ApiError } from '../server/validation.js';

let rateLimitCleanupCount = 0;

function send(res, statusCode, payload) {
  res.statusCode = statusCode;
  if (statusCode === 204) {
    res.end();
    return;
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function requestPath(req) {
  const url = new URL(req.url || '/', 'https://vercel.invalid');
  const rewrittenPath = url.searchParams.get('path');
  const pathname = rewrittenPath
    ? `/${rewrittenPath.replace(/^\/+|\/+$/g, '')}`
    : url.pathname.replace(/^\/api(?=\/|$)/, '') || '/';
  return { pathname, searchParams: url.searchParams };
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      throw new ApiError(400, 'Corps JSON invalide.');
    }
  }
  return {};
}

function safeUser(row) {
  return { id: row.id, name: row.name, email: row.email, role: row.role };
}

async function authenticatedUser(req) {
  const claims = readAccessToken(req.headers.authorization);
  if (!claims) throw new ApiError(401, 'Session invalide ou expirée.');

  const result = await query(
    'SELECT id, name, email, role FROM app_users WHERE id = $1',
    [claims.sub],
  );
  if (!result.rows[0]) throw new ApiError(401, 'Compte introuvable.');
  return safeUser(result.rows[0]);
}

function validEmail(value) {
  return typeof value === 'string'
    && value.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function enforceAuthRateLimit(req, action, limit) {
  const forwardedFor = req.headers['x-forwarded-for'];
  const ip = String(req.headers['x-real-ip'] || forwardedFor || 'unknown')
    .split(',')[0]
    .trim();
  const key = createHash('sha256').update(`${action}:${ip}`).digest('hex');
  const result = await query(
    `INSERT INTO auth_rate_limits (bucket_key, window_started_at, attempt_count)
     VALUES ($1, NOW(), 1)
     ON CONFLICT (bucket_key) DO UPDATE
       SET window_started_at = CASE
             WHEN auth_rate_limits.window_started_at < NOW() - INTERVAL '15 minutes'
             THEN NOW() ELSE auth_rate_limits.window_started_at
           END,
           attempt_count = CASE
             WHEN auth_rate_limits.window_started_at < NOW() - INTERVAL '15 minutes'
             THEN 1 ELSE auth_rate_limits.attempt_count + 1
           END
     RETURNING attempt_count`,
    [key],
  );
  if (result.rows[0].attempt_count > limit) {
    throw new ApiError(429, 'Trop de tentatives. Réessayez dans 15 minutes.');
  }
  rateLimitCleanupCount += 1;
  if (rateLimitCleanupCount >= 100) {
    rateLimitCleanupCount = 0;
    await query("DELETE FROM auth_rate_limits WHERE window_started_at < NOW() - INTERVAL '1 day'");
  }
}

export default async function handler(req, res) {
  const allowedOrigin = process.env.APP_ORIGIN?.replace(/\/$/, '');
  const requestOrigin = req.headers.origin;
  const developmentOrigin = ['http://localhost:5173', 'http://127.0.0.1:5173'];
  const allowedOrigins = [allowedOrigin, ...developmentOrigin].filter(Boolean);

  if (requestOrigin && allowedOrigins.includes(requestOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Device-Id, X-Device-Key');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    send(res, 204);
    return;
  }

  const { pathname, searchParams } = requestPath(req);
  try {
    if (pathname === '/health' && req.method === 'GET') {
      await ensureDatabase();
      await query('SELECT 1');
      // rls = 'bypassed' signale un rôle de connexion qui ignorerait l'isolation.
      send(res, 200, { status: 'ok', rls: await rlsStatus() });
      return;
    }

    if (pathname === '/auth/register' && req.method === 'POST') {
      await enforceAuthRateLimit(req, 'register', 5);
      const body = await readBody(req);
      const name = String(body.full_name ?? body.name ?? '').trim();
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = body.password;
      if (name.length < 2 || name.length > 100 || !validEmail(email)
        || typeof password !== 'string' || password.length < 8 || password.length > 200) {
        throw new ApiError(400, 'Nom, adresse e-mail ou mot de passe invalide (8 caractères minimum).');
      }

      // Compte et profils d'incubation par défaut, dans la même transaction.
      const userId = randomUUID();
      const passwordHash = await hashPassword(password);
      const created = await withTenant(userId, async (db, account) => {
        await addDefaultProfiles(db, userId);
        return account;
      }, async (db) => (await db.query(
        `INSERT INTO app_users (id, name, email, password_hash, role)
         VALUES ($1, $2, $3, $4, 'user')
         RETURNING id, name, email, role`,
        [userId, name, email, passwordHash],
      )).rows[0]);
      send(res, 201, { user: safeUser(created) });
      return;
    }

    if (pathname === '/auth/login' && req.method === 'POST') {
      await enforceAuthRateLimit(req, 'login', 10);
      const body = await readBody(req);
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = body.password;
      if (!validEmail(email) || typeof password !== 'string') {
        throw new ApiError(400, 'Adresse e-mail ou mot de passe invalide.');
      }
      const result = await query(
        'SELECT id, name, email, role, password_hash FROM app_users WHERE email = $1',
        [email],
      );
      const account = result.rows[0];
      if (!account || !(await verifyPassword(password, account.password_hash))) {
        throw new ApiError(401, 'Adresse e-mail ou mot de passe incorrect.');
      }
      const user = safeUser(account);
      send(res, 200, { user, access_token: createAccessToken(user) });
      return;
    }

    if (pathname === '/auth/logout' && req.method === 'POST') {
      send(res, 204);
      return;
    }

    if (pathname === '/auth/me' && req.method === 'GET') {
      send(res, 200, { user: await authenticatedUser(req) });
      return;
    }


    // ---- Passerelle MASTER (authentifiée par sa propre clé) ----
    if (pathname === '/gateway/sync' && req.method === 'POST') {
      // Une couveuse encore sans compte se présente seule : limite de débit
      // sur les nouvelles présentations uniquement.
      send(res, 200, await gatewaySync(req, await readBody(req), {
        beforeRegister: () => enforceAuthRateLimit(req, 'gateway-register', 30),
      }));
      return;
    }
    // Anciennes routes « un ESP = une couveuse » à clé globale partagée :
    // retirées car elles permettaient à tout porteur de la clé d'écrire
    // dans n'importe quelle couveuse de n'importe quel compte.
    if (/^\/incubators\/[^/]+\/(telemetry\/readings|commands\/pending|commands\/[^/]+\/ack)$/.test(pathname)
      && (req.method === 'POST' || pathname.endsWith('/pending'))
      && req.headers['x-device-key']) {
      throw new ApiError(410, 'API appareil remplacée par /gateway/sync : mettez à jour le firmware.');
    }

    // ---- Application web : toujours dans le contexte du compte connecté ----
    const user = await authenticatedUser(req);
    // Ajout d'une couveuse par son numéro : lit la liste d'attente (hors
    // locataire) puis l'enregistre dans ce compte. Limité contre les essais en série.
    if (pathname === '/devices/claim' && req.method === 'POST') {
      await enforceAuthRateLimit(req, 'claim', 20);
      const [statusCode, payload] = await claimIncubator(user, await readBody(req));
      send(res, statusCode, payload);
      return;
    }
    const body = ['POST', 'PUT'].includes(req.method) ? await readBody(req) : {};
    const [statusCode, payload] = await withTenant(user.id, (db) => handleUserRoute({
      db, user, pathname, method: req.method, body, searchParams,
    }));
    send(res, statusCode, payload);
  } catch (error) {
    if (error.code === '23505') {
      send(res, 409, {
        detail: error.constraint === 'app_users_email_key'
          ? 'Cette adresse e-mail est déjà utilisée.'
          : 'Conflit avec une opération en cours. Réessayez.',
      });
      return;
    }
    if (error.code === '23503') {
      send(res, 409, { detail: 'Élément encore utilisé par une autre donnée.' });
      return;
    }
    if (error.code === '42501') {
      send(res, 403, { detail: 'Accès refusé.' });
      return;
    }
    if (error.code === '22P02') {
      send(res, 400, { detail: 'Identifiant ou valeur invalide.' });
      return;
    }
    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
    if (statusCode >= 500) console.error('Erreur API:', error);
    send(res, statusCode, {
      detail: statusCode >= 500 && statusCode !== 501 && statusCode !== 503
        ? 'Service API indisponible. Vérifiez la configuration du backend.'
        : error.message,
    });
  }
}
