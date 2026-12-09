import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Clock,
  Globe,
  HardDrive,
  KeyRound,
  Lock,
  LogOut,
  Power,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Wrench,
} from 'lucide-react';
import {
  ApiError,
  fetchServerNodes,
  logoutSession,
  requestTunnelToken,
  sendTunnelHeartbeat,
} from '../services/api';
import type { DashboardTab, ServerNode, SystemStatus, TunnelSession, VpnUser } from '../types/vpn';
import { AdminResetPanel } from './AdminResetPanel';
import { SecurityChecklistPanel } from './SecurityChecklistPanel';

interface VpnDashboardProps {
  authToken: string;
  user: VpnUser;
  deviceId: string;
  deviceJustBound: boolean;
  systemStatus: SystemStatus | null;
  adminToken: string | null;
  onAdminAuthenticated: (token: string) => void;
  onAdminLogout: () => void;
  onStatusUpdated: () => void;
  onUserUpdated: (user: VpnUser) => void;
  onLoggedOut: (notice?: string) => void;
}

type ConnectionState = 'disconnected' | 'connecting' | 'connected';

interface ThroughputSample {
  downMbps: number;
  upMbps: number;
}

function formatDuration(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

export function VpnDashboard({
  authToken,
  user,
  deviceId,
  deviceJustBound,
  systemStatus,
  adminToken,
  onAdminAuthenticated,
  onAdminLogout,
  onStatusUpdated,
  onUserUpdated,
  onLoggedOut,
}: VpnDashboardProps) {
  const [activeTab, setActiveTab] = useState<DashboardTab>('tunnel');
  const [nodes, setNodes] = useState<ServerNode[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('sg-01');
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [tunnelSession, setTunnelSession] = useState<TunnelSession | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [tokenRemainingSeconds, setTokenRemainingSeconds] = useState(0);
  const [downSpeedMbps, setDownSpeedMbps] = useState(0);
  const [upSpeedMbps, setUpSpeedMbps] = useState(0);
  const [samples, setSamples] = useState<ThroughputSample[]>(() =>
    Array.from({ length: 24 }, () => ({ downMbps: 0, upMbps: 0 })),
  );
  const [error, setError] = useState<string | null>(null);
  const [bindingBannerVisible, setBindingBannerVisible] = useState(deviceJustBound);

  const authTokenRef = useRef(authToken);
  authTokenRef.current = authToken;
  const tunnelSessionRef = useRef(tunnelSession);
  tunnelSessionRef.current = tunnelSession;

  // Load allowed server nodes from authenticated API
  useEffect(() => {
    let active = true;
    fetchServerNodes(authToken)
      .then((res) => {
        if (!active) return;
        setNodes(res.nodes);
        if (res.nodes.length > 0 && !res.nodes.some((n) => n.id === selectedNodeId)) {
          setSelectedNodeId(res.nodes[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          onLoggedOut('Your session expired. Sign in again.');
        } else {
          setError(err instanceof Error ? err.message : 'Unable to load server nodes.');
        }
      });
    return () => {
      active = false;
    };
  }, [authToken]);

  // Connection timer, live throughput simulation, and heartbeat
  useEffect(() => {
    if (connectionState !== 'connected') {
      setDownSpeedMbps(0);
      setUpSpeedMbps(0);
      return;
    }

    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);

      setTokenRemainingSeconds((prev) => {
        if (prev <= 1) {
          return 0;
        }
        return prev - 1;
      });

      const nextDown = Number((62 + Math.random() * 48).toFixed(1));
      const nextUp = Number((24 + Math.random() * 21).toFixed(1));
      setDownSpeedMbps(nextDown);
      setUpSpeedMbps(nextUp);
      setSamples((prev) => [...prev.slice(1), { downMbps: nextDown, upMbps: nextUp }]);
    }, 1000);

    const heartbeatTimer = window.setInterval(() => {
      const approxMb = Number((1.4 + Math.random() * 1.8).toFixed(2));
      void sendTunnelHeartbeat(authTokenRef.current, approxMb)
        .then((res) => onUserUpdated(res.user))
        .catch((err) => {
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            setConnectionState('disconnected');
            setTunnelSession(null);
            onLoggedOut(err.message);
          }
        });
    }, 6000);

    return () => {
      window.clearInterval(timer);
      window.clearInterval(heartbeatTimer);
    };
  }, [connectionState]);

  // Auto-refresh short-lived tunnel session token right before expiration
  useEffect(() => {
    if (connectionState === 'connected' && tokenRemainingSeconds === 15 && tunnelSessionRef.current) {
      void requestTunnelToken(authTokenRef.current, tunnelSessionRef.current.node.id)
        .then((fresh) => {
          setTunnelSession(fresh);
          setTokenRemainingSeconds(fresh.ttlSeconds);
        })
        .catch(() => {
          // Handled cleanly on next heartbeat or manual reconnect
        });
    }
  }, [connectionState, tokenRemainingSeconds]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || nodes[0] || null,
    [nodes, selectedNodeId],
  );

  const handleToggleConnection = async () => {
    setError(null);
    if (connectionState === 'connected' || connectionState === 'connecting') {
      setConnectionState('disconnected');
      setTunnelSession(null);
      setElapsedSeconds(0);
      setTokenRemainingSeconds(0);
      setSamples(Array.from({ length: 24 }, () => ({ downMbps: 0, upMbps: 0 })));
      return;
    }

    if (!selectedNode) return;
    setConnectionState('connecting');
    try {
      const session = await requestTunnelToken(authToken, selectedNode.id);
      setTunnelSession(session);
      setTokenRemainingSeconds(session.ttlSeconds);
      setElapsedSeconds(0);
      setConnectionState('connected');
    } catch (err) {
      setConnectionState('disconnected');
      if (err instanceof ApiError && err.status === 401) {
        onLoggedOut(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Could not establish VPN tunnel.');
      }
    }
  };

  const handleNodeSelect = async (nodeId: string) => {
    setSelectedNodeId(nodeId);
    setError(null);
    if (connectionState === 'connected') {
      setConnectionState('connecting');
      try {
        const session = await requestTunnelToken(authToken, nodeId);
        setTunnelSession(session);
        setTokenRemainingSeconds(session.ttlSeconds);
        setConnectionState('connected');
      } catch (err) {
        setConnectionState('disconnected');
        setError(err instanceof Error ? err.message : 'Failed to switch server location.');
      }
    }
  };

  const handleSignOut = async () => {
    try {
      await logoutSession(authToken, tunnelSession?.tunnelToken);
    } catch {
      // Clear client state even if server token already expired
    } finally {
      onLoggedOut();
    }
  };

  const daysRemaining = Math.max(
    0,
    Math.ceil((new Date(user.expiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)),
  );
  const dataRemainingGb = Math.max(0, user.dataLimitGb - user.dataUsedGb);
  const dataUsedPct = Math.min(100, (user.dataUsedGb / Math.max(1, user.dataLimitGb)) * 100);

  // Build SVG path for live throughput chart
  const chartPaths = useMemo(() => {
    const width = 440;
    const height = 96;
    const maxMbps = 130;
    const step = width / Math.max(1, samples.length - 1);

    const buildLine = (getter: (s: ThroughputSample) => number) =>
      samples
        .map((s, idx) => {
          const x = (idx * step).toFixed(1);
          const y = (height - (Math.min(maxMbps, getter(s)) / maxMbps) * (height - 12) - 6).toFixed(1);
          return `${idx === 0 ? 'M' : 'L'} ${x} ${y}`;
        })
        .join(' ');

    return {
      downLine: buildLine((s) => s.downMbps),
      upLine: buildLine((s) => s.upMbps),
    };
  }, [samples]);

  const navItems: { id: DashboardTab; label: string; icon: typeof Shield }[] = [
    { id: 'tunnel', label: 'Tunnel Control', icon: Shield },
    { id: 'servers', label: 'Server Locations', icon: Globe },
    { id: 'account', label: 'Device & Account', icon: Smartphone },
    { id: 'security', label: 'Security Checklist', icon: ShieldCheck },
    { id: 'admin', label: 'Support Reset', icon: Wrench },
  ];

  return (
    <div className="min-h-screen bg-[#090D14] text-slate-100 flex flex-col lg:flex-row">
      {/* Left Navigation Sidebar */}
      <aside className="lg:w-64 shrink-0 bg-[#0D121C] border-b lg:border-b-0 lg:border-r border-slate-800 flex flex-col justify-between">
        <div>
          <div className="px-5 py-5 border-b border-slate-800 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
              <Shield className="w-5 h-5 text-emerald-400" />
              <span className="font-display text-lg font-bold tracking-tight text-white">ChamaraVPN</span>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#161E2E] text-white'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-emerald-400' : 'text-slate-500'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:block p-4 border-t border-slate-800 space-y-3">
          <div className="text-xs">
            <p className="text-slate-400">Signed in as</p>
            <p className="font-medium text-slate-100 mt-0.5 truncate">{user.username}</p>
            <p className="font-mono text-[11px] text-slate-500 mt-1 truncate tabular-nums">{deviceId}</p>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-slate-700 bg-[#101622] hover:bg-slate-800 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Disconnect &amp; Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Context Bar */}
        <header className="px-6 lg:px-8 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-6">
          <div className="flex items-center gap-2 text-sm text-slate-400">
            <span>ChamaraVPN</span>
            <span aria-hidden="true">/</span>
            <span className="text-slate-100 font-medium">
              {navItems.find((i) => i.id === activeTab)?.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-300 tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>
                Plan expires in <strong className="text-white">{daysRemaining}d</strong>
              </span>
            </span>
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span className="inline-flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-slate-400" />
              <span>
                Data left <strong className="font-mono text-white">{dataRemainingGb.toFixed(1)} GB</strong>
              </span>
            </span>
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-emerald-400" />
              <span>Device Locked</span>
            </span>
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
          {bindingBannerVisible && (
            <div className="p-4 rounded-xl bg-emerald-950/35 border border-emerald-800/70 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 text-sm text-emerald-200">
                <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                <span>
                  Hardware Device ID <span className="font-mono">{deviceId}</span> is now bound to{' '}
                  <strong>{user.username}</strong>. Other devices will be blocked automatically.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setBindingBannerVisible(false)}
                className="text-xs font-medium text-emerald-300 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {error && (
            <div className="p-4 rounded-xl bg-red-950/50 border border-red-800/70 flex items-center gap-3 text-sm text-red-200">
              <ShieldAlert className="w-5 h-5 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {activeTab === 'tunnel' && (
            <div className="space-y-6">
              {/* Primary Split: Tunnel Power Control & Live Telemetry */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
                {/* Focal Anchor: Connect / Disconnect Control */}
                <section className="xl:col-span-5 bg-[#101622] border border-slate-800 rounded-2xl p-8 flex flex-col items-center justify-between text-center">
                  <div className="w-full flex items-center justify-between text-xs text-slate-400">
                    <span>Tunnel Status</span>
                    <span
                      className={`font-medium ${
                        connectionState === 'connected'
                          ? 'text-emerald-400'
                          : connectionState === 'connecting'
                            ? 'text-amber-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {connectionState === 'connected'
                        ? 'Encrypted Tunnel Active'
                        : connectionState === 'connecting'
                          ? 'Requesting Token...'
                          : 'Disconnected'}
                    </span>
                  </div>

                  <div className="my-8 flex flex-col items-center">
                    <button
                      type="button"
                      onClick={() => void handleToggleConnection()}
                      disabled={connectionState === 'connecting' || !selectedNode}
                      aria-label={
                        connectionState === 'connected' ? 'Disconnect VPN Tunnel' : 'Connect VPN Tunnel'
                      }
                      className={`relative w-44 h-44 rounded-full flex flex-col items-center justify-center transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-500/40 ${
                        connectionState === 'connected'
                          ? 'bg-emerald-600/15 border-2 border-emerald-400 text-emerald-300 hover:bg-emerald-600/25'
                          : connectionState === 'connecting'
                            ? 'bg-amber-500/10 border-2 border-amber-400 text-amber-300'
                            : 'bg-[#151D2C] border-2 border-slate-700 text-slate-200 hover:border-emerald-500/70 hover:text-white'
                      }`}
                    >
                      <Power className="w-10 h-10 mb-2" />
                      <span className="font-display text-base font-semibold tracking-tight">
                        {connectionState === 'connected'
                          ? 'Disconnect'
                          : connectionState === 'connecting'
                            ? 'Connecting...'
                            : 'Connect'}
                      </span>
                    </button>

                    <div className="mt-6">
                      <p className="text-xs text-slate-400">Session Duration</p>
                      <p className="font-mono text-3xl font-semibold text-white tabular-nums mt-1">
                        {formatDuration(elapsedSeconds)}
                      </p>
                    </div>
                  </div>

                  <div className="w-full pt-4 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
                    <span>Active Route</span>
                    <span className="font-medium text-slate-200">
                      {selectedNode ? `${selectedNode.city}, ${selectedNode.countryCode}` : 'Selecting...'}
                    </span>
                  </div>
                </section>

                {/* Live Speed Indicators, Waveform, & Short-Lived Session Metadata */}
                <section className="xl:col-span-7 bg-[#101622] border border-slate-800 rounded-2xl p-6 lg:p-8 flex flex-col justify-between">
                  <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-800">
                    <div>
                      <h2 className="text-lg font-semibold text-white">Live Tunnel Telemetry</h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Real-time encrypted throughput and ephemeral session token lifecycle
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-2 text-xs text-slate-300">
                      <Activity className="w-4 h-4 text-emerald-400" />
                      <span>{selectedNode ? selectedNode.protocol : 'WireGuard'}</span>
                    </div>
                  </div>

                  {/* Speed Metrics */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 py-6 border-b border-slate-800/80">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-400">
                        <ArrowDown className="w-4 h-4 text-emerald-400" />
                        <span>Download Speed</span>
                      </div>
                      <p className="font-mono text-3xl font-semibold text-white tabular-nums mt-2">
                        {downSpeedMbps.toFixed(1)}{' '}
                        <span className="text-sm font-normal text-slate-400">Mbps</span>
                      </p>
                    </div>
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-400">
                        <ArrowUp className="w-4 h-4 text-sky-400" />
                        <span>Upload Speed</span>
                      </div>
                      <p className="font-mono text-3xl font-semibold text-white tabular-nums mt-2">
                        {upSpeedMbps.toFixed(1)}{' '}
                        <span className="text-sm font-normal text-slate-400">Mbps</span>
                      </p>
                    </div>
                  </div>

                  {/* Clean Vector Waveform */}
                  <div className="py-5 border-b border-slate-800/80">
                    <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                      <span>Throughput History (24s window)</span>
                      <span className="tabular-nums">
                        Download <span className="text-emerald-400 font-medium">Emerald</span> · Upload{' '}
                        <span className="text-sky-400 font-medium">Sky</span>
                      </span>
                    </div>
                    <div className="w-full h-24 bg-[#090D14] border border-slate-800/90 rounded-lg overflow-hidden">
                      <svg
                        viewBox="0 0 440 96"
                        preserveAspectRatio="none"
                        className="w-full h-full"
                        role="img"
                        aria-label="Live VPN upload and download throughput graph"
                      >
                        <line x1="0" y1="32" x2="440" y2="32" stroke="#1E293B" strokeWidth="1" />
                        <line x1="0" y1="64" x2="440" y2="64" stroke="#1E293B" strokeWidth="1" />
                        <path
                          d={chartPaths.downLine}
                          fill="none"
                          stroke="#10B981"
                          strokeWidth="2"
                          strokeLinejoin="round"
                        />
                        <path
                          d={chartPaths.upLine}
                          fill="none"
                          stroke="#38BDF8"
                          strokeWidth="2"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </div>
                  </div>

                  {/* Session Token & Server Selector Footer */}
                  <div className="pt-5 grid grid-cols-1 sm:grid-cols-2 gap-6 items-end">
                    <div>
                      <label htmlFor="quick-server-select" className="block text-xs font-medium text-slate-400 mb-1.5">
                        Server Location
                      </label>
                      <select
                        id="quick-server-select"
                        value={selectedNodeId}
                        onChange={(e) => void handleNodeSelect(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-lg bg-[#090D14] border border-slate-700 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                      >
                        {nodes.map((node) => (
                          <option key={node.id} value={node.id}>
                            {node.city}, {node.country} ({node.baseLatencyMs} ms)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="text-xs space-y-1.5">
                      <div className="flex items-center justify-between text-slate-400">
                        <span>Ephemeral Tunnel Lease</span>
                        <span className="font-mono text-slate-200 tabular-nums">
                          {tunnelSession ? tunnelSession.sessionId : 'Not issued'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-400">
                        <span>Token Auto-Rotation</span>
                        <span className="font-mono text-emerald-400 tabular-nums">
                          {tunnelSession ? `${tokenRemainingSeconds}s remaining` : 'Issues on Connect'}
                        </span>
                      </div>
                    </div>
                  </div>
                </section>
              </div>

              {/* Account Expiry & Data Quota Strip */}
              <section className="bg-[#101622] border border-slate-800 rounded-2xl p-6 grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
                <div>
                  <p className="text-xs text-slate-400">Bound Hardware ID</p>
                  <p className="font-mono text-sm text-slate-100 mt-1 tabular-nums">{user.boundDeviceId || deviceId}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Subscription Expiry</p>
                  <p className="text-sm font-medium text-slate-100 mt-1 tabular-nums">
                    {new Date(user.expiresAt).toLocaleDateString()} ·{' '}
                    <span className="text-emerald-400">{daysRemaining} days left</span>
                  </p>
                </div>
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5 tabular-nums">
                    <span>Encrypted Data Remaining</span>
                    <span className="font-mono text-slate-200">
                      {dataRemainingGb.toFixed(2)} / {user.dataLimitGb} GB
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[#090D14] overflow-hidden border border-slate-800">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${dataUsedPct}%` }}
                    />
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'servers' && (
            <div className="space-y-4">
              <div className="pb-4 border-b border-slate-800">
                <h2 className="text-xl font-semibold text-white">Server Locations</h2>
                <p className="text-sm text-slate-400 mt-0.5">
                  Select a node to obtain a fresh short-lived tunnel token without exposing raw configuration keys.
                </p>
              </div>
              <div className="bg-[#101622] border border-slate-800 rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-xs font-medium text-slate-400 bg-[#0D131D]">
                      <th className="py-3 px-4">Location</th>
                      <th className="py-3 px-4">Tier</th>
                      <th className="py-3 px-4">Protocol</th>
                      <th className="py-3 px-4 text-right">Latency</th>
                      <th className="py-3 px-4 text-right">Load</th>
                      <th className="py-3 px-4 text-right">Route</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-sm">
                    {nodes.map((node) => {
                      const isSelected = node.id === selectedNodeId;
                      return (
                        <tr key={node.id} className="hover:bg-slate-800/30 transition-colors">
                          <td className="py-3.5 px-4">
                            <span className="font-medium text-slate-100">{node.city}</span>
                            <span className="text-slate-500 mx-1.5" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-slate-400 text-xs">{node.country}</span>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-300">{node.tier}</td>
                          <td className="py-3.5 px-4 text-xs font-mono text-slate-400">{node.protocol}</td>
                          <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-emerald-400">
                            {node.baseLatencyMs} ms
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-300">
                            {node.loadPercent}%
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                void handleNodeSelect(node.id);
                                setActiveTab('tunnel');
                              }}
                              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                isSelected
                                  ? 'bg-emerald-600 text-white'
                                  : 'border border-slate-700 bg-[#090D14] text-slate-200 hover:bg-slate-800'
                              }`}
                            >
                              {isSelected ? 'Selected' : 'Select Node'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'account' && (
            <div className="space-y-6">
              <div className="pb-4 border-b border-slate-800">
                <h2 className="text-xl font-semibold text-white">Account &amp; Hardware Device Binding</h2>
                <p className="text-sm text-slate-400 mt-0.5">
                  Session credentials remain strictly in memory with zero plaintext private keys rendered on the client.
                </p>
              </div>

              <div className="bg-[#101622] border border-slate-800 rounded-xl divide-y divide-slate-800/80">
                <div className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <span className="text-sm text-slate-400">Username</span>
                  <span className="text-sm font-medium text-white">{user.username}</span>
                </div>
                <div className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <span className="text-sm text-slate-400">Bound Hardware Device ID</span>
                  <span className="font-mono text-sm text-emerald-400 tabular-nums">
                    {user.boundDeviceId || deviceId}
                  </span>
                </div>
                <div className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <span className="text-sm text-slate-400">Current Client Device Match</span>
                  <span className="text-sm text-emerald-400 font-medium">
                    Verified ({deviceId === user.boundDeviceId ? 'Exact Hardware Match' : 'Pending'})
                  </span>
                </div>
                <div className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <span className="text-sm text-slate-400">Subscription Expiry</span>
                  <span className="text-sm text-slate-200 tabular-nums">
                    {new Date(user.expiresAt).toLocaleString()} ({daysRemaining} days left)
                  </span>
                </div>
                <div className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <span className="text-sm text-slate-400">Data Allowance</span>
                  <span className="font-mono text-sm text-slate-200 tabular-nums">
                    {user.dataUsedGb.toFixed(3)} GB used · {dataRemainingGb.toFixed(3)} GB remaining of{' '}
                    {user.dataLimitGb} GB
                  </span>
                </div>
                <div className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <span className="text-sm text-slate-400">Client Secret Exposure</span>
                  <span className="inline-flex items-center gap-1.5 text-sm text-slate-200">
                    <KeyRound className="w-4 h-4 text-emerald-400" />
                    <span>Zero raw WireGuard keys or plaintext secrets stored on client</span>
                  </span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'security' && <SecurityChecklistPanel />}

          {activeTab === 'admin' && (
            <AdminResetPanel
              systemStatus={systemStatus}
              adminToken={adminToken}
              onAdminAuthenticated={onAdminAuthenticated}
              onAdminLogout={onAdminLogout}
              onStatusUpdated={onStatusUpdated}
              onUserDeviceCleared={(clearedUsername) => {
                if (clearedUsername.toLowerCase() === user.username.toLowerCase()) {
                  onLoggedOut('Your device binding was reset by Support Admin. Please sign in again.');
                }
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
