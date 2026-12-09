import fs from 'node:fs';
import path from 'node:path';

export interface VpnUserRecord {
  username: string;
  passwordHash: string;
  role: 'user';
  boundDeviceId: string | null;
  expiresAt: string;
  dataLimitGb: number;
  dataUsedGb: number;
  createdAt: string;
  lastLoginAt: string | null;
  tokenValidAfter: number;
}

export interface StoreSchema {
  adminPasscodeHash: string | null;
  users: Record<string, VpnUserRecord>;
}

export interface ServerNode {
  id: string;
  name: string;
  city: string;
  country: string;
  countryCode: string;
  protocol: string;
  baseLatencyMs: number;
  loadPercent: number;
  tier: 'Standard' | 'Streaming' | 'Low-Latency';
}

export const VPN_SERVER_NODES: ServerNode[] = [
  {
    id: 'sg-01',
    name: 'Singapore Edge 01',
    city: 'Singapore',
    country: 'Singapore',
    countryCode: 'SG',
    protocol: 'WireGuard / ChaCha20',
    baseLatencyMs: 24,
    loadPercent: 31,
    tier: 'Low-Latency',
  },
  {
    id: 'in-01',
    name: 'Mumbai Core 02',
    city: 'Mumbai',
    country: 'India',
    countryCode: 'IN',
    protocol: 'WireGuard / ChaCha20',
    baseLatencyMs: 36,
    loadPercent: 27,
    tier: 'Low-Latency',
  },
  {
    id: 'jp-01',
    name: 'Tokyo Metro 01',
    city: 'Tokyo',
    country: 'Japan',
    countryCode: 'JP',
    protocol: 'WireGuard / ChaCha20',
    baseLatencyMs: 68,
    loadPercent: 44,
    tier: 'Streaming',
  },
  {
    id: 'de-01',
    name: 'Frankfurt Vault 03',
    city: 'Frankfurt',
    country: 'Germany',
    countryCode: 'DE',
    protocol: 'WireGuard / ChaCha20',
    baseLatencyMs: 128,
    loadPercent: 38,
    tier: 'Standard',
  },
  {
    id: 'uk-01',
    name: 'London Docklands 01',
    city: 'London',
    country: 'United Kingdom',
    countryCode: 'GB',
    protocol: 'WireGuard / ChaCha20',
    baseLatencyMs: 136,
    loadPercent: 49,
    tier: 'Streaming',
  },
  {
    id: 'us-01',
    name: 'Ashburn East 04',
    city: 'Ashburn, VA',
    country: 'United States',
    countryCode: 'US',
    protocol: 'WireGuard / ChaCha20',
    baseLatencyMs: 184,
    loadPercent: 52,
    tier: 'Standard',
  },
];

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_FILE = path.resolve(DATA_DIR, 'chamara-vpn-store.json');

function ensureStoreDirectory(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

export function loadStore(): StoreSchema {
  ensureStoreDirectory();
  if (!fs.existsSync(STORE_FILE)) {
    const initial: StoreSchema = {
      adminPasscodeHash: null,
      users: {},
    };
    saveStore(initial);
    return initial;
  }

  try {
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreSchema>;
    return {
      adminPasscodeHash: typeof parsed.adminPasscodeHash === 'string' ? parsed.adminPasscodeHash : null,
      users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
    };
  } catch {
    return {
      adminPasscodeHash: null,
      users: {},
    };
  }
}

export function saveStore(data: StoreSchema): void {
  ensureStoreDirectory();
  const tempFile = `${STORE_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tempFile, STORE_FILE);
}

export function sanitizeUser(user: VpnUserRecord) {
  return {
    username: user.username,
    boundDeviceId: user.boundDeviceId,
    expiresAt: user.expiresAt,
    dataLimitGb: user.dataLimitGb,
    dataUsedGb: Number(user.dataUsedGb.toFixed(3)),
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}
