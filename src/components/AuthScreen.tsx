import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  Shield,
  ShieldCheck,
  Smartphone,
  UserPlus,
  X,
} from 'lucide-react';
import { ApiError, loginWithDevice, registerAccount } from '../services/api';
import type { SystemStatus, VpnUser } from '../types/vpn';
import type { DeviceSlot } from '../utils/device';
import { AdminResetPanel } from './AdminResetPanel';

interface AuthScreenProps {
  systemStatus: SystemStatus | null;
  activeSlot: DeviceSlot;
  primaryDeviceId: string;
  secondaryDeviceId: string;
  onSelectDeviceSlot: (slot: DeviceSlot) => void;
  onRegenerateDevice: (slot: DeviceSlot) => void;
  onLoginSuccess: (payload: {
    token: string;
    user: VpnUser;
    deviceJustBound: boolean;
  }) => void;
  adminToken: string | null;
  onAdminAuthenticated: (token: string) => void;
  onAdminLogout: () => void;
  onStatusUpdated: () => void;
}

export function AuthScreen({
  systemStatus,
  activeSlot,
  primaryDeviceId,
  secondaryDeviceId,
  onSelectDeviceSlot,
  onRegenerateDevice,
  onLoginSuccess,
  adminToken,
  onAdminAuthenticated,
  onAdminLogout,
  onStatusUpdated,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const initialModeSynced = useRef(false);

  useEffect(() => {
    if (!initialModeSynced.current && systemStatus !== null) {
      initialModeSynced.current = true;
      if (systemStatus.userCount === 0) {
        setMode('register');
      }
    }
  }, [systemStatus]);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [planDays, setPlanDays] = useState<30 | 90 | 365>(30);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);
  const [successNote, setSuccessNote] = useState<string | null>(null);
  const [showAdminModal, setShowAdminModal] = useState(false);

  const currentDeviceId = activeSlot === 'secondary' ? secondaryDeviceId : primaryDeviceId;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessNote(null);
    setSubmitting(true);

    try {
      const cleanUsername = username.trim();
      if (mode === 'register') {
        await registerAccount({ username: cleanUsername, password, planDays });
        onStatusUpdated();
      }
      const res = await loginWithDevice({
        username: cleanUsername,
        password,
        deviceId: currentDeviceId,
      });
      onLoginSuccess({
        token: res.token,
        user: res.user,
        deviceJustBound: res.deviceJustBound,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ code: err.code, message: err.message });
      } else {
        setError({ message: 'Unable to reach authentication server.' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090D14] text-slate-100 flex flex-col justify-between">
      <header className="border-b border-slate-800/80 px-6 lg:px-10 py-4 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <Shield className="w-5 h-5 text-emerald-400" />
          <span className="font-display text-lg font-bold tracking-tight text-white">ChamaraVPN</span>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm text-slate-400">
          <span>Zero-Knowledge Access</span>
          <span aria-hidden="true" className="text-slate-700">·</span>
          <span>Single-Device Hardware Lock</span>
          <span aria-hidden="true" className="text-slate-700">·</span>
          <span>Short-Lived Session Tokens</span>
        </nav>

        <button
          type="button"
          onClick={() => setShowAdminModal(true)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-700 bg-[#101622] hover:bg-slate-800 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <KeyRound className="w-3.5 h-3.5 text-amber-400" />
          <span>Support Device Reset</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 lg:px-10 py-10">
        <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left Architectural Overview */}
          <section className="lg:col-span-6 bg-[#101622] border border-slate-800 rounded-2xl p-8 lg:p-10 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-emerald-400 tracking-wide">
                Device-Locked Tunnel Architecture
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-bold text-white mt-3 tracking-tight [text-wrap:balance]">
                Encrypted VPN access bound to one verified device.
              </h1>
              <p className="text-slate-400 text-base mt-4 leading-relaxed max-w-xl">
                ChamaraVPN binds your account to a single hardware Device ID on first sign-in and issues short-lived
                tunnel session tokens on demand—keeping raw server credentials off the client.
              </p>

              <div className="mt-8 divide-y divide-slate-800/80 border-t border-b border-slate-800/80">
                <div className="py-4 flex items-start gap-3.5">
                  <Smartphone className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-sm font-semibold text-slate-100">Strict Device ID Binding</h2>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                      First login locks the account to your hardware ID. Subsequent logins from any unrecognized device
                      receive a 403 Forbidden block.
                    </p>
                  </div>
                </div>
                <div className="py-4 flex items-start gap-3.5">
                  <Lock className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-sm font-semibold text-slate-100">Ephemeral 5-Minute Tunnel Tokens</h2>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                      Session tokens are signed per connection and stored only in memory—never persisted in browser
                      storage or plaintext configs.
                    </p>
                  </div>
                </div>
                <div className="py-4 flex items-start gap-3.5">
                  <ShieldCheck className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-sm font-semibold text-slate-100">Brute-Force & Expiry Enforcement</h2>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                      Rate-limited sign-in endpoints, bcrypt password hashing, and automatic subscription expiry checks
                      run server-side.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-8 pt-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
              <span>
                Registered Accounts:{' '}
                <strong className="font-mono tabular-nums text-slate-200">
                  {systemStatus ? systemStatus.userCount : '—'}
                </strong>
              </span>
              <span>
                Protocol: <strong className="text-slate-200">WireGuard / ChaCha20</strong>
              </span>
            </div>
          </section>

          {/* Right Auth & Device ID Card */}
          <section className="lg:col-span-6 bg-[#101622] border border-slate-800 rounded-2xl p-8 lg:p-10 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-4 pb-6 border-b border-slate-800">
                <div className="inline-flex p-1 rounded-lg bg-[#090D14] border border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                    }}
                    className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      mode === 'login' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError(null);
                    }}
                    className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      mode === 'register' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                <span className="text-xs text-slate-400">
                  {mode === 'login' ? 'Client Auth' : 'New Subscription'}
                </span>
              </div>

              {/* Simulated Hardware Device ID Switcher */}
              <div className="mt-6 pb-6 border-b border-slate-800/80">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-slate-300">Simulated Client Device ID</span>
                  <button
                    type="button"
                    onClick={() => onRegenerateDevice(activeSlot)}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-emerald-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Regenerate ID</span>
                  </button>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 bg-[#090D14] border border-slate-800 rounded-lg px-3.5 py-2.5">
                  <span className="font-mono text-xs sm:text-sm text-emerald-400 tabular-nums select-all">
                    {currentDeviceId}
                  </span>
                  <div className="inline-flex items-center gap-1 bg-[#101622] p-0.5 rounded-md border border-slate-800">
                    <button
                      type="button"
                      onClick={() => onSelectDeviceSlot('primary')}
                      className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        activeSlot === 'primary'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Device A
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectDeviceSlot('secondary')}
                      className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        activeSlot === 'secondary'
                          ? 'bg-amber-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Device B
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-500 mt-2">
                  Switch between Device A and Device B to test single-device 403 Forbidden lock enforcement.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="vpn-username" className="block text-sm font-medium text-slate-300 mb-1.5">
                    Username
                  </label>
                  <input
                    id="vpn-username"
                    type="text"
                    autoComplete="username"
                    required
                    minLength={3}
                    maxLength={32}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. chamara"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#090D14] border border-slate-700 text-slate-100 placeholder:text-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500"
                  />
                  {mode === 'register' && (
                    <p className="text-xs text-slate-500 mt-1">
                      3–32 characters using letters, numbers, underscores, dots, or hyphens.
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="vpn-password" className="block text-sm font-medium text-slate-300 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="vpn-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      required
                      minLength={8}
                      maxLength={128}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full pl-3.5 pr-11 py-2.5 rounded-lg bg-[#090D14] border border-slate-700 text-slate-100 placeholder:text-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {mode === 'register' && (
                  <div>
                    <span className="block text-sm font-medium text-slate-300 mb-1.5">Subscription Plan</span>
                    <div className="grid grid-cols-3 gap-2.5">
                      {([30, 90, 365] as const).map((days) => (
                        <button
                          key={days}
                          type="button"
                          onClick={() => setPlanDays(days)}
                          className={`py-2 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                            planDays === days
                              ? 'border-emerald-500 bg-emerald-500/10 text-emerald-300'
                              : 'border-slate-800 bg-[#090D14] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {days} Days · {days === 365 ? '1 TB' : days === 90 ? '500 GB' : '250 GB'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {error && (
                  <div className="p-3.5 rounded-lg bg-red-950/50 border border-red-800/70 text-sm text-red-200 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p>{error.message}</p>
                      {error.code === 'DEVICE_MISMATCH' && (
                        <button
                          type="button"
                          onClick={() => setShowAdminModal(true)}
                          className="text-xs font-medium text-amber-300 hover:text-amber-200 underline cursor-pointer"
                        >
                          Open Support Device Reset Console
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {successNote && (
                  <div className="p-3.5 rounded-lg bg-emerald-950/40 border border-emerald-800/70 text-sm text-emerald-200">
                    {successNote}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-sm font-semibold text-white transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  {mode === 'register' ? <UserPlus className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                  <span>
                    {submitting
                      ? mode === 'register'
                        ? 'Creating Account & Binding Device...'
                        : 'Verifying Device & Credentials...'
                      : mode === 'register'
                        ? 'Create Account & Sign In'
                        : 'Sign In & Bind Device'}
                  </span>
                </button>
              </form>
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t border-slate-800/80 px-6 lg:px-10 py-4 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-4">
        <span>ChamaraVPN Encrypted Access Client</span>
        <span>All auth credentials verified server-side via bcrypt &amp; HS256 JWT</span>
      </footer>

      {showAdminModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Support Device Reset"
        >
          <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto bg-[#090D14] border border-slate-800 rounded-2xl p-6">
            <div className="flex items-center justify-between pb-4 mb-5 border-b border-slate-800">
              <h2 className="font-display text-lg font-semibold text-white">Support Admin Console</h2>
              <button
                type="button"
                onClick={() => setShowAdminModal(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <AdminResetPanel
              systemStatus={systemStatus}
              adminToken={adminToken}
              onAdminAuthenticated={onAdminAuthenticated}
              onAdminLogout={onAdminLogout}
              onStatusUpdated={onStatusUpdated}
            />
          </div>
        </div>
      )}
    </div>
  );
}
