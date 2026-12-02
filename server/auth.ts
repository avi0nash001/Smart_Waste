import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'node:crypto';
import { db } from './db';

const JWT_SECRET = process.env.JWT_SECRET || 'smartwaste-dev-jwt-secret-change-in-prod';

export type RoleName = 'citizen' | 'worker' | 'supervisor' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: RoleName;
  preferredLanguage: 'en' | 'kn' | 'hi';
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 10);
}

export function verifyPassword(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash);
}

export function signToken(user: AuthUser): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      preferredLanguage: user.preferredLanguage,
    },
    JWT_SECRET,
    { expiresIn: '24h' }
  );
}

export function verifyToken(token: string): AuthUser | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as jwt.JwtPayload;
    if (!decoded || typeof decoded.sub !== 'string') return null;
    const row = db
      .prepare(
        `SELECT p.id, p.email, p.full_name, p.preferred_language, p.is_active, r.name as role_name
         FROM profiles p
         JOIN roles r ON r.id = p.role_id
         WHERE p.id = ?`
      )
      .get(decoded.sub) as
      | { id: string; email: string; full_name: string; preferred_language: 'en' | 'kn' | 'hi'; is_active: number; role_name: RoleName }
      | undefined;

    if (!row || !row.is_active) return null;
    return {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      role: row.role_name,
      preferredLanguage: row.preferred_language,
    };
  } catch {
    return null;
  }
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ success: false, error: 'Authentication required' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const user = verifyToken(token);
  if (!user) {
    res.status(401).json({ success: false, error: 'Invalid or expired authentication token' });
    return;
  }
  req.user = user;
  next();
}

export function requireRole(allowedRoles: RoleName[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ success: false, error: 'Authentication required' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        success: false,
        error: `Forbidden: requires role ${allowedRoles.join(' or ')}`,
      });
      return;
    }
    next();
  };
}

export function logAudit(
  actorId: string | null,
  action: string,
  entityType: string,
  entityId: string,
  details: Record<string, unknown> = {}
): void {
  db.prepare(
    `INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, details_json)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(randomUUID(), actorId, action, entityType, entityId, JSON.stringify(details));
}
