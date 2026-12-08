import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Flame, ArrowUpRight } from 'lucide-react';
import { AccuracyReportData, NavTab } from '../types/platform';
import { fetchJson } from '../utils/api';

interface Props {
  hasData: boolean;
  onOpenReview?: (formId: string) => void;
  onOpenTab?: (tab: NavTab) => void;
}

export const AccuracyLabView: React.FC<Props> = ({ hasData, onOpenReview, onOpenTab }) => {
  const [report, setReport] = useState<AccuracyReportData | null>(null);
  const [loading, setLoading] = useState(false);

  async function loadAccuracy() {
    setLoading(true);
    try {
      const data = await fetchJson<AccuracyReportData>('/api/accuracy');
      setReport(data);
    } catch {
      // Keep prior report on transient errors
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (hasData) loadAccuracy();
  }, [hasData]);

  if (!hasData || !report || report.totalRecordsCompared === 0) {
    return (
      <div className="bg-white border border-slate-200 p-10 text-center space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">Ground-Truth Accuracy Lab</h2>
        <p className="text-sm text-slate-600">
          Run the 50-Form OCR Batch from Batch Operations to measure real CER, WER, Precision, Recall, F1, and Exception Recall against the isolated ground-truth table.
        </p>
        {onOpenTab && (
          <button
            type="button"
            onClick={() => onOpenTab('operations')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
          >
            Go to Batch Operations <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  }

  // Compute field error heatmap across perRecordMetrics
  const fieldErrorCounts: Record<string, number> = {};
  const totalRecs = report.perRecordMetrics.length || 1;
  for (const r of report.perRecordMetrics) {
    for (const f of r.mismatchedFields) {
      fieldErrorCounts[f] = (fieldErrorCounts[f] || 0) + 1;
    }
  }
  const allEvalFields = [
    'location',
    'name',
    'aadhaar_masked',
    'dob',
    'gender',
    'religion',
    'vulnerability',
    'annual_income',
    'education',
    'contact_no',
    'assessment_date',
    'dl_no',
    'dl_type',
    'license_expiry_date',
    'dependents',
    'owner_driver',
  ];
  const fieldHeatmapData = allEvalFields
    .map((field) => {
      const errCount = fieldErrorCounts[field] || 0;
      const errorRate = Math.round((errCount / totalRecs) * 1000) / 10;
      return { field, errCount, errorRate };
    })
    .sort((a, b) => b.errorRate - a.errorRate);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">Ground-Truth Accuracy Lab · Isolated Benchmark Evaluation</p>
          <h1 className="text-xl font-bold text-slate-900">
            Measured OCR &amp; Extraction Accuracy ({report.totalRecordsCompared} Forms)
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Computed directly by comparing active local OCR output against the isolated ground_truth table (zero leakage into extraction).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenTab && (
            <button
              type="button"
              onClick={() => onOpenTab('batch-history')}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Batch Latency Trends <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={loadAccuracy}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Recalculate
          </button>
          <a
            href="/api/export/accuracy"
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download Accuracy Report (.xlsx)
          </a>
        </div>
      </div>

      {/* Measured Headline Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 border border-slate-200 bg-white divide-y md:divide-y-0 md:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Field Exact-Match</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {report.fieldExactMatchPct}%
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Doc Class Accuracy: {report.docClassificationAccuracyPct}%
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">CER / WER</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {report.overallCerPct}% / {report.overallWerPct}%
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Extraction F1: {report.extractionF1Pct}% (P {report.extractionPrecisionPct}% · R {report.extractionRecallPct}%)
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Exception Detection F1</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {report.exceptionDetectionF1Pct}%
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Precision: {report.exceptionDetectionPrecisionPct}% · Recall: {report.exceptionDetectionRecallPct}%
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Throughput / FAR / FRR</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {report.measuredThroughputFormsPerHour}/hr
          </div>
          <div className="mt-1 text-xs text-slate-500">
            FAR {report.falseAcceptanceRatePct}% · FRR {report.falseRejectionRatePct}% · HITL {report.humanCorrectionRatePct}%
          </div>
        </div>
      </div>

      {/* Visual Field Error & Pending Review Heatmap Overlay */}
      <div className="bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-600" />
              Visual Field Error &amp; Pending Review Heatmap Overlay
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Identifies problematic form templates and fields with the highest error rates across all processed documents.
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-medium">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 bg-emerald-500 rounded-xs"></span> &lt;5% (Low)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 bg-amber-400 rounded-xs"></span> 5-15% (Moderate)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 bg-orange-500 rounded-xs"></span> 15-30% (High)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 bg-red-600 rounded-xs"></span> &gt;30% (Critical)
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-2.5">
          {fieldHeatmapData.map((item) => {
            const rate = item.errorRate;
            let bgClass = 'bg-emerald-50 border-emerald-200 text-emerald-900';
            let barColor = 'bg-emerald-500';
            if (rate > 30) {
              bgClass = 'bg-red-50 border-red-300 text-red-900';
              barColor = 'bg-red-600';
            } else if (rate > 15) {
              bgClass = 'bg-orange-50 border-orange-300 text-orange-900';
              barColor = 'bg-orange-500';
            } else if (rate >= 5) {
              bgClass = 'bg-amber-50 border-amber-300 text-amber-900';
              barColor = 'bg-amber-500';
            }

            return (
              <div key={item.field} className={`border p-3 rounded-sm flex flex-col justify-between ${bgClass}`}>
                <div className="font-mono text-[11px] font-semibold truncate" title={item.field}>
                  {item.field}
                </div>
                <div className="my-2">
                  <div className="text-lg font-bold font-mono tabular-nums">{rate}%</div>
                  <div className="text-[10px] opacity-75">{item.errCount} errors</div>
                </div>
                <div className="w-full bg-white/60 h-1.5 rounded-full overflow-hidden">
                  <div className={`h-full ${barColor}`} style={{ width: `${Math.min(100, rate * 2)}%` }}></div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Breakdown Grids */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Critical Fields Accuracy</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2">Field</th>
                  <th className="py-2 text-right">Exact Match</th>
                  <th className="py-2 text-right">CER</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.criticalFieldsAccuracy.map((c) => (
                  <tr key={c.field}>
                    <td className="py-2 font-mono text-slate-800">{c.field}</td>
                    <td className="py-2 text-right font-mono tabular-nums font-medium">{c.exactMatchPct}%</td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-600">{c.cerPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Printed vs Handwritten-Style</h2>
          <div className="overflow-x-auto mb-4">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2">Mode</th>
                  <th className="py-2 text-right">Forms</th>
                  <th className="py-2 text-right">Exact Match</th>
                  <th className="py-2 text-right">CER</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.printedVsHandwritten.map((m) => (
                  <tr key={m.mode}>
                    <td className="py-2 font-medium text-slate-800">{m.mode}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{m.count}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{m.exactMatchPct}%</td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-600">{m.cerPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3 className="text-xs font-semibold text-slate-700 mb-2">By Document Type (OCR &amp; Classification Conf)</h3>
          <div className="space-y-1.5 text-xs">
            {report.byDocType.map((d) => (
              <div key={d.docType} className="flex justify-between">
                <span className="text-slate-700">{d.docType} ({d.docsProcessed})</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {d.avgDocConfidence}% · Cls {d.avgClassificationConfidence}% · {d.avgProcessingMs} ms
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Accuracy by Scan Quality</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2">Scan Tier</th>
                  <th className="py-2 text-right">N</th>
                  <th className="py-2 text-right">Match %</th>
                  <th className="py-2 text-right">OCR Conf</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.byScanQuality.map((q) => (
                  <tr key={q.quality}>
                    <td className="py-2 font-mono text-slate-800">{q.quality}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{q.count}</td>
                    <td className="py-2 text-right font-mono tabular-nums font-medium">{q.exactMatchPct}%</td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-600">{q.avgConfidence}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Optional Fields Non-Blank Evaluation & Confidence Layers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Optional Fields Evaluation (Non-Blank Ground Truth Denominator Only)
          </h2>
          <p className="text-xs text-slate-600">{report.methodologyAndDenominators}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2">Optional Field</th>
                  <th className="py-2 text-right">Populated GT</th>
                  <th className="py-2 text-right">Blank GT (Excluded)</th>
                  <th className="py-2 text-right">Exact Match %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.optionalBlankFieldsStats?.map((o) => (
                  <tr key={o.field}>
                    <td className="py-2 font-mono text-slate-800">{o.field}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{o.populatedGtCount}</td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-500">{o.blankGtCount}</td>
                    <td className="py-2 text-right font-mono tabular-nums font-medium">{o.exactMatchWhenPopulatedPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-5 space-y-2.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Six Confidence &amp; Validation Layers (Never Guessing Policy)
          </h2>
          <div className="divide-y divide-slate-100">
            {report.confidenceLayersNote?.map((c) => (
              <div key={c.layer} className="py-2 text-xs">
                <div className="font-semibold text-slate-900">{c.layer}</div>
                <div className="text-slate-600 mt-0.5">{c.meaning}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Diagnostic Showcase Examples */}
      <div className="bg-white border border-slate-200 p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-3">
          Diagnostic Examples (Clean Extraction, Misleading High-Confidence, Degraded OCR Drift)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {report.showcaseExamples.map((ex, i) => (
            <div key={i} className="border border-slate-200 p-4 bg-slate-50 flex flex-col justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-900">{ex.category}</div>
                <div className="text-xs text-slate-500 font-mono mt-0.5">
                  Sr {ex.srNo} · {ex.formId} · {ex.ocrConfidence}% OCR · {ex.ekycStatus}
                </div>
                <div className="text-xs text-slate-700 mt-2 leading-relaxed">{ex.note}</div>
              </div>
              {onOpenReview && (
                <button
                  type="button"
                  onClick={() => onOpenReview(ex.formId)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-800 hover:underline w-fit cursor-pointer"
                >
                  Open {ex.formId} in Review Queue <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Per-Record Table */}
      <div className="bg-white border border-slate-200 p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-3">
          Per-Record Ground Truth Comparison (All {report.perRecordMetrics.length} Records)
        </h2>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 px-2">Sr</th>
                <th className="py-2 px-2">Form ID</th>
                <th className="py-2 px-2">Scan Quality</th>
                <th className="py-2 px-2 text-right">Match %</th>
                <th className="py-2 px-2 text-right">CER %</th>
                <th className="py-2 px-2 text-right">OCR Conf</th>
                <th className="py-2 px-2">Actual Status</th>
                <th className="py-2 px-2">Expected</th>
                <th className="py-2 px-2">Mismatched Fields</th>
                {onOpenReview && <th className="py-2 px-2 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.perRecordMetrics.map((r) => (
                <tr key={r.srNo} className="hover:bg-slate-50">
                  <td className="py-2 px-2 font-mono tabular-nums">{r.srNo}</td>
                  <td className="py-2 px-2 font-mono">{r.formId}</td>
                  <td className="py-2 px-2 font-mono text-slate-600">{r.scanQuality}</td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums">{r.exactMatchPct}%</td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums">{r.cerPct}%</td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums">{r.ocrConfidence}%</td>
                  <td className="py-2 px-2 font-medium">{r.ekycStatus}</td>
                  <td className="py-2 px-2 text-slate-600">{r.expectedStatus}</td>
                  <td className="py-2 px-2 font-mono text-red-700">
                    {r.mismatchedFields.length > 0 ? r.mismatchedFields.join(', ') : '—'}
                  </td>
                  {onOpenReview && (
                    <td className="py-2 px-2 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenReview(r.formId)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 border border-slate-300 bg-white text-[11px] font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                      >
                        Review <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
