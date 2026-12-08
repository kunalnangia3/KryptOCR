import React, { useState, useEffect } from 'react';
import {
  Settings,
  Save,
  CheckCircle2,
  AlertCircle,
  Shield,
  Cpu,
  Sliders,
  Mail,
  Clock,
  KeyRound,
  UserCheck,
  LogOut,
  FileText,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { UserRole, PlatformSettings } from '../types/platform';
import { fetchJson, setAuthSessionToken, setApiAccessContext } from '../utils/api';

interface Props {
  userRole: UserRole;
  centreScope: string;
  onRoleChange?: (role: UserRole) => void;
  onScopeChange?: (scope: string) => void;
}

interface ProvisionedUser {
  email: string;
  name: string;
  role: string;
  centreScope: string;
}

export const SettingsView: React.FC<Props> = ({
  userRole,
  centreScope,
  onRoleChange,
  onScopeChange,
}) => {
  const [settings, setSettings] = useState<PlatformSettings>({
    defaultOcrEngine: 'tesseract_local',
    workerConcurrency: 4,
    confidenceThreshold: 95,
    retentionDays: 180,
    digestTime: '08:30',
    opsEmail: 'ops.director@kryptocr.local',
    disableExternalAi: true,
    autoVerifyThreshold: 95,
    slaHours: 48,
    updatedAt: '',
    updatedBy: 'system',
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Authentication & session management state
  const [sessionUser, setSessionUser] = useState<{
    email: string;
    name: string;
    role: string;
    centreScope: string;
  } | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(true);
  const [provisionedUsers, setProvisionedUsers] = useState<ProvisionedUser[]>([]);
  const [selectedAuthEmail, setSelectedAuthEmail] = useState('admin@kryptocr.local');
  const [authPassword, setAuthPassword] = useState('KryptOCR#Admin2026');
  const [authStatusMessage, setAuthStatusMessage] = useState<string | null>(null);

  const isRestricted = userRole === 'Auditor' || userRole === 'Reviewer';

  useEffect(() => {
    loadSettings();
    loadSession();
    loadProvisionedCatalog();
  }, []);

  async function loadSettings() {
    try {
      setLoading(true);
      const data = await fetchJson<PlatformSettings>('/api/settings');
      setSettings(data);
      setErrorMessage(null);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to load persisted settings');
    } finally {
      setLoading(false);
    }
  }

  async function loadSession() {
    try {
      const data = await fetchJson<{
        isAuthenticated: boolean;
        isDemoMode: boolean;
        userEmail?: string;
        userName?: string;
        role: string;
        centreScope: string;
      }>('/api/auth/session');

      setIsDemoMode(data.isDemoMode);
      if (data.isAuthenticated && data.userEmail) {
        setSessionUser({
          email: data.userEmail,
          name: data.userName || data.userEmail,
          role: data.role,
          centreScope: data.centreScope,
        });
      } else {
        setSessionUser(null);
      }
    } catch {
      setIsDemoMode(true);
      setSessionUser(null);
    }
  }

  async function loadProvisionedCatalog() {
    try {
      const data = await fetchJson<{ users: ProvisionedUser[] }>('/api/auth/provisioned-catalog');
      if (data.users && data.users.length > 0) {
        setProvisionedUsers(data.users);
      }
    } catch {
      // ignore
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (isRestricted) return;

    try {
      setSaving(true);
      setErrorMessage(null);
      const updated = await fetchJson<PlatformSettings>('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      setSettings(updated);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 4000);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to save settings to server');
    } finally {
      setSaving(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    try {
      setAuthStatusMessage('Authenticating credentials...');
      const res = await fetchJson<{
        ok: boolean;
        token: string;
        user: { email: string; name: string; role: string; centreScope: string };
      }>('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: selectedAuthEmail, password: authPassword }),
      });

      if (res.token) {
        setAuthSessionToken(res.token);
        setSessionUser(res.user);
        setIsDemoMode(false);
        setApiAccessContext(res.user.role, res.user.centreScope);
        if (onRoleChange) onRoleChange(res.user.role as UserRole);
        if (onScopeChange) onScopeChange(res.user.centreScope);
        setAuthStatusMessage(`Logged in successfully as ${res.user.name} (${res.user.role})`);
        setTimeout(() => setAuthStatusMessage(null), 3500);
      }
    } catch (err: any) {
      setAuthStatusMessage(`Authentication failed: ${err.message || 'Invalid credentials'}`);
    }
  }

  async function handleLogout() {
    try {
      await fetchJson('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthSessionToken(null);
    setSessionUser(null);
    setIsDemoMode(true);
    setAuthStatusMessage('Session terminated. Switched back to simulated demo role.');
    setTimeout(() => setAuthStatusMessage(null), 3500);
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-slate-500 uppercase tracking-wider">
            Platform Configuration &amp; Security Governance
          </p>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2 mt-0.5">
            <Settings className="w-5 h-5 text-slate-700" />
            KryptOCR 100% Configurable Settings Menu
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            Persisted in SQLite database (<code className="font-mono text-slate-800">app_settings</code> table).
            Controls OCR engine defaults, concurrency, SLA parameters, CERT-In retention, and air-gapped security policies.
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <div className="text-xs font-mono px-3 py-1.5 bg-slate-100 border border-slate-200 text-slate-700">
            Current Role: <strong>{userRole}</strong> · Scope: <strong>{centreScope}</strong>
          </div>
          {settings.updatedAt && (
            <p className="text-[11px] font-mono text-slate-500">
              Last saved: {new Date(settings.updatedAt).toLocaleString()} ({settings.updatedBy || 'admin'})
            </p>
          )}
        </div>
      </div>

      {/* Notifications */}
      {saveSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          Settings successfully persisted to server database and applied across active background workers.
        </div>
      )}

      {errorMessage && (
        <div className="p-4 bg-red-50 border border-red-300 text-red-900 text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
          {errorMessage}
        </div>
      )}

      {/* Enterprise Authentication & Session Management (P0 Security) */}
      <div className="bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-slate-700" />
            <h2 className="text-sm font-bold text-slate-900">
              Enterprise Identity &amp; Server-Side Session Verification
            </h2>
          </div>
          <span
            className={`text-xs px-2.5 py-0.5 font-mono font-medium border ${
              isDemoMode
                ? 'bg-amber-50 text-amber-800 border-amber-300'
                : 'bg-emerald-50 text-emerald-800 border-emerald-300'
            }`}
          >
            {isDemoMode ? 'SIMULATED DEMO ROLE (Header Fallback)' : 'AUTHENTICATED ENTERPRISE SESSION'}
          </span>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          KryptOCR enforces server-validated authentication with PBKDF2/SHA-256 hashed credentials, 60-second rate-limiting,
          and secure 32-byte tokens in <code className="font-mono text-slate-800">auth_sessions</code>.
          Unlike legacy UI headers, authenticated sessions bind server-authoritative role and regional centre boundaries.
        </p>

        {sessionUser ? (
          <div className="bg-slate-50 border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-slate-900 text-white flex items-center justify-center font-bold text-xs">
                {sessionUser.name.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                  {sessionUser.name} &lt;{sessionUser.email}&gt;
                </p>
                <p className="text-[11px] font-mono text-slate-500">
                  Role: <strong className="text-slate-800">{sessionUser.role}</strong> · Scope:{' '}
                  <strong className="text-slate-800">{sessionUser.centreScope}</strong>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-xs text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 text-slate-500" />
              Sign Out to Demo Mode
            </button>
          </div>
        ) : (
          <form onSubmit={handleLogin} className="bg-slate-50 border border-slate-200 p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-700">
                  Provisioned Account
                </label>
                <select
                  value={selectedAuthEmail}
                  onChange={(e) => {
                    const email = e.target.value;
                    setSelectedAuthEmail(email);
                    if (email === 'admin@kryptocr.local') setAuthPassword('KryptOCR#Admin2026');
                    else if (email === 'manager.kharghar@kryptocr.local') setAuthPassword('Manager#Kharghar2026');
                    else if (email === 'reviewer.pune@kryptocr.local') setAuthPassword('Reviewer#Pune2026');
                    else if (email === 'operator.bengaluru@kryptocr.local') setAuthPassword('Operator#Bengaluru2026');
                    else if (email === 'auditor@kryptocr.local') setAuthPassword('Auditor#Safe2026');
                  }}
                  className="w-full px-2.5 py-1.5 border border-slate-300 bg-white text-xs font-mono text-slate-900"
                >
                  {provisionedUsers.map((u) => (
                    <option key={u.email} value={u.email}>
                      {u.name} ({u.role})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-700">
                  Password (PBKDF2 SHA-256)
                </label>
                <input
                  type="password"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 bg-white text-xs font-mono text-slate-900"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-1.5 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Authenticate Session
                </button>
              </div>
            </div>

            {authStatusMessage && (
              <p className="text-xs font-mono text-slate-700 bg-white border border-slate-200 px-3 py-1.5">
                {authStatusMessage}
              </p>
            )}
          </form>
        )}
      </div>

      {/* Main Settings Form */}
      <form onSubmit={handleSave} className="space-y-6">
        {/* Section 1: OCR & Processing Architecture */}
        <div className="bg-white border border-slate-200 p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-200 pb-3">
            <Cpu className="w-4 h-4 text-slate-700" />
            OCR Engine &amp; Worker Concurrency Defaults
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Default OCR Engine
              </label>
              <select
                value={settings.defaultOcrEngine}
                onChange={(e) => setSettings({ ...settings, defaultOcrEngine: e.target.value })}
                disabled={isRestricted || loading}
                className="w-full px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-900"
              >
                <option value="tesseract_local">Tesseract 5 LSTM (Local CPU)</option>
                <option value="auto_router">Auto-Router (Confidence Fallback Pipeline)</option>
                <option value="paddleocr_local">PaddleOCR PP-OCRv4 (:8001 sidecar)</option>
                <option value="easyocr_local">EasyOCR PyTorch (:8001 sidecar)</option>
                <option value="doctr_local">docTR Mindee (:8001 sidecar)</option>
                <option value="surya_local">Surya Reading-Order (:8001 sidecar)</option>
                <option value="marker_olmocr_local">Marker / olmOCR Markdown (:8001)</option>
                <option value="kraken_local">Kraken Degraded Scan (:8001 sidecar)</option>
              </select>
              <p className="text-[11px] text-slate-500">
                Primary extraction engine for batch operations and custom uploads.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Worker Concurrency (Parallel Threads)
              </label>
              <select
                value={String(settings.workerConcurrency)}
                onChange={(e) => setSettings({ ...settings, workerConcurrency: Number(e.target.value) })}
                disabled={isRestricted || loading}
                className="w-full px-3 py-2 border border-slate-300 bg-white text-xs font-mono text-slate-900"
              >
                <option value="2">2 Workers (Low Resource / Edge Deployment)</option>
                <option value="4">4 Workers (Standard Balanced Production)</option>
                <option value="8">8 Workers (High Throughput Dedicated Server)</option>
              </select>
              <p className="text-[11px] text-slate-500">
                Number of concurrent worker threads for 50-form batch extraction.
              </p>
            </div>
          </div>
        </div>

        {/* Section 2: Validation, Auto-Verify & SLA */}
        <div className="bg-white border border-slate-200 p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-200 pb-3">
            <Sliders className="w-4 h-4 text-slate-700" />
            eKYC Validation, Auto-Verification &amp; Human Review SLA
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Auto-Verification Threshold (%)
              </label>
              <input
                type="number"
                min="80"
                max="99"
                value={settings.confidenceThreshold}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    confidenceThreshold: Number(e.target.value),
                    autoVerifyThreshold: Number(e.target.value),
                  })
                }
                disabled={isRestricted || loading}
                className="w-full px-3 py-2 border border-slate-300 text-xs font-mono text-slate-900"
              />
              <p className="text-[11px] text-slate-500">
                Extractions at or above this percentage qualify for auto-verification if all cross-document rules pass.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Human Review SLA Window (Hours)
              </label>
              <select
                value={String(settings.slaHours || 48)}
                onChange={(e) => setSettings({ ...settings, slaHours: Number(e.target.value) })}
                disabled={isRestricted || loading}
                className="w-full px-3 py-2 border border-slate-300 bg-white text-xs font-mono text-slate-900"
              >
                <option value="24">24 Hours (Express Processing)</option>
                <option value="48">48 Hours (Standard Enterprise SLA)</option>
                <option value="72">72 Hours (Relaxed Operational SLA)</option>
              </select>
              <p className="text-[11px] text-slate-500">
                Default deadline for pending trainee reviews before escalating to supervisor.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Data Retention Period (Days)
              </label>
              <input
                type="number"
                min="30"
                max="365"
                value={settings.retentionDays}
                onChange={(e) => setSettings({ ...settings, retentionDays: Number(e.target.value) })}
                disabled={isRestricted || loading}
                className="w-full px-3 py-2 border border-slate-300 text-xs font-mono text-slate-900"
              />
              <p className="text-[11px] text-slate-500">
                CERT-In April 2022 mandate requires a minimum of 180 days local audit log retention.
              </p>
            </div>
          </div>
        </div>

        {/* Section 3: Security & Offline Boundaries */}
        <div className="bg-white border border-slate-200 p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-200 pb-3">
            <Shield className="w-4 h-4 text-slate-700" />
            Security, Privacy &amp; Air-Gapped Boundaries
          </h2>

          <div className="space-y-3">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.disableExternalAi}
                onChange={(e) => setSettings({ ...settings, disableExternalAi: e.target.checked })}
                disabled={isRestricted || loading}
                className="mt-0.5"
              />
              <div>
                <span className="text-xs font-semibold text-slate-900">
                  Strictly Prohibit External AI Egress (<code className="font-mono">DISABLE_EXTERNAL_AI=true</code>)
                </span>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  When enabled, all outbound Gemini API calls are blocked at runtime. KryptOCR operates 100% air-gapped with local models.
                </p>
              </div>
            </label>
          </div>
        </div>

        {/* Section 4: Notifications & Operational Alerts */}
        <div className="bg-white border border-slate-200 p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-200 pb-3">
            <Mail className="w-4 h-4 text-slate-700" />
            Daily Digest Alerts &amp; Notifications
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Default Scheduled Digest Time (IST)
              </label>
              <input
                type="text"
                value={settings.digestTime}
                onChange={(e) => setSettings({ ...settings, digestTime: e.target.value })}
                disabled={isRestricted || loading}
                className="w-full px-3 py-2 border border-slate-300 text-xs font-mono text-slate-900"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Central Operations Director Email
              </label>
              <input
                type="email"
                value={settings.opsEmail}
                onChange={(e) => setSettings({ ...settings, opsEmail: e.target.value })}
                disabled={isRestricted || loading}
                className="w-full px-3 py-2 border border-slate-300 text-xs font-mono text-slate-900"
              />
            </div>
          </div>
        </div>

        {/* Action Bar */}
        <div className="flex items-center justify-between gap-4 pt-2">
          <a
            href="/api/export/brd-prd"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileText className="w-3.5 h-3.5 text-slate-500" />
            Download BRD/PRD Documentation
            <ExternalLink className="w-3 h-3 text-slate-400" />
          </a>

          <button
            type="submit"
            disabled={isRestricted || saving || loading}
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            {saving ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                Persisting to Database...
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                Save Configuration to Server
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
