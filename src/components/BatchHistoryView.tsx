import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  History,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertTriangle,
  BarChart2,
  RotateCcw,
  ArrowUpRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  FileText,
  FileSpreadsheet,
  XCircle,
  Gauge,
  Play,
  TrendingUp,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from 'recharts';
import { BatchJobHistoryItem, UserRole } from '../types/platform';
import { fetchJson } from '../utils/api';

interface Props {
  userRole?: UserRole;
  onRetryBatch?: (batchId: string) => void;
  onOpenOperations?: () => void;
}

interface LiveBenchReport {
  measuredAt: string;
  traineesLoaded: number;
  batchesRecorded: number;
  sqlitePragmas: { journalMode: string; synchronous: string; tempStore: string };
  dbProbeLatency: { samples: number; p50Ms: number; p95Ms: number };
  accuracyEvalMs: number;
  fieldExactMatchPct: number;
  latestBatch: {
    batchId: string;
    ocrEngine: string;
    status: string;
    totalForms: number;
    processedForms: number;
    totalDurationMs: number;
    avgDurationPerFormMs: number;
    docsPerSec: number;
  } | null;
  rssMb: number;
  totalBenchmarkMs: number;
}

const DOC_TYPES = ['Refresher Form', 'Aadhaar Card', 'Driving Licence'] as const;

function getBatchStatusVisual(rawStatus: string) {
  const s = (rawStatus || '').toLowerCase();
  if (s === 'completed' || s === 'success') {
    return {
      label: rawStatus,
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />,
      isRunning: false,
    };
  }
  if (s === 'failed' || s === 'error') {
    return {
      label: rawStatus,
      badgeClass: 'bg-red-50 text-red-700 border-red-200',
      icon: <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />,
      isRunning: false,
    };
  }
  return {
    label: rawStatus || 'pending',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
    icon: <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />,
    isRunning: s === 'processing' || s === 'generating' || s === 'pending' || s === 'queued',
  };
}

type SortKey =
  | 'batch_id'
  | 'status'
  | 'total_forms'
  | 'processed_forms'
  | 'success_rate'
  | 'avg_duration_ms'
  | 'started_at';

