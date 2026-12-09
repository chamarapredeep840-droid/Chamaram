import { useState } from 'react';
import { CheckSquare, Lock, Server, ShieldCheck, Smartphone, Square } from 'lucide-react';

interface ChecklistItem {
  id: string;
  label: string;
  detail: string;
  implementedInApp?: boolean;
}

interface ChecklistSection {
  id: string;
  title: string;
  summary: string;
  icon: 'tokens' | 'ratelimit' | 'android' | 'firewall';
  items: ChecklistItem[];
}

const SECURITY_SECTIONS: ChecklistSection[] = [
  {
    id: 'tokens-tls',
    title: 'Short-Lived Tokens & HTTPS/TLS',
    summary: 'Eliminate static secrets on clients by issuing short-lived cryptographic credentials over TLS 1.3.',
    icon: 'tokens',
    items: [
      {
        id: 'tls-13',
        label: 'Enforce HTTPS with TLS 1.2/1.3 and HSTS',
        detail: 'Terminate TLS at Nginx/Cloudflare with Strict-Transport-Security and reject plain HTTP API traffic.',
      },
      {
        id: 'short-jwt',
        label: 'Keep auth tokens <= 15m and tunnel tokens <= 5m',
        detail: 'ChamaraVPN signs short-lived HS256 JWTs in memory and tracks jti revocation on logout or device reset.',
        implementedInApp: true,
      },
      {
        id: 'memory-only',
        label: 'Avoid persistent plaintext token or config storage',
        detail: 'Keep active Bearer tokens in runtime memory rather than localStorage or world-readable config files.',
        implementedInApp: true,
      },
      {
        id: 'ephemeral-wg',
        label: 'Provision ephemeral WireGuard peer keys per session',
        detail: 'Generate client keypairs on-device and exchange only the public key for a time-boxed tunnel lease.',
      },
    ],
  },
  {
    id: 'rate-limit',
    title: 'Rate Limiting & Brute-Force Protection',
    summary: 'Block credential stuffing, account enumeration, and automated API scraping.',
    icon: 'ratelimit',
    items: [
      {
        id: 'ip-rate-limit',
        label: 'Apply strict IP rate limits on /api/login and /api/admin/login',
        detail: 'Express rate-limit restricts burst sign-in attempts per IP window and returns 429 Too Many Requests.',
        implementedInApp: true,
      },
      {
        id: 'account-lockout',
        label: 'Enforce per-account cooldown after 5 failed passwords',
        detail: 'Server-side failure counters temporarily pause attempts per username without leaking whether an account exists.',
        implementedInApp: true,
      },
      {
        id: 'bcrypt-cost',
        label: 'Hash passwords with bcrypt (cost >= 12) and constant-time checks',
        detail: 'Dummy hash comparison on unknown usernames prevents timing-based user enumeration.',
        implementedInApp: true,
      },
      {
        id: 'device-lock',
        label: 'Bind one hardware Device ID per account to stop sharing',
        detail: 'Reject mismatched Device IDs with 403 Forbidden until support clears the binding via /api/device/reset.',
        implementedInApp: true,
      },
    ],
  },
  {
    id: 'android-hardening',
    title: 'Android Client Hardening (R8, Pinning & Tamper Checks)',
    summary: 'Protect mobile APKs from decompilation, MITM interception, and hooked environments.',
    icon: 'android',
    items: [
      {
        id: 'r8-obfuscation',
        label: 'Enable R8 / ProGuard minification and resource shrinking',
        detail: 'Set minifyEnabled true and shrinkResources true in release builds; strip debug logs via proguard-rules.pro.',
      },
      {
        id: 'ssl-pinning',
        label: 'Configure Certificate / Public-Key SSL Pinning',
        detail: 'Use OkHttp CertificatePinner + network_security_config.xml with a primary and backup SPKI pin hash.',
      },
      {
        id: 'play-integrity',
        label: 'Verify Play Integrity & detect root/Frida tampering',
        detail: 'Check Play Integrity API verdicts server-side before issuing tunnel tokens; detect Magisk, su binaries, and Frida hooks.',
      },
      {
        id: 'keystore',
        label: 'Store device keys in Android Keystore (StrongBox/TEE)',
        detail: 'Generate hardware-backed signing keys inside AndroidKeyStore so extracted backups cannot clone a Device ID.',
      },
    ],
  },
  {
    id: 'firewall-admin',
    title: 'Server Firewall & Admin Plane Isolation',
    summary: 'Separate public VPN/API traffic from privileged administrative endpoints.',
    icon: 'firewall',
    items: [
      {
        id: 'admin-vpn-only',
        label: 'Isolate admin routes behind an internal management VPN or allowlist',
        detail: 'Never expose /api/device/reset or admin dashboards to the public internet without mTLS or IP allowlisting.',
      },
      {
        id: 'ufw-ports',
        label: 'Lock host firewall to VPN UDP port + HTTPS 443 only',
        detail: 'Deny direct public access to internal Node ports (3000), SSH (restrict to bastion/WireGuard), and database ports.',
      },
      {
        id: 'non-root',
        label: 'Run Node.js and WireGuard services under least-privilege users',
        detail: 'Drop unnecessary Linux capabilities and store JWT/admin secrets in secret managers rather than source code.',
      },
      {
        id: 'audit-logs',
        label: 'Log device resets and 403 mismatch bursts with alerting',
        detail: 'Monitor sudden spikes in DEVICE_MISMATCH or 429 events to detect credential-sharing leaks early.',
      },
    ],
  },
];

