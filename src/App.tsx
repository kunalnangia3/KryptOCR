import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckSquare,
  Download,
  FileSpreadsheet,
  History,
  Layers,
  Mail,
  Menu,
  MessageSquare,
  Settings,
  X,
} from 'lucide-react';
import { AccuracyLabView } from './components/AccuracyLabView';
import { ArchitectureDeliverablesView } from './components/ArchitectureDeliverablesView';
import { AuditTrailView } from './components/AuditTrailView';
import { BatchHistoryView } from './components/BatchHistoryView';
import { BatchOpsView } from './components/BatchOpsView';
import { DailyDigestView } from './components/DailyDigestView';
import { ExcelExceptionsView } from './components/ExcelExceptionsView';
import { HumanReviewView } from './components/HumanReviewView';
import { RagChatView } from './components/RagChatView';
import { SettingsView } from './components/SettingsView';
import {
  BatchProgress,
  MastersMetadata,
  NavTab,
  OverviewResponse,
  TraineeRecord,
  UserRole,
  ValidationPolicyInfo,
} from './types/platform';
import { fetchJson, setApiAccessContext } from './utils/api';

const RESTRICTED_ROLES = new Set<UserRole>(['Centre Operator', 'Reviewer', 'Centre Manager']);

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('operations');
  const [userRole, setUserRole] = useState<UserRole>('Central Administrator');
  const [centreScope, setCentreScope] = useState<string>('All Centres');
  const [centres, setCentres] = useState<{ code: string; name: string }[]>([]);
  const [mandatoryQuestions, setMandatoryQuestions] = useState<{ id: string; question: string }[]>([]);
  const [mastersMeta, setMastersMeta] = useState<MastersMetadata | null>(null);
  const [validationPolicy, setValidationPolicy] = useState<ValidationPolicyInfo | null>(null);
  const [geminiAvailable, setGeminiAvailable] = useState(false);

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [trainees, setTrainees] = useState<TraineeRecord[]>([]);
  const [progress, setProgress] = useState<BatchProgress | null>(null);
  const [isRunningBatch, setIsRunningBatch] = useState(false);
  const [apiNotice, setApiNotice] = useState<string | null>(null);
  const [selectedReviewFormId, setSelectedReviewFormId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const fetchAllData = useCallback(async (role: UserRole, scope: string) => {
    setApiAccessContext(role, scope);
    try {
      const ovData = await fetchJson<OverviewResponse>(
        `/api/overview?centre=${encodeURIComponent(scope)}`
      );
      const trData = await fetchJson<{ trainees: TraineeRecord[] }>(
        `/api/trainees?centre=${encodeURIComponent(scope)}`
      );
      setOverview(ovData);
      setTrainees(trData.trainees || []);
      setApiNotice(null);
      if (ovData.liveProgress) {
        setProgress(ovData.liveProgress);
        if (
          ovData.liveProgress.status === 'generating' ||
          ovData.liveProgress.status === 'processing'
        ) {
          setIsRunningBatch(true);
        }
      }
    } catch (err) {
      setApiNotice((err as Error).message);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const m = await fetchJson<{
          trainingCentres?: { code: string; name: string }[];
          mandatoryQuestions?: { id: string; question: string }[];
          mastersMetadata?: MastersMetadata;
          validationPolicy?: ValidationPolicyInfo;
        }>('/api/masters');
        if (!active) return;
        setCentres(m.trainingCentres || []);
        setMandatoryQuestions(m.mandatoryQuestions || []);
        if (m.mastersMetadata) setMastersMeta(m.mastersMetadata);
        if (m.validationPolicy) setValidationPolicy(m.validationPolicy);

        const h = await fetchJson<{ geminiExperimentAvailable?: boolean }>('/api/health');
        if (!active) return;
        setGeminiAvailable(Boolean(h.geminiExperimentAvailable));
      } catch {
        // Handled cleanly by retries in fetchJson
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    fetchAllData(userRole, centreScope);
  }, [userRole, centreScope, fetchAllData]);

  function handleRoleChange(nextRole: UserRole) {
    let nextScope = centreScope;
    if (RESTRICTED_ROLES.has(nextRole) && centreScope === 'All Centres') {
      nextScope = centres[0]?.name || 'Kharghar Navi Mumbai';
    }
    setUserRole(nextRole);
    setCentreScope(nextScope);
    setApiAccessContext(nextRole, nextScope);
  }

  function handleScopeChange(nextScope: string) {
    setCentreScope(nextScope);
    setApiAccessContext(userRole, nextScope);
  }

  useEffect(() => {
    if (!isRunningBatch) return;
    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const poll = async (delayMs: number) => {
      if (cancelled) return;
      timerId = setTimeout(async () => {
        if (cancelled) return;
        try {
          const p = await fetchJson<BatchProgress>('/api/batches/progress');
          if (cancelled) return;
          setProgress(p);
          setApiNotice(null);
          if (p.status === 'completed' || p.status === 'failed') {
            setIsRunningBatch(false);
            await fetchAllData(userRole, centreScope);
            return;
          }
          poll(3000);
        } catch (err) {
          if (cancelled) return;
          const msg = (err as Error).message;
          if (!msg.includes('RATE_LIMITED')) {
            setApiNotice(msg);
          }
          poll(msg.includes('RATE_LIMITED') ? 7500 : 4000);
        }
      }, delayMs);
    };

    poll(2000);
    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [isRunningBatch, userRole, centreScope, fetchAllData]);

  async function handleRun50Batch(ocrEngine?: string) {
    setApiNotice(null);
    setIsRunningBatch(true);
    try {
      const data = await fetchJson<BatchProgress>('/api/batches/run-50', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: `ui-batch-${Date.now()}`,
          ...(ocrEngine ? { ocrEngine } : {}),
        }),
      });
      setProgress(data);
    } catch (err) {
      setIsRunningBatch(false);
      setApiNotice((err as Error).message);
    }
  }

  async function handleRetryFailed(opts: {
    batchId?: string;
    includePending?: boolean;
    centreScope?: string;
    ocrEngine?: string;
  }) {
    setApiNotice(null);
    setIsRunningBatch(true);
    try {
      const data = await fetchJson<BatchProgress>('/api/batches/retry-failed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchId: opts.batchId || 'ALL',
          includePending: Boolean(opts.includePending),
          centreScope: opts.centreScope || centreScope,
          ...(opts.ocrEngine ? { ocrEngine: opts.ocrEngine } : {}),
          idempotencyKey: `ui-retry-${Date.now()}`,
        }),
      });
      setProgress(data);
      setActiveTab('operations');
    } catch (err) {
      setIsRunningBatch(false);
      setApiNotice((err as Error).message);
    }
  }

  function handleOpenReview(formId: string) {
    setSelectedReviewFormId(formId);
    setActiveTab('review');
  }

  const navItems: { id: NavTab; label: string; icon: React.ReactNode }[] = [
    { id: 'operations', label: 'Batch Operations', icon: <Activity className="w-4 h-4" /> },
    { id: 'batch-history', label: 'Batch History', icon: <History className="w-4 h-4" /> },
    { id: 'accuracy', label: 'Ground-Truth Accuracy', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'review', label: 'Human Review Queue', icon: <CheckSquare className="w-4 h-4" /> },
    { id: 'excel', label: '26-Col Excel & Exceptions', icon: <FileSpreadsheet className="w-4 h-4" /> },
    { id: 'rag', label: 'Private AI (RAG + SQL)', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'digest', label: 'Daily Digest Alerts', icon: <Mail className="w-4 h-4" /> },
    { id: 'audit', label: 'Audit Trail & Compliance', icon: <Layers className="w-4 h-4" /> },
    { id: 'deliverables', label: 'Architecture & Deliverables', icon: <Layers className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings & Config', icon: <Settings className="w-4 h-4" /> },
  ];

  const activeLabel = navItems.find((n) => n.id === activeTab)?.label || 'Batch Operations';
  const isRestrictedRole = RESTRICTED_ROLES.has(userRole);

  const handleSelectTab = (tab: NavTab) => {
    setActiveTab(tab);
    setMobileNavOpen(false);
  };

  const renderSidebarContent = (isMobileDrawer = false) => (
    <>
      <div>
        <div className="px-5 py-4 sm:py-5 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <div className="text-base font-bold font-display tracking-tight text-slate-900 whitespace-nowrap">
              KryptOCR Private AI
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Document Intelligence Platform
            </div>
          </div>
          {isMobileDrawer && (
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
              aria-label="Close navigation menu"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <nav className="p-3 space-y-1">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleSelectTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[40px] text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active RBAC Role Selector */}
        <div className="px-4 py-3 mx-3 mt-2 border border-slate-200 bg-slate-50 space-y-1.5">
          <label htmlFor={isMobileDrawer ? 'rbac-role-mobile' : 'rbac-role'} className="block text-[11px] font-semibold text-slate-700">
            Active Access Role (Backend ACL)
          </label>
          <select
            id={isMobileDrawer ? 'rbac-role-mobile' : 'rbac-role'}
            value={userRole}
            onChange={(e) => handleRoleChange(e.target.value as UserRole)}
            className="w-full px-2 py-1.5 border border-slate-300 bg-white text-xs font-medium text-slate-800"
          >
            <option value="Central Administrator">Central Administrator</option>
            <option value="Centre Manager">Centre Manager (Scoped)</option>
            <option value="Reviewer">Reviewer (Scoped)</option>
            <option value="Centre Operator">Centre Operator (Scoped)</option>
            <option value="Auditor">Auditor (Read-Only)</option>
          </select>
          <div className="text-[11px] text-slate-500 leading-snug">
            {userRole === 'Auditor'
              ? 'Read-only inspection; edits & approvals blocked (HTTP 403).'
              : isRestrictedRole
                ? `Restricted to ${centreScope} on backend APIs.`
                : 'Cross-centre operational & export access.'}
          </div>
        </div>
      </div>

      <div className="p-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
        <div className="font-medium text-slate-700">SYNTHETIC TEST DATA ONLY</div>
        <div>8-Engine Local OCR · SQLite WAL · Masked PII</div>
        <div className="text-[11px] text-slate-400">
          eKYC Verified ≠ UIDAI/ABHA statutory auth
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 overflow-x-clip">
      {/* Desktop Fixed 256px Sidebar */}
      <aside className="hidden lg:flex w-64 bg-white border-r border-slate-200 flex-col justify-between shrink-0">
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Slide-Over Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-white border-r border-slate-200 h-full flex flex-col justify-between overflow-y-auto shadow-xl">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Responsive Three-Zone Top Bar */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-3 sm:px-6 py-2.5 sm:py-3 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 sm:gap-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden inline-flex items-center justify-center min-h-[44px] min-w-[44px] border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 shrink-0 cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm font-semibold text-slate-900 truncate">
              KryptOCR <span className="text-slate-400 mx-1">/</span> {activeLabel}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 text-xs text-slate-600 shrink-0">
            <label htmlFor="centre-scope" className="hidden sm:inline text-slate-500 whitespace-nowrap">
              Centre Scope
            </label>
            <select
              id="centre-scope"
              value={centreScope}
              onChange={(e) => handleScopeChange(e.target.value)}
              className="px-2.5 sm:px-3 py-1.5 border border-slate-300 bg-white text-xs font-medium text-slate-800 max-w-[165px] sm:max-w-none truncate"
            >
              {!isRestrictedRole && <option value="All Centres">All Centres (Executive)</option>}
              {centres.map((c) => (
                <option key={c.code} value={c.name}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <div className="shrink-0">
            <a
              href="/api/export/excel"
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                Export <span className="hidden sm:inline">26-Col </span>Excel
              </span>
            </a>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-6 max-w-[1440px] w-full mx-auto min-w-0">
          {apiNotice && (
            <div className="mb-4 px-4 py-2.5 border border-amber-300 bg-amber-50 text-xs font-mono text-amber-900">
              {apiNotice}
            </div>
          )}
          {activeTab === 'operations' && (
            <BatchOpsView
              overview={overview}
              progress={progress}
              isRunningBatch={isRunningBatch}
              userRole={userRole}
              trainees={trainees}
              onRunBatch={handleRun50Batch}
              onRetryFailed={handleRetryFailed}
              onUploadComplete={() => fetchAllData(userRole, centreScope)}
              onOpenReview={handleOpenReview}
              onOpenTab={setActiveTab}
              centreScope={centreScope}
              mastersMeta={mastersMeta}
              validationPolicy={validationPolicy}
            />
          )}
          {activeTab === 'batch-history' && (
            <BatchHistoryView
              userRole={userRole}
              onRetryBatch={(batchId) => handleRetryFailed({ batchId })}
              onOpenOperations={() => setActiveTab('operations')}
            />
          )}
          {activeTab === 'accuracy' && (
            <AccuracyLabView
              hasData={trainees.length > 0}
              onOpenReview={handleOpenReview}
              onOpenTab={setActiveTab}
            />
          )}
          {activeTab === 'review' && (
            <HumanReviewView
              trainees={trainees}
              userRole={userRole}
              onReviewSaved={() => fetchAllData(userRole, centreScope)}
              onOpenTab={setActiveTab}
              initialFormId={selectedReviewFormId}
            />
          )}
          {activeTab === 'excel' && (
            <ExcelExceptionsView
              trainees={trainees}
              centreScope={centreScope}
              onOpenReview={handleOpenReview}
              onOpenTab={setActiveTab}
            />
          )}
          {activeTab === 'rag' && (
            <RagChatView
              centreScope={centreScope}
              userRole={userRole}
              geminiAvailable={geminiAvailable}
              mandatoryQuestions={mandatoryQuestions}
              trainees={trainees}
              onOpenReview={handleOpenReview}
              onOpenTab={setActiveTab}
            />
          )}
          {activeTab === 'digest' && (
            <DailyDigestView
              centreScope={centreScope}
              userRole={userRole}
              centres={centres}
              onOpenTab={setActiveTab}
            />
          )}
          {activeTab === 'audit' && (
            <AuditTrailView onOpenReview={handleOpenReview} onOpenTab={setActiveTab} />
          )}
          {activeTab === 'deliverables' && (
            <ArchitectureDeliverablesView onOpenTab={setActiveTab} />
          )}
          {activeTab === 'settings' && (
            <SettingsView
              userRole={userRole}
              centreScope={centreScope}
              onRoleChange={setUserRole}
              onScopeChange={setCentreScope}
            />
          )}
        </main>
      </div>
    </div>
  );
}
