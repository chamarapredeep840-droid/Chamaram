import { useEffect, useState } from 'react';
import { KeyRound, RefreshCw, ShieldAlert, Smartphone, Unlock, UserCheck } from 'lucide-react';
import {
  ApiError,
  claimAdminPasscode,
  fetchAdminUsers,
  loginAdmin,
  resetUserDevice,
  updateUserExpiry,
} from '../services/api';
import type { SystemStatus, VpnUser } from '../types/vpn';

interface AdminResetPanelProps {
  systemStatus: SystemStatus | null;
  adminToken: string | null;
  onAdminAuthenticated: (token: string) => void;
  onAdminLogout: () => void;
  onStatusUpdated: () => void;
  onUserDeviceCleared?: (username: string) => void;
}

export function AdminResetPanel({
  systemStatus,
  adminToken,
  onAdminAuthenticated,
  onAdminLogout,
  onStatusUpdated,
  onUserDeviceCleared,
}: AdminResetPanelProps) {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [users, setUsers] = useState<VpnUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyUser, setBusyUser] = useState<string | null>(null);

  const needsFirstRunClaim =
    systemStatus !== null && !systemStatus.adminConfigured && !systemStatus.envAdminConfigured;

  const loadUsers = async (token: string) => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchAdminUsers(token);
      setUsers(result.users);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAdminLogout();
      }
      setError(err instanceof Error ? err.message : 'Unable to load user directory.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (adminToken) {
      void loadUsers(adminToken);
    }
  }, [adminToken]);

  const handleClaimOrLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (needsFirstRunClaim && passcode !== confirmPasscode) {
      setError('Passcodes do not match.');
      return;
    }

    setLoading(true);
    try {
      if (needsFirstRunClaim) {
        const res = await claimAdminPasscode(passcode);
        onStatusUpdated();
        onAdminAuthenticated(res.adminToken);
        setNotice('Support admin passcode configured and verified.');
      } else {
        const res = await loginAdmin(passcode);
        onAdminAuthenticated(res.adminToken);
      }
      setPasscode('');
      setConfirmPasscode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetDevice = async (username: string) => {
    if (!adminToken) return;
    setBusyUser(username);
    setError(null);
    setNotice(null);
    try {
      const res = await resetUserDevice(adminToken, username);
      setUsers((prev) => prev.map((u) => (u.username === res.user.username ? res.user : u)));
      setNotice(res.message);
      onUserDeviceCleared?.(res.user.username);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset device binding.');
    } finally {
      setBusyUser(null);
    }
  };

  const handleExpiryAdjust = async (username: string, daysFromNow: number) => {
    if (!adminToken) return;
    setBusyUser(username);
    setError(null);
    setNotice(null);
    try {
      const res = await updateUserExpiry(adminToken, username, daysFromNow);
      setUsers((prev) => prev.map((u) => (u.username === res.user.username ? res.user : u)));
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update expiry.');
    } finally {
      setBusyUser(null);
    }
  };

  if (!adminToken) {
    return (
      <div className="max-w-xl bg-[#101622] border border-slate-800 rounded-xl p-6">
        <div className="flex items-start gap-3 pb-5 border-b border-slate-800">
          <div className="p-2.5 rounded-lg bg-slate-800/80 text-amber-400 shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              {needsFirstRunClaim ? 'Initialize Support Admin Passcode' : 'Support Admin Authentication'}
            </h2>
            <p className="text-sm text-slate-400 mt-1">
              {needsFirstRunClaim
                ? 'Set a one-time support passcode to unlock device resets and account expiry management. In production, configure ADMIN_PASSCODE in server environment secrets.'
                : 'Enter your Support Admin passcode to inspect bound hardware IDs or reset locked accounts.'}
            </p>
          </div>
        </div>

        <form onSubmit={handleClaimOrLogin} className="mt-5 space-y-4">
          <div>
            <label htmlFor="admin-passcode" className="block text-sm font-medium text-slate-300 mb-1.5">
              {needsFirstRunClaim ? 'Choose Support Passcode (min 8 characters)' : 'Support Admin Passcode'}
            </label>
            <input
              id="admin-passcode"
              type="password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              required
              minLength={needsFirstRunClaim ? 8 : 1}
              placeholder="Enter support passcode"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#090D14] border border-slate-700 text-slate-100 placeholder:text-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500"
            />
          </div>

          {needsFirstRunClaim && (
            <div>
              <label htmlFor="admin-passcode-confirm" className="block text-sm font-medium text-slate-300 mb-1.5">
                Confirm Support Passcode
              </label>
              <input
                id="admin-passcode-confirm"
                type="password"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                required
                minLength={8}
                placeholder="Re-enter support passcode"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#090D14] border border-slate-700 text-slate-100 placeholder:text-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500"
              />
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-950/50 border border-red-800/70 text-sm text-red-200 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loading
              ? 'Verifying...'
              : needsFirstRunClaim
                ? 'Set Admin Passcode & Unlock'
                : 'Unlock Support Console'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-xl font-semibold text-slate-100">Device Binding & Support Console</h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Reset hardware Device ID locks or adjust account subscription dates.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void loadUsers(adminToken)}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-700 bg-[#101622] hover:bg-slate-800 text-sm text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={onAdminLogout}
            className="px-3.5 py-2 rounded-lg border border-slate-700 hover:border-slate-600 text-sm text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Lock Console
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-950/50 border border-red-800/70 text-sm text-red-200">
          {error}
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-lg bg-emerald-950/40 border border-emerald-800/70 text-sm text-emerald-200 flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="bg-[#101622] border border-slate-800 rounded-xl overflow-hidden">
        {users.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-sm">
            No registered VPN accounts found yet. Create an account on the sign-in screen to manage device bindings.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs font-medium text-slate-400 bg-[#0D131D]">
                  <th className="py-3 px-4">Account</th>
                  <th className="py-3 px-4">Bound Device ID</th>
                  <th className="py-3 px-4">Expiry</th>
                  <th className="py-3 px-4 text-right">Data Used</th>
                  <th className="py-3 px-4 text-right">Support Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-sm">
                {users.map((user) => {
                  const isExpired = new Date(user.expiresAt).getTime() <= Date.now();
                  const isBusy = busyUser === user.username;
                  return (
                    <tr key={user.username} className="hover:bg-slate-800/30 transition-colors">
                      <td className="py-3.5 px-4 font-medium text-slate-100">{user.username}</td>
                      <td className="py-3.5 px-4 font-mono text-xs tabular-nums">
                        {user.boundDeviceId ? (
                          <span className="inline-flex items-center gap-1.5 text-slate-200">
                            <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                            <span>{user.boundDeviceId}</span>
                          </span>
                        ) : (
                          <span className="text-slate-500">Unbound</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 tabular-nums">
                        <span className={isExpired ? 'text-red-400 font-medium' : 'text-slate-300'}>
                          {new Date(user.expiresAt).toLocaleDateString()}
                        </span>
                        <span className="text-slate-600 mx-1.5" aria-hidden="true">
                          ·
                        </span>
                        <span className={`text-xs ${isExpired ? 'text-red-400' : 'text-emerald-400'}`}>
                          {isExpired ? 'Expired' : 'Active'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-300">
                        {user.dataUsedGb.toFixed(2)} / {user.dataLimitGb} GB
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={!user.boundDeviceId || isBusy}
                            onClick={() => void handleResetDevice(user.username)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-700 bg-[#090D14] hover:bg-slate-800 disabled:opacity-40 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Unlock className="w-3.5 h-3.5 text-amber-400" />
                            <span>Reset Device</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleExpiryAdjust(user.username, isExpired ? 30 : -1)}
                            className="px-2.5 py-1.5 rounded-md border border-slate-700 bg-[#090D14] hover:bg-slate-800 disabled:opacity-40 text-xs font-medium text-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {isExpired ? 'Renew +30d' : 'Expire Now'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
