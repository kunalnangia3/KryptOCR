import React, { useEffect, useState } from 'react';
import { Upload, Play, CheckCircle2, AlertTriangle, XCircle, RefreshCw, Cpu, Server } from 'lucide-react';
import { BatchProgress, MastersMetadata, OverviewResponse, ValidationPolicyInfo } from '../types/platform';
import { fetchJson } from '../utils/api';

interface OcrEngineInfo {
  id: string;
  name: string;
  category: string;
  offlineCapable: boolean;
  license: string;
  bestUseCase: string;
  configSource: string;
  status: string;
  envVar: string | null;
  endpointUrl: string | null;
}

interface SidecarStatusInfo {
  running: boolean;
  url: string;
  port: number;
  mode: string;
  envVars: Record<string, string>;
}

interface EngineCompareResult {
  engineId: string;
  engineLabel: string;
  status: string;
  docConfidence?: number;
  processingMs?: number;
  extractedFieldsCount?: number;
  error?: string;
}

interface Props {
  overview: OverviewResponse | null;
  progress: BatchProgress | null;
  isRunningBatch: boolean;
  onRunBatch: () => void;
  onUploadComplete: () => void;
  centreScope: string;
  mastersMeta: MastersMetadata | null;
  validationPolicy: ValidationPolicyInfo | null;
}

