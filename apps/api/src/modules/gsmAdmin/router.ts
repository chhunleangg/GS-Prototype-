/**
 * Users, roles and permissions, managed in GSManagement from our Staff Management page.
 *
 * Each request is sent to GSManagement as the signed-in user (with the access token of their
 * GSManagement session, kept encrypted with our session), so GSManagement decides what they
 * may do with its own permissions: ViewUser, CreateUser, UpdateRole… Only the routes below
 * are passed on, with their bodies checked first.
 */
import { Router, type Request, type Response } from 'express';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { gsmRoleInputSchema, gsmUserCreateSchema, gsmUserUpdateSchema } from '@gs/shared';
import { db } from '../../db/client';
import { refreshTokens, users } from '../../db/schema';
import { gsmAuth } from '../../config/env';
import {
  AppError,
  businessRule,
  conflict,
  forbidden,
  notFound,
  unauthenticated,
} from '../../lib/errors';
import { parse } from '../../lib/validate';
import { requireAuth } from '../../middleware/auth';
import * as gsm from '../auth/gsm';

export const gsmAdminRouter = Router();
gsmAdminRouter.use(requireAuth, (_req, _res, next) =>
  next(gsmAuth ? undefined : notFound('GSManagement sign-in is not turned on, so this')),
);

/** The GSManagement access token of the signed-in user's current session. */
async function accessToken(req: Request): Promise<string> {
  const { userId, sessionId } = req.auth!;
  if (!sessionId) throw unauthenticated('Sign in again.');
  const [row] = await db
    .select({ token: refreshTokens.gsmAccessToken })
    .from(refreshTokens)
    .where(
      and(
        eq(refreshTokens.userId, userId),
        eq(refreshTokens.familyId, sessionId),
        isNull(refreshTokens.revokedAt),
      ),
    )
    .orderBy(desc(refreshTokens.createdAt))
    .limit(1);
  const plain = row?.token ? gsm.openToken(row.token) : null;
  if (!plain) throw unauthenticated('Sign in again.');
  return plain;
}

async function myGsmId(req: Request): Promise<number | null> {
  const [u] = await db
    .select({ gsmUserId: users.gsmUserId })
    .from(users)
    .where(eq(users.id, req.auth!.userId));
  return u?.gsmUserId ?? null;
}

/** GSManagement's error text: { error }, { message }, or ASP.NET validation { errors }. */
function message(body: unknown, fallback: string): string {
  if (typeof body === 'string' && body.trim()) return body.slice(0, 300);
  if (body && typeof body === 'object') {
    const b = body as { error?: unknown; message?: unknown; errors?: Record<string, unknown> };
    if (typeof b.error === 'string') return b.error;
    if (typeof b.message === 'string') return b.message;
    if (b.errors && typeof b.errors === 'object') {
      const first = Object.values(b.errors).flat()[0];
      if (typeof first === 'string') return first;
    }
  }
  return fallback;
}

async function relay(
  req: Request,
  res: Response,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<void> {
  const r = await gsm.asUser(await accessToken(req), method, path, body);
  if (r.status >= 200 && r.status < 300) {
    if (r.status === 204 || r.body === null) res.status(204).end();
    else res.status(r.status === 201 ? 201 : 200).json(r.body);
    return;
  }
  // 401: our session's GSManagement token is stale or the user was disabled there. The web
  // app refreshes our session on 401 (which renews GSManagement's) and tries once more.
  if (r.status === 401) throw unauthenticated('Your session has expired. Sign in again.');
  if (r.status === 403)
    throw forbidden(
      "Your GSManagement roles don't allow this. Ask an Admin to add the permission.",
    );
  if (r.status === 404)
    throw new AppError(404, 'NOT_FOUND', message(r.body, 'Not found in GSManagement'));
  if (r.status === 409) throw conflict(message(r.body, 'That already exists in GSManagement'));
  if (r.status === 400 || r.status === 422)
    throw businessRule(message(r.body, 'GSManagement refused this change'));
  throw new AppError(
    502,
    'UPSTREAM_ERROR',
    'GSManagement could not complete this. Try again shortly.',
  );
}

const idParam = z.object({ id: z.coerce.number().int().positive() });
const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  search: z.string().trim().max(100).optional(),
});
const qs = (q: z.infer<typeof listQuery>) =>
  new URLSearchParams({
    pageNumber: String(q.page),
    pageSize: String(q.pageSize),
    ...(q.search ? { searchTerm: q.search } : {}),
  }).toString();
const id = (req: Request) => parse(idParam, req.params).id;

/* Users */
gsmAdminRouter.get('/users', (req, res) =>
  relay(req, res, 'GET', `api/User?${qs(parse(listQuery, req.query))}`),
);
gsmAdminRouter.get('/users/:id', (req, res) => relay(req, res, 'GET', `api/User/${id(req)}`));
gsmAdminRouter.post('/users', (req, res) =>
  relay(req, res, 'POST', 'api/User', parse(gsmUserCreateSchema, req.body)),
);
gsmAdminRouter.put('/users/:id', async (req, res) => {
  const target = id(req);
  const input = parse(gsmUserUpdateSchema, req.body);
  if (target === (await myGsmId(req))) {
    // GSManagement doesn't stop this, and it would lock the person out of managing anyone.
    const now = await gsm.asUser(await accessToken(req), 'GET', `api/User/${target}`);
    const current = new Set(
      ((now.body as { roles?: { id: number }[] } | null)?.roles ?? []).map((r) => r.id),
    );
    const next = new Set(input.roleIds);
    const sameRoles = current.size === next.size && [...current].every((r) => next.has(r));
    if (!input.isActive || !sameRoles)
      throw businessRule("You can't change your own roles or disable yourself. Ask another Admin.");
  }
  await relay(req, res, 'PUT', `api/User/${target}`, input);
});
gsmAdminRouter.delete('/users/:id', async (req, res) => {
  if (id(req) === (await myGsmId(req))) throw businessRule("You can't delete your own account.");
  await relay(req, res, 'DELETE', `api/User/${id(req)}`);
});

/* Roles */
gsmAdminRouter.get('/roles', (req, res) =>
  relay(req, res, 'GET', `api/Role?${qs(parse(listQuery, req.query))}`),
);
gsmAdminRouter.get('/roles/:id', (req, res) => relay(req, res, 'GET', `api/Role/${id(req)}`));
gsmAdminRouter.post('/roles', (req, res) =>
  relay(req, res, 'POST', 'api/Role', parse(gsmRoleInputSchema, req.body)),
);
gsmAdminRouter.put('/roles/:id', (req, res) =>
  relay(req, res, 'PUT', `api/Role/${id(req)}`, parse(gsmRoleInputSchema, req.body)),
);
gsmAdminRouter.delete('/roles/:id', (req, res) => relay(req, res, 'DELETE', `api/Role/${id(req)}`));

/* Permissions (read-only: they come from GSManagement's code) */
gsmAdminRouter.get('/permissions', (req, res) => relay(req, res, 'GET', 'api/permissions'));
