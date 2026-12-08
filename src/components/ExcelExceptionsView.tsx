import React, { useEffect, useState } from 'react';
import { Download, Search, ArrowUpRight } from 'lucide-react';
import { NavTab, TraineeRecord, ValidationException } from '../types/platform';
import { fetchJson } from '../utils/api';

interface Props {
  trainees: TraineeRecord[];
  centreScope: string;
  onOpenReview?: (formId: string) => void;
  onOpenTab?: (tab: NavTab) => void;
}

const EXACT_26_HEADERS = [
  'Sr No',
  'Location',
  'NAME',
  'Aadhaar no',
  'Date of Birth',
  'Gender',
  'Religion',
  'Vulnerability',
  'Annual Income',
  'Educational Qualification',
  'Contact no of Trainee',
  'Assessment Date',
  'DL No',
  'DL Type',
  'LICENSE EXPIRY DATE',
  'No. Of Dependent Family Members',
  'Owner / Driver',
  'ABHA no',
  'Job Role',
  'Job code',
  'Email Address of Trainee',
  'You Tube',
  'Facebook',
  'Instagram',
  'eKYC Status',
  'eKYC Remarks',
];

export const ExcelExceptionsView: React.FC<Props> = ({
  trainees,
  centreScope,
  onOpenReview,
  onOpenTab,
}) => {
  const [subTab, setSubTab] = useState<'excel' | 'exceptions'>('excel');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [exceptions, setExceptions] = useState<ValidationException[]>([]);

  useEffect(() => {
    fetchJson<{ exceptions?: ValidationException[] }>(
      `/api/exceptions?centre=${encodeURIComponent(centreScope)}`
    )
      .then((d) => setExceptions(d.exceptions || []))
      .catch(() => {});
  }, [centreScope, trainees]);

  const filteredTrainees = trainees.filter((t) => {
    if (statusFilter !== 'All' && t.ekyc_status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        t.name.toLowerCase().includes(q) ||
        t.location.toLowerCase().includes(q) ||
        t.dl_no.toLowerCase().includes(q) ||
        t.form_id.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100">
            <button
              onClick={() => setSubTab('excel')}
              className={`px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                subTab === 'excel' ? 'bg-white text-slate-900' : 'text-slate-600'
              }`}
            >
              Exact 26-Column Output ({trainees.length})
            </button>
            <button
              onClick={() => setSubTab('exceptions')}
              className={`px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                subTab === 'exceptions' ? 'bg-white text-slate-900' : 'text-slate-600'
              }`}
            >
              Exception Report ({exceptions.length})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Search name, location, DL..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 border border-slate-300 text-xs w-56 focus:outline-none focus:border-slate-900"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 text-xs bg-white"
          >
            <option value="All">All Statuses</option>
            <option value="Verified">Verified</option>
            <option value="Pending review">Pending review</option>
            <option value="Failed">Failed</option>
          </select>
          <a
            href="/api/export/excel"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download 26-Col Excel (.xlsx)
          </a>
          <a
            href="/api/export/exceptions"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download Exceptions (.xlsx)
          </a>
          {onOpenTab && (
            <button
              type="button"
              onClick={() => onOpenTab('audit')}
              className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              Audit Trail <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {subTab === 'excel' ? (
        <div className="bg-white border border-slate-200 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
            <span>
              Sheet: <strong className="text-slate-800">Trainee_Refresher_Data</strong> · 26 exact columns · Aadhaar masked (<code className="font-mono">XXXX-XXXX-1234</code>) ·{' '}
              <strong className="text-slate-700">eKYC Verified = synthetic consistency passed (NOT UIDAI/ABHA auth)</strong>
            </span>
            <span className="font-mono tabular-nums">{filteredTrainees.length} rows</span>
          </div>
          <div className="overflow-x-auto max-h-[620px] overflow-y-auto">
            <table className="w-full text-xs text-left border-collapse whitespace-nowrap">
              <thead className="sticky top-0 bg-slate-900 text-white">
                <tr>
                  {onOpenReview && (
                    <th className="py-2.5 px-3 font-medium border-r border-slate-800">Action</th>
                  )}
                  {EXACT_26_HEADERS.map((h, i) => (
                    <th key={h} className="py-2.5 px-3 font-medium border-r border-slate-800">
                      <span className="text-slate-400 font-mono mr-1">{i + 1}.</span>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredTrainees.map((t) => (
                  <tr key={t.sr_no} className="hover:bg-slate-50">
                    {onOpenReview && (
                      <td className="py-2 px-3">
                        <button
                          type="button"
                          onClick={() => onOpenReview(t.form_id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 border border-slate-300 bg-white text-[11px] font-medium text-slate-800 hover:bg-slate-100 cursor-pointer"
                        >
                          Review <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </td>
                    )}
                    <td className="py-2 px-3 font-mono tabular-nums">{t.sr_no}</td>
                    <td className="py-2 px-3">{t.location}</td>
                    <td className="py-2 px-3 font-medium text-slate-900">{t.name}</td>
                    <td className="py-2 px-3 font-mono tabular-nums">{t.aadhaar_masked}</td>
                    <td className="py-2 px-3 font-mono tabular-nums">{t.dob}</td>
                    <td className="py-2 px-3">{t.gender}</td>
                    <td className="py-2 px-3">{t.religion}</td>
                    <td className="py-2 px-3">{t.vulnerability}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right">
                      {t.annual_income !== null ? t.annual_income.toLocaleString('en-IN') : '—'}
                    </td>
                    <td className="py-2 px-3">{t.education}</td>
                    <td className="py-2 px-3 font-mono tabular-nums">{t.contact_no}</td>
                    <td className="py-2 px-3 font-mono tabular-nums">{t.assessment_date}</td>
                    <td className="py-2 px-3 font-mono">{t.dl_no}</td>
                    <td className="py-2 px-3 font-mono">{t.dl_type}</td>
                    <td className="py-2 px-3 font-mono tabular-nums">{t.license_expiry_date}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right">{t.dependents ?? '—'}</td>
                    <td className="py-2 px-3">{t.owner_driver}</td>
                    <td className="py-2 px-3 font-mono tabular-nums">{t.abha_no || ''}</td>
                    <td className="py-2 px-3 font-mono">{t.job_role}</td>
                    <td className="py-2 px-3 font-mono">{t.job_code}</td>
                    <td className="py-2 px-3">{t.email || ''}</td>
                    <td className="py-2 px-3">{t.youtube || ''}</td>
                    <td className="py-2 px-3">{t.facebook || ''}</td>
                    <td className="py-2 px-3">{t.instagram || ''}</td>
                    <td
                      className={`py-2 px-3 font-semibold ${
                        t.ekyc_status === 'Verified'
                          ? 'text-emerald-700'
                          : t.ekyc_status === 'Pending review'
                            ? 'text-amber-700'
                            : 'text-red-700'
                      }`}
                    >
                      {t.ekyc_status}
                    </td>
                    <td className="py-2 px-3 max-w-md truncate" title={t.ekyc_remarks}>
                      {t.ekyc_remarks}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto max-h-[620px] overflow-y-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="sticky top-0 bg-slate-900 text-white">
                <tr>
                  <th className="py-2.5 px-3">Sr</th>
                  <th className="py-2.5 px-3">Form ID</th>
                  <th className="py-2.5 px-3">Training Centre</th>
                  <th className="py-2.5 px-3">Field</th>
                  <th className="py-2.5 px-3">Masked Value</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3 text-right">Conf %</th>
                  <th className="py-2.5 px-3">Reason</th>
                  <th className="py-2.5 px-3">Review Status</th>
                  {onOpenReview && <th className="py-2.5 px-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {exceptions.map((ex) => (
                  <tr key={ex.id} className="hover:bg-slate-50">
                    <td className="py-2 px-3 font-mono tabular-nums">{ex.sr_no}</td>
                    <td className="py-2 px-3 font-mono">{ex.form_id}</td>
                    <td className="py-2 px-3">{ex.training_centre}</td>
                    <td className="py-2 px-3 font-mono">{ex.field_name}</td>
                    <td className="py-2 px-3 font-mono">{ex.extracted_value_masked}</td>
                    <td className="py-2 px-3 font-medium text-red-700">{ex.exception_category}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">{ex.confidence_score}%</td>
                    <td className="py-2 px-3">{ex.reason}</td>
                    <td className="py-2 px-3 font-medium">{ex.review_status}</td>
                    {onOpenReview && (
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenReview(ex.form_id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 bg-white text-[11px] font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                        >
                          Fix in Queue <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
