import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import {
  PERMISSIONS,
  ROLE_CODES,
  effectivePermissions,
  fromGsmPermissions,
  type Permission,
  type RoleCode,
  type SessionUser,
} from '@gs/shared';
import type { Request } from 'express';
import { db } from '../../db/client';
import { refreshTokens, roles, staffProfiles, users } from '../../db/schema';
import { env, gsmAuth } from '../../config/env';
import { audit } from '../../lib/audit';
import { unauthenticated } from '../../lib/errors';
import { hashToken, newRefreshToken, signAccessToken } from './tokens';
import * as gsm from './gsm';

// Used to keep the timing of "unknown email" equal to "wrong password".
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

async function loadSessionUser(userId: string): Promise<SessionUser | null> {
  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      fullName: users.fullName,
      avatarUrl: users.avatarUrl,
      isActive: users.isActive,
      role: roles.code,
      permissions: roles.permissions,
      permissionsAdd: users.permissionsAdd,
      permissionsRemove: users.permissionsRemove,
      gsmPermissions: users.gsmPermissions,
      clientIds: users.clientIds,
      clientScopes: users.clientScopes,
      jobTitle: staffProfiles.jobTitle,
    })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .leftJoin(staffProfiles, eq(staffProfiles.userId, users.id))
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .limit(1);
  if (!row || !row.isActive) return null;
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    avatarUrl: row.avatarUrl,
    jobTitle: row.jobTitle ?? null,
    role: row.role as RoleCode,
    // Through GSManagement: only what the user's GSManagement roles grant.
    permissions: gsmAuth
      ? PERMISSIONS.filter((p) => (row.gsmPermissions ?? []).includes(p))
      : effectivePermissions(row.permissions, row.permissionsAdd, row.permissionsRemove),
    clientIds: row.clientIds ?? null,
    clientScopes: row.clientScopes ?? {},
  };
}

export interface IssuedSession {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: SessionUser;
}

async function issueSession(
  user: SessionUser,
  familyId: string,
  req: Request,
  gsmSession?: gsm.GsmSession,
): Promise<IssuedSession & { refreshId: string }> {
  const { token, hash } = newRefreshToken();
  const refreshExpiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
  const [row] = await db
    .insert(refreshTokens)
    .values({
      userId: user.id,
      familyId,
      tokenHash: hash,
      expiresAt: refreshExpiresAt,
      userAgent: req.get('user-agent')?.slice(0, 300) ?? null,
      ip: req.ip ?? null,
      gsmRefreshToken: gsmSession ? gsm.sealToken(gsmSession.refreshToken) : null,
      gsmDeviceId: gsmSession?.deviceId ?? null,
      gsmAccessToken: gsmSession ? gsm.sealToken(gsmSession.accessToken) : null,
    })
    .returning({ id: refreshTokens.id });
  return {
    accessToken: signAccessToken(
      user.id,
      user.role,
      user.permissions,
      user.clientIds,
      user.clientScopes,
      familyId,
    ),
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
    refreshToken: token,
    refreshExpiresAt,
    user,
    refreshId: row!.id,
  };
}

export async function login(email: string, password: string, req: Request): Promise<IssuedSession> {
  if (gsmAuth) return gsmLogin(email, password, req);
  const [found] = await db
    .select({ id: users.id, passwordHash: users.passwordHash, isActive: users.isActive })
    .from(users)
    .where(and(sql`lower(${users.email}) = ${email.toLowerCase()}`, isNull(users.deletedAt)))
    .limit(1);

  const ok = await bcrypt.compare(password, found?.passwordHash ?? DUMMY_HASH);
  if (!found || !ok || !found.isActive) {
    await audit(
      db,
      {
        action: 'LOGIN_FAILED',
        entity: 'user',
        entityId: found?.id ?? null,
        after: { email },
        userId: found?.id ?? null,
      },
      req,
    );
    throw unauthenticated('Email or password is incorrect');
  }

  const user = await loadSessionUser(found.id);
  if (!user) throw unauthenticated('Email or password is incorrect');

  const session = await issueSession(user, crypto.randomUUID(), req);
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await audit(db, { action: 'LOGIN', entity: 'user', entityId: user.id, userId: user.id }, req);
  return session;
}

/**
 * Rotate a refresh token. If a token that was already rotated is presented again,
 * someone may have stolen it: revoke the whole family and force a new sign-in.
 */
