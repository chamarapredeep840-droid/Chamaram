import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import type { JwtPayload } from 'jsonwebtoken';
import { loadStore, sanitizeUser, saveStore, VPN_SERVER_NODES } from './server/store.ts';
import type { VpnUserRecord } from './server/store.ts';

const PORT = Number(process.env.PORT || 3000);
const BCRYPT_ROUNDS = 12;

// Read JWT signing key from environment or generate an ephemeral in-memory secret
const JWT_SECRET =
  process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

// Revoked JWT IDs (jti -> expiration unix ms)
const revokedTokens = new Map<string, number>();

// Per-username failed login tracking to throttle targeted brute-force attempts
interface FailedAttemptState {
  count: number;
  lockedUntilMs: number;
}
const failedLoginMap = new Map<string, FailedAttemptState>();
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 5 * 60 * 1000;

interface AuthTokenClaims extends JwtPayload {
  type: 'auth' | 'tunnel' | 'admin';
  sub: string;
  deviceId?: string;
  serverId?: string;
  jti: string;
  iat: number;
}

interface AuthenticatedRequest extends Request {
  auth?: AuthTokenClaims;
}

function pruneRevokedTokens(): void {
  const now = Date.now();
  for (const [jti, expMs] of revokedTokens.entries()) {
    if (expMs <= now) {
      revokedTokens.delete(jti);
    }
  }
}

setInterval(pruneRevokedTokens, 60_000).unref();

function isValidUsername(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_.-]{3,32}$/.test(value);
}

function isValidPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128;
}

function isValidDeviceId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(value);
}

function maskDeviceId(deviceId: string): string {
  if (deviceId.length <= 10) return '****';
  return `${deviceId.slice(0, 6)}...${deviceId.slice(-4)}`;
}

function timingSafeEnvCompare(provided: string, expected: string): boolean {
  const providedDigest = crypto.createHash('sha256').update(provided).digest();
  const expectedDigest = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

function requireUserAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing Bearer session token.' });
    return;
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as AuthTokenClaims;
    if (decoded.type !== 'auth' || !decoded.sub || !decoded.jti || !decoded.deviceId) {
      res.status(401).json({ error: 'INVALID_TOKEN', message: 'Token type or claims are invalid.' });
      return;
    }
    if (revokedTokens.has(decoded.jti)) {
      res.status(401).json({ error: 'TOKEN_REVOKED', message: 'Session has been logged out.' });
      return;
    }

    const store = loadStore();
    const user = store.users[decoded.sub.toLowerCase()];
    if (!user) {
      res.status(401).json({ error: 'USER_NOT_FOUND', message: 'Account no longer exists.' });
      return;
    }

    const tokenIssuedAtMs = (decoded.iat || 0) * 1000;
    if (tokenIssuedAtMs < user.tokenValidAfter) {
      res.status(401).json({
        error: 'SESSION_INVALIDATED',
        message: 'Session was invalidated by a device reset or security event.',
      });
      return;
    }

    if (user.boundDeviceId !== decoded.deviceId) {
      res.status(403).json({
        error: 'DEVICE_MISMATCH',
        message: 'Bound device mismatch. Please re-authenticate.',
      });
      return;
    }

    req.auth = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'TOKEN_EXPIRED_OR_INVALID', message: 'Session expired. Please sign in again.' });
  }
}

function requireAdminAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing Admin Bearer token.' });
    return;
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as AuthTokenClaims;
    if (decoded.type !== 'admin' || !decoded.jti) {
      res.status(403).json({ error: 'FORBIDDEN', message: 'Admin privileges required.' });
      return;
    }
    if (revokedTokens.has(decoded.jti)) {
      res.status(401).json({ error: 'TOKEN_REVOKED', message: 'Admin session ended.' });
      return;
    }
    req.auth = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'ADMIN_TOKEN_EXPIRED', message: 'Admin session expired.' });
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers configured to allow AI Studio iframe preview without loosening MIME/XSS protections
  app.use(
    helmet({
      frameguard: false,
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
      crossOriginResourcePolicy: false,
    }),
  );

  app.use(express.json({ limit: '16kb' }));

  // Rate limiters to prevent brute-force credential stuffing & scraping
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'RATE_LIMITED',
      message: 'Too many sign-in attempts from this network. Please wait before trying again.',
    },
  });

  const adminLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'RATE_LIMITED',
      message: 'Too many admin authentication attempts. Try again later.',
    },
  });

  const registerLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'RATE_LIMITED',
      message: 'Account creation limit reached temporarily.',
    },
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'ChamaraVPN' });
  });

  app.get('/api/status', (_req, res) => {
    const store = loadStore();
    const envAdminConfigured = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    const adminConfigured = envAdminConfigured || Boolean(store.adminPasscodeHash);
    res.json({
      userCount: Object.keys(store.users).length,
      adminConfigured,
      envAdminConfigured,
    });
  });

  app.get('/api/nodes', requireUserAuth, (_req, res) => {
    res.json({ nodes: VPN_SERVER_NODES });
  });

  // Register a standard VPN account (least-privilege 'user' role enforced server-side)
  app.post('/api/register', registerLimiter, async (req, res) => {
    const { username, password, planDays } = req.body ?? {};
    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'INVALID_USERNAME',
        message: 'Username must be 3–32 characters (letters, numbers, _, ., -).',
      });
      return;
    }
    if (!isValidPassword(password)) {
      res.status(400).json({
        error: 'INVALID_PASSWORD',
        message: 'Password must be between 8 and 128 characters.',
      });
      return;
    }

    const allowedPlans = new Set([30, 90, 365]);
    const validDays = allowedPlans.has(Number(planDays)) ? Number(planDays) : 30;

    const normalized = username.toLowerCase();
    const store = loadStore();
    if (store.users[normalized]) {
      res.status(409).json({
        error: 'USERNAME_TAKEN',
        message: 'That username is already registered.',
      });
      return;
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + validDays * 24 * 60 * 60 * 1000).toISOString();

    const record: VpnUserRecord = {
      username: username.trim(),
      passwordHash,
      role: 'user',
      boundDeviceId: null,
      expiresAt,
      dataLimitGb: validDays === 365 ? 1000 : validDays === 90 ? 500 : 250,
      dataUsedGb: 0,
      createdAt: now.toISOString(),
      lastLoginAt: null,
      tokenValidAfter: 0,
    };

    store.users[normalized] = record;
    saveStore(store);

    res.status(201).json({
      message: 'Account created. Sign in to bind your current Device ID.',
      user: sanitizeUser(record),
    });
  });

  // POST /api/login -> verifies username, password, expiry date, and enforces single Device ID lock
  app.post('/api/login', loginLimiter, async (req, res) => {
    const { username, password, deviceId } = req.body ?? {};

    if (!isValidUsername(username) || !isValidPassword(password)) {
      res.status(400).json({
        error: 'INVALID_INPUT',
        message: 'Enter a valid username and password (minimum 8 characters).',
      });
      return;
    }

    if (!isValidDeviceId(deviceId)) {
      res.status(400).json({
        error: 'INVALID_DEVICE_ID',
        message: 'Valid client Device ID is required.',
      });
      return;
    }

    const normalized = username.toLowerCase();
    const lockState = failedLoginMap.get(normalized);
    if (lockState && lockState.lockedUntilMs > Date.now()) {
      const retrySec = Math.ceil((lockState.lockedUntilMs - Date.now()) / 1000);
      res.status(429).json({
        error: 'ACCOUNT_TEMP_LOCKED',
        message: `Too many failed login attempts. Try again in ${retrySec}s.`,
      });
      return;
    }

    const store = loadStore();
    const user = store.users[normalized];

    // Dummy hash check prevents timing-based username enumeration
    const dummyHash = '$2b$12$C6UzMDM.H6dfI/f/IKcEeO6v7kS0f7O9yO8jJ3Q6bS5J8sW3v7K8a';
    const passwordMatches = await bcrypt.compare(password, user ? user.passwordHash : dummyHash);

    if (!user || !passwordMatches) {
      const nextCount = (lockState?.count || 0) + 1;
      if (nextCount >= MAX_FAILED_ATTEMPTS) {
        failedLoginMap.set(normalized, {
          count: 0,
          lockedUntilMs: Date.now() + LOCKOUT_WINDOW_MS,
        });
      } else {
        failedLoginMap.set(normalized, { count: nextCount, lockedUntilMs: 0 });
      }
      res.status(401).json({
        error: 'INVALID_CREDENTIALS',
        message: 'Invalid username or password.',
      });
      return;
    }

    failedLoginMap.delete(normalized);

    // Verify account expiry
    if (new Date(user.expiresAt).getTime() <= Date.now()) {
      res.status(403).json({
        error: 'ACCOUNT_EXPIRED',
        message: 'Your VPN subscription has expired. Renew or extend via Support Admin.',
      });
      return;
    }

    // Verify or bind hardware Device ID
    let deviceJustBound = false;
    if (!user.boundDeviceId) {
      user.boundDeviceId = deviceId;
      deviceJustBound = true;
    } else if (user.boundDeviceId !== deviceId) {
      res.status(403).json({
        error: 'DEVICE_MISMATCH',
        message: `Account locked to another device (${maskDeviceId(user.boundDeviceId)}). Contact support or reset the device binding in Admin Support.`,
      });
      return;
    }

    user.lastLoginAt = new Date().toISOString();
    store.users[normalized] = user;
    saveStore(store);

    const jti = crypto.randomUUID();
    const token = jwt.sign(
      {
        type: 'auth',
        sub: user.username,
        deviceId,
        jti,
      },
      JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '15m' },
    );

    res.json({
      token,
      expiresInSeconds: 900,
      deviceJustBound,
      user: sanitizeUser(user),
    });
  });

  // POST /api/session/token -> issues a short-lived signed tunnel token (no plaintext config secrets)
  app.post('/api/session/token', requireUserAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const { serverId } = req.body ?? {};
    const node = VPN_SERVER_NODES.find((item) => item.id === serverId);

    if (!node) {
      res.status(400).json({
        error: 'INVALID_SERVER_NODE',
        message: 'Selected VPN server node is not recognized.',
      });
      return;
    }

    const store = loadStore();
    const user = store.users[auth.sub.toLowerCase()];
    if (!user) {
      res.status(404).json({ error: 'USER_NOT_FOUND', message: 'User account not found.' });
      return;
    }

    if (new Date(user.expiresAt).getTime() <= Date.now()) {
      res.status(403).json({
        error: 'ACCOUNT_EXPIRED',
        message: 'Account subscription has expired.',
      });
      return;
    }

    if (user.dataUsedGb >= user.dataLimitGb) {
      res.status(403).json({
        error: 'QUOTA_EXCEEDED',
        message: 'Monthly encrypted data allowance has been reached.',
      });
      return;
    }

    const ttlSeconds = 300; // 5-minute short-lived tunnel session token
    const jti = crypto.randomUUID();
    const sessionId = `tun_${crypto.randomBytes(6).toString('hex')}`;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

    const tunnelToken = jwt.sign(
      {
        type: 'tunnel',
        sub: user.username,
        deviceId: auth.deviceId,
        serverId: node.id,
        sessionId,
        jti,
      },
      JWT_SECRET,
      { algorithm: 'HS256', expiresIn: ttlSeconds },
    );

    res.json({
      tunnelToken,
      sessionId,
      expiresAt,
      ttlSeconds,
      node: {
        id: node.id,
        name: node.name,
        city: node.city,
        country: node.country,
        countryCode: node.countryCode,
        protocol: node.protocol,
        baseLatencyMs: node.baseLatencyMs,
      },
    });
  });

  // Records lightweight encrypted data usage while tunnel is active
  app.post('/api/session/heartbeat', requireUserAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const { deltaMb } = req.body ?? {};
    const parsedMb = typeof deltaMb === 'number' && Number.isFinite(deltaMb) ? Math.min(Math.max(deltaMb, 0), 50) : 0;

    const store = loadStore();
    const user = store.users[auth.sub.toLowerCase()];
    if (!user) {
      res.status(404).json({ error: 'USER_NOT_FOUND', message: 'Account not found.' });
      return;
    }

    if (new Date(user.expiresAt).getTime() <= Date.now()) {
      res.status(403).json({ error: 'ACCOUNT_EXPIRED', message: 'Subscription expired.' });
      return;
    }

    user.dataUsedGb = Math.min(user.dataLimitGb, user.dataUsedGb + parsedMb / 1024);
    store.users[auth.sub.toLowerCase()] = user;
    saveStore(store);

    res.json({ user: sanitizeUser(user) });
  });

  // POST /api/logout -> revokes current auth JWT and optional tunnel JWT
  app.post('/api/logout', requireUserAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const authExpMs = (auth.exp || Math.floor(Date.now() / 1000) + 900) * 1000;
    revokedTokens.set(auth.jti, authExpMs);

    const { tunnelToken } = req.body ?? {};
    if (typeof tunnelToken === 'string' && tunnelToken.length > 0) {
      try {
        const decodedTunnel = jwt.verify(tunnelToken, JWT_SECRET, { algorithms: ['HS256'] }) as AuthTokenClaims;
        if (decodedTunnel.jti) {
          const expMs = (decodedTunnel.exp || Math.floor(Date.now() / 1000) + 300) * 1000;
          revokedTokens.set(decodedTunnel.jti, expMs);
        }
      } catch {
        // Already expired or invalid tunnel token; safe to ignore on logout
      }
    }

    res.json({ message: 'Signed out and session tokens revoked.' });
  });

  // One-time Admin Passcode claim when ADMIN_PASSCODE env var is not configured
  app.post('/api/admin/claim', adminLimiter, async (req, res) => {
    if (process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0) {
      res.status(409).json({
        error: 'ENV_ADMIN_ACTIVE',
        message: 'Admin passcode is configured via server environment variables.',
      });
      return;
    }

    const store = loadStore();
    if (store.adminPasscodeHash) {
      res.status(409).json({
        error: 'ADMIN_ALREADY_CLAIMED',
        message: 'Support admin passcode has already been claimed.',
      });
      return;
    }

    const { passcode } = req.body ?? {};
    if (!isValidPassword(passcode)) {
      res.status(400).json({
        error: 'INVALID_PASSCODE',
        message: 'Admin passcode must be at least 8 characters.',
      });
      return;
    }

    store.adminPasscodeHash = await bcrypt.hash(passcode, BCRYPT_ROUNDS);
    saveStore(store);

    const jti = crypto.randomUUID();
    const adminToken = jwt.sign({ type: 'admin', sub: 'support-admin', jti }, JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: '15m',
    });

    res.status(201).json({
      message: 'Support admin passcode claimed.',
      adminToken,
    });
  });

  app.post('/api/admin/login', adminLimiter, async (req, res) => {
    const { passcode } = req.body ?? {};
    if (typeof passcode !== 'string' || passcode.length === 0) {
      res.status(400).json({ error: 'INVALID_INPUT', message: 'Admin passcode is required.' });
      return;
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const store = loadStore();

    let authorized = false;
    if (envPasscode && envPasscode.length > 0) {
      authorized = timingSafeEnvCompare(passcode, envPasscode);
    } else if (store.adminPasscodeHash) {
      authorized = await bcrypt.compare(passcode, store.adminPasscodeHash);
    } else {
      res.status(409).json({
        error: 'ADMIN_UNCLAIMED',
        message: 'Admin passcode has not been configured yet.',
      });
      return;
    }

    if (!authorized) {
      res.status(401).json({ error: 'INVALID_PASSCODE', message: 'Invalid support admin passcode.' });
      return;
    }

    const jti = crypto.randomUUID();
    const adminToken = jwt.sign({ type: 'admin', sub: 'support-admin', jti }, JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: '15m',
    });

    res.json({ adminToken, expiresInSeconds: 900 });
  });

  app.get('/api/admin/users', requireAdminAuth, (_req, res) => {
    const store = loadStore();
    const users = Object.values(store.users).map(sanitizeUser);
    res.json({ users });
  });

  // POST /api/device/reset -> resets a user's boundDeviceId and invalidates old tokens
  app.post('/api/device/reset', requireAdminAuth, (req, res) => {
    const { username } = req.body ?? {};
    if (!isValidUsername(username)) {
      res.status(400).json({ error: 'INVALID_USERNAME', message: 'Provide a valid username to reset.' });
      return;
    }

    const normalized = username.toLowerCase();
    const store = loadStore();
    const user = store.users[normalized];
    if (!user) {
      res.status(404).json({ error: 'USER_NOT_FOUND', message: 'User account not found.' });
      return;
    }

    user.boundDeviceId = null;
    user.tokenValidAfter = Date.now();
    store.users[normalized] = user;
    saveStore(store);

    res.json({
      message: `Device ID binding cleared for ${user.username}.`,
      user: sanitizeUser(user),
    });
  });

  // Admin endpoint to extend or expire an account for subscription management / testing
  app.post('/api/admin/users/expiry', requireAdminAuth, (req, res) => {
    const { username, daysFromNow } = req.body ?? {};
    if (!isValidUsername(username) || typeof daysFromNow !== 'number' || !Number.isFinite(daysFromNow)) {
      res.status(400).json({ error: 'INVALID_INPUT', message: 'Valid username and daysFromNow are required.' });
      return;
    }

    const normalized = username.toLowerCase();
    const store = loadStore();
    const user = store.users[normalized];
    if (!user) {
      res.status(404).json({ error: 'USER_NOT_FOUND', message: 'User account not found.' });
      return;
    }

    const clampedDays = Math.min(Math.max(daysFromNow, -30), 730);
    user.expiresAt = new Date(Date.now() + clampedDays * 24 * 60 * 60 * 1000).toISOString();
    store.users[normalized] = user;
    saveStore(store);

    res.json({
      message: `Subscription expiry updated for ${user.username}.`,
      user: sanitizeUser(user),
    });
  });

  // Mount Vite dev server in development or serve built static files in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.resolve(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ChamaraVPN server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ChamaraVPN server:', err);
  process.exit(1);
});
