import React, { useEffect, useState, useRef } from 'react';
import {
  Check,
  X,
  RotateCcw,
  Eye,
  RefreshCw,
  Eraser,
  Crop,
  ShieldAlert,
  Maximize2,
  ZoomIn,
  ZoomOut,
  Search,
  ArrowUpRight,
  UserCheck,
  AlertTriangle,
  Clock,
  Flag,
  ArrowUpCircle,
  Keyboard,
  HelpCircle,
  CheckCircle2,
  XCircle,
  FileCheck,
} from 'lucide-react';
import {
  AuditLogEntry,
  NavTab,
  OcrSwitchResult,
  TraineeRecord,
  UserRole,
  ValidationException,
} from '../types/platform';
import { fetchJson } from '../utils/api';

export function getSlaBadge(trainee: TraineeRecord): { label: string; color: string } {
  if (trainee.ekyc_status === 'Verified') {
    return { label: 'Verified', color: 'text-emerald-700 bg-emerald-50 border-emerald-300' };
  }
  if (!trainee.sla_due_at) {
    return { label: '48h SLA', color: 'text-slate-600 bg-slate-100 border-slate-300' };
  }
  const now = Date.now();
  const due = new Date(trainee.sla_due_at).getTime();
  const diffHours = Math.round((due - now) / (1000 * 60 * 60));
  if (diffHours < 0) {
    return {
      label: `Overdue (+${Math.abs(diffHours)}h)`,
      color: 'text-red-700 bg-red-50 border-red-300',
    };
  }
  if (diffHours <= 12) {
    return {
      label: `Due Soon (${diffHours}h)`,
      color: 'text-amber-800 bg-amber-50 border-amber-300',
    };
  }
  return {
    label: `${diffHours}h SLA`,
    color: 'text-slate-700 bg-slate-100 border-slate-300',
  };
}

interface Props {
  trainees: TraineeRecord[];
  userRole: UserRole;
  onReviewSaved: () => void;
  onOpenTab?: (tab: NavTab) => void;
  initialFormId?: string | null;
}

interface SavedAnnotationRow {
  id: number;
  form_id: string;
  doc_type: string;
  field_key: string;
  x_pct: number;
  y_pct: number;
  w_pct: number;
  h_pct: number;
  label: string;
}

interface DetailResponse {
  trainee: TraineeRecord;
  extractions: {
    id: number;
    doc_type: string;
    source_doc_id?: string | null;
    original_filename?: string | null;
    file_size_bytes?: number;
    file_hash_sha256?: string | null;
    preprocessing_profile?: string | null;
    image_path: string;
    preprocessed_path: string;
    raw_ocr_text: string;
    extracted_json: string;
    field_confidences_json: string;
    bbox_summary_json?: string | null;
    doc_confidence: number;
    classification_confidence?: number;
    skew_angle: number;
    contrast_score: number;
    ocr_engine: string;
    processing_ms: number;
  }[];
  exceptions: ValidationException[];
  auditLogs: AuditLogEntry[];
  savedAnnotations?: SavedAnnotationRow[];
}

interface BoundingBoxAnnotation {
  id: string;
  fieldKey: string;
  docType?: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  label: string;
}

