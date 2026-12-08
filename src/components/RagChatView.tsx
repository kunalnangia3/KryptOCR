import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Download,
  FileSearch,
  MessageSquarePlus,
  PlayCircle,
  Scale,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { NavTab, TraineeRecord, UserRole } from '../types/platform';
import { fetchJson, getApiAccessContext } from '../utils/api';

interface RagCitation {
  type: string;
  ref: string;
  excerpt: string;
}

interface RagResponse {
  question: string;
  intentId: string;
  intentType: string;
  mode: string;
  centreScopeApplied: string;
  sqlExecuted: string | null;
  rowCount: number;
  structuredRows: Record<string, unknown>[];
  answer: string;
  citations: RagCitation[];
  hallucinationGuard: string;
  promptInjectionGuard?: string;
  latencyMs: number;
}

interface BenchmarkResult {
  id: string;
  question: string;
  intentId: string;
  intentType: string;
  rowCount: number;
  expectedRowCount?: number;
  expectedAnswer?: string;
  sqlExecuted: string;
  answer: string;
  supportingRecordIds?: string[];
  documentPageRefs?: string[];
  permissionsApplied?: string;
  mismatchExplanation?: string;
  supportingRecordsCount: number;
  verifiedPass: boolean;
  latencyMs: number;
}

interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  model?: string;
  latencyMs?: number;
}

interface DocAnalysisResult {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  model: string;
  summary: string;
  keyPoints: string[];
  structuredData: { label: string; value: string }[];
  answer: string;
  latencyMs: number;
}

interface DecisionTriageResult {
  formId: string;
  model: string;
  latencyMs: number;
  decisions: {
    needsManagerEscalation: {
      probabilityYes: number;
      confidence: number;
      decision: boolean;
    } | null;
    recommendedRoute: {
      choice: string;
      confidence: number;
      probabilities: Record<string, number>;
    } | null;
    triageSeverity: {
      score: number;
      maxScore: number;
      normalizedPct: number;
      confidence: number;
      legend?: string[];
    } | null;
    docsLookComplete: {
      probabilityYes: number;
      confidence: number;
      decision: boolean;
    } | null;
  };
}

interface Props {
  centreScope: string;
  userRole: UserRole;
  geminiAvailable: boolean;
  mandatoryQuestions: { id: string; question: string }[];
  trainees?: TraineeRecord[];
  onOpenReview?: (formId: string) => void;
  onOpenTab?: (tab: NavTab) => void;
}

type StudioSubTab = 'hybrid_rag' | 'gemini_chat' | 'doc_analysis' | 'decisions_triage';

const ROLE_PRESETS = [
  'Compliance Auditor',
  'Centre Operations Manager',
  'OCR Quality Engineer',
  'Executive Analyst',
] as const;

