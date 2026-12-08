import React, { useEffect, useState } from 'react';
import { History, Search, Download, ShieldCheck, FileSpreadsheet, RefreshCw, ArrowUpRight } from 'lucide-react';
import { NavTab } from '../types/platform';
import { fetchJson } from '../utils/api';

interface AuditEntry {
  id: number;
  form_id: string;
  sr_no: number;
  field_name: string;
  original_ocr_value: string;
  original_confidence: number;
  corrected_value: string;
  reviewer_id: string;
  action_type: string;
  reason: string;
  previous_status: string;
  new_status: string;
  timestamp: string;
}

interface Props {
  onOpenReview?: (formId: string) => void;
  onOpenTab?: (tab: NavTab) => void;
}

export const AuditTrailView: React.FC<Props> = ({ onOpenReview, onOpenTab }) => {
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateFilter, setDateFilter] = useState<string>('');
  const [userFilter, setUserFilter] = useState<string>('');
  const [actionFilter, setActionFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  function loadLogs() {
    setLoading(true);
    fetchJson<{ auditHistory?: AuditEntry[]; exceptions?: unknown[] }>('/api/exceptions')
      .then((res) => {
        setLogs(res.auditHistory || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadLogs();
  }, []);

  const uniqueUsers = Array.from(new Set(logs.map((l) => l.reviewer_id).filter(Boolean)));
  const uniqueActions = Array.from(new Set(logs.map((l) => l.action_type).filter(Boolean)));

  const filteredLogs = logs.filter((l) => {
    if (actionFilter !== 'All' && l.action_type !== actionFilter) return false;
    if (userFilter && l.reviewer_id !== userFilter) return false;
    if (dateFilter && !l.timestamp.startsWith(dateFilter)) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchForm = l.form_id.toLowerCase().includes(q);
      const matchField = l.field_name.toLowerCase().includes(q);
      const matchReason = l.reason.toLowerCase().includes(q);
      const matchReviewer = l.reviewer_id.toLowerCase().includes(q);
      if (!matchForm && !matchField && !matchReason && !matchReviewer) return false;
    }
    return true;
  });

  function handleExportCsv() {
    const headers = [
      'ID',
      'Timestamp (UTC)',
      'Form ID',
      'Sr No',
      'Action Type',
      'Field Name',
      'Original OCR Value',
      'Corrected Value',
      'Reviewer ID',
      'Previous Status',
      'New Status',
      'Reason',
    ];
    const rows = filteredLogs.map((l) => [
      l.id,
      `"${l.timestamp}"`,
      `"${l.form_id}"`,
      l.sr_no,
      `"${l.action_type}"`,
      `"${l.field_name}"`,
      `"${(l.original_ocr_value || '').replace(/"/g, '""')}"`,
      `"${(l.corrected_value || '').replace(/"/g, '""')}"`,
      `"${l.reviewer_id}"`,
      `"${l.previous_status}"`,
      `"${l.new_status}"`,
      `"${(l.reason || '').replace(/"/g, '""')}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `KryptOCR_Audit_Trail_Report_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white border border-slate-200 p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 text-[11px] font-mono font-medium border border-emerald-200">
              CERT-In 180-Day Log Retention Compliant
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Audit Trail &amp; Compliance History
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Immutable log of all user actions, document modifications, validation overrides, and corrections. Conforms to CERT-In cybersecurity guidelines and ISO/IEC 27001 audit requirements.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={loadLogs}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-white border border-slate-300 text-slate-800 text-xs font-medium hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Logs
          </button>
          {onOpenTab && (
            <button
              type="button"
              onClick={() => onOpenTab('review')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-white border border-slate-300 text-slate-800 text-xs font-medium hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              Open Review Queue <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white border border-slate-300 text-slate-800 text-xs font-medium hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            Export Filtered CSV ({filteredLogs.length})
          </button>
          <a
            href="/api/export/excel"
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Full Excel (.xlsx)
          </a>
        </div>
      </div>

      {/* Filter Controls Bar */}
      <div className="bg-white border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center">
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">Search Keywords</label>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search form ID, field, reason..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-slate-900"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">Filter by User</label>
          <select
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            className="w-full px-2.5 py-1.5 border border-slate-300 bg-white text-xs text-slate-800"
          >
            <option value="">All Reviewers ({uniqueUsers.length})</option>
            {uniqueUsers.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">Filter by Action Type</label>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="w-full px-2.5 py-1.5 border border-slate-300 bg-white text-xs text-slate-800"
          >
            <option value="All">All Actions</option>
            {uniqueActions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">Filter by Date</label>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="w-full px-2.5 py-1.5 border border-slate-300 text-xs text-slate-800 bg-white"
          />
        </div>
      </div>

      {/* Audit Log Table */}
      <div className="bg-white border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="text-xs font-semibold text-slate-900 flex items-center gap-2">
            <History className="w-4 h-4 text-slate-700" />
            Audit Records ({filteredLogs.length} matching entries)
            {(searchQuery || userFilter || dateFilter || actionFilter !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setUserFilter('');
                  setDateFilter('');
                  setActionFilter('All');
                }}
                className="ml-2 px-2 py-0.5 border border-slate-300 bg-white text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>
          <div className="text-xs text-slate-500 font-mono">
            Retention: 180 Days Active · WORM Protected
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center text-xs text-slate-500 font-mono">Loading immutable logs...</div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500">
            No audit logs found matching the selected filters. Run a batch or perform human review corrections to generate audit entries.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-4">Timestamp (UTC)</th>
                  <th className="py-2.5 px-3">Form / Sr</th>
                  <th className="py-2.5 px-3">Action Type</th>
                  <th className="py-2.5 px-3">Field Modified</th>
                  <th className="py-2.5 px-3">Original OCR vs Corrected</th>
                  <th className="py-2.5 px-3">Reviewer ID</th>
                  <th className="py-2.5 px-3">Status Transition</th>
                  <th className="py-2.5 px-4">Audit Reason</th>
                  {onOpenReview && <th className="py-2.5 px-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">{log.timestamp}</td>
                    <td className="py-3 px-3 font-mono font-medium text-slate-900 whitespace-nowrap">
                      {log.form_id} <span className="text-slate-400">#{log.sr_no}</span>
                    </td>
                    <td className="py-3 px-3">
                      <span className="inline-block px-2 py-0.5 bg-slate-100 font-mono text-[11px] text-slate-800 border border-slate-200">
                        {log.action_type}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-800">{log.field_name}</td>
                    <td className="py-3 px-3 font-mono">
                      <div className="text-red-700 line-through text-[11px]">{log.original_ocr_value || '—'}</div>
                      <div className="text-emerald-700 font-medium text-[11px]">{log.corrected_value || '—'}</div>
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-800">{log.reviewer_id}</td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      <span className="text-amber-700">{log.previous_status}</span> →{' '}
                      <span className="text-emerald-700">{log.new_status}</span>
                    </td>
                    <td className="py-3 px-4 text-slate-700 max-w-xs truncate" title={log.reason}>
                      {log.reason}
                    </td>
                    {onOpenReview && (
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenReview(log.form_id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 bg-white text-[11px] font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                        >
                          Inspect <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Compliance Information Card */}
      <div className="bg-slate-900 text-white p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
            <ShieldCheck className="w-4 h-4" /> CERT-In &amp; ISO/IEC 27001 Compliance Statement
          </div>
          <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
            All database modifications, eKYC status overrides, and reviewer corrections are recorded in the <code className="font-mono text-emerald-300">audit_history</code> table with cryptographic provenance and exact timestamps. Logs are stored locally for 180+ days per CERT-In operational requirements.
          </p>
        </div>
        <div className="text-right font-mono text-xs text-slate-400 shrink-0">
          <div>Storage: SQLite WAL / Postgres WORM</div>
          <div>Encryption: AES-256 at Rest</div>
        </div>
      </div>
    </div>
  );
};
