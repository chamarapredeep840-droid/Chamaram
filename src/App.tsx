import { Component, useCallback, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { VpnDashboard } from './components/VpnDashboard';
import { fetchSystemStatus } from './services/api';
import type { SystemStatus, VpnUser } from './types/vpn';
import {
  getDeviceSlotIds,
  regenerateDeviceSlot,
  setActiveDeviceSlot,
  type DeviceSlot,
} from './utils/device';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Unexpected rendering error.' };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Handled by fallback UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#090D14] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#101622] border border-slate-800 rounded-2xl p-6 space-y-4">
            <h1 className="font-display text-lg font-semibold text-white">ChamaraVPN UI Recovery</h1>
            <p className="text-sm text-slate-400">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-medium text-white cursor-pointer"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ChamaraVpnApp() {
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [deviceState, setDeviceState] = useState(() => getDeviceSlotIds());

  // Auth and Admin JWTs remain strictly in React memory (never persisted to localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [user, setUser] = useState<VpnUser | null>(null);
  const [deviceJustBound, setDeviceJustBound] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [logoutNotice, setLogoutNotice] = useState<string | null>(null);

  const refreshSystemStatus = useCallback(() => {
    void fetchSystemStatus()
      .then((status) => setSystemStatus(status))
      .catch(() => {
        // Handled cleanly if server is restarting
      });
  }, []);

  useEffect(() => {
    refreshSystemStatus();
  }, [refreshSystemStatus]);

  const handleSelectDeviceSlot = (slot: DeviceSlot) => {
    setActiveDeviceSlot(slot);
    setDeviceState(getDeviceSlotIds());
  };

  const handleRegenerateDevice = (slot: DeviceSlot) => {
    regenerateDeviceSlot(slot);
    setDeviceState(getDeviceSlotIds());
  };

  const currentDeviceId =
    deviceState.activeSlot === 'secondary' ? deviceState.secondary : deviceState.primary;

  if (!authToken || !user) {
    return (
      <>
        {logoutNotice && (
          <div className="bg-amber-950/60 border-b border-amber-800/70 px-6 py-2.5 text-center text-xs text-amber-200 flex items-center justify-center gap-4">
            <span>{logoutNotice}</span>
            <button
              type="button"
              onClick={() => setLogoutNotice(null)}
              className="underline hover:text-white cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
        <AuthScreen
          systemStatus={systemStatus}
          activeSlot={deviceState.activeSlot}
          primaryDeviceId={deviceState.primary}
          secondaryDeviceId={deviceState.secondary}
          onSelectDeviceSlot={handleSelectDeviceSlot}
          onRegenerateDevice={handleRegenerateDevice}
          onLoginSuccess={({ token, user: loggedInUser, deviceJustBound: boundNow }) => {
            setLogoutNotice(null);
            setAuthToken(token);
            setUser(loggedInUser);
            setDeviceJustBound(boundNow);
          }}
          adminToken={adminToken}
          onAdminAuthenticated={(token) => setAdminToken(token)}
          onAdminLogout={() => setAdminToken(null)}
          onStatusUpdated={refreshSystemStatus}
        />
      </>
    );
  }

  return (
    <VpnDashboard
      authToken={authToken}
      user={user}
      deviceId={currentDeviceId}
      deviceJustBound={deviceJustBound}
      systemStatus={systemStatus}
      adminToken={adminToken}
      onAdminAuthenticated={(token) => setAdminToken(token)}
      onAdminLogout={() => setAdminToken(null)}
      onStatusUpdated={refreshSystemStatus}
      onUserUpdated={(updatedUser) => setUser(updatedUser)}
      onLoggedOut={(notice) => {
        setAuthToken(null);
        setUser(null);
        setDeviceJustBound(false);
        if (notice) setLogoutNotice(notice);
      }}
    />
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <ChamaraVpnApp />
    </AppErrorBoundary>
  );
}
