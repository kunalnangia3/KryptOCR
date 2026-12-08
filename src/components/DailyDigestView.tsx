import React, { useCallback, useEffect, useState } from 'react';
import {
  Mail,
  Send,
  Plus,
  RefreshCw,
  Download,
  Clock,
  Trash2,
  Eye,
  X,
  CheckCircle2,
  AlertTriangle,
  ArrowUpRight,
} from 'lucide-react';
import { NavTab, UserRole } from '../types/platform';
import { fetchJson } from '../utils/api';

interface DigestConfig {
  id: number;
  centre_name: string;
  manager_name: string;
  manager_email: string;
  schedule_time: string;
  enabled: number;
  include_critical_only: number;
  updated_at: string;
}

interface DigestLog {
  id: number;
  digest_date: string;
  centre_name: string;
  recipient_email: string;
  recipient_name: string;
  total_forms: number;
  verified_count: number;
  pending_count: number;
  failed_count: number;
  success_rate_pct: number;
  critical_exceptions_count: number;
  subject: string;
  body_text: string;
  body_html: string;
  delivery_status: string;
  sent_at: string;
}

interface DigestPreview {
  digestDate: string;
  windowLabel: string;
  totalForms: number;
  verifiedCount: number;
  pendingCount: number;
  failedCount: number;
  successRatePct: number;
  criticalExceptionsCount: number;
  subject: string;
  bodyText: string;
  bodyHtml: string;
}

interface Props {
  centreScope: string;
  userRole: UserRole;
  centres: { code: string; name: string }[];
  onOpenTab?: (tab: NavTab) => void;
}

