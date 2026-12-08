import {
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';

const scrypt = (password, salt, length) =>
  new Promise((resolve, reject) => {
    scryptCallback(password, salt, length, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function verifyPassword(password, storedHash) {
  const [saltHex, keyHex] = String(storedHash).split(':');
  if (!saltHex || !keyHex) return false;

  const expected = Buffer.from(keyHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    const error = new Error('JWT_SECRET doit contenir au moins 32 caractères.');
    error.statusCode = 503;
    throw error;
  }
  return secret;
}

export function createAccessToken(user) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    sub: user.id,
    iat: now,
    exp: now + 60 * 60 * 8,
  })).toString('base64url');
  const content = `${header}.${payload}`;
  const signature = createHmac('sha256', getJwtSecret()).update(content).digest('base64url');
  return `${content}.${signature}`;
}

export function readAccessToken(authorization) {
  const [scheme, token] = String(authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return null;

  try {
    const [header, payload, signature] = token.split('.');
    if (!header || !payload || !signature) return null;

    const content = `${header}.${payload}`;
    // Comparaison sur la forme base64url canonique : un décodage tolérant
    // accepterait des signatures modifiées dans les bits de remplissage.
    const expected = Buffer.from(createHmac('sha256', getJwtSecret()).update(content).digest('base64url'));
    const actual = Buffer.from(signature);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!claims.sub || !Number.isInteger(claims.exp) || claims.exp <= Date.now() / 1000) return null;
    return claims;
  } catch {
    return null;
  }
}
