export const ADMIN_SESSION_COOKIE = 'ifaqa_admin_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const FIREBASE_PROJECT_ID =
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'ifaqa-herbal-remedies';
const GOOGLE_SECURETOKEN_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const globalJwkCache = globalThis as typeof globalThis & {
  __ifaqaGoogleJwks?: { keys: Record<string, JsonWebKey>; expiresAt: number };
};

function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function base64UrlToUint8Array(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseJwtJson<T>(segment: string): T | null {
  try {
    const bytes = base64UrlToUint8Array(segment);
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

async function computeHmacHex(message: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function getGoogleJwks(): Promise<Record<string, JsonWebKey>> {
  const now = Date.now();
  if (globalJwkCache.__ifaqaGoogleJwks && globalJwkCache.__ifaqaGoogleJwks.expiresAt > now) {
    return globalJwkCache.__ifaqaGoogleJwks.keys;
  }

  const res = await fetch(GOOGLE_SECURETOKEN_JWKS_URL, {
    method: 'GET',
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return {};

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = (maxAgeMatch ? Number(maxAgeMatch[1]) : 300) * 1000;

  const data = (await res.json()) as { keys?: Array<JsonWebKey & { kid?: string }> };
  const map: Record<string, JsonWebKey> = {};
  for (const k of data.keys || []) {
    if (k.kid) map[k.kid] = k;
  }
  globalJwkCache.__ifaqaGoogleJwks = { keys: map, expiresAt: now + maxAgeMs };
  return map;
}

export interface VerifiedFirebaseJwtClaims {
  uid: string;
  adminClaim: boolean;
}

export async function verifyFirebaseIdTokenJwt(
  idToken: string
): Promise<VerifiedFirebaseJwtClaims | null> {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerSeg, payloadSeg, sigSeg] = parts;

  const header = parseJwtJson<{ alg?: string; kid?: string }>(headerSeg);
  const payload = parseJwtJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    admin?: boolean;
  }>(payloadSeg);

  if (!header || header.alg !== 'RS256' || !header.kid || !payload) return null;
  if (payload.aud !== FIREBASE_PROJECT_ID) return null;
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
  if (!payload.sub || typeof payload.sub !== 'string') return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;

  try {
    const jwks = await getGoogleJwks();
    const jwk = jwks[header.kid];
    if (!jwk) return null;

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = base64UrlToUint8Array(sigSeg);
    const dataBytes = new TextEncoder().encode(`${headerSeg}.${payloadSeg}`);
    const ok = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      sigBytes.buffer as ArrayBuffer,
      dataBytes
    );
    if (!ok) return null;
    return {
      uid: payload.sub,
      adminClaim: payload.admin === true,
    };
  } catch {
    return null;
  }
}

async function verifyFirebaseJwtEdge(idToken: string): Promise<boolean> {
  return Boolean(await verifyFirebaseIdTokenJwt(idToken));
}

export async function issueAdminSessionValue(uid: string, idToken: string): Promise<string> {
  const secret = (process.env.ADMIN_SESSION_SECRET || '').trim();
  if (secret) {
    const expMs = Date.now() + SESSION_TTL_MS;
    const base = `v1.${uid}.${expMs}`;
    const sig = await computeHmacHex(base, secret);
    return `${base}.${sig}`;
  }
  return `v2fb.${idToken}`;
}

export async function verifyAdminSessionValue(raw: string | undefined): Promise<boolean> {
  if (!raw || typeof raw !== 'string') return false;

  if (raw.startsWith('v1.')) {
    const secret = (process.env.ADMIN_SESSION_SECRET || '').trim();
    if (!secret) return false;
    const parts = raw.split('.');
    if (parts.length !== 4) return false;
    const [, uid, expStr, sigHex] = parts;
    const expMs = Number(expStr);
    if (!uid || !Number.isFinite(expMs) || expMs <= Date.now()) return false;
    const expected = await computeHmacHex(`v1.${uid}.${expStr}`, secret);
    return timingSafeEqualHex(expected, sigHex);
  }

  if (raw.startsWith('v2fb.')) {
    const idToken = raw.slice(5);
    return verifyFirebaseJwtEdge(idToken);
  }

  return false;
}
