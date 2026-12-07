import React, { useEffect, useState } from 'react';
import { Download, History, RefreshCw, CheckCircle2, Clock, AlertTriangle } from 'lucide-react';
import { fetchJson } from '../utils/api';

interface BatchJobRecord {
  batch_id: string;
  idempotency_key: string;
  source_type: string;
  status: string;
  total_forms: number;
  processed_forms: number;
  failed_jobs: number;
  worker_concurrency: number;
  total_duration_ms: number;
  avg_duration_ms: number;
  started_at: string;
  completed_at: string | null;
}

export const BatchHistoryView: React.FC = () => {
  const [batches, setBatches] = useState<BatchJobRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadBatches() {
    setLoading(true);
    try {
      const data = await fetchJson<{ batches: BatchJobRecord[] }>('/api/batches');
      setBatches(data.batches || []);
      setNotice(null);
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBatches();
  }, []);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">Bulk Operations &amp; Audit Logs</p>
          <h1 className="text-xl font-bold text-slate-900">Processing Batch Run History</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            View timestamps, concurrency worker stats, success completion rates, and re-download 26-column Excel reports for any historical batch run.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={loadBatches}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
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

      <div className="bg-white border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <History className="w-4 h-4 text-slate-600" />
            Recorded Batch Executions ({batches.length})
          </h2>
          <span className="text-xs text-slate-500 font-mono">SQLite WAL Persistent Log</span>
        </div>

        {batches.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            No batch runs recorded yet. Start a 50-Form batch in Batch Operations.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <tr>
                  <th className="py-3 px-4">Batch ID &amp; Source</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Forms (Proc / Total)</th>
                  <th className="py-3 px-4 text-right">Success Rate</th>
                  <th className="py-3 px-4 text-right">Duration</th>
                  <th className="py-3 px-4">Started Timestamp</th>
                  <th className="py-3 px-4 text-right">Excel Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {batches.map((b) => {
                  const successRate =
                    b.total_forms > 0
                      ? Math.round((b.processed_forms / b.total_forms) * 1000) / 10
                      : 0;
                  const isCompleted = b.status === 'completed';
                  const isRunning = b.status === 'processing' || b.status === 'generating';

                  return (
                    <tr key={b.batch_id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold text-slate-900">{b.batch_id}</div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          {b.source_type} · Concurrency: {b.worker_concurrency}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-sm ${
                            isCompleted
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : isRunning
                                ? 'bg-amber-50 text-amber-700 border border-amber-200 animate-pulse'
                                : 'bg-red-50 text-red-700 border border-red-200'
                          }`}
                        >
                          {isCompleted ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : isRunning ? (
                            <Clock className="w-3 h-3" />
                          ) : (
                            <AlertTriangle className="w-3 h-3" />
                          )}
                          {b.status}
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
                        {Math.round(b.total_duration_ms / 1000)}s ({Math.round(b.avg_duration_ms)}ms/form)
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">
                        {new Date(b.started_at).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <a
                          href={`/api/batches/${encodeURIComponent(b.batch_id)}/export`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-900 text-white text-[11px] font-medium hover:bg-slate-800 transition-colors whitespace-nowrap"
                        >
                          <Download className="w-3 h-3" />
                          Download .xlsx
                        </a>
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