export async function refresh(presented: string | undefined, req: Request): Promise<IssuedSession> {
  if (!presented) throw unauthenticated();
  const [row] = await db
    .select()
    .from(refreshTokens)
    .where(eq(refreshTokens.tokenHash, hashToken(presented)))
    .limit(1);
  if (!row) throw unauthenticated();

  if (row.revokedAt) {
    await revokeFamily(row.familyId);
    await audit(
      db,
      {
        action: 'TOKEN_REUSE',
        entity: 'refresh_token',
        entityId: row.familyId,
        userId: row.userId,
      },
      req,
    );
    throw unauthenticated('Your session was signed out for security. Sign in again.');
  }
  if (row.expiresAt.getTime() <= Date.now())
    throw unauthenticated('Your session has expired. Sign in again.');

  if (!gsmAuth && !(await loadSessionUser(row.userId))) throw unauthenticated();

  // Revoke-then-issue; the conditional update guarantees only one concurrent refresh wins.
  const revoked = await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.id, row.id), isNull(refreshTokens.revokedAt)))
    .returning({ id: refreshTokens.id });
  if (!revoked.length) throw unauthenticated();

  let gsmSession: gsm.GsmSession | undefined;
  if (gsmAuth) {
    // Renew the GSManagement session behind ours: it fails once the user is disabled,
    // deleted or signed out there, and brings their current permissions.
    const plain = row.gsmRefreshToken ? gsm.openToken(row.gsmRefreshToken) : null;
    if (!plain || !row.gsmDeviceId) throw unauthenticated('Sign in again.');
    try {
      gsmSession = await gsm.refresh(plain, row.gsmDeviceId);
    } catch (err) {
      await revokeFamily(row.familyId);
      throw err;
    }
    await syncGsmUser(gsmSession.user, req);
  }
  const user = await loadSessionUser(row.userId);
  if (!user) {
    if (gsmSession) await gsm.logout(gsmSession.refreshToken, gsmSession.deviceId);
    throw unauthenticated();
  }

  const session = await issueSession(user, row.familyId, req, gsmSession);
  await db
    .update(refreshTokens)
    .set({ replacedById: session.refreshId })
    .where(eq(refreshTokens.id, row.id));
  return session;
}

export async function logout(presented: string | undefined, req: Request): Promise<void> {
  if (!presented) return;
  const [row] = await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.tokenHash, hashToken(presented)), isNull(refreshTokens.revokedAt)))
    .returning({
      userId: refreshTokens.userId,
      familyId: refreshTokens.familyId,
      gsmRefreshToken: refreshTokens.gsmRefreshToken,
      gsmDeviceId: refreshTokens.gsmDeviceId,
    });
  if (row) {
    await endGsmSession(row);
    await revokeFamily(row.familyId);
    await audit(
      db,
      { action: 'LOGOUT', entity: 'user', entityId: row.userId, userId: row.userId },
      req,
    );
  }
}

/** Revokes every live token of a session family, and the GSManagement sessions behind them. */
async function revokeFamily(familyId: string): Promise<void> {
  const rows = await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)))
    .returning({
      gsmRefreshToken: refreshTokens.gsmRefreshToken,
      gsmDeviceId: refreshTokens.gsmDeviceId,
    });
  await Promise.all(rows.map(endGsmSession));
}

async function endGsmSession(row: {
  gsmRefreshToken: string | null;
  gsmDeviceId: string | null;
}): Promise<void> {
  if (!gsmAuth || !row.gsmRefreshToken || !row.gsmDeviceId) return;
  const plain = gsm.openToken(row.gsmRefreshToken);
  if (plain) await gsm.logout(plain, row.gsmDeviceId);
}

/* ---------- Sign-in through GSManagement ---------- */

/** GSManagement role names ("Customs Broker", "admin") that match one of ours, in our order. */
function roleFromGsm(roleNames: string[]): RoleCode | null {
  const names = new Set(
    roleNames.map((r) =>
      r
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, '_'),
    ),
  );
  return ROLE_CODES.find((c) => names.has(c)) ?? null;
}

async function roleId(code: RoleCode): Promise<string> {
  const [r] = await db.select({ id: roles.id }).from(roles).where(eq(roles.code, code)).limit(1);
  if (!r) throw new Error(`Role ${code} is missing; run the seed.`);
  return r.id;
}

/**
 * Finds (or creates) our account for a GSManagement user and copies their permissions and,
 * when a GSManagement role has one of our role names, the role. Links an existing account
 * with the same email the first time. Returns our user id.
 */
