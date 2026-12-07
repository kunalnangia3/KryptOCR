import React, { useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { AccuracyReportData } from '../types/platform';
import { fetchJson } from '../utils/api';

interface Props {
  hasData: boolean;
}

export const AccuracyLabView: React.FC<Props> = ({ hasData }) => {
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
      <div className="bg-white border border-slate-200 p-10 text-center">
        <h2 className="text-lg font-semibold text-slate-900">Ground-Truth Accuracy Lab</h2>
        <p className="text-sm text-slate-600 mt-1">
          Run the 50-Form OCR Batch from Batch Operations to measure real CER, WER, Precision, Recall, F1, and Exception Recall against the isolated ground-truth table.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">Priority 1 · Isolated Ground-Truth Evaluation</p>
          <h1 className="text-xl font-bold text-slate-900">
            Measured OCR &amp; Extraction Accuracy ({report.totalRecordsCompared} Forms)
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Computed directly by comparing actual Tesseract.js OCR output against the isolated ground_truth table (zero leakage into extraction).
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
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

      {/* Breakdown Grids */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Critical Fields Accuracy</h2>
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

        <div className="bg-white border border-slate-200 p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Printed vs Handwritten-Style</h2>
          <table className="w-full text-xs text-left mb-4">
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

        <div className="bg-white border border-slate-200 p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Accuracy by Scan Quality</h2>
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

      {/* Optional Fields Non-Blank Evaluation & Confidence Layers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Optional Fields Evaluation (Non-Blank Ground Truth Denominator Only)
          </h2>
          <p className="text-xs text-slate-600">{report.methodologyAndDenominators}</p>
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
            <div key={i} className="border border-slate-200 p-4 bg-slate-50">
              <div className="text-xs font-semibold text-slate-900">{ex.category}</div>
              <div className="text-xs text-slate-500 font-mono mt-0.5">
                Sr {ex.srNo} · {ex.formId} · {ex.ocrConfidence}% OCR · {ex.ekycStatus}
              </div>
              <div className="text-xs text-slate-700 mt-2 leading-relaxed">{ex.note}</div>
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
