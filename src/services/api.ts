import type { ServerNode, SystemStatus, TunnelSession, VpnUser } from '../types/vpn';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      response.status,
      typeof payload.error === 'string' ? payload.error : 'REQUEST_FAILED',
      typeof payload.message === 'string' ? payload.message : 'Request failed.',
    );
  }

  return payload as T;
}

export function fetchSystemStatus(): Promise<SystemStatus> {
  return requestJson<SystemStatus>('/api/status');
}

export function registerAccount(params: {
  username: string;
  password: string;
  planDays: 30 | 90 | 365;
}): Promise<{ message: string; user: VpnUser }> {
  return requestJson('/api/register', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function loginWithDevice(params: {
  username: string;
  password: string;
  deviceId: string;
}): Promise<{
  token: string;
  expiresInSeconds: number;
  deviceJustBound: boolean;
  user: VpnUser;
}> {
  return requestJson('/api/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function fetchServerNodes(authToken: string): Promise<{ nodes: ServerNode[] }> {
  return requestJson('/api/nodes', {
    headers: { Authorization: `Bearer ${authToken}` },
  });
}

export function requestTunnelToken(authToken: string, serverId: string): Promise<TunnelSession> {
  return requestJson('/api/session/token', {
    method: 'POST',
    headers: { Authorization: `Bearer ${authToken}` },
    body: JSON.stringify({ serverId }),
  });
}

export function sendTunnelHeartbeat(authToken: string, deltaMb: number): Promise<{ user: VpnUser }> {
  return requestJson('/api/session/heartbeat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${authToken}` },
    body: JSON.stringify({ deltaMb }),
  });
}

export function logoutSession(authToken: string, tunnelToken?: string): Promise<{ message: string }> {
  return requestJson('/api/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${authToken}` },
    body: JSON.stringify({ tunnelToken }),
  });
}

export function claimAdminPasscode(passcode: string): Promise<{ message: string; adminToken: string }> {
  return requestJson('/api/admin/claim', {
    method: 'POST',
    body: JSON.stringify({ passcode }),
  });
}

export function loginAdmin(passcode: string): Promise<{ adminToken: string; expiresInSeconds: number }> {
  return requestJson('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ passcode }),
  });
}

export function fetchAdminUsers(adminToken: string): Promise<{ users: VpnUser[] }> {
  return requestJson('/api/admin/users', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export function resetUserDevice(adminToken: string, username: string): Promise<{ message: string; user: VpnUser }> {
  return requestJson('/api/device/reset', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ username }),
  });
}

export function updateUserExpiry(
  adminToken: string,
  username: string,
  daysFromNow: number,
): Promise<{ message: string; user: VpnUser }> {
  return requestJson('/api/admin/users/expiry', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ username, daysFromNow }),
  });
}
