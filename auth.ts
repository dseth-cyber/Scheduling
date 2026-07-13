/**
 * auth.ts — JWT issuance/verification + role middleware (P2.1).
 *
 * Standalone for now: there is no reachable ERP Identity Service from this
 * project yet, so server.ts's POST /api/auth/login checks a local `users`
 * table (db/migrations/004_users.sql) and signs its own tokens here.
 *
 * Designed to be swapped later with minimal blast radius: requireAuth() only
 * cares that the token verifies and decodes to { sub, username, role } — when
 * the real Identity Service is wired in, only two things change: (1) the
 * login endpoint is deleted (the frontend redirects to the Identity Service's
 * login instead), and (2) verifyToken() below points at the Identity
 * Service's signing key (e.g. JWKS) instead of a shared HS256 secret. Every
 * route's requireAuth/requireRole usage is untouched.
 */
import jwt, { JwtPayload } from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction, RequestHandler } from 'express';

// Hierarchy: superadmin > admin > planner > viewer. Each tier can do
// everything the tier below it can (additive, not disjoint):
//   - planner:    scheduling mutations (jobs/machines/downtime/schedule)
//   - admin:      planner rights + manage planner/viewer accounts only
//                 (cannot touch admin/superadmin accounts — see
//                 canManageTarget()/canAssignRole() in server.ts, prevents
//                 an admin from creating or elevating a peer/superior)
//   - superadmin: admin rights + manage EVERY account including other
//                 admins/superadmins
// See server.ts's requireRole() call sites and the /api/users handlers.
export type Role = 'superadmin' | 'admin' | 'planner' | 'viewer';
export const ROLES: Role[] = ['superadmin', 'admin', 'planner', 'viewer'];

export interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  role: Role;
  language: string | null;
}

// Not `extends JwtPayload` — the JWT spec's registered `sub` claim is a
// string, but this app's `sub` is a numeric user id (matches issueToken()
// below); iat/exp are added by jsonwebtoken itself at sign/verify time.
export interface AuthPayload {
  sub: number;
  username: string;
  role: Role;
  iat?: number;
  exp?: number;
}

// Augment Express's Request so `req.user` is typed everywhere without a cast.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { user?: AuthPayload }
  }
}

const JWT_SECRET     = process.env.JWT_SECRET || 'dev-insecure-secret-change-me';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '12h';

if (!process.env.JWT_SECRET) {
  console.warn('  WARNING: JWT_SECRET not set — using an insecure default. ' +
    'Set JWT_SECRET before any deployment reachable outside localhost.');
}

export function issueToken(user: UserRow): string {
  return jwt.sign(
    { sub: user.id, username: user.username, role: user.role },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN } as jwt.SignOptions
  );
}

export function verifyToken(token: string): AuthPayload {
  // jwt.verify()'s return type (string | JwtPayload) doesn't overlap enough
  // with our custom AuthPayload shape for a direct cast — go through unknown.
  return jwt.verify(token, JWT_SECRET) as unknown as AuthPayload; // throws on invalid/expired
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) { res.status(401).json({ error: 'Missing bearer token' }); return; }
  try {
    req.user = verifyToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// Usage: requireRole('planner') restricts to exactly that role; pass several
// to allow any of them, e.g. requireRole('superadmin', 'planner') for
// scheduling routes so superadmins keep planner-level access too.
export function requireRole(...roles: Role[]): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: `Requires role: ${roles.join(' or ')}` });
      return;
    }
    next();
  };
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