export const DailyDigestView: React.FC<Props> = ({ centreScope, userRole, centres, onOpenTab }) => {
  const [configs, setConfigs] = useState<DigestConfig[]>([]);
  const [logs, setLogs] = useState<DigestLog[]>([]);
  const [preview, setPreview] = useState<DigestPreview | null>(null);
  const [externalAiBlocked, setExternalAiBlocked] = useState(true);
  const [smtpConfigured, setSmtpConfigured] = useState(false);

  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Add / Update schedule form
  const [formCentre, setFormCentre] = useState(
    centreScope !== 'All Centres' ? centreScope : centres[0]?.name || 'Kharghar Navi Mumbai'
  );
  const [managerName, setManagerName] = useState('');
  const [managerEmail, setManagerEmail] = useState('');
  const [scheduleTime, setScheduleTime] = useState('08:30');
  const [includeCriticalOnly, setIncludeCriticalOnly] = useState(false);

  const [previewMode, setPreviewMode] = useState<'html' | 'text'>('html');
  const [inspectedLog, setInspectedLog] = useState<DigestLog | null>(null);

  const isAuditor = userRole === 'Auditor';

  useEffect(() => {
    if (centreScope !== 'All Centres') {
      setFormCentre(centreScope);
    } else if (centres.length > 0 && !centres.some((c) => c.name === formCentre)) {
      setFormCentre(centres[0].name);
    }
  }, [centreScope, centres, formCentre]);

  const loadDigests = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchJson<{
        configs: DigestConfig[];
        logs: DigestLog[];
        livePreview: DigestPreview;
        externalAiBlocked: boolean;
        smtpConfigured: boolean;
      }>(`/api/digests?centre=${encodeURIComponent(centreScope)}`);
      setConfigs(data.configs || []);
      setLogs(data.logs || []);
      setPreview(data.livePreview || null);
      setExternalAiBlocked(Boolean(data.externalAiBlocked));
      setSmtpConfigured(Boolean(data.smtpConfigured));
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [centreScope]);

  useEffect(() => {
    loadDigests();
  }, [loadDigests]);

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (isAuditor || !managerName.trim() || !managerEmail.trim()) return;
    setNotice(null);
    try {
      await fetchJson('/api/digests/configs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          centreName: formCentre,
          managerName: managerName.trim(),
          managerEmail: managerEmail.trim(),
          scheduleTime,
          includeCriticalOnly,
        }),
      });
      setManagerName('');
      setManagerEmail('');
      setNotice(`Saved daily digest schedule for ${formCentre} at ${scheduleTime}.`);
      await loadDigests();
    } catch (err) {
      setNotice(`Error: ${(err as Error).message}`);
    }
  }

  async function handleToggleEnabled(cfg: DigestConfig) {
    if (isAuditor) return;
    try {
      await fetchJson(`/api/digests/configs/${cfg.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: cfg.enabled !== 1 }),
      });
      await loadDigests();
    } catch (err) {
      setNotice(`Error: ${(err as Error).message}`);
    }
  }

  async function handleDeleteConfig(id: number) {
    if (isAuditor) return;
    try {
      await fetchJson(`/api/digests/configs/${id}`, { method: 'DELETE' });
      await loadDigests();
    } catch (err) {
      setNotice(`Error: ${(err as Error).message}`);
    }
  }

  async function handleDispatch(opts?: { configId?: number; centreName?: string }) {
    if (isAuditor) return;
    setSending(true);
    setNotice(null);
    try {
      const res = await fetchJson<{ dispatchedCount: number }>('/api/digests/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts || {}),
      });
      setNotice(
        `Generated & queued ${res.dispatchedCount} daily digest summary ${
          res.dispatchedCount === 1 ? 'email' : 'emails'
        }. Download .eml from the outbox below.`
      );
      await loadDigests();
    } catch (err) {
      setNotice(`Error: ${(err as Error).message}`);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <p className="text-xs text-slate-500">
            Automated Centre Manager Reporting · Offline-First Outbox &amp; Webhook Relay
          </p>
          <h1 className="text-xl font-bold text-slate-900">
            Daily Digest Automation &amp; Critical Exception Emails
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Automatically summarizes the previous day&rsquo;s batch verification rate and top critical exception logs for each Training Centre Manager.
            Operates strictly with masked Aadhaar numbers; archives RFC-5322 <code className="font-mono">.eml</code> messages locally when{' '}
            <code className="font-mono">DISABLE_EXTERNAL_AI=true</code> or relays via <code className="font-mono">DIGEST_WEBHOOK_URL</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenTab && (
            <>
              <button
                type="button"
                onClick={() => onOpenTab('excel')}
                className="inline-flex items-center gap-1 px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                Exceptions Report
              </button>
              <button
                type="button"
                onClick={() => onOpenTab('operations')}
                className="inline-flex items-center gap-1 px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                Batch Ops
              </button>
            </>
          )}
          <button
            onClick={loadDigests}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Preview
          </button>
          <button
            onClick={() =>
              handleDispatch(
                centreScope !== 'All Centres' ? { centreName: centreScope } : undefined
              )
            }
            disabled={sending || isAuditor || configs.filter((c) => c.enabled === 1).length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            {sending
              ? 'Dispatching Digests...'
              : centreScope !== 'All Centres'
                ? `Send ${centreScope} Digest Now`
                : `Send Digest Now (${configs.filter((c) => c.enabled === 1).length} Active)`}
          </button>
        </div>
      </div>

      {/* Policy & Relay Status Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 border border-slate-200 bg-white divide-y md:divide-y-0 md:divide-x divide-slate-200 text-xs">
        <div className="p-4">
          <div className="text-slate-500">Delivery Mode</div>
          <div className="mt-1 font-mono font-semibold text-slate-900">
            {externalAiBlocked
              ? 'Offline Local Outbox (.eml Archive)'
              : smtpConfigured
                ? 'HTTPS Webhook Relay + .eml Archive'
                : 'Local Outbox (.eml) — No Webhook Set'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-slate-500">Active Centre Schedules</div>
          <div className="mt-1 font-mono tabular-nums font-semibold text-slate-900">
            {configs.filter((c) => c.enabled === 1).length} / {configs.length} Recipients Enabled
          </div>
        </div>
        <div className="p-4">
          <div className="text-slate-500">Dispatched Digest Logs</div>
          <div className="mt-1 font-mono tabular-nums font-semibold text-slate-900">
            {logs.length} Recorded Runs
          </div>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2.5 border border-slate-300 bg-slate-50 text-xs font-mono text-slate-900">
          {notice}
        </div>
      )}

      {isAuditor && (
        <div className="px-4 py-2.5 border border-amber-300 bg-amber-50 text-xs text-amber-900">
          Auditor role is read-only. You can inspect digest schedules and download archived .eml outbox reports, while edits and manual dispatches require Centre Manager or Central Administrator.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 6 Cols: Recipient Schedule Management */}
        <div className="lg:col-span-6 space-y-6">
          <div className="bg-white border border-slate-200 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-slate-700" />
              Add or Update Centre Manager Schedule
            </h2>
            <form onSubmit={handleSaveConfig} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Training Centre
                </label>
                <select
                  value={formCentre}
                  disabled={isAuditor || centreScope !== 'All Centres'}
                  onChange={(e) => setFormCentre(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 bg-white text-xs text-slate-900"
                >
                  {centres.map((c) => (
                    <option key={c.code} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                  {centres.length === 0 && (
                    <option value={formCentre}>{formCentre}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Daily Trigger Time (24h HH:MM)
                </label>
                <input
                  type="time"
                  value={scheduleTime}
                  disabled={isAuditor}
                  onChange={(e) => setScheduleTime(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 bg-white text-xs font-mono text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Centre Manager Name
                </label>
                <input
                  type="text"
                  required
                  disabled={isAuditor}
                  placeholder="e.g., S. Kulkarni"
                  value={managerName}
                  onChange={(e) => setManagerName(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 bg-white text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Manager Email
                </label>
                <input
                  type="email"
                  required
                  disabled={isAuditor}
                  placeholder="manager@kryptocr.local"
                  value={managerEmail}
                  onChange={(e) => setManagerEmail(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 bg-white text-xs font-mono text-slate-900"
                />
              </div>
              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={isAuditor}
                    checked={includeCriticalOnly}
                    onChange={(e) => setIncludeCriticalOnly(e.target.checked)}
                  />
                  <span>Include Critical severity exceptions only</span>
                </label>
                <button
                  type="submit"
                  disabled={isAuditor || !managerName.trim() || !managerEmail.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Save Recipient Schedule
                </button>
              </div>
            </form>
          </div>

          {/* Configured Recipients Table */}
          <div className="bg-white border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Scheduled Centre Managers ({configs.length})
              </h2>
              <span className="text-[11px] font-mono text-slate-500">60s Cron Loop</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4">Centre &amp; Manager</th>
                    <th className="py-2.5 px-3">Time</th>
                    <th className="py-2.5 px-3">State</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {configs.map((cfg) => (
                    <tr key={cfg.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{cfg.centre_name}</div>
                        <div className="text-[11px] text-slate-600 font-mono">
                          {cfg.manager_name} · {cfg.manager_email}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-800">{cfg.schedule_time}</td>
                      <td className="py-2.5 px-3">
                        <button
                          onClick={() => handleToggleEnabled(cfg)}
                          disabled={isAuditor}
                          className={`px-2 py-0.5 border text-[11px] font-mono cursor-pointer disabled:opacity-50 ${
                            cfg.enabled === 1
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                              : 'border-slate-300 bg-slate-100 text-slate-600'
                          }`}
                        >
                          {cfg.enabled === 1 ? 'Active' : 'Paused'}
                        </button>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => handleDispatch({ configId: cfg.id })}
                            disabled={sending || isAuditor}
                            className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 bg-white text-[11px] font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                          >
                            <Send className="w-3 h-3" />
                            Send Now
                          </button>
                          <button
                            onClick={() => handleDeleteConfig(cfg.id)}
                            disabled={isAuditor}
                            title="Remove recipient"
                            className="p-1 border border-slate-200 text-slate-500 hover:text-red-700 hover:border-red-300 disabled:opacity-45 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right 6 Cols: Live Previous-Day Digest Email Preview */}
        <div className="lg:col-span-6 bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Mail className="w-4 h-4 text-slate-700" />
                Live Digest Email Preview ({centreScope})
              </h2>
              <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                {preview?.windowLabel || 'Computing previous-day summary...'}
              </p>
            </div>
            <div className="inline-flex border border-slate-300 bg-slate-50 p-0.5">
              <button
                onClick={() => setPreviewMode('html')}
                className={`px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                  previewMode === 'html' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                HTML View
              </button>
              <button
                onClick={() => setPreviewMode('text')}
                className={`px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                  previewMode === 'text' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                Plain Text
              </button>
            </div>
          </div>

          {preview && (
            <div className="space-y-3">
              <div className="p-3 bg-slate-50 border border-slate-200 text-xs space-y-1">
                <div>
                  <span className="text-slate-500 font-medium">Subject:</span>{' '}
                  <span className="font-mono font-semibold text-slate-900">{preview.subject}</span>
                </div>
                <div className="flex flex-wrap gap-4 pt-1 font-mono text-[11px]">
                  <span className="text-slate-700">Forms: {preview.totalForms}</span>
                  <span className="text-emerald-700">
                    Verified: {preview.verifiedCount} ({preview.successRatePct}%)
                  </span>
                  <span className="text-amber-700">Pending: {preview.pendingCount}</span>
                  <span className="text-red-700">
                    Failed: {preview.failedCount} ({preview.criticalExceptionsCount} Critical)
                  </span>
                </div>
              </div>

              {previewMode === 'html' ? (
                <iframe
                  title="Live Daily Digest HTML Preview"
                  sandbox=""
                  srcDoc={preview.bodyHtml}
                  className="w-full h-[380px] border border-slate-200 bg-white"
                />
              ) : (
                <pre className="w-full h-[380px] overflow-auto border border-slate-200 bg-slate-900 text-slate-100 p-4 text-[11px] font-mono leading-relaxed whitespace-pre-wrap">
                  {preview.bodyText}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Dispatched Digest Outbox / History Log */}
      <div className="bg-white border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Dispatched Digest Outbox &amp; Audit History ({logs.length})
          </h2>
          <span className="text-xs font-mono text-slate-500">RFC-5322 .eml Download Ready</span>
        </div>

        {logs.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No digest emails queued or dispatched yet. Click &ldquo;Send Digest Now&rdquo; above to generate today&rsquo;s centre manager digests.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <tr>
                  <th className="py-2.5 px-4">Sent Timestamp</th>
                  <th className="py-2.5 px-3">Centre &amp; Recipient</th>
                  <th className="py-2.5 px-3 text-right">Success Rate</th>
                  <th className="py-2.5 px-3 text-right">Critical Logs</th>
                  <th className="py-2.5 px-3">Delivery Status</th>
                  <th className="py-2.5 px-4 text-right">Outbox Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-slate-600">
                      {new Date(l.sent_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{l.centre_name}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {l.recipient_name} &lt;{l.recipient_email}&gt;
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {l.success_rate_pct}% ({l.verified_count}/{l.total_forms})
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700 font-semibold">
                      {l.critical_exceptions_count}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 border text-[11px] font-mono ${
                          l.delivery_status === 'dispatched_smtp'
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : l.delivery_status === 'blocked_offline_policy'
                              ? 'border-amber-300 bg-amber-50 text-amber-800'
                              : 'border-slate-300 bg-slate-50 text-slate-700'
                        }`}
                      >
                        {l.delivery_status === 'dispatched_smtp' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <AlertTriangle className="w-3 h-3" />
                        )}
                        {l.delivery_status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          onClick={() => setInspectedLog(l)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 bg-white text-[11px] font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          Inspect Email
                        </button>
                        <a
                          href={`/api/digests/logs/${l.id}/eml`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-900 text-white text-[11px] font-medium hover:bg-slate-800 whitespace-nowrap"
                        >
                          <Download className="w-3 h-3" />
                          Download .eml
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Dispatched Email Inspection Modal */}
      {inspectedLog && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-300 w-full max-w-3xl max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <div className="text-[11px] font-mono text-slate-500">
                  Digest Outbox #{inspectedLog.id} · {inspectedLog.recipient_email}
                </div>
                <h3 className="text-sm font-bold text-slate-900">{inspectedLog.subject}</h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={`/api/digests/logs/${inspectedLog.id}/eml`}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download .eml
                </a>
                <button
                  onClick={() => setInspectedLog(null)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Close
                </button>
              </div>
            </div>
            <div className="p-4 overflow-auto flex-1">
              <iframe
                title={`Dispatched Digest #${inspectedLog.id}`}
                sandbox=""
                srcDoc={inspectedLog.body_html}
                className="w-full h-[520px] border border-slate-200 bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
