import React, { useEffect, useState } from 'react';
import {
  Upload,
  Play,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Cpu,
  Server,
  RotateCcw,
  Wrench,
  ArrowUpRight,
  Check,
  X,
  Mail,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  BatchProgress,
  CentreFailureDrilldown,
  MastersMetadata,
  NavTab,
  OcrBenchmarkRow,
  OcrSwitchResult,
  OverviewResponse,
  TraineeRecord,
  UserRole,
  ValidationPolicyInfo,
} from '../types/platform';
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

const SWITCHABLE_BATCH_ENGINES = [
  { id: 'tesseract_local', label: 'Tesseract 5 LSTM (Local)' },
  { id: 'auto_router', label: 'Auto-Router (Offline First)' },
  { id: 'paddleocr_local', label: 'PaddleOCR PP-OCRv4 (:8001)' },
  { id: 'easyocr_local', label: 'EasyOCR PyTorch (:8001)' },
  { id: 'doctr_local', label: 'docTR Mindee (:8001)' },
  { id: 'surya_local', label: 'Surya Reading-Order (:8001)' },
  { id: 'marker_olmocr_local', label: 'Marker / olmOCR Markdown (:8001)' },
  { id: 'kraken_local', label: 'Kraken Degraded Scan (:8001)' },
] as const;

interface Props {
  overview: OverviewResponse | null;
  progress: BatchProgress | null;
  isRunningBatch: boolean;
  userRole: UserRole;
  trainees?: TraineeRecord[];
  onRunBatch: (ocrEngine?: string) => void;
  onRetryFailed: (opts: {
    batchId?: string;
    includePending?: boolean;
    centreScope?: string;
    ocrEngine?: string;
  }) => void;
  onUploadComplete: () => void;
  onOpenReview: (formId: string) => void;
  onOpenTab: (tab: NavTab) => void;
  centreScope: string;
  mastersMeta: MastersMetadata | null;
  validationPolicy: ValidationPolicyInfo | null;
}

