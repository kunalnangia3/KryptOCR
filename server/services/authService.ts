import crypto from 'crypto';
import { Request } from 'express';
import { getDb } from './db.ts';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  centreScope: string;
}

export interface UserSession {
  token: string;
  user: AuthUser;
  expiresAt: number;
  createdAt: string;
}

export interface RequestAcl {
  role: string;
  scope: string;
  isRestricted: boolean;
  isAuthenticated: boolean;
  userEmail?: string;
  userName?: string;
  isDemoMode: boolean;
}

const CENTRE_RESTRICTED_ROLES = new Set([
  'Centre Operator',
  'Reviewer',
  'Centre Manager',
  'Centre Coordinator',
]);

const PROVISIONED_USERS = [
  {
    id: 'usr-admin-01',
    email: 'admin@kryptocr.local',
    name: 'Central Admin',
    role: 'Central Administrator',
    centreScope: 'All Centres',
    passwordPlain: 'KryptOCR#Admin2026',
  },
  {
    id: 'usr-mgr-01',
    email: 'manager.kharghar@kryptocr.local',
    name: 'Rajesh Kulkarni (CM)',
    role: 'Centre Manager',
    centreScope: 'Kharghar Navi Mumbai',
    passwordPlain: 'Manager#Kharghar2026',
  },
  {
    id: 'usr-rev-01',
    email: 'reviewer.pune@kryptocr.local',
    name: 'Sneha Deshmukh (Reviewer)',
    role: 'Reviewer',
    centreScope: 'Pune Pimpri-Chinchwad',
    passwordPlain: 'Reviewer#Pune2026',
  },
  {
    id: 'usr-op-01',
    email: 'operator.bengaluru@kryptocr.local',
    name: 'Karthik Rao (Operator)',
    role: 'Centre Operator',
    centreScope: 'Bengaluru Peenya',
    passwordPlain: 'Operator#Bengaluru2026',
  },
  {
    id: 'usr-audit-01',
    email: 'auditor@kryptocr.local',
    name: 'Virendra Joshi (Auditor)',
    role: 'Auditor',
    centreScope: 'All Centres',
    passwordPlain: 'Auditor#Safe2026',
  },
];

function hashPassword(password: string, salt: string): string {
  return crypto.pbkdf2Sync(password, salt, 10000, 32, 'sha256').toString('hex');
}

// In-memory rate limiting map for login attempts: ip -> { count, resetAt }
const loginRateLimitMap = new Map<string, { count: number; resetAt: number }>();

export function initAuthTables(): void {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      centre_scope TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      email TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      centre_scope TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON auth_sessions(expires_at);
  `);

  const now = new Date().toISOString();
  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO app_users (id, email, name, role, centre_scope, password_hash, salt, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const tx = db.transaction(() => {
    for (const u of PROVISIONED_USERS) {
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = hashPassword(u.passwordPlain, salt);
      insertUser.run(u.id, u.email, u.name, u.role, u.centreScope, hash, salt, now);
    }
  });
  tx();
}

export function authenticateUser(
  email: string,
  pass: string,
  ip = '127.0.0.1'
): { user: AuthUser; token: string } {
  const db = getDb();
  initAuthTables();

  // Check rate limit: max 5 failed attempts per IP per minute
  const nowMs = Date.now();
  const rate = loginRateLimitMap.get(ip);
  if (rate && rate.resetAt > nowMs && rate.count >= 5) {
    const sec = Math.ceil((rate.resetAt - nowMs) / 1000);
    throw new Error(`RATE_LIMITED: Too many failed login attempts. Please wait ${sec}s.`);
  }

  const cleanEmail = String(email || '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM app_users WHERE LOWER(email) = ?').get(cleanEmail) as {
    id: string;
    email: string;
    name: string;
    role: string;
    centre_scope: string;
    password_hash: string;
    salt: string;
  } | undefined;

  if (!user) {
    recordFailedAttempt(ip);
    throw new Error('INVALID_CREDENTIALS: User email or password does not match.');
  }

  const checkHash = hashPassword(pass, user.salt);
  if (checkHash !== user.password_hash) {
    recordFailedAttempt(ip);
    throw new Error('INVALID_CREDENTIALS: User email or password does not match.');
  }

  // Clear rate limits upon successful login
  loginRateLimitMap.delete(ip);

  // Generate 64-char cryptographically secure token
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + 24 * 3600 * 1000; // 24 hours
  const nowIso = new Date().toISOString();

  db.prepare(`
    INSERT INTO auth_sessions (token, user_id, email, name, role, centre_scope, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(token, user.id, user.email, user.name, user.role, user.centre_scope, expiresAt, nowIso);

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      centreScope: user.centre_scope,
    },
    token,
  };
}

