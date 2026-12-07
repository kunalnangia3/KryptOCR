import React, { useEffect, useState, useRef } from 'react';
import { Check, X, RotateCcw, Eye, RefreshCw, Eraser, Crop, ShieldAlert } from 'lucide-react';
import { AuditLogEntry, TraineeRecord, UserRole, ValidationException } from '../types/platform';
import { fetchJson } from '../utils/api';

interface Props {
  trainees: TraineeRecord[];
  userRole: UserRole;
  onReviewSaved: () => void;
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
}

interface BoundingBoxAnnotation {
  id: string;
  fieldKey: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  label: string;
}

export const HumanReviewView: React.FC<Props> = ({ trainees, userRole, onReviewSaved }) => {
  const [filterStatus, setFilterStatus] = useState<'flagged' | 'Pending review' | 'Failed' | 'All'>('flagged');
  const [selectedFormId, setSelectedFormId] = useState<string>('');
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [activeDocIdx, setActiveDocIdx] = useState(0);
  const [showPreprocessed, setShowPreprocessed] = useState(false);

  const [reviewerId, setReviewerId] = useState('r.verma@kryptocr.ai');
  const [reason, setReason] = useState('Verified against scanned supporting documents');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [reprocessEngine, setReprocessEngine] = useState('tesseract_local');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Interactive Bounding Box Annotation State
  const [isAnnotating, setIsAnnotating] = useState(false);
  const [activeAnnotateField, setActiveAnnotateField] = useState<string>('name');
  const [annotations, setAnnotations] = useState<BoundingBoxAnnotation[]>([]);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [currentDragBox, setCurrentDragBox] = useState<{ xPct: number; yPct: number; wPct: number; hPct: number } | null>(null);
  const imageContainerRef = useRef<HTMLDivElement>(null);

  const filtered = trainees.filter((t) => {
    if (filterStatus === 'flagged') return t.ekyc_status !== 'Verified';
    if (filterStatus === 'All') return true;
    return t.ekyc_status === filterStatus;
  });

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
        setAnnotations([]);
        if (d.trainee) {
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

  // Field Confidence Helper (Mock / Extracted Metadata Confidence)
  function getFieldConfidence(fieldKey: string): number {
    if (!detail?.extractions?.[activeDocIdx]) return 92;
    const ex = detail.extractions[activeDocIdx];
    try {
      const confs = JSON.parse(ex.field_confidences_json || '{}') as Record<string, number>;
      if (confs[fieldKey] !== undefined) return confs[fieldKey];
    } catch {
      // fallback
    }
    // Deterministic fallback based on key sensitivity
    if (['aadhaar_no', 'dl_no', 'name'].includes(fieldKey)) return detail.trainee.ekyc_status === 'Verified' ? 96 : 74;
    return 91;
  }

  function getConfidenceBadgeClass(conf: number): { bg: string; text: string; label: string } {
    if (conf >= 90) return { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700', label: `${conf}% High` };
    if (conf >= 75) return { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-700', label: `${conf}% Med` };
    return { bg: 'bg-red-50 border-red-200', text: 'text-red-700', label: `${conf}% Review` };
  }

  // Annotation Mouse Handlers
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
      const newAnno: BoundingBoxAnnotation = {
        id: `ann-${Date.now()}`,
        fieldKey: activeAnnotateField,
        xPct: currentDragBox.xPct,
        yPct: currentDragBox.yPct,
        wPct: currentDragBox.wPct,
        hPct: currentDragBox.hPct,
        label: activeAnnotateField.toUpperCase(),
      };
      setAnnotations((prev) => [...prev, newAnno]);
      setReason(`Annotated bbox for ${activeAnnotateField} on ${detail?.extractions?.[activeDocIdx]?.doc_type || 'document'}`);
    }
    setDragStart(null);
    setCurrentDragBox(null);
    setIsAnnotating(false);
  }

  async function submitAction(
    action: 'correct_and_revalidate' | 'approve' | 'reject' | 'reprocess' | 'mark_na'
  ) {
    if (!selectedFormId) return;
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
            annotations,
          }),
        }
      );
      setFeedback(`Saved (${action}) · Updated eKYC Status: ${data.newStatus}`);
      onReviewSaved();
      const updatedDetail = await fetchJson<DetailResponse>(
        `/api/trainees/${encodeURIComponent(selectedFormId)}`
      );
      setDetail(updatedDetail);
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
        <p className="text-sm text-slate-600 mt-1">Run the 50-Form OCR Batch first to inspect flagged records and document scans.</p>
      </div>
    );
  }

  const activeDoc = detail?.extractions?.[activeDocIdx];

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">Priority 3 · Auditable Human Verification Queue &amp; BBox Annotations</p>
          <h1 className="text-lg font-bold text-slate-900">
            Exception Review &amp; Side-by-Side Document Annotation
          </h1>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100">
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
              {tab.charAt(0).toUpperCase() + tab.slice(1)} ({trainees.filter((t) => (tab === 'flagged' ? t.ekyc_status !== 'Verified' : tab === 'All' ? true : t.ekyc_status === tab)).length})
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left List of Flagged Records */}
        <div className="lg:col-span-3 bg-white border border-slate-200 p-4 space-y-3 max-h-[720px] overflow-y-auto">
          <div className="text-xs font-semibold text-slate-700">
            Queue Records ({filtered.length})
          </div>
          <div className="space-y-2">
            {filtered.map((t) => {
              const active = t.form_id === selectedFormId;
              const statusColor =
                t.ekyc_status === 'Verified'
                  ? 'text-emerald-700'
                  : t.ekyc_status === 'Pending review'
                    ? 'text-amber-700'
                    : 'text-red-700';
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
                    <span>{t.overall_ocr_confidence}%</span>
                  </div>
                  <div className="text-sm font-medium mt-0.5 truncate">{t.name}</div>
                  <div className={`text-xs mt-1 ${active ? 'text-slate-300' : statusColor}`}>
                    {t.ekyc_status} · {t.training_centre}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Document Preview + Interactive BBox Annotations + Cross-Doc Editor */}
        {detail && detail.trainee && (
          <div className="lg:col-span-9 space-y-6">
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
                        isAnnotating ? 'border-amber-500 bg-amber-50 text-amber-900 font-medium' : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                      title="Click and drag over document image to annotate bounding box"
                    >
                      <Crop className="w-3.5 h-3.5" />
                      {isAnnotating ? 'Drawing BBox... (Release to Add)' : 'Annotate BBox'}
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

                      {/* Render Saved Annotations */}
                      {annotations.map((ann) => (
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
                          <span className="bg-amber-600 text-white text-[9px] font-mono px-1 rounded-xs">
                            {ann.label}
                          </span>
                        </div>
                      ))}

                      {/* Render Current Dragging Box */}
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

                    {annotations.length > 0 && (
                      <div className="text-[11px] font-mono text-slate-700 bg-slate-50 border border-slate-200 p-2 space-y-1">
                        <div className="font-semibold flex items-center justify-between">
                          <span>Active BBox Annotations ({annotations.length})</span>
                          <button
                            onClick={() => setAnnotations([])}
                            className="text-red-700 hover:underline text-[10px] cursor-pointer"
                          >
                            Clear All
                          </button>
                        </div>
                        {annotations.map((a, i) => (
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

                {/* Exceptions list */}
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

                {/* Editable Fields with Visual Confidence Badges */}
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
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Save Correction &amp; Re-Validate
                  </button>
                  <div className="inline-flex items-center border border-slate-300 bg-white">
                    <select
                      value={reprocessEngine}
                      onChange={(e) => setReprocessEngine(e.target.value)}
                      disabled={saving || userRole === 'Auditor'}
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
                      onClick={() => submitAction('reprocess')}
                      disabled={saving || userRole === 'Auditor'}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-slate-800 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Reprocess
                    </button>
                  </div>
                  <button
                    onClick={() => submitAction('mark_na')}
                    disabled={saving || userRole === 'Auditor'}
                    className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    Mark Optional N/A
                  </button>
                  <button
                    onClick={() => submitAction('approve')}
                    disabled={saving || userRole === 'Auditor'}
                    className="inline-flex items-center gap-1.5 px-3 py-2 border border-emerald-700 text-emerald-700 text-xs font-medium hover:bg-emerald-50 disabled:opacity-50 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    onClick={() => submitAction('reject')}
                    disabled={saving || userRole === 'Auditor'}
                    className="inline-flex items-center gap-1.5 px-3 py-2 border border-red-700 text-red-700 text-xs font-medium hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>

                {feedback && (
                  <div className="p-2.5 bg-slate-50 border border-slate-200 text-xs font-mono text-slate-900">
                    {feedback}
                  </div>
                )}
              </div>
            </div>

            {/* Immutable Audit History */}
            <div className="bg-white border border-slate-200 p-4">
              <h3 className="text-xs font-semibold text-slate-700 mb-2">
                Immutable Human Correction Audit Trail (Original OCR Preserved)
              </h3>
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
    </div>
  );
};
