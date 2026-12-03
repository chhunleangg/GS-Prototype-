/**
 * Sign-in through GSManagement (the company's user, role and attendance system).
 *
 * GSManagement owns usernames, passwords and permissions. We call its API from this server
 * (never from the browser): log in, read the user and their permissions from /api/Auth/me,
 * and keep its refresh token, encrypted, with our own session. Each time our session is
 * refreshed we refresh GSManagement's too, so a user who is disabled, deleted or loses a
 * permission there is signed out or loses it here within one access-token lifetime.
 */
import crypto from 'node:crypto';
import { env } from '../../config/env';
import { AppError, unauthenticated } from '../../lib/errors';

export interface GsmUser {
  id: number;
  userName: string;
  email: string;
  imageUrl: string | null;
  roles: string[];
  permissions: string[];
}

export interface GsmSession {
  user: GsmUser;
  /** GSManagement's refresh token (plain; encrypt with sealToken before storing). */
  refreshToken: string;
  /** GSManagement's access token (plain; encrypt with sealToken before storing). */
  accessToken: string;
  deviceId: string;
}

export const badCredentials = () => unauthenticated('Email or password is incorrect');

const unavailable = () =>
  new AppError(503, 'UPSTREAM_ERROR', 'The sign-in service is not reachable. Try again shortly.');

function url(path: string): string {
  return new URL(path, env.GSM_API_URL!.replace(/\/?$/, '/')).toString();
}

async function call(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url(path), {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(env.GSM_TIMEOUT_MS),
      headers: { Accept: 'application/json', ...init.headers },
    });
  } catch {
    throw unavailable();
  }
}

/** The value of one cookie GSManagement set on its response. */
function cookie(res: Response, name: string): string | null {
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(';');
    const eq = pair!.indexOf('=');
    if (pair!.slice(0, eq).trim() === name) {
      const v = pair!.slice(eq + 1).trim();
      if (v) return decodeURIComponent(v);
    }
  }
  return null;
}

/** Reads the user and their permissions with a GSManagement access token. */
async function me(accessToken: string): Promise<GsmUser> {
  const res = await call('api/Auth/me', {
    method: 'GET',
    headers: { Cookie: `access_token=${encodeURIComponent(accessToken)}` },
  });
  if (res.status === 401 || res.status === 403) throw unauthenticated();
  if (!res.ok) throw unavailable();
  const b = (await res.json()) as Partial<GsmUser>;
  if (typeof b.id !== 'number' || typeof b.email !== 'string') throw unavailable();
  return {
    id: b.id,
    userName: String(b.userName ?? ''),
    email: b.email,
    imageUrl: b.imageUrl ?? null,
    roles: Array.isArray(b.roles) ? b.roles.map(String) : [],
    permissions: Array.isArray(b.permissions) ? b.permissions.map(String) : [],
  };
}

/** The new tokens from a Login / RefreshToken response, then the user they belong to. */
async function sessionFrom(res: Response, deviceId: string): Promise<GsmSession> {
  const access = cookie(res, 'access_token');
  const refresh = cookie(res, 'refresh_token');
  if (!access || !refresh) throw unavailable();
  return { user: await me(access), refreshToken: refresh, accessToken: access, deviceId };
}

/** Checks an email and password with GSManagement (it signs in by email only). */
export async function login(identifier: string, password: string): Promise<GsmSession> {
  const deviceId = `grateful-${crypto.randomUUID()}`;
  const res = await call('api/Auth/Login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: identifier, password, deviceId }),
  });
  // 401 = wrong email / password, or a disabled account (GSManagement doesn't say which).
  if (res.status === 401 || res.status === 400) throw badCredentials();
  if (!res.ok) throw unavailable();
  return sessionFrom(res, deviceId);
}

/** Rotates a GSManagement refresh token; 401 = that session is over (revoked, expired, user disabled). */
export async function refresh(refreshToken: string, deviceId: string): Promise<GsmSession> {
  const res = await call('api/Auth/RefreshToken', {
    method: 'POST',
    headers: {
      Cookie: `refresh_token=${encodeURIComponent(refreshToken)}`,
      'X-Device-Id': deviceId,
    },
  });
  if (res.status === 401 || res.status === 403) throw unauthenticated();
  if (!res.ok) throw unavailable();
  return sessionFrom(res, deviceId);
}

/** Ends the GSManagement session too. Best effort: our own session is already revoked. */
export async function logout(refreshToken: string, deviceId: string): Promise<void> {
  try {
    await call('api/Auth/Logout', {
      method: 'POST',
      headers: {
        Cookie: `refresh_token=${encodeURIComponent(refreshToken)}`,
        'X-Device-Id': deviceId,
      },
    });
  } catch {
    /* GSManagement unreachable: its refresh token still expires on its own. */
  }
}

/* ---------- GSManagement refresh tokens at rest (AES-256-GCM) ---------- */

const key = () => crypto.createHash('sha256').update(env.GSM_TOKEN_KEY!).digest();

export function sealToken(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv, c.getAuthTag(), data]
    .map((x) => (typeof x === 'string' ? x : x.toString('base64url')))
    .join('.');
}

export function openToken(sealed: string): string | null {
  const [v, iv, tag, data] = sealed.split('.');
  if (v !== 'v1' || !iv || !tag || !data) return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/* ---------- Acting as the signed-in user (user, role and permission management) ---------- */

export interface GsmReply {
  status: number;
  body: unknown;
}

/**
 * Calls GSManagement with a user's own access token (as a Bearer header, which GSManagement
 * accepts without a CSRF token), so its permission checks (CreateUser, UpdateRole…) apply.
 */
export async function asUser(
  accessToken: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<GsmReply> {
  const res = await call(path, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}