function recordFailedAttempt(ip: string): void {
  const nowMs = Date.now();
  const rate = loginRateLimitMap.get(ip);
  if (!rate || rate.resetAt <= nowMs) {
    loginRateLimitMap.set(ip, { count: 1, resetAt: nowMs + 60000 });
  } else {
    rate.count += 1;
  }
}

export function validateSessionToken(token: string): UserSession | null {
  if (!token || typeof token !== 'string') return null;
  const db = getDb();
  initAuthTables();

  const sess = db.prepare('SELECT * FROM auth_sessions WHERE token = ?').get(token) as {
    token: string;
    user_id: string;
    email: string;
    name: string;
    role: string;
    centre_scope: string;
    expires_at: number;
    created_at: string;
  } | undefined;

  if (!sess) return null;
  if (sess.expires_at < Date.now()) {
    db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token);
    return null;
  }

  return {
    token: sess.token,
    user: {
      id: sess.user_id,
      email: sess.email,
      name: sess.name,
      role: sess.role,
      centreScope: sess.centre_scope,
    },
    expiresAt: sess.expires_at,
    createdAt: sess.created_at,
  };
}

export function destroySession(token: string): void {
  if (!token) return;
  const db = getDb();
  db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token);
}

export function getProvisionedUsersCatalog(): Omit<AuthUser, 'id'>[] {
  return PROVISIONED_USERS.map((u) => ({
    email: u.email,
    name: u.name,
    role: u.role,
    centreScope: u.centreScope,
  }));
}

export function resolveRequestAcl(req: Request): RequestAcl {
  initAuthTables();

  // 1. Check for Bearer token or x-session-token header
  let rawToken = '';
  const authHeader = req.headers['authorization'];
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice(7).trim();
  } else if (typeof req.headers['x-session-token'] === 'string') {
    rawToken = req.headers['x-session-token'].trim();
  }

  if (rawToken) {
    const valid = validateSessionToken(rawToken);
    if (valid) {
      return {
        role: valid.user.role,
        scope: valid.user.centreScope,
        isRestricted: CENTRE_RESTRICTED_ROLES.has(valid.user.role),
        isAuthenticated: true,
        userEmail: valid.user.email,
        userName: valid.user.name,
        isDemoMode: false,
      };
    }
  }

  // 2. Demo Mode fallback (derives from x-user-role and x-centre-scope for interactive UI exploration)
  const role =
    typeof req.headers['x-user-role'] === 'string' && req.headers['x-user-role'].trim()
      ? req.headers['x-user-role'].trim()
      : 'Central Administrator';
  const scope =
    typeof req.headers['x-centre-scope'] === 'string' && req.headers['x-centre-scope'].trim()
      ? req.headers['x-centre-scope'].trim()
      : 'All Centres';

  return {
    role,
    scope,
    isRestricted: CENTRE_RESTRICTED_ROLES.has(role),
    isAuthenticated: false,
    userEmail: 'demo.operator@kryptocr.local',
    userName: `Demo [${role}]`,
    isDemoMode: true,
  };
}