export function SecurityChecklistPanel() {
  const [checked, setChecked] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const section of SECURITY_SECTIONS) {
      for (const item of section.items) {
        if (item.implementedInApp) {
          initial[item.id] = true;
        }
      }
    }
    return initial;
  });

  const totalCount = SECURITY_SECTIONS.reduce((sum, s) => sum + s.items.length, 0);
  const completedCount = Object.values(checked).filter(Boolean).length;

  const toggleItem = (id: string) => {
    setChecked((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderIcon = (type: ChecklistSection['icon']) => {
    switch (type) {
      case 'tokens':
        return <Lock className="w-5 h-5 text-emerald-400" />;
      case 'ratelimit':
        return <ShieldCheck className="w-5 h-5 text-sky-400" />;
      case 'android':
        return <Smartphone className="w-5 h-5 text-amber-400" />;
      case 'firewall':
        return <Server className="w-5 h-5 text-indigo-400" />;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-xl font-semibold text-slate-100">Security Hardening & Anti-Leak Checklist</h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Practical architecture controls to prevent credential sharing, API scraping, and reverse engineering.
          </p>
        </div>
        <div className="text-right tabular-nums">
          <span className="text-sm font-mono font-semibold text-emerald-400">
            {completedCount} / {totalCount}
          </span>
          <span className="text-xs text-slate-400 ml-2">controls verified</span>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {SECURITY_SECTIONS.map((section) => (
          <section
            key={section.id}
            className="bg-[#101622] border border-slate-800 rounded-xl p-5 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-start gap-3 pb-4 border-b border-slate-800/80">
                <div className="p-2 rounded-lg bg-[#090D14] border border-slate-800 shrink-0">
                  {renderIcon(section.icon)}
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-100">{section.title}</h3>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">{section.summary}</p>
                </div>
              </div>

              <ul className="divide-y divide-slate-800/70 mt-2">
                {section.items.map((item) => {
                  const isDone = Boolean(checked[item.id]);
                  return (
                    <li key={item.id} className="py-3 first:pt-2 last:pb-0">
                      <button
                        type="button"
                        onClick={() => toggleItem(item.id)}
                        className="w-full text-left flex items-start gap-3 group cursor-pointer"
                      >
                        <span className="mt-0.5 shrink-0">
                          {isDone ? (
                            <CheckSquare className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-500 group-hover:text-slate-300" />
                          )}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span
                            className={`block text-sm font-medium ${
                              isDone ? 'text-slate-100' : 'text-slate-300'
                            }`}
                          >
                            {item.label}
                          </span>
                          <span className="block text-xs text-slate-400 mt-1 leading-relaxed">
                            {item.detail}
                            {item.implementedInApp && (
                              <span className="text-emerald-400 font-medium"> · Active in this build</span>
                            )}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