export const HumanReviewView: React.FC<Props> = ({
  trainees,
  userRole,
  onReviewSaved,
  onOpenTab,
  initialFormId,
}) => {
  const [filterStatus, setFilterStatus] = useState<'flagged' | 'Pending review' | 'Failed' | 'All'>('flagged');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedFormId, setSelectedFormId] = useState<string>('');
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [activeDocIdx, setActiveDocIdx] = useState(0);
  const [showPreprocessed, setShowPreprocessed] = useState(false);

  const [reviewerId, setReviewerId] = useState('r.verma@kryptocr.ai');
  const [reason, setReason] = useState('Verified against scanned supporting documents');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [reprocessEngine, setReprocessEngine] = useState('tesseract_local');
  const [saving, setSaving] = useState(false);
  const [switchingPreview, setSwitchingPreview] = useState(false);
  const [switchPreviewResult, setSwitchPreviewResult] = useState<OcrSwitchResult | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Side-by-Side Verification Modal State
  const [showSideBySideModal, setShowSideBySideModal] = useState(false);
  const [modalZoom, setModalZoom] = useState<100 | 150>(100);

  // SLA & Reviewer Assignment State
  const [assignedReviewer, setAssignedReviewer] = useState<string>('');
  const [reviewPriority, setReviewPriority] = useState<'High' | 'Medium' | 'Standard'>('Standard');
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [escalationModalOpen, setEscalationModalOpen] = useState(false);
  const [escalationReason, setEscalationReason] = useState('Escalated to Centre Manager due to cross-document discrepancy');

  // Interactive Bounding Box Annotation State
  const [isAnnotating, setIsAnnotating] = useState(false);
  const [activeAnnotateField, setActiveAnnotateField] = useState<string>('name');
  const [annotations, setAnnotations] = useState<BoundingBoxAnnotation[]>([]);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [currentDragBox, setCurrentDragBox] = useState<{
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
  } | null>(null);
  const imageContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialFormId) {
      const target = trainees.find((t) => t.form_id === initialFormId);
      if (target) {
        if (target.ekyc_status === 'Verified') {
          setFilterStatus('All');
        }
        setSelectedFormId(initialFormId);
      }
    }
  }, [initialFormId, trainees]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const matchesQuery = (t: TraineeRecord) => {
    if (!normalizedQuery) return true;
    return (
      t.form_id.toLowerCase().includes(normalizedQuery) ||
      String(t.sr_no).includes(normalizedQuery) ||
      `sr ${t.sr_no}`.includes(normalizedQuery) ||
      t.name.toLowerCase().includes(normalizedQuery) ||
      t.dl_no.toLowerCase().includes(normalizedQuery) ||
      t.training_centre.toLowerCase().includes(normalizedQuery)
    );
  };

  const statusFiltered = trainees.filter((t) => {
    if (filterStatus === 'flagged') return t.ekyc_status !== 'Verified';
    if (filterStatus === 'All') return true;
    return t.ekyc_status === filterStatus;
  });

  const filtered = statusFiltered.filter(matchesQuery);
  const allSearchMatches = normalizedQuery ? trainees.filter(matchesQuery) : filtered;

  function handleJumpToSearchMatch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (allSearchMatches.length === 0) return;
    const target = allSearchMatches[0];
    if (!filtered.some((f) => f.form_id === target.form_id)) {
      setFilterStatus('All');
    }
    setSelectedFormId(target.form_id);
  }

  useEffect(() => {
    if (filtered.length > 0 && !filtered.some((f) => f.form_id === selectedFormId)) {
      setSelectedFormId(filtered[0].form_id);
    }
  }, [filtered, selectedFormId]);

  useEffect(() => {
    if (!selectedFormId) {
      setDetail(null);
      setAnnotations([]);
      return;
    }
    fetchJson<DetailResponse>(`/api/trainees/${encodeURIComponent(selectedFormId)}`)
      .then((d) => {
        setDetail(d);
        setActiveDocIdx(0);
        setFeedback(null);
        setSwitchPreviewResult(null);
        setAnnotations(
          (d.savedAnnotations || []).map((a) => ({
            id: `db-${a.id}`,
            fieldKey: a.field_key,
            docType: a.doc_type,
            xPct: a.x_pct,
            yPct: a.y_pct,
            wPct: a.w_pct,
            hPct: a.h_pct,
            label: a.label,
          }))
        );
        if (d.trainee) {
          setAssignedReviewer(d.trainee.assigned_reviewer || '');
          setReviewPriority(d.trainee.review_priority || 'Standard');
          setEdits({
            name: d.trainee.name || '',
            dob: d.trainee.dob || '',
            gender: d.trainee.gender || '',
            annual_income: d.trainee.annual_income !== null ? String(d.trainee.annual_income) : '',
            contact_no: d.trainee.contact_no || '',
            dl_no: d.trainee.dl_no || '',
            dl_type: d.trainee.dl_type || '',
            license_expiry_date: d.trainee.license_expiry_date || '',
            dependents: d.trainee.dependents !== null ? String(d.trainee.dependents) : '',
            owner_driver: d.trainee.owner_driver || '',
            abha_no: d.trainee.abha_no || '',
            email: d.trainee.email || '',
          });
        }
      })
      .catch(() => {});
  }, [selectedFormId]);

  // Global Keyboard Shortcuts (Ctrl+Enter to approve, [/] to switch doc scans, ? for cheat sheet)
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        submitAction('approve');
      } else if (e.key === '[') {
        e.preventDefault();
        if (detail?.extractions?.length) {
          setActiveDocIdx((prev) => (prev > 0 ? prev - 1 : detail.extractions.length - 1));
        }
      } else if (e.key === ']') {
        e.preventDefault();
        if (detail?.extractions?.length) {
          setActiveDocIdx((prev) => (prev < detail.extractions.length - 1 ? prev + 1 : 0));
        }
      } else if (e.key === '?') {
        e.preventDefault();
        setShowShortcutsModal((v) => !v);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [detail, selectedFormId, edits, reason, reprocessEngine, annotations]);

  async function handleAssignReviewer(reviewer: string, priority: 'High' | 'Medium' | 'Standard') {
    if (!selectedFormId) return;
    setSaving(true);
    try {
      await fetchJson(`/api/trainees/${encodeURIComponent(selectedFormId)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assign_reviewer',
          reviewerId,
          assignedReviewer: reviewer,
          priority,
          reason: `Reviewer assigned to ${reviewer} (Priority: ${priority})`,
        }),
      });
      setFeedback(`Reviewer assigned: ${reviewer} (Priority: ${priority})`);
      onReviewSaved();
      const updated = await fetchJson<DetailResponse>(
        `/api/trainees/${encodeURIComponent(selectedFormId)}`
      );
      setDetail(updated);
    } catch (err: any) {
      setFeedback(`Assignment error: ${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleEscalate() {
    if (!selectedFormId) return;
    setSaving(true);
    try {
      await fetchJson(`/api/trainees/${encodeURIComponent(selectedFormId)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'escalate',
          reviewerId,
          escalationNote: escalationReason || 'Escalated to Centre Manager due to verification anomaly',
          reason: escalationReason || 'Escalated to Centre Manager due to verification anomaly',
        }),
      });
      setFeedback('Record successfully escalated to Centre Manager for priority review.');
      setEscalationModalOpen(false);
      onReviewSaved();
      const updated = await fetchJson<DetailResponse>(
        `/api/trainees/${encodeURIComponent(selectedFormId)}`
      );
      setDetail(updated);
    } catch (err: any) {
      setFeedback(`Escalation error: ${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  async function handlePreviewSwitchEngine() {
    if (!selectedFormId) return;
    setSwitchingPreview(true);
    setFeedback(null);
    try {
      const res = await fetchJson<OcrSwitchResult>('/api/ocr/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          formId: selectedFormId,
          engineId: reprocessEngine,
          applyToRecord: false,
          userAuthorizedExternalAi:
            reprocessEngine === 'llmwhisperer_api' || reprocessEngine === 'gemini_vision_ocr',
          reviewerId,
        }),
      });
      setSwitchPreviewResult(res);
      setFeedback(
        `Switched preview on ${selectedFormId} -> ${res.engineLabel} (${res.docConfidence}% conf in ${res.processingMs} ms).`
      );
    } catch (err) {
      setFeedback(`OCR Switch Error: ${(err as Error).message}`);
    } finally {
      setSwitchingPreview(false);
    }
  }

  function applySwitchedFieldsToEdits() {
    if (!switchPreviewResult?.fields) return;
    const f = switchPreviewResult.fields;
    setEdits((prev) => ({
      ...prev,
      name: f.name || prev.name,
      dob: f.dob || prev.dob,
      contact_no: f.contact_no || prev.contact_no,
      annual_income: f.annual_income || prev.annual_income,
      dl_no: f.dl_no || prev.dl_no,
      dl_type: f.dl_type || prev.dl_type,
      license_expiry_date: f.license_expiry_date || prev.license_expiry_date,
    }));
    setReason(`Populated fields from ${switchPreviewResult.engineLabel}`);
  }

  function getFieldConfidence(fieldKey: string): number {
    if (!detail?.extractions?.[activeDocIdx]) return 92;
    const ex = detail.extractions[activeDocIdx];
    try {
      const confs = JSON.parse(ex.field_confidences_json || '{}') as Record<string, number>;
      if (confs[fieldKey] !== undefined) return confs[fieldKey];
    } catch {
      // fallback
    }
    if (['aadhaar_no', 'dl_no', 'name'].includes(fieldKey)) {
      return detail.trainee.ekyc_status === 'Verified' ? 96 : 74;
    }
    return 91;
  }

  function getConfidenceBadgeClass(conf: number): { bg: string; text: string; label: string } {
    if (conf >= 90) return { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700', label: `${conf}% High` };
    if (conf >= 75) return { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-700', label: `${conf}% Med` };
    return { bg: 'bg-red-50 border-red-200', text: 'text-red-700', label: `${conf}% Review` };
  }

  function handleMouseDown(e: React.MouseEvent<HTMLDivElement>) {
    if (!isAnnotating || !imageContainerRef.current) return;
    const rect = imageContainerRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    setDragStart({ x, y });
    setCurrentDragBox({ xPct: (x / rect.width) * 100, yPct: (y / rect.height) * 100, wPct: 0, hPct: 0 });
  }

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!isAnnotating || !dragStart || !imageContainerRef.current || !currentDragBox) return;
    const rect = imageContainerRef.current.getBoundingClientRect();
    const currentX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const currentY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));

    const x = Math.min(dragStart.x, currentX);
    const y = Math.min(dragStart.y, currentY);
    const w = Math.abs(currentX - dragStart.x);
    const h = Math.abs(currentY - dragStart.y);

    setCurrentDragBox({
      xPct: (x / rect.width) * 100,
      yPct: (y / rect.height) * 100,
      wPct: (w / rect.width) * 100,
      hPct: (h / rect.height) * 100,
    });
  }

  function handleMouseUp() {
    if (!isAnnotating || !currentDragBox) return;
    if (currentDragBox.wPct > 2 && currentDragBox.hPct > 2) {
      const docType = detail?.extractions?.[activeDocIdx]?.doc_type || 'Refresher Form';
      const newAnno: BoundingBoxAnnotation = {
        id: `ann-${Date.now()}`,
        fieldKey: activeAnnotateField,
        docType,
        xPct: currentDragBox.xPct,
        yPct: currentDragBox.yPct,
        wPct: currentDragBox.wPct,
        hPct: currentDragBox.hPct,
        label: activeAnnotateField.toUpperCase(),
      };
      setAnnotations((prev) => [...prev, newAnno]);
      setReason(`Annotated bbox for ${activeAnnotateField} on ${docType}`);
    }
    setDragStart(null);
    setCurrentDragBox(null);
    setIsAnnotating(false);
  }

  async function submitAction(
    action: 'correct_and_revalidate' | 'approve' | 'reject' | 'reprocess' | 'mark_na'
  ) {
    if (!selectedFormId || userRole === 'Auditor') return;
    setSaving(true);
    setFeedback(null);
    try {
      const data = await fetchJson<{ newStatus: string }>(
        `/api/trainees/${encodeURIComponent(selectedFormId)}/review`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action,
            reviewerId,
            reason: `${reason} ${annotations.length > 0 ? `(with ${annotations.length} bbox annotations)` : ''}`,
            updates: edits,
            ocrEngine: reprocessEngine,
            userAuthorizedExternalAi:
              reprocessEngine === 'llmwhisperer_api' || reprocessEngine === 'gemini_vision_ocr',
            annotations: annotations.filter((a) => !a.id.startsWith('db-')),
          }),
        }
      );
      setFeedback(`Saved (${action}) · Updated eKYC Status: ${data.newStatus}`);
      onReviewSaved();
      const updatedDetail = await fetchJson<DetailResponse>(
        `/api/trainees/${encodeURIComponent(selectedFormId)}`
      );
      setDetail(updatedDetail);
      if (updatedDetail.savedAnnotations) {
        setAnnotations(
          updatedDetail.savedAnnotations.map((a) => ({
            id: `db-${a.id}`,
            fieldKey: a.field_key,
            docType: a.doc_type,
            xPct: a.x_pct,
            yPct: a.y_pct,
            wPct: a.w_pct,
            hPct: a.h_pct,
            label: a.label,
          }))
        );
      }
    } catch (err) {
      setFeedback(`Error: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  if (trainees.length === 0) {
    return (
      <div className="bg-white border border-slate-200 p-10 text-center">
        <h2 className="text-lg font-semibold text-slate-900">Human-in-the-Loop Verification Queue</h2>
        <p className="text-sm text-slate-600 mt-1">
          Run the 50-Form OCR Batch first to inspect flagged records and document scans.
        </p>
      </div>
    );
  }

  const activeDoc = detail?.extractions?.[activeDocIdx];
  const visibleAnnotations = annotations.filter(
    (a) => !a.docType || !activeDoc || a.docType === activeDoc.doc_type
  );

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">
            Human-in-the-Loop · Auditable Verification Queue &amp; Interactive BBox Annotations
          </p>
          <h1 className="text-lg font-bold text-slate-900">
            Exception Review &amp; Side-by-Side Document Verification
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {detail?.trainee && (
            <button
              onClick={() => setShowSideBySideModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Open Side-by-Side Verification Modal
            </button>
          )}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100">
            {(['flagged', 'Pending review', 'Failed', 'All'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setFilterStatus(tab)}
                className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  filterStatus === tab
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.charAt(0).toUpperCase() + tab.slice(1)} (
                {
                  trainees.filter((t) =>
                    tab === 'flagged' ? t.ekyc_status !== 'Verified' : tab === 'All' ? true : t.ekyc_status === tab
                  ).length
                }
                )
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left List of Flagged Records with Search Bar */}
        <div className="lg:col-span-3 bg-white border border-slate-200 p-4 space-y-3 max-h-[760px] flex flex-col">
          <form onSubmit={handleJumpToSearchMatch} className="space-y-2 shrink-0">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Queue Records ({filtered.length})</span>
              {normalizedQuery && (
                <span className="font-mono text-[11px] text-slate-500">
                  {allSearchMatches.length} total hits
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search ID, Sr No, or Name..."
                  aria-label="Search trainee records by Form ID or Name"
                  className="w-full pl-8 pr-7 py-1.5 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-slate-900"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear queue search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={!normalizedQuery || allSearchMatches.length === 0}
                className="px-2.5 py-1.5 border border-slate-300 bg-slate-50 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap cursor-pointer"
              >
                Jump
              </button>
            </div>
          </form>

          {filtered.length === 0 && allSearchMatches.length > 0 && (
            <button
              type="button"
              onClick={handleJumpToSearchMatch}
              className="w-full px-3 py-2 border border-amber-300 bg-amber-50 text-xs font-medium text-amber-900 hover:bg-amber-100 text-left cursor-pointer"
            >
              Found {allSearchMatches.length} matching Verified record(s) outside current filter. Click to Show All &amp; Jump.
            </button>
          )}

          {filtered.length === 0 && allSearchMatches.length === 0 && (
            <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200">
              No records match &ldquo;{searchQuery}&rdquo;.
            </div>
          )}

          <div className="space-y-2 overflow-y-auto pr-0.5 flex-1">
            {filtered.map((t) => {
              const active = t.form_id === selectedFormId;
              const statusColor =
                t.ekyc_status === 'Verified'
                  ? 'text-emerald-700'
                  : t.ekyc_status === 'Pending review'
                    ? 'text-amber-700'
                    : 'text-red-700';
              const sla = getSlaBadge(t);
              const priority = t.review_priority || 'Standard';
              const priorityBadge =
                priority === 'High'
                  ? 'bg-red-100 text-red-800 border-red-300'
                  : priority === 'Medium'
                    ? 'bg-amber-100 text-amber-800 border-amber-300'
                    : 'bg-slate-100 text-slate-700 border-slate-300';

              return (
                <button
                  key={t.form_id}
                  onClick={() => setSelectedFormId(t.form_id)}
                  className={`w-full text-left p-3 border transition-colors cursor-pointer ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span>Sr {t.sr_no} · {t.form_id}</span>
                    <span className="font-semibold">{t.overall_ocr_confidence}%</span>
                  </div>
                  <div className="text-sm font-medium mt-0.5 truncate">{t.name}</div>
                  <div className={`text-xs mt-1 ${active ? 'text-slate-300' : statusColor}`}>
                    {t.ekyc_status} · {t.training_centre}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 mt-2 pt-1.5 border-t border-slate-200/40 text-[10px] font-mono">
                    <span
                      className={`px-1.5 py-0.5 border ${
                        active ? 'bg-slate-800 text-slate-200 border-slate-700' : priorityBadge
                      }`}
                    >
                      {priority}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 border ${
                        active ? 'bg-slate-800 text-slate-200 border-slate-700' : sla.color
                      }`}
                    >
                      {sla.label}
                    </span>
                    {t.assigned_reviewer && (
                      <span className={`text-[10px] truncate max-w-[120px] ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                        👤 {t.assigned_reviewer.split(' ')[0]}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Document Preview + Interactive BBox Annotations + Cross-Doc Editor */}
        {detail && detail.trainee && (
          <div className="lg:col-span-9 space-y-4">
            {/* Reviewer Assignment & SLA Priority Bar */}
            <div className="bg-white border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs shadow-xs">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-slate-600" />
                  <span className="font-semibold text-slate-700">Assignee:</span>
                  <select
                    value={assignedReviewer}
                    onChange={(e) => {
                      const rev = e.target.value;
                      setAssignedReviewer(rev);
                      handleAssignReviewer(rev, reviewPriority);
                    }}
                    disabled={saving || userRole === 'Auditor'}
                    className="px-2 py-1 border border-slate-300 bg-white text-xs font-medium text-slate-900 focus:outline-none"
                  >
                    <option value="">-- Unassigned --</option>
                    <option value="Sneha Deshmukh (Reviewer)">Sneha Deshmukh (Reviewer)</option>
                    <option value="Rajesh Kulkarni (CM)">Rajesh Kulkarni (CM)</option>
                    <option value="Karthik Rao (Operator)">Karthik Rao (Operator)</option>
                    <option value="Central Ops Pool">Central Ops Pool</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const self = 'Sneha Deshmukh (Reviewer)';
                      setAssignedReviewer(self);
                      handleAssignReviewer(self, reviewPriority);
                    }}
                    disabled={saving || userRole === 'Auditor'}
                    className="px-2 py-1 bg-slate-50 border border-slate-300 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Assign to Me
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <Flag className="w-3.5 h-3.5 text-slate-600" />
                  <span className="font-semibold text-slate-700">Priority:</span>
                  <select
                    value={reviewPriority}
                    onChange={(e) => {
                      const p = e.target.value as 'High' | 'Medium' | 'Standard';
                      setReviewPriority(p);
                      handleAssignReviewer(assignedReviewer, p);
                    }}
                    disabled={saving || userRole === 'Auditor'}
                    className="px-2 py-1 border border-slate-300 bg-white text-xs font-medium text-slate-900 focus:outline-none"
                  >
                    <option value="Standard">Standard (P2)</option>
                    <option value="Medium">Medium (P1)</option>
                    <option value="High">High (P0 Urgency)</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5 text-xs font-mono">
                  <Clock className="w-3.5 h-3.5 text-slate-500" />
                  <span className="text-slate-500">SLA:</span>
                  <span
                    className={`px-2 py-0.5 border font-semibold ${
                      getSlaBadge(detail.trainee).color
                    }`}
                  >
                    {getSlaBadge(detail.trainee).label}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setShowShortcutsModal(true)}
                  className="inline-flex items-center gap-1 px-2 py-1 border border-slate-300 bg-slate-50 text-[11px] text-slate-700 hover:bg-slate-100 cursor-pointer"
                  title="Keyboard Shortcuts Cheat Sheet (?)"
                >
                  <Keyboard className="w-3 h-3 text-slate-600" />
                  Shortcuts
                </button>
              </div>
            </div>

            {/* Case-Level Document Package Completeness & Integrity Checklist */}
            <div className="bg-white border border-slate-200 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <FileCheck className="w-4 h-4 text-slate-700" />
                  Case-Level Document Package Completeness &amp; Multi-Doc Consistency
                </span>
                <span className="text-[11px] font-mono text-slate-500">
                  Target: 3-Scan Complete Package
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                {/* Application Form */}
                <div className="border border-slate-200 p-2.5 bg-slate-50 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">Application Form</div>
                    <div className="text-[11px] text-slate-600">
                      Scanned &amp; Extracted (
                      {detail.extractions.find((e) => e.doc_type === 'Form')?.doc_confidence ||
                        detail.trainee.overall_ocr_confidence}
                      % conf)
                    </div>
                  </div>
                </div>

                {/* Aadhaar Card */}
                <div
                  className={`border p-2.5 flex items-start gap-2 ${
                    detail.trainee.has_aadhaar_doc && detail.trainee.aadhaar_verhoeff_valid
                      ? 'border-emerald-200 bg-emerald-50/50'
                      : 'border-amber-200 bg-amber-50/50'
                  }`}
                >
                  {detail.trainee.has_aadhaar_doc && detail.trainee.aadhaar_verhoeff_valid ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">Aadhaar Card</div>
                    <div className="text-[11px] font-mono text-slate-600 truncate">
                      {detail.trainee.aadhaar_masked || 'Missing'} ·{' '}
                      {detail.trainee.aadhaar_verhoeff_valid ? 'Verhoeff Valid' : 'Checksum Failed'}
                    </div>
                  </div>
                </div>

                {/* Driving Licence */}
                <div
                  className={`border p-2.5 flex items-start gap-2 ${
                    detail.trainee.has_dl_doc && (detail.trainee.days_to_expiry ?? 0) >= 0
                      ? 'border-emerald-200 bg-emerald-50/50'
                      : 'border-red-200 bg-red-50/50'
                  }`}
                >
                  {detail.trainee.has_dl_doc && (detail.trainee.days_to_expiry ?? 0) >= 0 ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">Driving Licence</div>
                    <div className="text-[11px] font-mono text-slate-600 truncate">
                      {detail.trainee.dl_no || 'Missing'} ·{' '}
                      {(detail.trainee.days_to_expiry ?? 0) >= 0
                        ? `${detail.trainee.dl_type || 'Valid'}`
                        : 'Expired'}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              {/* Left: Original & Preprocessed Scan Preview with BBox Drawing */}
              <div className="xl:col-span-6 bg-white border border-slate-200 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-1 bg-slate-100 p-1 overflow-x-auto">
                    {detail.extractions.map((ex, idx) => (
                      <button
                        key={ex.id}
                        onClick={() => setActiveDocIdx(idx)}
                        className={`px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                          activeDocIdx === idx ? 'bg-white text-slate-900' : 'text-slate-600'
                        }`}
                      >
                        {ex.doc_type}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setIsAnnotating((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 border text-xs cursor-pointer whitespace-nowrap ${
                        isAnnotating
                          ? 'border-amber-500 bg-amber-50 text-amber-900 font-medium'
                          : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                      title="Click and drag over document image to annotate bounding box"
                    >
                      <Crop className="w-3.5 h-3.5" />
                      {isAnnotating ? 'Drawing BBox...' : 'Annotate BBox'}
                    </button>
                    <button
                      onClick={() => setShowPreprocessed((v) => !v)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {showPreprocessed ? 'Preprocessed' : 'Original Scan'}
                    </button>
                  </div>
                </div>

                {activeDoc ? (
                  <div className="space-y-2">
                    <div
                      ref={imageContainerRef}
                      onMouseDown={handleMouseDown}
                      onMouseMove={handleMouseMove}
                      onMouseUp={handleMouseUp}
                      className={`relative border border-slate-200 bg-slate-50 p-2 max-h-[460px] overflow-auto select-none ${
                        isAnnotating ? 'cursor-crosshair ring-2 ring-amber-400' : ''
                      }`}
                    >
                      <img
                        src={`/api/documents/image/${encodeURIComponent(
                          showPreprocessed ? activeDoc.preprocessed_path : activeDoc.image_path
                        )}`}
                        alt={`${activeDoc.doc_type} scan preview`}
                        referrerPolicy="no-referrer"
                        className="w-full h-auto object-contain pointer-events-none"
                      />

                      {visibleAnnotations.map((ann) => (
                        <div
                          key={ann.id}
                          className="absolute border-2 border-amber-500 bg-amber-500/20 pointer-events-none flex items-start p-0.5"
                          style={{
                            left: `${ann.xPct}%`,
                            top: `${ann.yPct}%`,
                            width: `${ann.wPct}%`,
                            height: `${ann.hPct}%`,
                          }}
                        >
                          <span className="bg-amber-600 text-white text-[9px] font-mono px-1">
                            {ann.label}
                          </span>
                        </div>
                      ))}

                      {currentDragBox && currentDragBox.wPct > 0 && currentDragBox.hPct > 0 && (
                        <div
                          className="absolute border-2 border-dashed border-slate-900 bg-slate-900/20 pointer-events-none"
                          style={{
                            left: `${currentDragBox.xPct}%`,
                            top: `${currentDragBox.yPct}%`,
                            width: `${currentDragBox.wPct}%`,
                            height: `${currentDragBox.hPct}%`,
                          }}
                        />
                      )}
                    </div>

                    {isAnnotating && (
                      <div className="px-3 py-1.5 bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between">
                        <span>
                          Drawing bbox for: <strong>{activeAnnotateField.toUpperCase()}</strong>. Drag mouse on the image above.
                        </span>
                        <select
                          value={activeAnnotateField}
                          onChange={(e) => setActiveAnnotateField(e.target.value)}
                          className="px-2 py-1 bg-white border border-amber-300 text-xs font-mono"
                        >
                          <option value="name">Name</option>
                          <option value="aadhaar_no">Aadhaar No</option>
                          <option value="dob">Date of Birth</option>
                          <option value="dl_no">DL No</option>
                          <option value="license_expiry_date">Licence Expiry</option>
                          <option value="contact_no">Contact No</option>
                        </select>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 font-mono">
                      <span>
                        {activeDoc.ocr_engine} · {activeDoc.preprocessing_profile || 'standard_deskew_v1'}
                      </span>
                      <span>
                        Conf: {activeDoc.doc_confidence}% · Cls: {activeDoc.classification_confidence ?? 98}% · Skew: {activeDoc.skew_angle}° · {activeDoc.processing_ms} ms
                      </span>
                    </div>

                    {visibleAnnotations.length > 0 && (
                      <div className="text-[11px] font-mono text-slate-700 bg-slate-50 border border-slate-200 p-2 space-y-1">
                        <div className="font-semibold flex items-center justify-between">
                          <span>BBox Annotations ({visibleAnnotations.length})</span>
                          <button
                            onClick={() => setAnnotations([])}
                            className="text-red-700 hover:underline text-[10px] cursor-pointer"
                          >
                            Clear View
                          </button>
                        </div>
                        {visibleAnnotations.map((a, i) => (
                          <div key={a.id} className="text-slate-600">
                            #{i + 1} {a.label} ({a.wPct.toFixed(1)}% × {a.hPct.toFixed(1)}% at {a.xPct.toFixed(1)}%, {a.yPct.toFixed(1)}%)
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-200">
                    No document scan available.
                  </div>
                )}
              </div>

              {/* Right: Flagged Reasons & Editable Fields with Visual Confidence Score Indicators */}
              <div className="xl:col-span-6 bg-white border border-slate-200 p-4 space-y-4">
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200">
                  <div>
                    <div className="text-xs font-mono text-slate-500">
                      {detail.trainee.form_id} · Sr {detail.trainee.sr_no} · Aadhaar {detail.trainee.aadhaar_masked}
                    </div>
                    <h2 className="text-base font-bold text-slate-900 mt-0.5">{detail.trainee.name}</h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setShowSideBySideModal(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 bg-white text-[11px] font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                    >
                      <Maximize2 className="w-3 h-3" />
                      Modal View
                    </button>
                    <span
                      className={`text-xs font-semibold ${
                        detail.trainee.ekyc_status === 'Verified'
                          ? 'text-emerald-700'
                          : detail.trainee.ekyc_status === 'Pending review'
                            ? 'text-amber-700'
                            : 'text-red-700'
                      }`}
                    >
                      {detail.trainee.ekyc_status}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                    Validation Findings ({detail.exceptions.length})
                  </div>
                  {detail.exceptions.length === 0 ? (
                    <p className="text-xs text-emerald-700">All deterministic and confidence checks passed.</p>
                  ) : (
                    <div className="max-h-32 overflow-y-auto space-y-1.5 border border-slate-200 bg-slate-50 p-2.5">
                      {detail.exceptions.map((ex) => (
                        <div key={ex.id} className="text-xs text-slate-800">
                          <span className="font-semibold text-red-700">[{ex.exception_category}]</span>{' '}
                          <span className="font-mono text-slate-600">{ex.field_name}:</span> {ex.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Editable Fields with Visual Confidence Indicators */}
                <div className="grid grid-cols-2 gap-3">
                  {[
                    ['name', 'NAME'],
                    ['dob', 'Date of Birth (YYYY-MM-DD)'],
                    ['contact_no', 'Contact no'],
                    ['annual_income', 'Annual Income (INR)'],
                    ['dl_no', 'DL No'],
                    ['dl_type', 'DL Type'],
                    ['license_expiry_date', 'Licence Expiry'],
                    ['dependents', 'Dependents'],
                  ].map(([key, label]) => {
                    const conf = getFieldConfidence(key);
                    const badge = getConfidenceBadgeClass(conf);
                    return (
                      <div key={key} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <label className="font-medium text-slate-600 truncate">{label}</label>
                          <span className={`px-1.5 py-0.5 text-[10px] font-mono border font-semibold ${badge.bg} ${badge.text}`}>
                            {badge.label}
                          </span>
                        </div>
                        <input
                          type="text"
                          value={edits[key] ?? ''}
                          onChange={(e) => setEdits((prev) => ({ ...prev, [key]: e.target.value }))}
                          className="w-full px-2.5 py-1.5 border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:border-slate-900"
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">Reviewer ID</label>
                    <input
                      type="text"
                      value={reviewerId}
                      onChange={(e) => setReviewerId(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">Correction Reason</label>
                    <input
                      type="text"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 text-xs"
                    />
                  </div>
                </div>

                {userRole === 'Auditor' && (
                  <div className="px-3 py-2 border border-amber-300 bg-amber-50 text-xs text-amber-900">
                    Auditor role is strictly read-only. Switching to Reviewer or Centre Manager is required to save edits or approve/reject.
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    onClick={() => submitAction('correct_and_revalidate')}
                    disabled={saving || userRole === 'Auditor'}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Save Correction &amp; Re-Validate
                  </button>
                  <div className="inline-flex items-center border border-slate-300 bg-white">
                    <select
                      aria-label="Select OCR engine for preview or reprocessing"
                      value={reprocessEngine}
                      onChange={(e) => setReprocessEngine(e.target.value)}
                      disabled={saving || switchingPreview}
                      className="px-2 py-2 text-xs bg-white text-slate-800 border-r border-slate-200"
                    >
                      <option value="tesseract_local">Tesseract HC-v2</option>
                      <option value="auto_router">Auto-Router</option>
                      <option value="paddleocr_local">PaddleOCR Sidecar</option>
                      <option value="easyocr_local">EasyOCR Sidecar</option>
                      <option value="doctr_local">docTR Sidecar</option>
                      <option value="surya_local">Surya Sidecar</option>
                      <option value="marker_olmocr_local">Marker / olmOCR</option>
                      <option value="kraken_local">Kraken Sidecar</option>
                      <option value="llmwhisperer_api">LLMWhisperer v2</option>
                      <option value="gemini_vision_ocr">Gemini Vision</option>
                    </select>
                    <button
                      type="button"
                      onClick={handlePreviewSwitchEngine}
                      disabled={switchingPreview || saving}
                      className="inline-flex items-center gap-1 px-2.5 py-2 text-slate-800 text-xs font-medium hover:bg-slate-50 border-r border-slate-200 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      title="Run switched OCR engine and preview extracted layout/fields without overwriting DB"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {switchingPreview ? 'Switching...' : 'Preview Switch'}
                    </button>
                    <button
                      onClick={() => submitAction('reprocess')}
                      disabled={saving || userRole === 'Auditor'}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-slate-800 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Reprocess &amp; Save
                    </button>
                  </div>
                  <button
                    onClick={() => submitAction('mark_na')}
                    disabled={saving || userRole === 'Auditor'}
                    className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    Mark Optional N/A
                  </button>
                  <button
                    onClick={() => submitAction('approve')}
                    disabled={saving || userRole === 'Auditor'}
                    className="inline-flex items-center gap-1.5 px-3 py-2 border border-emerald-700 text-emerald-700 text-xs font-medium hover:bg-emerald-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    onClick={() => submitAction('reject')}
                    disabled={saving || userRole === 'Auditor'}
                    className="inline-flex items-center gap-1.5 px-3 py-2 border border-red-700 text-red-700 text-xs font-medium hover:bg-red-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                  <button
                    onClick={() => setEscalationModalOpen(true)}
                    disabled={saving || userRole === 'Auditor'}
                    className="inline-flex items-center gap-1.5 px-3 py-2 border border-amber-600 text-amber-700 text-xs font-medium hover:bg-amber-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    title="Escalate conflicting exception or high-risk case to Centre Manager"
                  >
                    <ArrowUpCircle className="w-3.5 h-3.5" />
                    Escalate to Manager
                  </button>
                </div>

                {switchPreviewResult && (
                  <div className="border border-slate-300 bg-slate-50 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900">
                        Switched OCR Output: {switchPreviewResult.engineLabel} ({switchPreviewResult.docConfidence}% conf · {switchPreviewResult.processingMs} ms)
                      </span>
                      <button
                        type="button"
                        onClick={applySwitchedFieldsToEdits}
                        disabled={userRole === 'Auditor'}
                        className="px-2.5 py-1 border border-slate-900 bg-white text-[11px] font-medium text-slate-900 hover:bg-slate-100 disabled:opacity-45 cursor-pointer"
                      >
                        Populate Form Edits from OCR
                      </button>
                    </div>
                    <pre className="text-[11px] font-mono text-slate-700 whitespace-pre-wrap max-h-32 overflow-y-auto bg-white border border-slate-200 p-2">
                      {switchPreviewResult.rawLayoutMarkdown || switchPreviewResult.rawPreviewText || '—'}
                    </pre>
                  </div>
                )}

                {feedback && (
                  <div className="p-2.5 bg-slate-50 border border-slate-200 text-xs font-mono text-slate-900">
                    {feedback}
                  </div>
                )}
              </div>
            </div>

            {/* Immutable Audit History */}
            <div className="bg-white border border-slate-200 p-4">
              <div className="flex items-center justify-between gap-2 mb-2">
                <h3 className="text-xs font-semibold text-slate-700">
                  Immutable Human Correction Audit Trail (Original OCR Preserved)
                </h3>
                {onOpenTab && (
                  <button
                    type="button"
                    onClick={() => onOpenTab('audit')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 hover:underline cursor-pointer"
                  >
                    Open Full Audit Trail <ArrowUpRight className="w-3 h-3" />
                  </button>
                )}
              </div>
              {detail.auditLogs.length === 0 ? (
                <p className="text-xs text-slate-500">No reviewer edits recorded for this form yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-1.5 pr-3">Timestamp</th>
                        <th className="py-1.5 px-2">Field</th>
                        <th className="py-1.5 px-2">Original OCR</th>
                        <th className="py-1.5 px-2">Corrected Value</th>
                        <th className="py-1.5 px-2">Reviewer</th>
                        <th className="py-1.5 px-2">Status Change</th>
                        <th className="py-1.5 pl-2">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detail.auditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-1.5 pr-3 font-mono text-slate-500">{log.timestamp}</td>
                          <td className="py-1.5 px-2 font-mono">{log.field_name}</td>
                          <td className="py-1.5 px-2 font-mono text-slate-600">{log.original_ocr_value}</td>
                          <td className="py-1.5 px-2 font-mono font-medium text-slate-900">{log.corrected_value}</td>
                          <td className="py-1.5 px-2">{log.reviewer_id}</td>
                          <td className="py-1.5 px-2 font-mono">
                            {log.previous_status} → {log.new_status}
                          </td>
                          <td className="py-1.5 pl-2 text-slate-700">{log.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Dedicated Full-Screen Side-by-Side Document vs Parsed Structured Data Verification Modal */}
      {showSideBySideModal && detail && detail.trainee && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Side-by-Side Document Verification Modal"
        >
          <div className="bg-white border border-slate-300 w-full max-w-7xl h-[90vh] flex flex-col">
            {/* Modal Top Bar */}
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
              <div>
                <div className="text-[11px] font-mono text-slate-500">
                  Side-by-Side Verification Modal · {detail.trainee.form_id} · Sr {detail.trainee.sr_no} · {detail.trainee.training_centre}
                </div>
                <h2 className="text-base font-bold text-slate-900">
                  {detail.trainee.name} — Original Scan vs Parsed 26-Column Structured Data
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 bg-white border border-slate-300 p-0.5">
                  {detail.extractions.map((ex, idx) => (
                    <button
                      key={ex.id}
                      onClick={() => setActiveDocIdx(idx)}
                      className={`px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                        activeDocIdx === idx ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {ex.doc_type}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setShowPreprocessed((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white text-xs text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {showPreprocessed ? 'Showing Preprocessed' : 'Showing Original Scan'}
                </button>
                <button
                  onClick={() => setModalZoom((z) => (z === 100 ? 150 : 100))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white text-xs font-mono text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                >
                  {modalZoom === 100 ? <ZoomIn className="w-3.5 h-3.5" /> : <ZoomOut className="w-3.5 h-3.5" />}
                  {modalZoom}%
                </button>
                <button
                  onClick={() => setShowSideBySideModal(false)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Close Modal
                </button>
              </div>
            </div>

            {/* Modal Split Body: Left Scanned Document | Right Parsed Structured Fields */}
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
              {/* Left 6 Cols: Scanned Document Viewer */}
              <div className="lg:col-span-6 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-100 p-4 flex flex-col min-h-0">
                <div className="flex items-center justify-between text-xs font-mono text-slate-600 mb-2">
                  <span>
                    Source: {activeDoc?.doc_type || 'N/A'} ({showPreprocessed ? 'Preprocessed' : 'Original'})
                  </span>
                  <span>
                    Doc Conf: {activeDoc?.doc_confidence ?? 0}% · Skew: {activeDoc?.skew_angle ?? 0}°
                  </span>
                </div>
                <div className="flex-1 overflow-auto border border-slate-300 bg-white p-2">
                  {activeDoc ? (
                    <div
                      className="relative inline-block origin-top-left"
                      style={{ width: `${modalZoom}%` }}
                    >
                      <img
                        src={`/api/documents/image/${encodeURIComponent(
                          showPreprocessed ? activeDoc.preprocessed_path : activeDoc.image_path
                        )}`}
                        alt={`${activeDoc.doc_type} verification view`}
                        referrerPolicy="no-referrer"
                        className="w-full h-auto object-contain"
                      />
                      {visibleAnnotations.map((ann) => (
                        <div
                          key={ann.id}
                          className="absolute border-2 border-amber-500 bg-amber-500/20 pointer-events-none flex items-start p-0.5"
                          style={{
                            left: `${ann.xPct}%`,
                            top: `${ann.yPct}%`,
                            width: `${ann.wPct}%`,
                            height: `${ann.hPct}%`,
                          }}
                        >
                          <span className="bg-amber-600 text-white text-[9px] font-mono px-1">
                            {ann.label}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-10 text-center text-xs text-slate-500">
                      No document image found for this record.
                    </div>
                  )}
                </div>
              </div>

              {/* Right 6 Cols: Parsed Structured Data & Verification Controls */}
              <div className="lg:col-span-6 p-5 overflow-y-auto space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      Parsed Structured Data (26-Column Master Schema)
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      Masked Aadhaar: {detail.trainee.aadhaar_masked} · Verhoeff Valid:{' '}
                      {detail.trainee.aadhaar_verhoeff_valid ? 'Yes' : 'No'} · Overall OCR:{' '}
                      {detail.trainee.overall_ocr_confidence}%
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold font-mono ${
                      detail.trainee.ekyc_status === 'Verified'
                        ? 'text-emerald-700'
                        : detail.trainee.ekyc_status === 'Pending review'
                          ? 'text-amber-700'
                          : 'text-red-700'
                    }`}
                  >
                    {detail.trainee.ekyc_status}
                  </span>
                </div>

                {detail.exceptions.length > 0 && (
                  <div className="border border-red-200 bg-red-50/60 p-3 space-y-1">
                    <div className="text-xs font-semibold text-red-800">
                      Active Validation Exceptions ({detail.exceptions.length})
                    </div>
                    {detail.exceptions.map((ex) => (
                      <div key={ex.id} className="text-[11px] text-slate-800">
                        <span className="font-mono font-semibold text-red-700">
                          [{ex.exception_category}]
                        </span>{' '}
                        <span className="font-mono">{ex.field_name}:</span> {ex.reason}
                      </div>
                    ))}
                  </div>
                )}

                {/* Complete Structured Field Verification Table */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      ['name', 'Trainee Name', true],
                      ['dob', 'Date of Birth (YYYY-MM-DD)', true],
                      ['gender', 'Gender', true],
                      ['contact_no', 'Contact No', true],
                      ['annual_income', 'Annual Income (INR)', true],
                      ['dl_no', 'Driving Licence No', true],
                      ['dl_type', 'DL Type', true],
                      ['license_expiry_date', 'DL Expiry Date', true],
                      ['dependents', 'Dependents', true],
                      ['owner_driver', 'Owner / Driver', true],
                      ['abha_no', 'ABHA Health ID', true],
                      ['email', 'Email Address', true],
                    ] as const
                  ).map(([key, label]) => {
                    const conf = getFieldConfidence(key);
                    const badge = getConfidenceBadgeClass(conf);
                    return (
                      <div key={key} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <label className="font-medium text-slate-700">{label}</label>
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-mono border font-semibold ${badge.bg} ${badge.text}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <input
                          type="text"
                          disabled={userRole === 'Auditor'}
                          value={edits[key] ?? ''}
                          onChange={(e) => setEdits((prev) => ({ ...prev, [key]: e.target.value }))}
                          className="w-full px-2.5 py-1.5 border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:border-slate-900 disabled:bg-slate-100"
                        />
                      </div>
                    );
                  })}
                </div>

                {/* Read-Only Statutory & Centre Metadata */}
                <div className="border border-slate-200 bg-slate-50 p-3 grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <span className="text-slate-500 block">Training Centre</span>
                    <span className="font-mono text-slate-900">{detail.trainee.training_centre}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Location</span>
                    <span className="font-mono text-slate-900">{detail.trainee.location}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Assessment Date</span>
                    <span className="font-mono text-slate-900">{detail.trainee.assessment_date}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Education</span>
                    <span className="font-mono text-slate-900">{detail.trainee.education}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Job Role / Code</span>
                    <span className="font-mono text-slate-900">
                      {detail.trainee.job_role} ({detail.trainee.job_code})
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Days to DL Expiry</span>
                    <span className="font-mono text-slate-900">{detail.trainee.days_to_expiry ?? '—'}</span>
                  </div>
                </div>

                {/* Modal Action Footer */}
                <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => submitAction('correct_and_revalidate')}
                      disabled={saving || userRole === 'Auditor'}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Save Correction &amp; Re-Validate
                    </button>
                    <button
                      type="button"
                      onClick={handlePreviewSwitchEngine}
                      disabled={switchingPreview || saving}
                      className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${switchingPreview ? 'animate-spin' : ''}`} />
                      Run {reprocessEngine}
                    </button>
                    <button
                      onClick={() => submitAction('approve')}
                      disabled={saving || userRole === 'Auditor'}
                      className="inline-flex items-center gap-1.5 px-3 py-2 border border-emerald-700 text-emerald-700 text-xs font-medium hover:bg-emerald-50 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Approve
                    </button>
                    <button
                      onClick={() => submitAction('reject')}
                      disabled={saving || userRole === 'Auditor'}
                      className="inline-flex items-center gap-1.5 px-3 py-2 border border-red-700 text-red-700 text-xs font-medium hover:bg-red-50 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      Reject
                    </button>
                  </div>
                  <button
                    onClick={() => setShowSideBySideModal(false)}
                    className="px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Done
                  </button>
                </div>

                {feedback && (
                  <div className="p-2.5 bg-slate-50 border border-slate-200 text-xs font-mono text-slate-900">
                    {feedback}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Escalation to Centre Manager Modal */}
      {escalationModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-300 shadow-xl max-w-lg w-full p-6 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <ArrowUpCircle className="w-5 h-5 text-amber-600 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Escalate Case to Centre Manager</h3>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">
                    {detail?.trainee?.form_id} · {detail?.trainee?.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEscalationModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Escalating flags this trainee record as <strong>High Priority (P0)</strong> and creates an immutable audit trail entry.
              Regional Centre Managers and Central Administrators will receive real-time supervisor alerts.
            </p>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Reason for Escalation
              </label>
              <textarea
                value={escalationReason}
                onChange={(e) => setEscalationReason(e.target.value)}
                rows={3}
                className="w-full px-3 py-2 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-slate-900"
                placeholder="Describe the discrepancy, fraudulent pattern, or OCR ambiguity requiring supervisor sign-off..."
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEscalationModalOpen(false)}
                className="px-3.5 py-2 border border-slate-300 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleEscalate}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-600 text-white text-xs font-medium hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
              >
                <ArrowUpCircle className="w-3.5 h-3.5" />
                Confirm Escalation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Cheat Sheet Modal */}
      {showShortcutsModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-300 shadow-xl max-w-md w-full p-6 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Keyboard className="w-5 h-5 text-slate-700 shrink-0" />
                <h3 className="text-sm font-bold text-slate-900">
                  Human Review Keyboard Shortcuts
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 text-xs">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-700">Approve Trainee Verification</span>
                <kbd className="px-2 py-1 bg-slate-100 border border-slate-300 font-mono text-[11px] text-slate-800 rounded">
                  Ctrl + Enter
                </kbd>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-700">Cycle to Previous Document Scan</span>
                <kbd className="px-2 py-1 bg-slate-100 border border-slate-300 font-mono text-[11px] text-slate-800 rounded">
                  [
                </kbd>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-700">Cycle to Next Document Scan</span>
                <kbd className="px-2 py-1 bg-slate-100 border border-slate-300 font-mono text-[11px] text-slate-800 rounded">
                  ]
                </kbd>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-700">Toggle Shortcuts Cheat Sheet</span>
                <kbd className="px-2 py-1 bg-slate-100 border border-slate-300 font-mono text-[11px] text-slate-800 rounded">
                  ?
                </kbd>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                className="px-4 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