export const BatchOpsView: React.FC<Props> = ({
  overview,
  progress,
  isRunningBatch,
  onRunBatch,
  onUploadComplete,
  centreScope,
  mastersMeta,
  validationPolicy,
}) => {
  const [formFile, setFormFile] = useState<File | null>(null);
  const [aadhaarFile, setAadhaarFile] = useState<File | null>(null);
  const [dlFile, setDlFile] = useState<File | null>(null);
  const [ocrEngine, setOcrEngine] = useState<string>('auto_router');
  const [userAuthorizedExternalAi, setUserAuthorizedExternalAi] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState<string | null>(null);

  const [engines, setEngines] = useState<OcrEngineInfo[]>([]);
  const [sidecar, setSidecar] = useState<SidecarStatusInfo | null>(null);
  const [togglingSidecar, setTogglingSidecar] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [compareResults, setCompareResults] = useState<EngineCompareResult[]>([]);

  function loadOcrEngines() {
    fetchJson<{ engines: OcrEngineInfo[]; sidecar?: SidecarStatusInfo }>('/api/ocr/engines')
      .then((d) => {
        setEngines(d.engines || []);
        if (d.sidecar) setSidecar(d.sidecar);
      })
      .catch(() => {});
  }

  useEffect(() => {
    loadOcrEngines();
  }, []);

  const summary = overview?.summary;
  const total = summary?.total || 0;
  const verified = summary?.verified || 0;
  const pending = summary?.pending || 0;
  const failed = summary?.failed || 0;
  const isExternalSelected = ocrEngine === 'llmwhisperer_api' || ocrEngine === 'gemini_vision_ocr';

  async function handleToggleSidecar() {
    setTogglingSidecar(true);
    try {
      const endpoint = sidecar?.running ? '/api/ocr/sidecar/stop' : '/api/ocr/sidecar/start';
      const res = await fetchJson<SidecarStatusInfo & { engines?: OcrEngineInfo[] }>(endpoint, {
        method: 'POST',
      });
      setSidecar({
        running: res.running,
        url: res.url,
        port: res.port,
        mode: res.mode,
        envVars: res.envVars || {},
      });
      if (res.engines) setEngines(res.engines);
    } catch {
      loadOcrEngines();
    } finally {
      setTogglingSidecar(false);
    }
  }

  async function handleRunComparison() {
    setComparing(true);
    try {
      const res = await fetchJson<{ comparisons: EngineCompareResult[] }>('/api/ocr/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          formId: 'DBS-2026-0001',
          engines: [
            'auto_router',
            'tesseract_local',
            'paddleocr_local',
            'easyocr_local',
            'doctr_local',
            'surya_local',
            'marker_olmocr_local',
            'kraken_local',
          ],
          userAuthorizedExternalAi,
        }),
      });
      setCompareResults(res.comparisons || []);
    } catch {
      // ignore transient error
    } finally {
      setComparing(false);
    }
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!formFile) return;
    setUploading(true);
    setUploadResult(null);
    try {
      const fd = new FormData();
      fd.append('formImage', formFile);
      if (aadhaarFile) fd.append('aadhaarImage', aadhaarFile);
      if (dlFile) fd.append('dlImage', dlFile);
      if (centreScope !== 'All Centres') fd.append('trainingCentre', centreScope);
      fd.append('ocrEngine', ocrEngine);
      fd.append('userAuthorizedExternalAi', String(userAuthorizedExternalAi));

      const data = await fetchJson<{
        formId: string;
        srNo: number;
        processingMs: number;
        status: string;
        ocrConfidence: number;
        engineUsed?: string;
      }>('/api/batches/upload', { method: 'POST', body: fd });
      setUploadResult(
        `Processed ${data.formId} (Sr ${data.srNo}) via ${data.engineUsed || ocrEngine} in ${data.processingMs} ms · Status: ${data.status} · Confidence: ${data.ocrConfidence}%`
      );
      setFormFile(null);
      setAadhaarFile(null);
      setDlFile(null);
      onUploadComplete();
    } catch (err) {
      setUploadResult(`Error: ${(err as Error).message}`);
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Executive Operational Context */}
      <div className="bg-white border border-slate-200 p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium text-slate-500">
            KryptOCR Private AI &amp; Document Intelligence · Synthetic Training Week:{' '}
            {validationPolicy ? `${validationPolicy.trainingWeekStart} to ${validationPolicy.trainingWeekEnd}` : '2026-11-30 to 2026-12-04'}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            50-Form Batch Processing &amp; 500 Forms/Day Operations
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Runs offline image preprocessing, 4-worker parallel Tesseract.js OCR, deterministic Verhoeff &amp; cross-document verification, and human-in-the-loop routing with masked Aadhaar storage.
          </p>
          {mastersMeta && (
            <p className="text-xs text-slate-500 pt-1">
              {mastersMeta.workloadConsistencyNote} (Masters v{mastersMeta.version})
            </p>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={onRunBatch}
            disabled={isRunningBatch}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isRunningBatch ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {isRunningBatch ? `Processing (${progress?.processedForms ?? 0}/50)...` : 'Run 50-Form OCR Batch'}
          </button>
        </div>
      </div>

      {/* Enhanced Real-Time 26-Column Extraction Progress Bar Component */}
      {(isRunningBatch || (progress && progress.status === 'completed')) && (
        <div className="bg-white border border-slate-200 p-5 space-y-3.5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className={`w-2.5 h-2.5 rounded-full ${progress?.status === 'completed' ? 'bg-emerald-600' : 'bg-amber-600 animate-pulse'}`} />
              <span className="text-xs font-bold text-slate-900">
                KryptOCR 26-Column Extraction Pipeline · {progress?.batchId || 'Batch Active'}
              </span>
              <span className="text-[11px] font-mono px-2 py-0.5 bg-slate-100 text-slate-700">
                {progress?.status === 'completed' ? 'Completed' : 'Processing with 4 Tesseract Workers'}
              </span>
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600">
              {progress?.processedForms ?? 0} of {progress?.totalForms ?? 50} forms ({Math.round(((progress?.processedForms ?? 0) / Math.max(1, progress?.totalForms ?? 50)) * 100)}%)
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="w-full h-3 bg-slate-100 overflow-hidden relative">
              <div
                className="h-full bg-slate-900 transition-all duration-300 ease-out"
                style={{
                  width: `${Math.min(100, ((progress?.processedForms ?? 0) / Math.max(1, progress?.totalForms ?? 50)) * 100)}%`,
                }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
              <span>Elapsed: {((progress?.totalDurationMs ?? 0) / 1000).toFixed(1)}s</span>
              <span>Avg: {progress?.avgDurationMs ?? 280} ms/form</span>
              <span>
                Est. Remaining:{' '}
                {progress?.status === 'completed'
                  ? '0.0s'
                  : `${Math.max(0, (((progress?.totalForms ?? 50) - (progress?.processedForms ?? 0)) * (progress?.avgDurationMs ?? 280)) / 1000).toFixed(1)}s`}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 6-Metric KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 border border-slate-200 bg-white divide-y md:divide-y-0 md:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Forms Processed</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">{total}</div>
          <div className="mt-1 text-xs text-slate-500">Target peak: 500/day</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Verified
          </div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700">{verified}</div>
          <div className="mt-1 text-xs text-slate-500">Passed all checks</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Pending review
          </div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-700">{pending}</div>
          <div className="mt-1 text-xs text-slate-500">HITL queue</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <XCircle className="w-3.5 h-3.5 text-red-600" /> Failed
          </div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-red-700">{failed}</div>
          <div className="mt-1 text-xs text-slate-500">Hard rule violation</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Avg OCR Confidence</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {summary?.avg_ocr_confidence ? `${summary.avg_ocr_confidence}%` : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Band: ≥{validationPolicy?.startingHighConfidenceBand ?? 95}% (Calibrated {validationPolicy?.highConfidenceThreshold ?? 90}%)
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Avg Time / Form</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {summary?.avg_processing_ms ? `${summary.avg_processing_ms} ms` : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500">3 docs per packet</div>
        </div>
      </div>

      {/* Main Split: Training Centre Breakdown + Custom Scanned Packet Upload */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-slate-200 p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900">
              Training Centre Distribution (10 Regional Hubs · 50 Locations)
            </h2>
            <span className="text-xs text-slate-500 font-mono">Scope: {centreScope}</span>
          </div>
          {total === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-12 text-center border border-dashed border-slate-200">
              <p className="text-sm font-medium text-slate-800">No batch processed yet</p>
              <p className="text-xs text-slate-500 mt-1 max-w-md">
                Click &ldquo;Run 50-Form OCR Batch&rdquo; above to synthesize 50 multi-document trainee packets, run local Tesseract.js OCR, and populate the database.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500 font-medium">
                    <th className="py-2.5 pr-4">Training Centre</th>
                    <th className="py-2.5 px-3 text-right">Forms</th>
                    <th className="py-2.5 px-3 text-right">Verified</th>
                    <th className="py-2.5 px-3 text-right">Pending</th>
                    <th className="py-2.5 pl-3 text-right">Failed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview?.byCentre.map((row) => (
                    <tr key={row.training_centre} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-4 font-medium text-slate-900">{row.training_centre}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.total}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                        {row.verified}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                        {row.pending}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-red-700">
                        {row.failed}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 mb-1">
              Upload Custom Scanned Packet (Live Local OCR)
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Test individual synthetic PNG/JPG scans through preprocessing, Tesseract.js extraction, and deterministic validation.
            </p>
            <form onSubmit={handleUpload} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Refresher Training Form (Required)
                </label>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => setFormFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:border file:border-slate-300 file:bg-slate-50 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Synthetic Aadhaar Card (Optional)
                </label>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => setAadhaarFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:border file:border-slate-300 file:bg-slate-50 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Synthetic Driving Licence (Optional)
                </label>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => setDlFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:border file:border-slate-300 file:bg-slate-50 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  OCR Engine / Routing Adapter
                </label>
                <select
                  value={ocrEngine}
                  onChange={(e) => setOcrEngine(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 bg-white text-xs text-slate-800"
                >
                  {engines.length === 0 ? (
                    <option value="auto_router">Auto-Router (Offline First)</option>
                  ) : (
                    engines.map((eng) => (
                      <option key={eng.id} value={eng.id}>
                        {eng.name} [{eng.status}]
                      </option>
                    ))
                  )}
                </select>
              </div>
              {isExternalSelected && (
                <label className="flex items-start gap-2 p-2.5 border border-amber-300 bg-amber-50 text-[11px] text-amber-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={userAuthorizedExternalAi}
                    onChange={(e) => setUserAuthorizedExternalAi(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    I authorize sending this synthetic scan to the selected external API (blocked if DISABLE_EXTERNAL_AI=true).
                  </span>
                </label>
              )}
              <button
                type="submit"
                disabled={!formFile || uploading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploading ? 'Running OCR Adapter...' : 'Ingest & Validate Packet'}
              </button>
            </form>
            {uploadResult && (
              <div className="mt-3 p-3 bg-slate-50 border border-slate-200 text-xs font-mono text-slate-800">
                {uploadResult}
              </div>
            )}
          </div>

          {/* Top Exception Categories */}
          {overview && overview.exceptionCategories.length > 0 && (
            <div className="mt-6 pt-4 border-t border-slate-200">
              <h3 className="text-xs font-semibold text-slate-700 mb-2">
                Top Flagged Exception Categories
              </h3>
              <div className="space-y-1.5">
                {overview.exceptionCategories.slice(0, 5).map((ex) => (
                  <div key={`${ex.exception_category}-${ex.severity}`} className="flex items-center justify-between text-xs">
                    <span className="text-slate-700">
                      {ex.exception_category} <span className="text-slate-400">· {ex.severity}</span>
                    </span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">{ex.count}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Multi-Engine OCR Adapter Matrix (Unstract Open-Source + LLMWhisperer + Python Sidecars) */}
      <div className="bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-slate-700" />
              Multi-Engine OCR Adapter Matrix &amp; Automatic Local Sidecar (:8001)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Native FastAPI handlers in <code className="font-mono">run.py --with-python-ocr</code> (<code className="font-mono">--with-all-ocr</code>) for PaddleOCR, EasyOCR, docTR, Surya, Marker/olmOCR, and Kraken at{' '}
              <code className="font-mono">http://127.0.0.1:8001</code>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={handleToggleSidecar}
              disabled={togglingSidecar}
              className={`inline-flex items-center gap-1.5 px-3 py-2 border text-xs font-medium cursor-pointer ${
                sidecar?.running
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Server className="w-3.5 h-3.5" />
              {togglingSidecar
                ? 'Updating :8001...'
                : sidecar?.running
                  ? 'Stop :8001 Sidecar'
                  : 'Start :8001 Sidecar & Auto-Inject URLs'}
            </button>
            <button
              onClick={handleRunComparison}
              disabled={comparing || total === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-900 bg-slate-900 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${comparing ? 'animate-spin' : ''}`} />
              {comparing ? 'Running 8-Engine HTTP Check...' : 'Test All 8 Local Engines on Sample'}
            </button>
          </div>
        </div>

        {/* Live Automatic Local URLs Panel */}
        <div className="border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-medium text-slate-900">
              <span
                className={`inline-block w-2 h-2 rounded-full ${
                  sidecar?.running ? 'bg-emerald-600' : 'bg-slate-400'
                }`}
              />
              Sidecar Endpoint:{' '}
              <code className="font-mono text-slate-800">{sidecar?.url || 'http://127.0.0.1:8001'}</code>
              <span className="font-mono text-[11px] text-slate-500">
                ({sidecar?.running ? sidecar.mode : 'stopped'})
              </span>
            </div>
            <span className="text-[11px] text-slate-500">
              {sidecar?.mode === 'external_python_fastapi'
                ? 'Native Python FastAPI ML Sidecar Active'
                : sidecar?.running
                  ? 'Preview Mode: Real HTTP /ocr Bridge (Sharp + LSTM profiles); native Python ML weights activate via run.py --with-all-ocr'
                  : 'Sidecar stopped — 6 *_ENDPOINT vars unset'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {Object.entries(sidecar?.envVars || {}).map(([envName, envVal]) => (
              <div
                key={envName}
                className="flex items-center justify-between gap-2 bg-white border border-slate-200 px-2.5 py-1.5 text-[11px] font-mono"
              >
                <span className="font-semibold text-slate-800 truncate">{envName}</span>
                <span className={envVal ? 'text-emerald-700 truncate' : 'text-amber-700'}>
                  {envVal || '(unset)'}
                </span>
              </div>
            ))}
          </div>
        </div>

        {compareResults.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {compareResults.map((c) => (
              <div key={c.engineId} className="border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <div className="font-semibold text-slate-900 truncate" title={c.engineLabel}>
                  {c.engineLabel}
                </div>
                <div className="font-mono text-[11px] text-slate-600">
                  {c.status === 'ok'
                    ? `${c.docConfidence}% conf · ${c.extractedFieldsCount} fields · ${c.processingMs} ms`
                    : c.error}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3">Engine</th>
                <th className="py-2 px-2">Category</th>
                <th className="py-2 px-2">Best Use Case</th>
                <th className="py-2 px-2">Env Variable &amp; Active URL</th>
                <th className="py-2 px-2">Offline</th>
                <th className="py-2 pl-2">Runtime Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {engines.map((e) => (
                <tr key={e.id}>
                  <td className="py-2 pr-3 font-semibold text-slate-900">{e.name}</td>
                  <td className="py-2 px-2 text-slate-600">{e.category}</td>
                  <td className="py-2 px-2 text-slate-700">{e.bestUseCase}</td>
                  <td className="py-2 px-2 font-mono text-[11px] text-slate-700">
                    {e.envVar ? (
                      <div>
                        <div className="font-semibold">{e.envVar}</div>
                        <div className="text-slate-500 truncate max-w-[220px]">
                          {e.endpointUrl || '— (requires URL)'}
                        </div>
                      </div>
                    ) : (
                      <span className="text-slate-500">{e.endpointUrl || 'Built-in'}</span>
                    )}
                  </td>
                  <td className="py-2 px-2 font-mono">{e.offlineCapable ? 'Yes' : 'API Only'}</td>
                  <td
                    className={`py-2 pl-2 font-mono font-semibold ${
                      e.status === 'ready' || e.status === 'configured'
                        ? 'text-emerald-700'
                        : e.status === 'blocked_offline'
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {e.status}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
