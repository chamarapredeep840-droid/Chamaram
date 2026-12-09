export interface VpnUser {
  username: string;
  boundDeviceId: string | null;
  expiresAt: string;
  dataLimitGb: number;
  dataUsedGb: number;
  createdAt: string;
  lastLoginAt: string | null;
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

export interface TunnelSession {
  tunnelToken: string;
  sessionId: string;
  expiresAt: string;
  ttlSeconds: number;
  node: {
    id: string;
    name: string;
    city: string;
    country: string;
    countryCode: string;
    protocol: string;
    baseLatencyMs: number;
  };
}

export interface SystemStatus {
  userCount: number;
  adminConfigured: boolean;
  envAdminConfigured: boolean;
}

export type DashboardTab = 'tunnel' | 'servers' | 'account' | 'security' | 'admin';