export const BatchHistoryView: React.FC<Props> = ({
  userRole = 'Central Administrator',
  onRetryBatch,
  onOpenOperations,
}) => {
  const [batches, setBatches] = useState<BatchJobHistoryItem[]>([]);
  const [centreTrends, setCentreTrends] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [chartMode, setChartMode] = useState<'avg_doc_ms' | 'total_batch_sec'>('avg_doc_ms');
  const [inspectedBatchId, setInspectedBatchId] = useState<string | null>(null);
  const [benchReport, setBenchReport] = useState<LiveBenchReport | null>(null);
  const [runningBench, setRunningBench] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('started_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]);
  const [bulkRetrying, setBulkRetrying] = useState(false);

  async function handleBulkRetry() {
    if (selectedBatchIds.length === 0 || isAuditor) return;
    setBulkRetrying(true);
    try {
      await fetchJson('/api/batches/retry-bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ batchIds: selectedBatchIds, ocrEngine: 'tesseract_local' }),
      });
      setNotice(`Successfully triggered bulk retry for ${selectedBatchIds.length} batch(es).`);
      setSelectedBatchIds([]);
      loadBatches();
    } catch (err) {
      setNotice(`Bulk retry error: ${(err as Error).message}`);
    } finally {
      setBulkRetrying(false);
    }
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'batch_id' || key === 'status' ? 'asc' : 'desc');
    }
  }

  async function handleRunBenchmark() {
    setRunningBench(true);
    try {
      const data = await fetchJson<LiveBenchReport>('/api/bench/run');
      setBenchReport(data);
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setRunningBench(false);
    }
  }

  async function loadBatches() {
    setLoading(true);
    try {
      const data = await fetchJson<{ batches: BatchJobHistoryItem[] }>('/api/batches');
      const list = data.batches || [];
      setBatches(list);
      if (list.length > 0 && !inspectedBatchId) {
        setInspectedBatchId(list[0].batch_id);
      }
      setNotice(null);
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function loadCentreTrends() {
    try {
      const data = await fetchJson<{ trends: Record<string, unknown>[] }>('/api/batches/centre-trends');
      setCentreTrends(data.trends || []);
    } catch {
      setCentreTrends([]);
    }
  }

  useEffect(() => {
    loadBatches();
    loadCentreTrends();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const centreKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const row of centreTrends) {
      for (const k of Object.keys(row)) {
        if (k !== 'batchId' && k !== 'date') keys.add(k);
      }
    }
    return Array.from(keys);
  }, [centreTrends]);

  const LINE_COLORS = ['#2563eb', '#16a34a', '#d97706', '#9333ea', '#db2777', '#0d9488', '#0f172a', '#e11d48'];

  const chronological = useMemo(() => {
    return [...batches].slice(0, 10).reverse();
  }, [batches]);

  const docTypeTotals = useMemo(() => {
    const map = new Map<string, { docs: number; weightedAvgSum: number; maxMs: number }>();
    for (const dt of DOC_TYPES) {
      map.set(dt, { docs: 0, weightedAvgSum: 0, maxMs: 0 });
    }
    for (const b of batches) {
      for (const m of b.docMetrics || []) {
        const entry = map.get(m.doc_type) || { docs: 0, weightedAvgSum: 0, maxMs: 0 };
        entry.docs += m.docs_processed;
        entry.weightedAvgSum += m.avg_ms * m.docs_processed;
        entry.maxMs = Math.max(entry.maxMs, m.max_ms);
        map.set(m.doc_type, entry);
      }
    }
    const rows = Array.from(map.entries()).map(([docType, stat]) => ({
      docType,
      docs: stat.docs,
      avgMs: stat.docs > 0 ? Math.round(stat.weightedAvgSum / stat.docs) : 0,
      maxMs: Math.round(stat.maxMs),
    }));
    const highest = rows.reduce((a, b) => (b.avgMs > a.avgMs ? b : a), rows[0]);
    return { rows, bottleneckDocType: highest?.avgMs > 0 ? highest.docType : null };
  }, [batches]);

  const inspectedBatch = batches.find((b) => b.batch_id === inspectedBatchId) || batches[0] || null;

  const historicalAvgMs = useMemo(() => {
    const completedWithDuration = batches.filter((b) => (b.avg_duration_ms || 0) > 0);
    if (completedWithDuration.length === 0) return 0;
    const sum = completedWithDuration.reduce((s, b) => s + Number(b.avg_duration_ms || 0), 0);
    return Math.round(sum / completedWithDuration.length);
  }, [batches]);

  const historicalAvgTotalSec = useMemo(() => {
    const completedWithDuration = batches.filter((b) => (b.total_duration_ms || 0) > 0);
    if (completedWithDuration.length === 0) return 0;
    const sum = completedWithDuration.reduce((s, b) => s + Number(b.total_duration_ms || 0) / 1000, 0);
    return Math.round((sum / completedWithDuration.length) * 10) / 10;
  }, [batches]);

  const historicalAvgChartVal = chartMode === 'avg_doc_ms' ? historicalAvgMs : historicalAvgTotalSec;

  const maxTrendValue = useMemo(() => {
    if (chronological.length === 0) return 100;
    if (chartMode === 'avg_doc_ms') {
      return Math.max(
        100,
        historicalAvgMs,
        ...chronological.map((b) => Math.round(b.avg_duration_ms || 0))
      );
    }
    return Math.max(
      1,
      historicalAvgTotalSec,
      ...chronological.map((b) => Math.round((b.total_duration_ms || 0) / 100) / 10)
    );
  }, [chronological, chartMode, historicalAvgMs, historicalAvgTotalSec]);

  const exceedingAvgCount = useMemo(() => {
    if (historicalAvgMs <= 0) return 0;
    return batches.filter((b) => (b.avg_duration_ms || 0) > historicalAvgMs).length;
  }, [batches, historicalAvgMs]);

  const sortedBatches = useMemo(() => {
    const getSuccessRate = (b: BatchJobHistoryItem) =>
      b.total_forms > 0 ? (b.processed_forms / b.total_forms) * 100 : 0;

    return [...batches].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'batch_id':
          cmp = String(a.batch_id).localeCompare(String(b.batch_id));
          break;
        case 'status':
          cmp = String(a.status).localeCompare(String(b.status));
          break;
        case 'total_forms':
          cmp = (a.total_forms || 0) - (b.total_forms || 0);
          break;
        case 'processed_forms':
          cmp = (a.processed_forms || 0) - (b.processed_forms || 0);
          break;
        case 'success_rate':
          cmp = getSuccessRate(a) - getSuccessRate(b);
          break;
        case 'avg_duration_ms':
          cmp = (a.avg_duration_ms || 0) - (b.avg_duration_ms || 0);
          break;
        case 'started_at':
        default:
          cmp = new Date(a.started_at).getTime() - new Date(b.started_at).getTime();
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [batches, sortKey, sortDir]);

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="w-3 h-3 text-slate-400 inline ml-1" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-slate-900 inline ml-1" />
    ) : (
      <ArrowDown className="w-3 h-3 text-slate-900 inline ml-1" />
    );
  };

  const isAuditor = userRole === 'Auditor';

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">Bulk Operations · Latency Telemetry &amp; Audit Exports</p>
          <h1 className="text-xl font-bold text-slate-900">Processing Batch Run History &amp; Latency Trends</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Track per-batch processing time trends, pinpoint which document type causes OCR latency spikes, selectively retry failed subsets, and download 26-column Excel workbooks.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenOperations && (
            <button
              onClick={onOpenOperations}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              Open Batch Ops <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={loadBatches}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Runs
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-3 border border-amber-300 bg-amber-50 text-xs text-amber-900 font-mono">
          {notice}
        </div>
      )}

      {/* Processing Time Trends & Document-Type Latency Chart */}
      {batches.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 7 Cols: Per-Batch Processing Time Trend */}
          <div className="lg:col-span-7 bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <BarChart2 className="w-4 h-4 text-slate-700" />
                  Processing Time Trend Across Batches
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Chronological run comparison (last {chronological.length} batches). Click any bar to inspect its per-document latency breakdown.
                </p>
              </div>
              <div className="inline-flex border border-slate-300 bg-slate-50 p-0.5">
                <button
                  onClick={() => setChartMode('avg_doc_ms')}
                  className={`px-2.5 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                    chartMode === 'avg_doc_ms' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Avg ms / Form
                </button>
                <button
                  onClick={() => setChartMode('total_batch_sec')}
                  className={`px-2.5 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                    chartMode === 'total_batch_sec' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Total Duration (s)
                </button>
              </div>
            </div>

            {/* Clean Interactive Bar Trend Visualization with Historical Average Baseline & Deviation Tooltips */}
            <div className="border border-slate-200 bg-slate-50/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-600 mb-2">
                <span>
                  Historical Avg Baseline:{' '}
                  <strong className="text-slate-900">
                    {historicalAvgChartVal}
                    {chartMode === 'avg_doc_ms' ? ' ms/form' : 's total'}
                  </strong>
                </span>
                <span className={exceedingAvgCount > 0 ? 'text-red-700 font-semibold' : 'text-emerald-700'}>
                  {exceedingAvgCount > 0
                    ? `${exceedingAvgCount} batch(es) exceeded historical avg`
                    : 'All batches within historical baseline'}
                </span>
              </div>

              <div className="relative flex items-end gap-2.5 h-48 pt-6">
                {historicalAvgChartVal > 0 && (
                  <div
                    className="absolute left-0 right-0 border-t border-dashed border-red-500 pointer-events-none z-10 flex justify-end"
                    style={{
                      bottom: `${Math.min(92, Math.max(10, Math.round((historicalAvgChartVal / maxTrendValue) * 100)))}%`,
                    }}
                  >
                    <span className="bg-red-50 border border-red-200 text-red-700 text-[9px] font-mono px-1 -translate-y-4">
                      Hist Avg ({historicalAvgChartVal}{chartMode === 'avg_doc_ms' ? 'ms' : 's'})
                    </span>
                  </div>
                )}

                {chronological.map((b) => {
                  const val =
                    chartMode === 'avg_doc_ms'
                      ? Math.round(b.avg_duration_ms || 0)
                      : Math.round((b.total_duration_ms || 0) / 100) / 10;
                  const heightPct = Math.max(8, Math.round((val / maxTrendValue) * 100));
                  const isSelected = inspectedBatch?.batch_id === b.batch_id;
                  const isRetry = b.source_type.includes('retry');
                  const exceedsAvg = historicalAvgChartVal > 0 && val > historicalAvgChartVal;
                  const deviationPct =
                    historicalAvgChartVal > 0
                      ? Math.round(((val - historicalAvgChartVal) / historicalAvgChartVal) * 1000) / 10
                      : 0;
                  const unit = chartMode === 'avg_doc_ms' ? 'ms/form' : 's';

                  return (
                    <button
                      key={b.batch_id}
                      type="button"
                      onClick={() => setInspectedBatchId(b.batch_id)}
                      className="relative flex-1 flex flex-col items-center justify-end h-full group cursor-pointer"
                      title={`${b.batch_id} · ${val}${unit} · Hist Avg: ${historicalAvgChartVal}${unit} · Deviation: ${deviationPct >= 0 ? '+' : ''}${deviationPct}%`}
                    >
                      {/* Rich Hover Tooltip showing Historical Baseline & Exact Deviation % */}
                      <div className="hidden group-hover:block absolute bottom-full mb-1 left-1/2 -translate-x-1/2 z-30 w-48 bg-slate-900 text-white p-2 text-[10px] font-mono text-left shadow-lg pointer-events-none">
                        <div className="font-bold text-slate-100 truncate">{b.batch_id}</div>
                        <div className="text-slate-300 mt-0.5">
                          Measured: {val} {unit}
                        </div>
                        <div className="text-slate-300">
                          Hist Avg: {historicalAvgChartVal} {unit}
                        </div>
                        <div className={exceedsAvg ? 'text-red-300 font-semibold mt-0.5' : 'text-emerald-300 font-semibold mt-0.5'}>
                          Deviation: {deviationPct >= 0 ? `+${deviationPct}%` : `${deviationPct}%`}{' '}
                          {exceedsAvg ? '(Above Avg)' : '(Within Avg)'}
                        </div>
                      </div>

                      <span
                        className={`text-[10px] font-mono tabular-nums mb-1 ${
                          exceedsAvg ? 'text-red-700 font-bold' : 'text-slate-700'
                        }`}
                      >
                        {exceedsAvg ? `! ${val}` : val}
                        {chartMode === 'avg_doc_ms' ? 'ms' : 's'}
                      </span>
                      <div className="w-full flex items-end justify-center flex-1">
                        <div
                          className={`w-full max-w-[44px] transition-all border ${
                            isSelected
                              ? 'bg-slate-900 border-slate-950'
                              : exceedsAvg
                                ? 'bg-red-600 border-red-700 group-hover:bg-red-700'
                                : isRetry
                                  ? 'bg-amber-600 border-amber-700 group-hover:bg-amber-700'
                                  : 'bg-slate-600 border-slate-700 group-hover:bg-slate-800'
                          }`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                      <span className="mt-2 text-[10px] font-mono text-slate-600 truncate max-w-[70px]">
                        {b.batch_id.replace('BATCH-', '').replace('RETRY-', 'RT-').slice(-8)}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 bg-slate-600 inline-block" /> Within Historical Avg
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 bg-red-600 inline-block" /> Exceeds Historical Avg
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 bg-amber-600 inline-block" /> Failed-Subset Retry
                  </span>
                </div>
                <span className="font-mono">
                  Selected: {inspectedBatch?.batch_id || '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Right 5 Cols: Document-Type Latency Bottleneck Analysis */}
          <div className="lg:col-span-5 bg-white border border-slate-200 p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Document-Type Latency Breakdown
                </h2>
                {docTypeTotals.bottleneckDocType && (
                  <span className="text-[11px] font-mono font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5">
                    Bottleneck: {docTypeTotals.bottleneckDocType}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Inspecting <span className="font-mono text-slate-800">{inspectedBatch?.batch_id || 'Aggregate'}</span> vs historical averages across document types.
              </p>
            </div>

            <div className="space-y-3.5">
              {DOC_TYPES.map((dt) => {
                const batchMetric = inspectedBatch?.docMetrics?.find((m) => m.doc_type === dt);
                const aggMetric = docTypeTotals.rows.find((r) => r.docType === dt);
                const avgMs = batchMetric ? Math.round(batchMetric.avg_ms) : aggMetric?.avgMs || 0;
                const maxMs = batchMetric ? Math.round(batchMetric.max_ms) : aggMetric?.maxMs || 0;
                const docsCount = batchMetric ? batchMetric.docs_processed : aggMetric?.docs || 0;
                const maxBarRef = Math.max(
                  1,
                  ...DOC_TYPES.map((d) => {
                    const bm = inspectedBatch?.docMetrics?.find((m) => m.doc_type === d);
                    const am = docTypeTotals.rows.find((r) => r.docType === d);
                    return bm ? bm.avg_ms : am?.avgMs || 0;
                  })
                );
                const pct = avgMs > 0 ? Math.max(10, Math.round((avgMs / maxBarRef) * 100)) : 0;
                const isHighest = docTypeTotals.bottleneckDocType === dt;

                return (
                  <div key={dt} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-900">{dt}</span>
                      <span className="font-mono tabular-nums text-slate-700">
                        {avgMs} ms avg · {maxMs} ms peak ({docsCount} docs)
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          isHighest ? 'bg-amber-600' : 'bg-slate-800'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-200 text-[11px] text-slate-600 flex items-center justify-between">
              <span>Target SLA: ≤500 ms/doc on 4 Tesseract workers</span>
              <span className="font-mono text-slate-800">
                {inspectedBatch?.docMetrics && inspectedBatch.docMetrics.length > 0
                  ? `${inspectedBatch.docMetrics.reduce((s, m) => s + m.docs_processed, 0)} docs measured`
                  : 'Telemetry ready'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Success Rate Trend Line Chart Segmented by Training Centre */}
      {centreTrends.length > 0 && (
        <div className="bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-slate-700" />
                Success Rate Trends Over Time by Training Centre
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Segmented eKYC verification success rates (%) across regional training centres to identify performance dips.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500">
              {centreTrends.length} Batch Runs Tracked
            </span>
          </div>

          <div className="h-72 w-full pt-4">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={centreTrends} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" stroke="#64748b" fontSize={11} />
                <YAxis domain={[0, 100]} stroke="#64748b" fontSize={11} unit="%" />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#1e293b', borderRadius: '4px', color: '#fff', fontSize: '11px' }}
                />
                <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                {centreKeys.map((centre, idx) => (
                  <Line
                    key={centre}
                    type="monotone"
                    dataKey={centre}
                    name={centre}
                    stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Runtime Instrumentation & Performance Benchmark Card (Item 1) */}
      <div className="bg-white border border-slate-200 p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Gauge className="w-4 h-4 text-slate-700" />
              Runtime Instrumentation &amp; Throughput Benchmark
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Measures SQLite WAL query p50/p95 latencies, Ground-Truth evaluation speed, latest batch throughput, and Node RSS footprint. Also runnable via <code className="font-mono bg-slate-100 px-1">npm run bench</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunBenchmark}
            disabled={runningBench}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap cursor-pointer shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            {runningBench ? 'Running Benchmark...' : 'Run Benchmark'}
          </button>
        </div>

        {benchReport && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-1">
            <div className="border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-[10px] text-slate-500 uppercase">SQLite p50 / p95</div>
              <div className="text-sm font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                {benchReport.dbProbeLatency.p50Ms} / {benchReport.dbProbeLatency.p95Ms} ms
              </div>
            </div>
            <div className="border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-[10px] text-slate-500 uppercase">Latest Throughput</div>
              <div className="text-sm font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                {benchReport.latestBatch ? `${benchReport.latestBatch.docsPerSec} docs/s` : '—'}
              </div>
            </div>
            <div className="border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-[10px] text-slate-500 uppercase">Avg Form Time</div>
              <div className="text-sm font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                {benchReport.latestBatch ? `${Math.round(benchReport.latestBatch.avgDurationPerFormMs)} ms` : '—'}
              </div>
            </div>
            <div className="border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-[10px] text-slate-500 uppercase">Accuracy Eval</div>
              <div className="text-sm font-mono font-bold text-emerald-700 mt-0.5 tabular-nums">
                {benchReport.fieldExactMatchPct}% ({benchReport.accuracyEvalMs} ms)
              </div>
            </div>
            <div className="border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-[10px] text-slate-500 uppercase">Process RSS</div>
              <div className="text-sm font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                {benchReport.rssMb} MB
              </div>
            </div>
            <div className="border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-[10px] text-slate-500 uppercase">DB Mode</div>
              <div className="text-sm font-mono font-bold text-slate-900 mt-0.5">
                {benchReport.sqlitePragmas.journalMode} / {benchReport.sqlitePragmas.synchronous}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Historical Batches Table */}
      <div className="bg-white border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <History className="w-4 h-4 text-slate-600" />
            Recorded Batch Executions ({batches.length})
          </h2>
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
            <span className="inline-flex items-center gap-1 text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Completed
            </span>
            <span className="inline-flex items-center gap-1 text-amber-700">
              <Clock className="w-3.5 h-3.5 text-amber-500" /> Pending / Running
            </span>
            <span className="inline-flex items-center gap-1 text-red-700">
              <XCircle className="w-3.5 h-3.5 text-red-600" /> Failed
            </span>
          </div>
        </div>

        {batches.length > 0 && (
          <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={
                    batches.filter((b) => (b.failed_jobs || 0) > 0 || b.status.toLowerCase() === 'failed').length > 0 &&
                    selectedBatchIds.length === batches.filter((b) => (b.failed_jobs || 0) > 0 || b.status.toLowerCase() === 'failed').length
                  }
                  onChange={() => {
                    const failedIds = batches
                      .filter((b) => (b.failed_jobs || 0) > 0 || b.status.toLowerCase() === 'failed')
                      .map((b) => b.batch_id);
                    if (selectedBatchIds.length === failedIds.length) {
                      setSelectedBatchIds([]);
                    } else {
                      setSelectedBatchIds(failedIds);
                    }
                  }}
                />
                <span>Select All Failed Batches</span>
              </label>
              {selectedBatchIds.length > 0 && (
                <span className="font-mono text-slate-600 bg-white px-2 py-0.5 border border-slate-300">
                  {selectedBatchIds.length} selected
                </span>
              )}
            </div>

            {selectedBatchIds.length > 0 && (
              <button
                type="button"
                onClick={handleBulkRetry}
                disabled={bulkRetrying || isAuditor}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-red-700 text-white font-medium hover:bg-red-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {bulkRetrying ? 'Retrying Selected...' : `Retry Selected (${selectedBatchIds.length})`}
              </button>
            )}
          </div>
        )}

        {batches.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500 space-y-3">
            <p>No batch runs recorded yet. Start a 50-Form batch in Batch Operations.</p>
            {onOpenOperations && (
              <button
                onClick={onOpenOperations}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
              >
                Go to Batch Operations <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                <tr>
                  <th className="py-3 px-3 w-10 text-center">Select</th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleSort('batch_id')}
                      className="inline-flex items-center hover:text-slate-900 cursor-pointer font-semibold"
                    >
                      Batch ID &amp; Source {renderSortIcon('batch_id')}
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleSort('status')}
                      className="inline-flex items-center hover:text-slate-900 cursor-pointer font-semibold"
                    >
                      Status {renderSortIcon('status')}
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('total_forms')}
                      className="inline-flex items-center justify-end hover:text-slate-900 cursor-pointer font-semibold"
                    >
                      Total / Proc {renderSortIcon('total_forms')}
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('success_rate')}
                      className="inline-flex items-center justify-end hover:text-slate-900 cursor-pointer font-semibold"
                    >
                      Success Rate {renderSortIcon('success_rate')}
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('avg_duration_ms')}
                      className="inline-flex items-center justify-end hover:text-slate-900 cursor-pointer font-semibold"
                    >
                      Latency &amp; Duration {renderSortIcon('avg_duration_ms')}
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleSort('started_at')}
                      className="inline-flex items-center hover:text-slate-900 cursor-pointer font-semibold"
                    >
                      Date &amp; Time {renderSortIcon('started_at')}
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">Actions &amp; Export</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedBatches.map((b) => {
                  const successRate =
                    b.total_forms > 0
                      ? Math.round((b.processed_forms / b.total_forms) * 1000) / 10
                      : 0;
                  const statusVisual = getBatchStatusVisual(b.status);
                  const isRunning = statusVisual.isRunning;
                  const isSelected = inspectedBatch?.batch_id === b.batch_id;

                  return (
                    <tr
                      key={b.batch_id}
                      onClick={() => setInspectedBatchId(b.batch_id)}
                      className={`transition-colors cursor-pointer ${
                        isSelected ? 'bg-slate-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedBatchIds.includes(b.batch_id)}
                          onChange={() =>
                            setSelectedBatchIds((prev) =>
                              prev.includes(b.batch_id)
                                ? prev.filter((id) => id !== b.batch_id)
                                : [...prev, b.batch_id]
                            )
                          }
                        />
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold text-slate-900">{b.batch_id}</div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          {b.source_type} · {b.ocr_engine || 'tesseract_local'} · Workers: {b.worker_concurrency}
                          {b.retry_parent_batch_id ? ` · Retry of ${b.retry_parent_batch_id}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold border ${statusVisual.badgeClass}`}
                        >
                          {statusVisual.icon}
                          <span className="capitalize">{statusVisual.label}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {b.processed_forms} / {b.total_forms}
                        {b.failed_jobs > 0 && (
                          <span className="text-red-600 ml-1">({b.failed_jobs} failed)</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {successRate}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        <div className="inline-flex flex-col items-end">
                          <span>
                            {Math.round(b.total_duration_ms / 1000)}s ({Math.round(b.avg_duration_ms)}ms/form)
                          </span>
                          {historicalAvgMs > 0 && b.avg_duration_ms > historicalAvgMs && (
                            <span
                              className="group relative inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 bg-red-50 border border-red-300 text-red-700 text-[10px] font-semibold cursor-help"
                              title={`Exceeds historical average (${historicalAvgMs} ms/form) by +${(
                                ((b.avg_duration_ms - historicalAvgMs) / historicalAvgMs) *
                                100
                              ).toFixed(1)}%`}
                            >
                              <AlertTriangle className="w-2.5 h-2.5" />
                              +
                              {(
                                ((b.avg_duration_ms - historicalAvgMs) / historicalAvgMs) *
                                100
                              ).toFixed(1)}
                              % vs Avg
                              <span className="hidden group-hover:block absolute right-0 bottom-full mb-1 z-30 w-52 bg-slate-900 text-white p-2 text-[10px] font-mono text-left shadow-lg pointer-events-none">
                                Batch: {Math.round(b.avg_duration_ms)} ms/form · Hist Avg: {historicalAvgMs} ms/form · Deviation: +
                                {(
                                  ((b.avg_duration_ms - historicalAvgMs) / historicalAvgMs) *
                                  100
                                ).toFixed(1)}
                                %
                              </span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">
                        {new Date(b.started_at).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                          {onRetryBatch && (
                            <button
                              onClick={() => onRetryBatch(b.batch_id)}
                              disabled={isAuditor || isRunning}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-300 bg-white text-red-700 text-[11px] font-medium hover:bg-red-50 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                              title="Re-run only failed documents associated with this batch"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Retry Failed
                            </button>
                          )}
                          <a
                            href={`/api/batches/${encodeURIComponent(b.batch_id)}/summary-csv`}
                            download={`KryptOCR_Batch_Summary_${b.batch_id}.csv`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-emerald-300 bg-emerald-50/70 text-emerald-800 text-[11px] font-medium hover:bg-emerald-100 transition-colors whitespace-nowrap"
                            title="Export summary statistics, latency metrics, and error logs as CSV"
                          >
                            <FileSpreadsheet className="w-3 h-3 text-emerald-700" />
                            Export CSV
                          </a>
                          <a
                            href={`/api/batches/${encodeURIComponent(b.batch_id)}/summary-pdf`}
                            download={`KryptOCR_Batch_Summary_${b.batch_id}.pdf`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white text-slate-800 text-[11px] font-medium hover:bg-slate-100 transition-colors whitespace-nowrap"
                            title="Generate executive PDF summary of batch statistics and error logs"
                          >
                            <FileText className="w-3 h-3 text-red-600" />
                            PDF Summary
                          </a>
                          <a
                            href={`/api/batches/${encodeURIComponent(b.batch_id)}/export`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-900 text-white text-[11px] font-medium hover:bg-slate-800 transition-colors whitespace-nowrap"
                          >
                            <Download className="w-3 h-3" />
                            26-Col .xlsx
                          </a>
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
};
