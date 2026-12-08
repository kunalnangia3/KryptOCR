import React, { useState } from 'react';
import { Settings, Save, CheckCircle2, Shield, Cpu, Sliders, Mail, Database } from 'lucide-react';
import { UserRole } from '../types/platform';

interface Props {
  userRole: UserRole;
  centreScope: string;
}

export const SettingsView: React.FC<Props> = ({ userRole, centreScope }) => {
  const [defaultOcrEngine, setDefaultOcrEngine] = useState('tesseract_local');
  const [workerConcurrency, setWorkerConcurrency] = useState('4');
  const [confidenceThreshold, setConfidenceThreshold] = useState('95');
  const [digestTime, setDigestTime] = useState('08:30');
  const [retentionDays, setRetentionDays] = useState('180');
  const [disableExternalAi, setDisableExternalAi] = useState(true);
  const [opsEmail, setOpsEmail] = useState('ops.director@kryptocr.local');
  const [saved, setSaved] = useState(false);

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaved(true);
    setTimeout(() => setSaved(false), 3500);
  }

  const isRestricted = userRole === 'Auditor' || userRole === 'Reviewer';

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="bg-white border border-slate-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-slate-500">Platform Configuration &amp; Administration</p>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2 mt-0.5">
            <Settings className="w-5 h-5 text-slate-700" />
            KryptOCR 100% Configurable Settings Menu
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            Manage global OCR engines, worker concurrency limits, eKYC validation thresholds, compliance retention windows, and notification schedules.
          </p>
        </div>
        <div className="text-xs font-mono px-3 py-1.5 bg-slate-100 border border-slate-200 text-slate-700">
          Role: <strong>{userRole}</strong> · Scope: <strong>{centreScope}</strong>
        </div>
      </div>

      {saved && (
        <div className="p-4 bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          Settings successfully updated and applied across all regional training centre nodes.
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* OCR & Pipeline Settings */}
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
                value={defaultOcrEngine}
                onChange={(e) => setDefaultOcrEngine(e.target.value)}
                disabled={isRestricted}
                className="w-full px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-900"
              >
                <option value="tesseract_local">Tesseract 5 LSTM (Local CPU)</option>
                <option value="auto_router">Auto-Router (Confidence Fallback)</option>
                <option value="paddleocr_local">PaddleOCR PP-OCRv4 (:8001)</option>
                <option value="easyocr_local">EasyOCR PyTorch (:8001)</option>
                <option value="doctr_local">docTR Mindee (:8001)</option>
                <option value="surya_local">Surya Reading-Order (:8001)</option>
                <option value="marker_olmocr_local">Marker / olmOCR Markdown (:8001)</option>
                <option value="kraken_local">Kraken Degraded Scan (:8001)</option>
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
                value={workerConcurrency}
                onChange={(e) => setWorkerConcurrency(e.target.value)}
                disabled={isRestricted}
                className="w-full px-3 py-2 border border-slate-300 bg-white text-xs font-mono text-slate-900"
              >
                <option value="2">2 Workers (Low Resource)</option>
                <option value="4">4 Workers (Standard Balanced)</option>
                <option value="8">8 Workers (High Throughput Peak)</option>
              </select>
              <p className="text-[11px] text-slate-500">
                Number of concurrent worker threads for 50-form batch extraction.
              </p>
            </div>
          </div>
        </div>

        {/* Validation & Confidence Thresholds */}
        <div className="bg-white border border-slate-200 p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-200 pb-3">
            <Sliders className="w-4 h-4 text-slate-700" />
            eKYC Validation &amp; Confidence Thresholds
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                High Confidence Band Threshold (%)
              </label>
              <input
                type="number"
                min="80"
                max="99"
                value={confidenceThreshold}
                onChange={(e) => setConfidenceThreshold(e.target.value)}
                disabled={isRestricted}
                className="w-full px-3 py-2 border border-slate-300 text-xs font-mono text-slate-900"
              />
              <p className="text-[11px] text-slate-500">
                Extractions at or above this percentage qualify for auto-verification if all cross-document rules pass.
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
                value={retentionDays}
                onChange={(e) => setRetentionDays(e.target.value)}
                disabled={isRestricted}
                className="w-full px-3 py-2 border border-slate-300 text-xs font-mono text-slate-900"
              />
              <p className="text-[11px] text-slate-500">
                CERT-In April 2022 mandate requires a minimum of 180 days local audit log retention.
              </p>
            </div>
          </div>
        </div>

        {/* Security & Offline Boundaries */}
        <div className="bg-white border border-slate-200 p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-200 pb-3">
            <Shield className="w-4 h-4 text-slate-700" />
            Security, Privacy &amp; External AI Boundaries
          </h2>

          <div className="space-y-3">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={disableExternalAi}
                onChange={(e) => setDisableExternalAi(e.target.checked)}
                disabled={isRestricted}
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

        {/* Notifications & Daily Digest */}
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
                value={digestTime}
                onChange={(e) => setDigestTime(e.target.value)}
                disabled={isRestricted}
                className="w-full px-3 py-2 border border-slate-300 text-xs font-mono text-slate-900"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Central Operations Director Email
              </label>
              <input
                type="email"
                value={opsEmail}
                onChange={(e) => setOpsEmail(e.target.value)}
                disabled={isRestricted}
                className="w-full px-3 py-2 border border-slate-300 text-xs font-mono text-slate-900"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3">
          <button
            type="submit"
            disabled={isRestricted}
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            Save Configuration Settings
          </button>
        </div>
      </form>
    </div>
  );
};