async function syncGsmUser(g: gsm.GsmUser, req: Request): Promise<string> {
  const permissions: Permission[] = fromGsmPermissions(g.permissions);
  const role = roleFromGsm(g.roles);
  const set = {
    gsmPermissions: permissions,
    ...(role ? { roleId: await roleId(role) } : {}),
    updatedAt: new Date(),
  };

  const [linked] = await db
    .update(users)
    .set(set)
    .where(and(eq(users.gsmUserId, g.id), isNull(users.deletedAt)))
    .returning({ id: users.id });
  if (linked) return linked.id;

  // Removed here: GSManagement may still know them, but they don't get back in this way.
  const [removed] = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        isNotNull(users.deletedAt),
        sql`(${users.gsmUserId} = ${g.id} OR lower(${users.email}) = ${g.email.toLowerCase()})`,
      ),
    )
    .limit(1);
  if (removed) throw gsm.badCredentials();

  const [byEmail] = await db
    .update(users)
    .set({ ...set, gsmUserId: g.id })
    .where(
      and(
        sql`lower(${users.email}) = ${g.email.toLowerCase()}`,
        isNull(users.gsmUserId),
        isNull(users.deletedAt),
      ),
    )
    .returning({ id: users.id });
  if (byEmail) {
    await audit(
      db,
      {
        action: 'UPDATE',
        entity: 'user',
        entityId: byEmail.id,
        userId: byEmail.id,
        after: { gsmUserId: g.id },
      },
      req,
    );
    return byEmail.id;
  }

  const [created] = await db
    .insert(users)
    .values({
      email: g.email,
      fullName: g.userName || g.email,
      // Never matches: the password lives in GSManagement.
      passwordHash: '!gsm',
      roleId: await roleId(role ?? 'VIEWER'),
      gsmUserId: g.id,
      gsmPermissions: permissions,
    })
    .returning({ id: users.id });
  await audit(
    db,
    {
      action: 'CREATE',
      entity: 'user',
      entityId: created!.id,
      userId: created!.id,
      after: { email: g.email, gsmUserId: g.id, role: role ?? 'VIEWER' },
    },
    req,
  );
  return created!.id;
}

async function gsmLogin(
  identifier: string,
  password: string,
  req: Request,
): Promise<IssuedSession> {
  let g: gsm.GsmSession;
  try {
    g = await gsm.login(identifier, password);
  } catch (err) {
    if ((err as { status?: number }).status === 401)
      await audit(
        db,
        {
          action: 'LOGIN_FAILED',
          entity: 'user',
          entityId: null,
          after: { email: identifier },
          userId: null,
        },
        req,
      );
    throw err;
  }
  const userId = await syncGsmUser(g.user, req).catch(async (err) => {
    await gsm.logout(g.refreshToken, g.deviceId);
    throw err;
  });
  // Deactivated here (Staff Management) still blocks, whatever GSManagement says.
  const user = await loadSessionUser(userId);
  if (!user) {
    await gsm.logout(g.refreshToken, g.deviceId);
    await audit(
      db,
      {
        action: 'LOGIN_FAILED',
        entity: 'user',
        entityId: userId,
        after: { email: identifier },
        userId,
      },
      req,
    );
    throw gsm.badCredentials();
  }
  const session = await issueSession(user, crypto.randomUUID(), req, g);
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await audit(db, { action: 'LOGIN', entity: 'user', entityId: user.id, userId: user.id }, req);
  return session;
}

export async function me(userId: string): Promise<SessionUser> {
  const user = await loadSessionUser(userId);
  if (!user) throw unauthenticated();
  return user;
}

/* ---------- My profile ---------- */

export async function updateOwnName(
  userId: string,
  fullName: string,
  req: Request,
): Promise<SessionUser> {
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select({ fullName: users.fullName })
      .from(users)
      .where(eq(users.id, userId));
    await tx.update(users).set({ fullName, updatedAt: new Date() }).where(eq(users.id, userId));
    await audit(
      tx,
      { action: 'UPDATE', entity: 'user', entityId: userId, before, after: { fullName } },
      req,
    );
  });
  return me(userId);
}

/** Sets (or, with null, removes) my profile picture. */
export async function setOwnAvatar(
  userId: string,
  avatarUrl: string | null,
  req: Request,
): Promise<SessionUser> {
  await db.transaction(async (tx) => {
    await tx.update(users).set({ avatarUrl, updatedAt: new Date() }).where(eq(users.id, userId));
    await audit(
      tx,
      { action: 'UPDATE', entity: 'user', entityId: userId, after: { avatarUrl } },
      req,
    );
  });
  return me(userId);
}

/** True when the URL is someone's current avatar (the public avatar route serves only those). */
export async function isAvatar(url: string): Promise<boolean> {
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.avatarUrl, url), isNull(users.deletedAt)))
    .limit(1);
  return !!row;
}