export const BatchOpsView: React.FC<Props> = ({
  overview,
  progress,
  isRunningBatch,
  userRole,
  trainees = [],
  onRunBatch,
  onRetryFailed,
  onUploadComplete,
  onOpenReview,
  onOpenTab,
  centreScope,
  mastersMeta,
  validationPolicy,
}) => {
  const [formFile, setFormFile] = useState<File | null>(null);
  const [aadhaarFile, setAadhaarFile] = useState<File | null>(null);
  const [dlFile, setDlFile] = useState<File | null>(null);
  const [batchOcrEngine, setBatchOcrEngine] = useState<string>('tesseract_local');
  const [ocrEngine, setOcrEngine] = useState<string>('auto_router');
  const [userAuthorizedExternalAi, setUserAuthorizedExternalAi] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState<{ text: string; formId?: string } | null>(null);

  const [engines, setEngines] = useState<OcrEngineInfo[]>([]);
  const [sidecar, setSidecar] = useState<SidecarStatusInfo | null>(null);
  const [togglingSidecar, setTogglingSidecar] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [compareResults, setCompareResults] = useState<OcrSwitchResult[]>([]);
  const [selectedCompareFormId, setSelectedCompareFormId] = useState<string>('');
  const [switchingEngineId, setSwitchingEngineId] = useState<string | null>(null);
  const [activeSwitchResult, setActiveSwitchResult] = useState<OcrSwitchResult | null>(null);
  const [switchNotice, setSwitchNotice] = useState<string | null>(null);

  const [selectedRetryBatchId, setSelectedRetryBatchId] = useState<string>('ALL');

  // Training Centre Failure Drill-Down & Fix State
  const [selectedCentre, setSelectedCentre] = useState<string | null>(null);
  const [drilldown, setDrilldown] = useState<CentreFailureDrilldown | null>(null);
  const [loadingDrilldown, setLoadingDrilldown] = useState(false);
  const [drilldownError, setDrilldownError] = useState<string | null>(null);
  const [rootCauseFilter, setRootCauseFilter] = useState<string>('ALL');
  const [inlineEdits, setInlineEdits] = useState<Record<string, Record<string, string>>>({});
  const [fixingFormId, setFixingFormId] = useState<string | null>(null);
  const [fixFeedback, setFixFeedback] = useState<Record<string, string>>({});

  function loadOcrEngines() {
    fetchJson<{ engines: OcrEngineInfo[]; sidecar?: SidecarStatusInfo }>('/api/ocr/engines')
      .then((d) => {
        setEngines(d.engines || []);
        if (d.sidecar) setSidecar(d.sidecar);
      })
      .catch(() => {});
  }

  function loadPersistedBenchmarks(targetForm?: string) {
    const q = targetForm ? `?formId=${encodeURIComponent(targetForm)}` : '';
    fetchJson<{ benchmarks: OcrBenchmarkRow[] }>(`/api/ocr/benchmarks${q}`)
      .then((d) => {
        const rows = d.benchmarks || [];
        if (rows.length > 0 && !activeSwitchResult) {
          const latest = rows[0];
          let sampleFields: Record<string, string> = {};
          try {
            sampleFields = JSON.parse(latest.sample_fields_json || '{}');
          } catch {
            sampleFields = {};
          }
          setActiveSwitchResult({
            formId: latest.form_id,
            engineId: latest.engine_id,
            engineLabel: latest.engine_label,
            status: latest.status === 'ok' ? 'ok' : 'skipped_or_blocked',
            docType: latest.doc_type,
            docConfidence: latest.doc_confidence,
            processingMs: latest.processing_ms,
            extractedFieldsCount: latest.extracted_fields_count,
            sampleFields,
            rawPreviewText: latest.raw_preview_text,
            rawLayoutMarkdown: latest.raw_markdown,
            error: latest.error_message || undefined,
          });
        }
      })
      .catch(() => {});
  }

  useEffect(() => {
    loadOcrEngines();
    loadPersistedBenchmarks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (trainees.length > 0 && (!selectedCompareFormId || !trainees.some((t) => t.form_id === selectedCompareFormId))) {
      setSelectedCompareFormId(trainees[0].form_id);
    }
  }, [trainees, selectedCompareFormId]);

  // Reset drilldown when centreScope changes outside the selected centre
  useEffect(() => {
    if (centreScope !== 'All Centres' && selectedCentre && selectedCentre !== centreScope) {
      setSelectedCentre(null);
      setDrilldown(null);
    }
  }, [centreScope, selectedCentre]);

  const summary = overview?.summary;
  const total = summary?.total || 0;
  const verified = summary?.verified || 0;
  const pending = summary?.pending || 0;
  const failed = summary?.failed || 0;
  const isAuditor = userRole === 'Auditor';
  const isExternalSelected = ocrEngine === 'llmwhisperer_api' || ocrEngine === 'gemini_vision_ocr';

  async function loadCentreDrilldown(centreName: string) {
    setSelectedCentre(centreName);
    setLoadingDrilldown(true);
    setDrilldownError(null);
    setRootCauseFilter('ALL');
    try {
      const data = await fetchJson<CentreFailureDrilldown>(
        `/api/centres/${encodeURIComponent(centreName)}/failures`
      );
      setDrilldown(data);
      const nextEdits: Record<string, Record<string, string>> = {};
      for (const rec of data.records || []) {
        nextEdits[rec.form_id] = {
          name: rec.name || '',
          dob: rec.dob || '',
          contact_no: rec.contact_no || '',
          dl_no: rec.dl_no || '',
          license_expiry_date: rec.license_expiry_date || '',
          annual_income: rec.annual_income !== null ? String(rec.annual_income) : '',
        };
      }
      setInlineEdits(nextEdits);
    } catch (err) {
      setDrilldownError((err as Error).message);
      setDrilldown(null);
    } finally {
      setLoadingDrilldown(false);
    }
  }

  async function handleInlineFix(
    formId: string,
    action: 'correct_and_revalidate' | 'reprocess' | 'approve'
  ) {
    if (isAuditor) return;
    setFixingFormId(formId);
    try {
      const updates = inlineEdits[formId] || {};
      const res = await fetchJson<{ newStatus: string; remarks?: string }>(
        `/api/trainees/${encodeURIComponent(formId)}/review`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action,
            reviewerId: 'centre-ops@kryptocr.ai',
            reason: `Root-cause drill-down fix (${action}) from Batch Operations`,
            updates,
            ocrEngine: batchOcrEngine,
          }),
        }
      );
      setFixFeedback((prev) => ({
        ...prev,
        [formId]: `${action} completed · Status: ${res.newStatus}`,
      }));
      if (selectedCentre) {
        await loadCentreDrilldown(selectedCentre);
      }
      onUploadComplete();
    } catch (err) {
      setFixFeedback((prev) => ({
        ...prev,
        [formId]: `Error: ${(err as Error).message}`,
      }));
    } finally {
      setFixingFormId(null);
    }
  }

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

  async function handleSwitchEngine(engineId: string, applyToRecord = false) {
    const targetForm = selectedCompareFormId || trainees[0]?.form_id || 'DBS-2026-0001';
    setSwitchingEngineId(engineId);
    setSwitchNotice(null);
    try {
      const res = await fetchJson<OcrSwitchResult>('/api/ocr/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          formId: targetForm,
          engineId,
          applyToRecord,
          userAuthorizedExternalAi,
          reviewerId: 'ocr-switcher@kryptocr.ai',
        }),
      });
      setActiveSwitchResult(res);
      setBatchOcrEngine(engineId);
      setSwitchNotice(
        applyToRecord
          ? `Applied ${res.engineLabel} output to ${targetForm} and saved audit log.`
          : `Switched active preview on ${targetForm} to ${res.engineLabel} (${res.docConfidence}% conf in ${res.processingMs} ms).`
      );
      if (applyToRecord) {
        onUploadComplete();
      }
    } catch (err) {
      setSwitchNotice(`Error switching to ${engineId}: ${(err as Error).message}`);
    } finally {
      setSwitchingEngineId(null);
    }
  }

  async function handleRunComparison() {
    setComparing(true);
    setSwitchNotice(null);
    const targetForm = selectedCompareFormId || trainees[0]?.form_id || 'DBS-2026-0001';
    try {
      const res = await fetchJson<{ formId: string; comparisons: OcrSwitchResult[] }>('/api/ocr/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          formId: targetForm,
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
      const firstOk = (res.comparisons || []).find((c) => c.status === 'ok');
      if (firstOk) {
        setActiveSwitchResult({ ...firstOk, formId: res.formId });
      }
    } catch (err) {
      setSwitchNotice(`Comparison failed: ${(err as Error).message}`);
    } finally {
      setComparing(false);
    }
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!formFile || isAuditor) return;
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
      setUploadResult({
        formId: data.formId,
        text: `Processed ${data.formId} (Sr ${data.srNo}) via ${data.engineUsed || ocrEngine} in ${data.processingMs} ms · Status: ${data.status} · Confidence: ${data.ocrConfidence}%`,
      });
      setFormFile(null);
      setAadhaarFile(null);
      setDlFile(null);
      onUploadComplete();
    } catch (err) {
      setUploadResult({ text: `Error: ${(err as Error).message}` });
    } finally {
      setUploading(false);
    }
  }

  const drilldownRecords = (drilldown?.records || []).filter((rec) => {
    if (rootCauseFilter === 'ALL') return true;
    return rec.exceptions.some((ex) => ex.exception_category === rootCauseFilter);
  });

  return (
    <div className="space-y-6">
      {/* Executive Operational Context & Primary CTAs */}
      <div className="bg-white border border-slate-200 p-6 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-6">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium text-slate-500">
            KryptOCR Private AI &amp; Document Intelligence · Synthetic Training Week:{' '}
            {validationPolicy
              ? `${validationPolicy.trainingWeekStart} to ${validationPolicy.trainingWeekEnd}`
              : '2026-11-30 to 2026-12-04'}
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

        <div className="flex flex-col items-start xl:items-end gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="OCR Engine for Batch Execution & Retries"
              value={batchOcrEngine}
              onChange={(e) => setBatchOcrEngine(e.target.value)}
              disabled={isRunningBatch}
              className="px-2.5 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-800"
            >
              {SWITCHABLE_BATCH_ENGINES.map((eng) => (
                <option key={eng.id} value={eng.id}>
                  OCR: {eng.label}
                </option>
              ))}
            </select>
            {overview && overview.recentBatches.length > 0 && (
              <select
                aria-label="Target batch for selective retry"
                value={selectedRetryBatchId}
                onChange={(e) => setSelectedRetryBatchId(e.target.value)}
                className="px-2.5 py-2 border border-slate-300 bg-white text-xs font-mono text-slate-800"
              >
                <option value="ALL">Target: All Active Batches</option>
                {overview.recentBatches.map((b) => (
                  <option key={b.batch_id} value={b.batch_id}>
                    {b.batch_id}
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={() =>
                onRetryFailed({
                  batchId: selectedRetryBatchId === 'ALL' ? undefined : selectedRetryBatchId,
                  includePending: false,
                  centreScope,
                  ocrEngine: batchOcrEngine,
                })
              }
              disabled={isRunningBatch || isAuditor || failed === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 border border-red-700 bg-white text-red-700 text-xs font-medium hover:bg-red-50 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Re-run OCR + validation strictly on Failed documents without re-running all 50 forms"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retry Failed Only ({failed})
            </button>
            {pending > 0 && (
              <button
                onClick={() =>
                  onRetryFailed({
                    batchId: selectedRetryBatchId === 'ALL' ? undefined : selectedRetryBatchId,
                    includePending: true,
                    centreScope,
                    ocrEngine: batchOcrEngine,
                  })
                }
                disabled={isRunningBatch || isAuditor}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 border border-amber-700 bg-white text-amber-800 text-xs font-medium hover:bg-amber-50 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry Flagged ({failed + pending})
              </button>
            )}
            <button
              onClick={() => onRunBatch(batchOcrEngine)}
              disabled={isRunningBatch || isAuditor}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isRunningBatch ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              {isRunningBatch ? `Processing (${progress?.processedForms ?? 0}/${progress?.totalForms ?? 50})...` : 'Run 50-Form OCR Batch'}
            </button>
          </div>
          {isAuditor && (
            <span className="text-[11px] text-amber-700 font-medium">
              Auditor role is read-only — batch execution and retries require Operator/Manager role.
            </span>
          )}
        </div>
      </div>

      {/* Real-Time 26-Column Extraction Progress Bar Component */}
      {(isRunningBatch || (progress && progress.status === 'completed')) && (
        <div className="bg-white border border-slate-200 p-5 space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-2.5 h-2.5 ${
                  progress?.status === 'completed' ? 'bg-emerald-600' : 'bg-amber-600 animate-pulse'
                }`}
              />
              <span className="text-xs font-bold text-slate-900">
                KryptOCR 26-Column Extraction Pipeline · {progress?.batchId || 'Batch Active'}
              </span>
              <span className="text-[11px] font-mono px-2 py-0.5 bg-slate-100 text-slate-700">
                {progress?.status === 'completed'
                  ? `Completed (${progress?.ocrEngine || batchOcrEngine})`
                  : `Processing via ${progress?.ocrEngine || batchOcrEngine}`}
              </span>
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600">
              {progress?.processedForms ?? 0} of {progress?.totalForms ?? 50} forms (
              {Math.round(
                ((progress?.processedForms ?? 0) / Math.max(1, progress?.totalForms ?? 50)) * 100
              )}
              %)
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="w-full h-3 bg-slate-100 overflow-hidden relative">
              <div
                className="h-full bg-slate-900 transition-all duration-300 ease-out"
                style={{
                  width: `${Math.min(
                    100,
                    ((progress?.processedForms ?? 0) / Math.max(1, progress?.totalForms ?? 50)) * 100
                  )}%`,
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
                  : `${Math.max(
                      0,
                      (((progress?.totalForms ?? 50) - (progress?.processedForms ?? 0)) *
                        (progress?.avgDurationMs ?? 280)) /
                        1000
                    ).toFixed(1)}s`}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 6-Metric KPI Strip with Clear Action CTAs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 border border-slate-200 bg-white divide-y md:divide-y-0 md:divide-x divide-slate-200">
        <div className="p-4 flex flex-col justify-between">
          <div>
            <div className="text-xs text-slate-500">Forms Processed</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">{total}</div>
            <div className="mt-1 text-xs text-slate-500">Target peak: 500/day</div>
          </div>
          <button
            onClick={() => onOpenTab('batch-history')}
            className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 hover:text-slate-950 hover:underline whitespace-nowrap cursor-pointer"
          >
            View Batch History <ArrowUpRight className="w-3 h-3" />
          </button>
        </div>

        <div className="p-4 flex flex-col justify-between">
          <div>
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Verified
            </div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700">{verified}</div>
            <div className="mt-1 text-xs text-slate-500">Passed all checks</div>
          </div>
          <button
            onClick={() => onOpenTab('excel')}
            className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 hover:underline whitespace-nowrap cursor-pointer"
          >
            Inspect 26-Col Excel <ArrowUpRight className="w-3 h-3" />
          </button>
        </div>

        <div className="p-4 flex flex-col justify-between">
          <div>
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Pending review
            </div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-700">{pending}</div>
            <div className="mt-1 text-xs text-slate-500">HITL queue</div>
          </div>
          <button
            onClick={() => onOpenTab('review')}
            className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 hover:underline whitespace-nowrap cursor-pointer"
          >
            Open Review Queue <ArrowUpRight className="w-3 h-3" />
          </button>
        </div>

        <div className="p-4 flex flex-col justify-between">
          <div>
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <XCircle className="w-3.5 h-3.5 text-red-600" /> Failed
            </div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-red-700">{failed}</div>
            <div className="mt-1 text-xs text-slate-500">Hard rule violation</div>
          </div>
          <button
            onClick={() => {
              const firstFailedCentre = overview?.byCentre.find((c) => c.failed > 0 || c.pending > 0);
              if (firstFailedCentre) {
                loadCentreDrilldown(firstFailedCentre.training_centre);
              } else {
                onOpenTab('excel');
              }
            }}
            className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-red-700 hover:underline whitespace-nowrap cursor-pointer"
          >
            Drill Down Failures <ArrowUpRight className="w-3 h-3" />
          </button>
        </div>

        <div className="p-4 flex flex-col justify-between">
          <div>
            <div className="text-xs text-slate-500">Avg OCR Confidence</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {summary?.avg_ocr_confidence ? `${summary.avg_ocr_confidence}%` : '—'}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Band: ≥{validationPolicy?.startingHighConfidenceBand ?? 95}%
            </div>
          </div>
          <button
            onClick={() => onOpenTab('accuracy')}
            className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 hover:underline whitespace-nowrap cursor-pointer"
          >
            Open Accuracy Lab <ArrowUpRight className="w-3 h-3" />
          </button>
        </div>

        <div className="p-4 flex flex-col justify-between">
          <div>
            <div className="text-xs text-slate-500">Avg Time / Form</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {summary?.avg_processing_ms ? `${summary.avg_processing_ms} ms` : '—'}
            </div>
            <div className="mt-1 text-xs text-slate-500">3 docs per packet</div>
          </div>
          <button
            onClick={() => onOpenTab('digest')}
            className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 hover:underline whitespace-nowrap cursor-pointer"
          >
            <Mail className="w-3 h-3" /> Daily Digest Alerts
          </button>
        </div>
      </div>

      {/* Batch Monitoring Dashboard (Recharts real-time status of active documents) */}
      <div className="bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-slate-700" />
              Batch Monitoring Dashboard · Real-Time Document Status
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Visualizes real-time distribution (Verified / Pending Review / Failed / Processing) across active document pipelines.
            </p>
          </div>
          <span className="text-xs font-mono px-2 py-0.5 bg-slate-100 text-slate-700">
            {isRunningBatch ? 'Batch Active (Polling)' : 'Idle / Ready'}
          </span>
        </div>

        <div className="h-64 w-full pt-2">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={[
                { status: 'Verified', count: verified, fill: '#16a34a' },
                { status: 'Pending Review', count: pending, fill: '#d97706' },
                { status: 'Failed', count: failed, fill: '#dc2626' },
                { status: 'Processing / Active', count: isRunningBatch ? (progress ? Math.max(0, progress.totalForms - progress.processedForms) : 10) : 0, fill: '#2563eb' },
              ]}
              margin={{ top: 10, right: 30, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="status" stroke="#64748b" fontSize={11} />
              <YAxis stroke="#64748b" fontSize={11} />
              <Tooltip
                contentStyle={{ backgroundColor: '#0f172a', borderColor: '#1e293b', borderRadius: '4px', color: '#fff', fontSize: '11px' }}
              />
              <Bar dataKey="count" name="Documents" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Main Split: Training Centre Breakdown (Interactive Drill-Down) + Custom Scanned Packet Upload */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-slate-200 p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Training Centre Distribution (10 Regional Hubs · 50 Locations)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Click any training centre to drill down into exact validation root causes and apply inline fixes.
              </p>
            </div>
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
                    <th className="py-2.5 px-3 text-right">Failed</th>
                    <th className="py-2.5 pl-3 text-right">Root-Cause Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview?.byCentre.map((row) => {
                    const flaggedCount = row.failed + row.pending;
                    const isSelected = selectedCentre === row.training_centre;
                    return (
                      <tr
                        key={row.training_centre}
                        onClick={() => loadCentreDrilldown(row.training_centre)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-slate-100' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 pr-4 font-medium text-slate-900">
                          {row.training_centre}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.total}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                          {row.verified}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                          {row.pending}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700 font-semibold">
                          {row.failed}
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              loadCentreDrilldown(row.training_centre);
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 border text-xs font-medium whitespace-nowrap cursor-pointer ${
                              flaggedCount > 0
                                ? 'border-red-300 bg-white text-red-700 hover:bg-red-50'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <Wrench className="w-3 h-3" />
                            {flaggedCount > 0 ? `Drill Down & Fix (${flaggedCount})` : 'Inspect Centre'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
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
                disabled={!formFile || uploading || isAuditor}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploading ? 'Running OCR Adapter...' : 'Ingest & Validate Packet'}
              </button>
            </form>
            {uploadResult && (
              <div className="mt-3 p-3 bg-slate-50 border border-slate-200 text-xs font-mono text-slate-800 flex items-center justify-between gap-2">
                <span>{uploadResult.text}</span>
                {uploadResult.formId && (
                  <button
                    type="button"
                    onClick={() => onOpenReview(uploadResult.formId!)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 bg-white text-[11px] font-sans font-medium text-slate-900 hover:bg-slate-100 shrink-0 cursor-pointer"
                  >
                    Inspect Record <ArrowUpRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Top Exception Categories */}
          {overview && overview.exceptionCategories.length > 0 && (
            <div className="mt-6 pt-4 border-t border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold text-slate-700">
                  Top Flagged Exception Categories
                </h3>
                <button
                  onClick={() => onOpenTab('excel')}
                  className="text-[11px] font-medium text-slate-700 hover:underline cursor-pointer"
                >
                  Open Exceptions Log
                </button>
              </div>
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

      {/* Training Centre Failure Root-Cause Drill-Down & Inline Fix Panel */}
      {selectedCentre && (
        <div className="bg-white border border-slate-300 p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <p className="text-xs font-mono text-slate-500">
                Training Centre Root-Cause Drill-Down &amp; Remediation
              </p>
              <h2 className="text-base font-bold text-slate-900">
                {selectedCentre}
                {drilldown && (
                  <span className="ml-2 text-xs font-mono font-normal text-slate-600">
                    ({drilldown.failedCount} Failed · {drilldown.pendingCount} Pending · {drilldown.totalFlagged} Total Flagged)
                  </span>
                )}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {drilldown && drilldown.failedCount > 0 && (
                <button
                  onClick={() =>
                    onRetryFailed({
                      batchId: selectedRetryBatchId === 'ALL' ? undefined : selectedRetryBatchId,
                      includePending: false,
                      centreScope: selectedCentre,
                      ocrEngine: batchOcrEngine,
                    })
                  }
                  disabled={isRunningBatch || isAuditor}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-red-700 bg-white text-red-700 text-xs font-medium hover:bg-red-50 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry Centre Failed ({drilldown.failedCount})
                </button>
              )}
              <button
                onClick={() => loadCentreDrilldown(selectedCentre)}
                disabled={loadingDrilldown}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingDrilldown ? 'animate-spin' : ''}`} />
                Refresh Drill-Down
              </button>
              <button
                onClick={() => {
                  setSelectedCentre(null);
                  setDrilldown(null);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Close Panel
              </button>
            </div>
          </div>

          {drilldownError && (
            <div className="p-3 border border-red-300 bg-red-50 text-xs font-mono text-red-900">
              {drilldownError}
            </div>
          )}

          {loadingDrilldown && !drilldown ? (
            <div className="py-8 text-center text-xs text-slate-500 font-mono">
              Loading root-cause exceptions for {selectedCentre}...
            </div>
          ) : drilldown && drilldown.totalFlagged === 0 ? (
            <div className="py-8 text-center border border-dashed border-emerald-200 bg-emerald-50/40 space-y-2">
              <CheckCircle2 className="w-6 h-6 text-emerald-700 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">Zero failed or pending records in {selectedCentre}</p>
              <p className="text-xs text-slate-600">All processed packets for this hub are currently Verified.</p>
            </div>
          ) : (
            drilldown && (
              <div className="space-y-4">
                {/* Root Cause Breakdown Filter Bar */}
                {drilldown.rootCauseBreakdown.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 p-3">
                    <span className="text-xs font-semibold text-slate-700 mr-1">
                      Root Causes:
                    </span>
                    <button
                      onClick={() => setRootCauseFilter('ALL')}
                      className={`px-2.5 py-1 border text-xs font-medium cursor-pointer ${
                        rootCauseFilter === 'ALL'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      All ({drilldown.totalFlagged})
                    </button>
                    {drilldown.rootCauseBreakdown.map((rc) => (
                      <button
                        key={`${rc.exception_category}-${rc.severity}`}
                        onClick={() => setRootCauseFilter(rc.exception_category)}
                        className={`px-2.5 py-1 border text-xs font-medium cursor-pointer ${
                          rootCauseFilter === rc.exception_category
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {rc.exception_category} · {rc.severity} ({rc.count})
                      </button>
                    ))}
                  </div>
                )}

                {isAuditor && (
                  <div className="px-3 py-2 border border-amber-300 bg-amber-50 text-xs text-amber-900">
                    Auditor role is read-only. Switch to Centre Manager, Reviewer, or Central Administrator to apply root-cause fixes.
                  </div>
                )}

                {/* Flagged Records with Exact Root Causes & Inline Fix Controls */}
                <div className="space-y-3">
                  {drilldownRecords.map((rec) => {
                    const editState = inlineEdits[rec.form_id] || {};
                    const isFixing = fixingFormId === rec.form_id;
                    return (
                      <div key={rec.form_id} className="border border-slate-200 bg-slate-50/50 p-4 space-y-3">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pb-2 border-b border-slate-200">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono font-bold text-slate-900">
                              Sr {rec.sr_no} · {rec.form_id}
                            </span>
                            <span className="text-slate-800 font-semibold">{rec.name}</span>
                            <span className="font-mono text-slate-500">Aadhaar {rec.aadhaar_masked}</span>
                            <span className="font-mono text-slate-500">OCR Conf {rec.overall_ocr_confidence}%</span>
                            <span
                              className={`font-semibold ${
                                rec.ekyc_status === 'Failed' ? 'text-red-700' : 'text-amber-700'
                              }`}
                            >
                              · {rec.ekyc_status}
                            </span>
                          </div>
                          <button
                            onClick={() => onOpenReview(rec.form_id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Open in Review Queue <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>

                        {/* Exact Validation Root Causes */}
                        <div className="space-y-1">
                          {rec.exceptions.length === 0 ? (
                            <p className="text-xs text-slate-600 font-mono">Remarks: {rec.ekyc_remarks}</p>
                          ) : (
                            rec.exceptions.map((ex) => (
                              <div
                                key={ex.id}
                                className="text-xs bg-white border border-slate-200 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2"
                              >
                                <div>
                                  <span
                                    className={`font-semibold ${
                                      ex.severity === 'Critical' ? 'text-red-700' : 'text-amber-700'
                                    }`}
                                  >
                                    [{ex.severity} · {ex.exception_category}]
                                  </span>{' '}
                                  <span className="font-mono text-slate-600">{ex.field_name}</span> ({ex.validation_rule}):{' '}
                                  <span className="text-slate-900">{ex.reason}</span>
                                </div>
                                <span className="font-mono text-[11px] text-slate-500">
                                  Val: {ex.extracted_value_masked || '—'} · Conf {ex.confidence_score}%
                                </span>
                              </div>
                            ))
                          )}
                        </div>

                        {/* Inline Editable Fields to Fix Root Cause */}
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
                          {(
                            [
                              ['name', 'Trainee Name'],
                              ['dob', 'DOB (YYYY-MM-DD)'],
                              ['contact_no', 'Contact No'],
                              ['dl_no', 'DL Number'],
                              ['license_expiry_date', 'DL Expiry'],
                              ['annual_income', 'Annual Income'],
                            ] as const
                          ).map(([fieldKey, label]) => (
                            <div key={fieldKey}>
                              <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                                {label}
                              </label>
                              <input
                                type="text"
                                disabled={isAuditor || isFixing}
                                value={editState[fieldKey] ?? ''}
                                onChange={(e) =>
                                  setInlineEdits((prev) => ({
                                    ...prev,
                                    [rec.form_id]: {
                                      ...(prev[rec.form_id] || {}),
                                      [fieldKey]: e.target.value,
                                    },
                                  }))
                                }
                                className="w-full px-2 py-1 border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:border-slate-900 disabled:bg-slate-100"
                              />
                            </div>
                          ))}
                        </div>

                        {/* Explicit Remediation CTAs */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              onClick={() => handleInlineFix(rec.form_id, 'correct_and_revalidate')}
                              disabled={isAuditor || isFixing}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Save Fix &amp; Re-Validate
                            </button>
                            <button
                              onClick={() => handleInlineFix(rec.form_id, 'reprocess')}
                              disabled={isAuditor || isFixing}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                            >
                              <RefreshCw className={`w-3 h-3 ${isFixing ? 'animate-spin' : ''}`} />
                              Reprocess HC-v2
                            </button>
                            <button
                              onClick={() => handleInlineFix(rec.form_id, 'approve')}
                              disabled={isAuditor || isFixing}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-emerald-700 bg-white text-emerald-700 text-xs font-medium hover:bg-emerald-50 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              Approve Override
                            </button>
                          </div>
                          {fixFeedback[rec.form_id] && (
                            <span className="text-xs font-mono text-slate-800 bg-white border border-slate-200 px-2.5 py-1">
                              {fixFeedback[rec.form_id]}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )
          )}
        </div>
      )}

      {/* Multi-Engine OCR Adapter Matrix & Live Switcher */}
      <div className="bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-slate-700" />
              Multi-Engine OCR Switcher &amp; Automatic Local Sidecar (:8001)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Switch live across Tesseract 5, Auto-Router, PaddleOCR, EasyOCR, docTR, Surya, Marker/olmOCR, and Kraken on any scanned form.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {trainees.length > 0 && (
              <select
                aria-label="Target trainee record for OCR engine comparison"
                value={selectedCompareFormId}
                onChange={(e) => {
                  setSelectedCompareFormId(e.target.value);
                  loadPersistedBenchmarks(e.target.value);
                }}
                className="px-2.5 py-2 border border-slate-300 bg-white text-xs font-mono text-slate-800 max-w-[240px]"
              >
                {trainees.slice(0, 50).map((t) => (
                  <option key={t.form_id} value={t.form_id}>
                    {t.form_id} · {t.name}
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={handleToggleSidecar}
              disabled={togglingSidecar}
              className={`inline-flex items-center gap-1.5 px-3 py-2 border text-xs font-medium whitespace-nowrap cursor-pointer ${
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
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-900 bg-slate-900 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${comparing ? 'animate-spin' : ''}`} />
              {comparing ? 'Running 8-Engine Check...' : 'Compare All 8 Local Engines'}
            </button>
          </div>
        </div>

        {/* Live Automatic Local URLs Panel */}
        <div className="border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-medium text-slate-900">
              <span
                className={`inline-block w-2 h-2 ${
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

        {switchNotice && (
          <div className="px-3.5 py-2.5 border border-slate-300 bg-slate-50 text-xs font-mono text-slate-900">
            {switchNotice}
          </div>
        )}

        {compareResults.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {compareResults.map((c) => {
              const isActive = activeSwitchResult?.engineId === c.engineId;
              return (
                <button
                  key={c.engineId}
                  type="button"
                  onClick={() =>
                    c.status === 'ok'
                      ? setActiveSwitchResult({ ...c, formId: selectedCompareFormId || c.formId })
                      : undefined
                  }
                  className={`text-left border p-3 text-xs space-y-1 transition-colors cursor-pointer ${
                    isActive
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-900'
                  }`}
                >
                  <div className="font-semibold truncate" title={c.engineLabel}>
                    {c.engineLabel}
                  </div>
                  <div className={`font-mono text-[11px] ${isActive ? 'text-slate-300' : 'text-slate-600'}`}>
                    {c.status === 'ok'
                      ? `${c.docConfidence}% conf · ${c.extractedFieldsCount} fields · ${c.processingMs} ms`
                      : c.error}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Active Switched Engine Output Inspector */}
        {activeSwitchResult && activeSwitchResult.status === 'ok' && (
          <div className="border border-slate-300 bg-slate-50/70 p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
              <div>
                <div className="text-[11px] font-mono text-slate-500">
                  Active Engine Output Preview · {activeSwitchResult.formId || selectedCompareFormId || 'DBS-2026-0001'} ·{' '}
                  {activeSwitchResult.docType || 'Refresher Form'}
                </div>
                <div className="text-sm font-bold text-slate-900">
                  {activeSwitchResult.engineLabel} — {activeSwitchResult.docConfidence}% conf ·{' '}
                  {activeSwitchResult.extractedFieldsCount} fields · {activeSwitchResult.processingMs} ms
                  {typeof activeSwitchResult.bboxCount === 'number' && activeSwitchResult.bboxCount > 0
                    ? ` · ${activeSwitchResult.bboxCount} bboxes`
                    : ''}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSwitchEngine(activeSwitchResult.engineId, true)}
                  disabled={switchingEngineId !== null || isAuditor}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Apply Extraction to Record
                </button>
                {(activeSwitchResult.formId || selectedCompareFormId) && (
                  <button
                    type="button"
                    onClick={() => onOpenReview(activeSwitchResult.formId || selectedCompareFormId)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                  >
                    Open in Review Queue <ArrowUpRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {activeSwitchResult.sampleFields && (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                {Object.entries(activeSwitchResult.sampleFields).map(([k, v]) => (
                  <div key={k} className="bg-white border border-slate-200 px-2.5 py-1.5 text-[11px]">
                    <div className="text-slate-500 font-mono truncate">{k}</div>
                    <div className="font-mono font-semibold text-slate-900 truncate" title={v || '—'}>
                      {v || '—'}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="bg-white border border-slate-200 p-3">
                <div className="text-[11px] font-semibold text-slate-700 mb-1">
                  Engine-Formatted Output ({activeSwitchResult.engineId === 'marker_olmocr_local'
                    ? 'Marker Markdown Table'
                    : activeSwitchResult.engineId === 'surya_local'
                      ? 'Surya Reading-Order Layout'
                      : 'Normalized Text / Layout'})
                </div>
                <pre className="text-[11px] font-mono text-slate-700 whitespace-pre-wrap max-h-40 overflow-y-auto">
                  {activeSwitchResult.rawLayoutMarkdown || activeSwitchResult.rawPreviewText || '—'}
                </pre>
              </div>
              <div className="bg-white border border-slate-200 p-3">
                <div className="text-[11px] font-semibold text-slate-700 mb-1">
                  Raw Extracted Payload &amp; Routing Trail
                </div>
                <pre className="text-[11px] font-mono text-slate-600 whitespace-pre-wrap max-h-40 overflow-y-auto">
                  {activeSwitchResult.rawPreviewText || '—'}
                </pre>
                {activeSwitchResult.fallbackTrail && activeSwitchResult.fallbackTrail.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-100 text-[10px] font-mono text-slate-500">
                    {activeSwitchResult.fallbackTrail.join(' -> ')}
                  </div>
                )}
              </div>
            </div>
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
                <th className="py-2 px-2">Runtime Status</th>
                <th className="py-2 pl-2 text-right">Switch &amp; Test</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {engines.map((e) => {
                const isSelectedRow = activeSwitchResult?.engineId === e.id;
                const isSwitchingThis = switchingEngineId === e.id;
                return (
                  <tr key={e.id} className={isSelectedRow ? 'bg-slate-50' : ''}>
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
                      className={`py-2 px-2 font-mono font-semibold ${
                        e.status === 'ready' || e.status === 'configured'
                          ? 'text-emerald-700'
                          : e.status === 'blocked_offline'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {e.status}
                    </td>
                    <td className="py-2 pl-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleSwitchEngine(e.id, false)}
                        disabled={total === 0 || isSwitchingThis || e.status === 'blocked_offline' || e.status === 'requires_endpoint'}
                        className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 bg-white text-[11px] font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                      >
                        <RefreshCw className={`w-3 h-3 ${isSwitchingThis ? 'animate-spin' : ''}`} />
                        {isSwitchingThis ? 'Running...' : 'Switch & Run'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