const GEMINI_MODELS = [
  { id: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen (Recommended General)', paid: false },
  { id: 'gemini-3.1-flash-lite', label: 'gemini-3.1-flash-lite (Fast / Low-Cost)', paid: false },
  { id: 'gemini-4-neon', label: 'gemini-4-neon (Complex Reasoning · Paid Tier)', paid: true },
  { id: 'gemini-4-carbon', label: 'gemini-4-carbon (Deep Intelligence · Paid Tier)', paid: true },
] as const;

export const RagChatView: React.FC<Props> = ({
  centreScope,
  userRole,
  geminiAvailable,
  mandatoryQuestions,
  trainees = [],
  onOpenReview,
  onOpenTab,
}) => {
  const [subTab, setSubTab] = useState<StudioSubTab>('hybrid_rag');

  // Hybrid SQL + RAG state (TEST-05 & TEST-06 protected)
  const [question, setQuestion] = useState('Which forms failed eKYC and why?');
  const [useGeminiExperiment, setUseGeminiExperiment] = useState(false);
  const [userAuthorizedExternalAi, setUserAuthorizedExternalAi] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<RagResponse[]>([]);
  const [benchmark, setBenchmark] = useState<{
    totalQuestions: number;
    passedQuestions: number;
    results: BenchmarkResult[];
  } | null>(null);
  const [runningBench, setRunningBench] = useState(false);

  // Multi-Turn Gemini Chatbot state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [rolePreset, setRolePreset] = useState<string>('Compliance Auditor');
  const [chatModel, setChatModel] = useState<string>('gemini-4-hydrogen');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  // Analyze Docs & Files (.pdf, .docx, .xlsx, .pptx) state
  const [selectedDocFile, setSelectedDocFile] = useState<File | null>(null);
  const [docQuestion, setDocQuestion] = useState(
    'Summarize key operational metrics, compliance risks, and structured records in this document.'
  );
  const [docResult, setDocResult] = useState<DocAnalysisResult | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);

  // Sort, Score & Decide (gemini-decision-1) state
  const prioritizedTrainees = useMemo(() => {
    return [...trainees].sort((a, b) => {
      const rank = (s: string) => (s === 'Failed' ? 0 : s === 'Pending review' ? 1 : 2);
      return rank(a.ekyc_status) - rank(b.ekyc_status) || a.sr_no - b.sr_no;
    });
  }, [trainees]);
  const [selectedFormId, setSelectedFormId] = useState<string>('');
  const effectiveFormId = selectedFormId || prioritizedTrainees[0]?.form_id || 'DBS-2026-0001';
  const [decisionNotes, setDecisionNotes] = useState('');
  const [decisionResult, setDecisionResult] = useState<DecisionTriageResult | null>(null);
  const [decisionLoading, setDecisionLoading] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  async function askQuestion(qText: string) {
    if (!qText.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchJson<RagResponse>('/api/rag/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: qText,
          userRole,
          centreScope,
          useGeminiExperiment,
          userAuthorizedExternalAi,
          experimentFixtureId: 'SYNTHETIC-50-MASKED-V1',
        }),
      });
      setHistory((prev) => [data, ...prev]);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function runBenchmark15() {
    setRunningBench(true);
    setErrorMsg(null);
    try {
      const data = await fetchJson<{
        totalQuestions: number;
        passedQuestions: number;
        results: BenchmarkResult[];
      }>('/api/rag/benchmark', { method: 'POST' });
      setBenchmark(data);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setRunningBench(false);
    }
  }

  async function sendGeminiChat(promptOverride?: string) {
    const text = (promptOverride ?? chatInput).trim();
    if (!text) return;
    setChatError(null);
    const nextHistory: ChatMessage[] = [...chatMessages, { role: 'user', text }];
    setChatMessages(nextHistory);
    if (!promptOverride) setChatInput('');
    setChatLoading(true);
    try {
      const data = await fetchJson<{
        reply: string;
        model: string;
        rolePreset: string;
        latencyMs: number;
      }>('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          rolePreset,
          modelId: chatModel,
          centreScope,
          userAuthorizedExternalAi,
        }),
      });
      setChatMessages((prev) => [
        ...prev,
        { role: 'model', text: data.reply, model: data.model, latencyMs: data.latencyMs },
      ]);
      setTimeout(() => chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      setChatError((err as Error).message);
    } finally {
      setChatLoading(false);
    }
  }

  async function handleAnalyzeDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDocFile) {
      setDocError('Select a .pdf, .docx, .xlsx, or .pptx document first.');
      return;
    }
    setDocLoading(true);
    setDocError(null);
    try {
      const formData = new FormData();
      formData.append('file', selectedDocFile);
      formData.append('question', docQuestion);
      formData.append('userAuthorizedExternalAi', String(userAuthorizedExternalAi));

      const ctx = getApiAccessContext();
      const res = await fetch('/api/gemini/analyze-document', {
        method: 'POST',
        headers: {
          'x-user-role': ctx.userRole,
          'x-centre-scope': ctx.centreScope,
        },
        body: formData,
      });
      const json = (await res.json()) as DocAnalysisResult & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Document analysis failed (${res.status})`);
      }
      setDocResult(json);
    } catch (err) {
      setDocError((err as Error).message);
    } finally {
      setDocLoading(false);
    }
  }

  async function handleRunDecisionTriage(e: React.FormEvent) {
    e.preventDefault();
    setDecisionLoading(true);
    setDecisionError(null);
    try {
      const data = await fetchJson<DecisionTriageResult>('/api/gemini/decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          formId: effectiveFormId,
          customInput: decisionNotes.trim() || undefined,
          userAuthorizedExternalAi,
        }),
      });
      setDecisionResult(data);
    } catch (err) {
      setDecisionError((err as Error).message);
    } finally {
      setDecisionLoading(false);
    }
  }

  const selectedModelMeta = GEMINI_MODELS.find((m) => m.id === chatModel);

  return (
    <div className="space-y-6">
      {/* Top Mode Switcher + Header */}
      <div className="bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-slate-500">
              Private AI Assistant · Offline Parameterized SQL+RAG &amp; Opt-In Gemini Studio (Models, Files, Decisions API)
            </p>
            <h1 className="text-xl font-bold text-slate-900">
              KryptOCR AI Intelligence Workspace
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Active RBAC: <strong>{userRole}</strong> · Scope: <strong>{centreScope}</strong> · Aadhaar strictly masked (<code className="font-mono">XXXX-XXXX-1234</code>).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenTab && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenTab('review')}
                  className="inline-flex items-center gap-1 px-3 py-2 border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  Review Queue
                </button>
                <button
                  type="button"
                  onClick={() => onOpenTab('excel')}
                  className="inline-flex items-center gap-1 px-3 py-2 border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  Exceptions Report
                </button>
              </>
            )}
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setSubTab('hybrid_rag')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border cursor-pointer ${
              subTab === 'hybrid_rag'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Hybrid SQL + RAG (15-Q Verified)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('gemini_chat')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border cursor-pointer ${
              subTab === 'gemini_chat'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            Gemini Multi-Turn Chat
          </button>
          <button
            type="button"
            onClick={() => setSubTab('doc_analysis')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border cursor-pointer ${
              subTab === 'doc_analysis'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <FileSearch className="w-3.5 h-3.5" />
            Analyze Docs &amp; Files (.pdf/.docx/.xlsx)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('decisions_triage')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border cursor-pointer ${
              subTab === 'decisions_triage'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Scale className="w-3.5 h-3.5" />
            Sort, Score &amp; Decide (gemini-decision-1)
          </button>
        </div>

        {/* External AI Authorization Guard Banner (Visible on Gemini tabs or when Experiment checked) */}
        {(subTab !== 'hybrid_rag' || useGeminiExperiment) && (
          <div
            className={`p-3 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
              geminiAvailable
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-red-300 bg-red-50 text-red-900'
            }`}
          >
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>
                  {geminiAvailable
                    ? 'External Gemini API Opt-In Guard:'
                    : 'External Gemini Unavailable / Blocked:'}
                </strong>{' '}
                {geminiAvailable
                  ? 'Only masked synthetic data and uploaded test files leave this server when explicitly authorized. Strictly blocked if DISABLE_EXTERNAL_AI=true.'
                  : 'GEMINI_API_KEY is unset or DISABLE_EXTERNAL_AI=true. Outbound Gemini endpoints enforce HTTP 403 and never return fabricated mock responses.'}
              </div>
            </div>
            <label className="inline-flex items-center gap-2 font-medium shrink-0 cursor-pointer">
              <input
                type="checkbox"
                checked={userAuthorizedExternalAi}
                onChange={(e) => setUserAuthorizedExternalAi(e.target.checked)}
              />
              I authorize synthetic-only external test
            </label>
          </div>
        )}
      </div>

      {/* TAB 1: Hybrid SQL + RAG (15-Q Verified) */}
      {subTab === 'hybrid_rag' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 px-3 py-2 border border-slate-300 bg-slate-50 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={useGeminiExperiment}
                disabled={!geminiAvailable}
                onChange={(e) => {
                  setUseGeminiExperiment(e.target.checked);
                  if (!e.target.checked) setUserAuthorizedExternalAi(false);
                }}
              />
              <span>
                Gemini Experiment {!geminiAvailable ? '(Blocked / Key Unset)' : '(Synthetic Only)'}
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={runBenchmark15}
                disabled={runningBench}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <PlayCircle className="w-4 h-4" />
                {runningBench ? 'Running 15 Tests...' : 'Run 15-Question Benchmark'}
              </button>

              <a
                href="/api/export/rag-report"
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                15-Q Eval Report (.md)
              </a>

              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => setHistory([])}
                  className="inline-flex items-center gap-1 px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear History
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-4 bg-white border border-slate-200 p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-800">
                15 Verified Benchmark Prompts (Click to Ask)
              </div>
              <div className="max-h-[540px] overflow-y-auto divide-y divide-slate-100">
                {mandatoryQuestions.map((q) => (
                  <button
                    key={q.id}
                    onClick={() => {
                      setQuestion(q.question);
                      askQuestion(q.question);
                    }}
                    className="w-full text-left py-2.5 px-2 hover:bg-slate-50 text-xs text-slate-700 cursor-pointer transition-colors"
                  >
                    <span className="font-mono font-semibold text-slate-900 mr-1.5">{q.id}</span>
                    {q.question}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-8 space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  askQuestion(question);
                }}
                className="bg-white border border-slate-200 p-4 flex gap-3"
              >
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about trainee counts, expiring licences, failed eKYC, income, DPDP policy..."
                  className="flex-1 px-3 py-2 border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  {loading ? 'Querying...' : 'Ask Private AI'}
                </button>
              </form>

              {errorMsg && (
                <div className="p-3 border border-red-300 bg-red-50 text-xs font-mono text-red-800">
                  {errorMsg}
                </div>
              )}

              {benchmark && (
                <div className="bg-white border border-slate-200 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900">
                      15-Question Live Benchmark Verification ({benchmark.passedQuestions}/{benchmark.totalQuestions} Passed)
                    </h2>
                    <span className="text-xs font-mono text-emerald-700 font-semibold">
                      Independent SQL Count Check
                    </span>
                  </div>
                  <div className="max-h-96 overflow-y-auto overflow-x-auto border border-slate-200">
                    <table className="w-full text-xs text-left min-w-[600px]">
                      <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="py-2 px-2">ID</th>
                          <th className="py-2 px-2">Question, Expected &amp; Actual</th>
                          <th className="py-2 px-2">Intent</th>
                          <th className="py-2 px-2 text-right">Rows (Exp/Act)</th>
                          <th className="py-2 px-2 text-right">ms</th>
                          <th className="py-2 px-2">Result</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {benchmark.results.map((r) => (
                          <tr key={r.id}>
                            <td className="py-2 px-2 font-mono font-semibold align-top">{r.id}</td>
                            <td className="py-2 px-2 space-y-1">
                              <div className="font-medium text-slate-900">{r.question}</div>
                              {r.expectedAnswer && (
                                <div className="text-[11px] font-mono text-slate-500">
                                  Expected: {r.expectedAnswer}
                                </div>
                              )}
                              <div className="text-slate-700 line-clamp-2">{r.answer}</div>
                              {r.supportingRecordIds && r.supportingRecordIds.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[10px] font-mono text-slate-500">
                                  <span>Records:</span>
                                  {r.supportingRecordIds.slice(0, 6).map((id) =>
                                    onOpenReview && /^DBS-/i.test(id) ? (
                                      <button
                                        key={id}
                                        type="button"
                                        onClick={() => onOpenReview(id)}
                                        className="px-1.5 py-0.5 border border-slate-300 bg-white text-slate-800 hover:bg-slate-900 hover:text-white cursor-pointer whitespace-nowrap"
                                      >
                                        {id}
                                      </button>
                                    ) : (
                                      <span key={id} className="px-1 py-0.5 bg-slate-100 text-slate-700">
                                        {id}
                                      </span>
                                    )
                                  )}
                                  {r.supportingRecordIds.length > 6 && (
                                    <span>+{r.supportingRecordIds.length - 6} more</span>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-2 font-mono text-slate-600 align-top">{r.intentId}</td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums align-top">
                              {r.expectedRowCount ?? r.rowCount}/{r.rowCount}
                            </td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums align-top">{r.latencyMs}</td>
                            <td
                              className={`py-2 px-2 font-semibold align-top ${
                                r.verifiedPass ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {r.verifiedPass ? 'PASS' : 'FAIL'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {history.length === 0 ? (
                <div className="bg-white border border-slate-200 p-8 text-center text-xs text-slate-500">
                  Select a benchmark prompt on the left or ask any operational/compliance question above.
                </div>
              ) : (
                <div className="space-y-4">
                  {history.map((item, idx) => (
                    <div key={idx} className="bg-white border border-slate-200 p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 font-mono">
                        <span>
                          {item.intentType} · {item.intentId} · Scope: {item.centreScopeApplied}
                        </span>
                        <span>
                          {item.mode} · {item.latencyMs} ms
                        </span>
                      </div>

                      <div className="text-sm font-semibold text-slate-900">{item.question}</div>
                      <div className="text-sm text-slate-800 leading-relaxed bg-slate-50 border border-slate-200 p-3.5">
                        {item.answer}
                      </div>

                      {item.sqlExecuted && (
                        <div>
                          <div className="text-[11px] font-semibold text-slate-600 mb-1">
                            Allowlisted Parameterized SQL Executed ({item.rowCount} rows)
                          </div>
                          <pre className="text-[11px] font-mono bg-slate-900 text-slate-100 p-3 overflow-x-auto">
                            {item.sqlExecuted}
                          </pre>
                        </div>
                      )}

                      {item.citations.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-semibold text-slate-600">
                            Supporting Sources &amp; Citations
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            {item.citations.slice(0, 4).map((c, cIdx) => {
                              const formMatch = c.ref.match(/DBS-[A-Z0-9-]+/i) || c.excerpt.match(/DBS-[A-Z0-9-]+/i);
                              const matchedFormId = formMatch ? formMatch[0] : null;
                              return (
                                <div key={cIdx} className="border border-slate-200 p-2 text-[11px] flex flex-col justify-between gap-1.5">
                                  <div>
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-semibold text-slate-800">
                                        {c.type} · {c.ref}
                                      </span>
                                      {matchedFormId && onOpenReview && (
                                        <button
                                          type="button"
                                          onClick={() => onOpenReview(matchedFormId)}
                                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 border border-slate-300 bg-white text-[10px] font-medium text-slate-800 hover:bg-slate-900 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                                        >
                                          Inspect {matchedFormId}
                                          <ArrowUpRight className="w-2.5 h-2.5" />
                                        </button>
                                      )}
                                    </div>
                                    <div className="font-mono text-slate-600 truncate mt-0.5">{c.excerpt}</div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] text-emerald-700 pt-1">
                        <span className="flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          {item.hallucinationGuard}
                        </span>
                        {item.promptInjectionGuard && (
                          <span className="text-slate-500 font-mono">{item.promptInjectionGuard}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Multi-Turn Gemini Chatbot */}
      {subTab === 'gemini_chat' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-white border border-slate-200 p-4 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-slate-700" />
                Chat Persona &amp; Model Tier
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Maintains multi-turn history grounded in scoped masked KPIs using <code className="font-mono">ai.chats.create</code>.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-700">
                System Role Preset
              </label>
              <select
                value={rolePreset}
                onChange={(e) => setRolePreset(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 bg-white text-xs text-slate-900"
              >
                {ROLE_PRESETS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-700">
                Gemini Model Tier
              </label>
              <select
                value={chatModel}
                onChange={(e) => setChatModel(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 bg-white text-xs text-slate-900 font-mono"
              >
                {GEMINI_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
              {selectedModelMeta?.paid && (
                <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 p-2">
                  Paid-tier model selected. Requires a billing-enabled key in{' '}
                  <strong>Settings &gt; Secrets</strong> (<code className="font-mono">GEMINI_API_KEY</code>).
                </div>
              )}
            </div>

            <div className="space-y-1.5 pt-2 border-t border-slate-200">
              <div className="text-[11px] font-semibold text-slate-700">Quick Starter Prompts</div>
              {[
                'Give me a 3-point plan to clear Pending review backlog in this centre scope.',
                'When should we switch from Tesseract 5 to PaddleOCR or Marker/olmOCR?',
                'Summarize DPDP Act 2023 masking safeguards for our audit report.',
              ].map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => sendGeminiChat(p)}
                  disabled={chatLoading}
                  className="w-full text-left p-2 border border-slate-200 hover:bg-slate-50 text-[11px] text-slate-700 cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 flex flex-col h-[560px]">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="text-xs font-mono text-slate-600">
                Persona: <strong className="text-slate-900">{rolePreset}</strong> · Model:{' '}
                <strong className="text-slate-900">{chatModel}</strong> · Turns: {chatMessages.length}
              </div>
              {chatMessages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setChatMessages([]);
                    setChatError(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 text-[11px] text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear Thread
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/40">
              {chatMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500 space-y-2">
                  <MessageSquarePlus className="w-6 h-6 text-slate-400" />
                  <p>Start a multi-turn conversation or pick a starter prompt on the left.</p>
                  <p className="text-[11px] text-slate-400">
                    All Aadhaar strings are automatically masked before leaving the server.
                  </p>
                </div>
              ) : (
                chatMessages.map((m, i) => (
                  <div
                    key={i}
                    className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] p-3 text-xs leading-relaxed whitespace-pre-wrap border ${
                        m.role === 'user'
                          ? 'bg-slate-900 text-white border-slate-950'
                          : 'bg-white text-slate-800 border-slate-200'
                      }`}
                    >
                      {m.text}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 mt-1">
                      {m.role === 'user'
                        ? 'Operator'
                        : `${m.model || chatModel} · ${m.latencyMs ?? 0} ms`}
                    </div>
                  </div>
                ))
              )}
              <div ref={chatBottomRef} />
            </div>

            {chatError && (
              <div className="px-4 py-2 border-t border-red-200 bg-red-50 text-xs font-mono text-red-800">
                {chatError}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendGeminiChat();
              }}
              className="p-3 border-t border-slate-200 flex gap-2 bg-white"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask a follow-up question in this thread..."
                className="flex-1 px-3 py-2 border border-slate-300 text-xs focus:outline-none focus:border-slate-900"
              />
              <button
                type="submit"
                disabled={chatLoading || !chatInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                {chatLoading ? 'Thinking...' : 'Send'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 3: Analyze Docs & Files (.pdf, .docx, .xlsx, .pptx) */}
      {subTab === 'doc_analysis' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleAnalyzeDocument}
            className="lg:col-span-5 bg-white border border-slate-200 p-5 space-y-4"
          >
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <UploadCloud className="w-4 h-4 text-slate-700" />
                Upload PDF or Office File (<code className="font-mono">gemini-4-hydrogen</code>)
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Accepts <code className="font-mono">.pdf</code>, <code className="font-mono">.docx</code>,{' '}
                <code className="font-mono">.xlsx</code>, <code className="font-mono">.pptx</code>,{' '}
                <code className="font-mono">.csv</code>, or scan images up to 25 MB. Returns structured JSON summary, key points, and grounded answer.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-700">
                Select Document File
              </label>
              <input
                type="file"
                accept=".pdf,.docx,.xlsx,.pptx,.csv,.png,.jpg,.jpeg"
                onChange={(e) => setSelectedDocFile(e.target.files?.[0] || null)}
                className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:border file:border-slate-300 file:bg-slate-50 file:text-xs file:font-medium file:text-slate-800 hover:file:bg-slate-100 border border-slate-300 p-2"
              />
              {selectedDocFile && (
                <div className="text-[11px] font-mono text-slate-600">
                  Selected: {selectedDocFile.name} ({Math.round(selectedDocFile.size / 1024)} KB)
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-700">
                Analysis Prompt / Question
              </label>
              <textarea
                rows={4}
                value={docQuestion}
                onChange={(e) => setDocQuestion(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 text-xs focus:outline-none focus:border-slate-900"
              />
            </div>

            <button
              type="submit"
              disabled={docLoading}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <FileSearch className="w-4 h-4" />
              {docLoading ? 'Analyzing Document...' : 'Analyze Document with Gemini'}
            </button>

            {docError && (
              <div className="p-3 border border-red-300 bg-red-50 text-xs font-mono text-red-800">
                {docError}
              </div>
            )}
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 p-5 space-y-4">
            {!docResult ? (
              <div className="py-16 text-center text-xs text-slate-500">
                Upload a PDF, Word, Excel, or PowerPoint file on the left to extract summary, key points, and structured attributes.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{docResult.fileName}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {docResult.mimeType} · {Math.round(docResult.sizeBytes / 1024)} KB
                    </div>
                  </div>
                  <span className="text-[11px] font-mono px-2 py-0.5 bg-emerald-50 border border-emerald-200 text-emerald-700">
                    {docResult.model} · {docResult.latencyMs} ms
                  </span>
                </div>

                <div>
                  <div className="text-xs font-semibold text-slate-800 mb-1">Executive Summary</div>
                  <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 border border-slate-200 p-3">
                    {docResult.summary}
                  </p>
                </div>

                <div>
                  <div className="text-xs font-semibold text-slate-800 mb-1">Grounded Answer</div>
                  <p className="text-xs text-slate-800 leading-relaxed border border-slate-200 p-3">
                    {docResult.answer}
                  </p>
                </div>

                {docResult.keyPoints.length > 0 && (
                  <div>
                    <div className="text-xs font-semibold text-slate-800 mb-1.5">Key Points</div>
                    <ul className="space-y-1 text-xs text-slate-700 list-disc pl-5">
                      {docResult.keyPoints.map((kp, idx) => (
                        <li key={idx}>{kp}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {docResult.structuredData.length > 0 && (
                  <div>
                    <div className="text-xs font-semibold text-slate-800 mb-1.5">
                      Extracted Structured Data
                    </div>
                    <div className="border border-slate-200 overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                          <tr>
                            <th className="py-2 px-3">Attribute</th>
                            <th className="py-2 px-3">Value</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {docResult.structuredData.map((row, idx) => (
                            <tr key={idx}>
                              <td className="py-2 px-3 font-mono font-medium text-slate-800">{row.label}</td>
                              <td className="py-2 px-3 font-mono text-slate-700">{row.value}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: Sort, Score & Decide (gemini-decision-1 via ai.decisions.create) */}
      {subTab === 'decisions_triage' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleRunDecisionTriage}
            className="lg:col-span-5 bg-white border border-slate-200 p-5 space-y-4"
          >
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Scale className="w-4 h-4 text-slate-700" />
                Calibrated Record Triage (<code className="font-mono">gemini-decision-1</code>)
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Uses <code className="font-mono">decisions.create</code> (<code className="font-mono">v1beta</code>) for calibrated probability scoring on escalation, routing (<code className="font-mono">choice</code>), severity (<code className="font-mono">score 0–3</code>), and document completeness (<code className="font-mono">noul</code>).
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-700">
                Select Trainee Form ID (Masked Snapshot)
              </label>
              <select
                value={effectiveFormId}
                onChange={(e) => setSelectedFormId(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 bg-white text-xs font-mono text-slate-900"
              >
                {prioritizedTrainees.length > 0 ? (
                  prioritizedTrainees.map((t) => (
                    <option key={t.form_id} value={t.form_id}>
                      {t.form_id} · {t.name} · [{t.ekyc_status}] · {t.training_centre}
                    </option>
                  ))
                ) : (
                  <option value="DBS-2026-0001">DBS-2026-0001 (Load batch for live list)</option>
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-700">
                Additional Operator Observation Notes (Optional)
              </label>
              <textarea
                rows={3}
                value={decisionNotes}
                onChange={(e) => setDecisionNotes(e.target.value)}
                placeholder="e.g., Commercial badge blurry on DL scan; Aadhaar surname abbreviated..."
                className="w-full px-3 py-2 border border-slate-300 text-xs focus:outline-none focus:border-slate-900"
              />
            </div>

            <button
              type="submit"
              disabled={decisionLoading}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <PlayCircle className="w-4 h-4" />
              {decisionLoading ? 'Scoring with gemini-decision-1...' : 'Run Calibrated Triage'}
            </button>

            {decisionError && (
              <div className="p-3 border border-red-300 bg-red-50 text-xs font-mono text-red-800">
                {decisionError}
              </div>
            )}
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 p-5 space-y-4">
            {!decisionResult ? (
              <div className="py-16 text-center text-xs text-slate-500">
                Select a trainee record and run <code className="font-mono">gemini-decision-1</code> to inspect calibrated triage probabilities and rubric scores.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <div>
                    <div className="text-sm font-bold text-slate-900 font-mono">
                      Triage Result · {decisionResult.formId}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Calibrated <code className="font-mono">{decisionResult.model}</code> output ({decisionResult.latencyMs} ms)
                    </div>
                  </div>
                  {onOpenReview && /^DBS-/i.test(decisionResult.formId) && (
                    <button
                      type="button"
                      onClick={() => onOpenReview(decisionResult.formId)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 text-xs font-medium hover:bg-slate-900 hover:text-white cursor-pointer"
                    >
                      Open in Review Queue <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Binary noul cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {decisionResult.decisions.needsManagerEscalation && (
                    <div className="border border-slate-200 p-3.5 space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-600 uppercase">
                        Manager Escalation Required (noul)
                      </div>
                      <div className="flex items-center justify-between">
                        <span
                          className={`text-sm font-bold ${
                            decisionResult.decisions.needsManagerEscalation.decision
                              ? 'text-red-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {decisionResult.decisions.needsManagerEscalation.decision ? 'YES — Escalate' : 'NO — Standard Review'}
                        </span>
                        <span className="font-mono text-xs text-slate-700">
                          P(Yes)={(decisionResult.decisions.needsManagerEscalation.probabilityYes * 100).toFixed(1)}%
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100">
                        <div
                          className={`h-full ${
                            decisionResult.decisions.needsManagerEscalation.decision ? 'bg-red-600' : 'bg-emerald-600'
                          }`}
                          style={{
                            width: `${Math.round(decisionResult.decisions.needsManagerEscalation.probabilityYes * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {decisionResult.decisions.docsLookComplete && (
                    <div className="border border-slate-200 p-3.5 space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-600 uppercase">
                        Mandatory KYC Proof Complete (noul)
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-slate-900 inline-flex items-center gap-1">
                          <CheckCircle2
                            className={`w-4 h-4 ${
                              decisionResult.decisions.docsLookComplete.decision ? 'text-emerald-600' : 'text-amber-500'
                            }`}
                          />
                          {decisionResult.decisions.docsLookComplete.decision ? 'Complete' : 'Incomplete / Mismatch'}
                        </span>
                        <span className="font-mono text-xs text-slate-700">
                          P(Yes)={(decisionResult.decisions.docsLookComplete.probabilityYes * 100).toFixed(1)}%
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100">
                        <div
                          className="h-full bg-slate-800"
                          style={{
                            width: `${Math.round(decisionResult.decisions.docsLookComplete.probabilityYes * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Rubric Score Card */}
                {decisionResult.decisions.triageSeverity && (
                  <div className="border border-slate-200 p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800">
                        Compliance Severity Score (0–{decisionResult.decisions.triageSeverity.maxScore} Rubric)
                      </span>
                      <span className="font-mono text-sm font-bold text-slate-900">
                        {decisionResult.decisions.triageSeverity.score} / {decisionResult.decisions.triageSeverity.maxScore} (
                        {decisionResult.decisions.triageSeverity.normalizedPct}%)
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100">
                      <div
                        className={`h-full ${
                          decisionResult.decisions.triageSeverity.normalizedPct >= 65
                            ? 'bg-red-600'
                            : decisionResult.decisions.triageSeverity.normalizedPct >= 35
                              ? 'bg-amber-500'
                              : 'bg-emerald-600'
                        }`}
                        style={{ width: `${decisionResult.decisions.triageSeverity.normalizedPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Recommended Workflow Route (choice) */}
                {decisionResult.decisions.recommendedRoute && (
                  <div className="border border-slate-200 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800">
                        Recommended Workflow Route (Choice)
                      </span>
                      <span className="font-mono text-xs px-2 py-0.5 bg-slate-900 text-white">
                        {decisionResult.decisions.recommendedRoute.choice} (
                        {(decisionResult.decisions.recommendedRoute.confidence * 100).toFixed(1)}%)
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {Object.entries(decisionResult.decisions.recommendedRoute.probabilities || {}).map(
                        ([option, prob]) => (
                          <div key={option} className="space-y-0.5">
                            <div className="flex justify-between text-[11px] font-mono text-slate-700">
                              <span>{option}</span>
                              <span>{(prob * 100).toFixed(1)}%</span>
                            </div>
                            <div className="w-full h-1.5 bg-slate-100">
                              <div
                                className="h-full bg-slate-700"
                                style={{ width: `${Math.round(prob * 100)}%` }}
                              />
                            </div>
                          </div>
                        )
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
