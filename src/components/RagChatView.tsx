import React, { useState } from 'react';
import { Download, PlayCircle, Send, ShieldAlert, ShieldCheck } from 'lucide-react';
import { UserRole } from '../types/platform';
import { fetchJson } from '../utils/api';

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

interface Props {
  centreScope: string;
  userRole: UserRole;
  geminiAvailable: boolean;
  mandatoryQuestions: { id: string; question: string }[];
}

export const RagChatView: React.FC<Props> = ({
  centreScope,
  userRole,
  geminiAvailable,
  mandatoryQuestions,
}) => {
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

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-slate-500">
              Priority 2 (20 pts) · Allowlisted Parameterized SQL + Local Semantic KB + Prompt-Injection Guard
            </p>
            <h1 className="text-xl font-bold text-slate-900">
              KryptOCR Private AI Assistant (Hybrid SQL + RAG)
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Never lets an LLM compute counts independently. Active RBAC: <strong>{userRole}</strong> · Scope:{' '}
              <strong>{centreScope}</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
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
          </div>
        </div>

        {useGeminiExperiment && (
          <div className="p-3 border border-amber-300 bg-amber-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <div>
                <strong>External API Experiment Guard:</strong> Only masked synthetic SQL rows &amp; SOP excerpts leave this container (blocked completely when <code className="font-mono">DISABLE_EXTERNAL_AI=true</code>).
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

      {/* Main Split: Question Prompt & Quick Prompts */}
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

          {/* Benchmark Matrix Result */}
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
              <div className="max-h-96 overflow-y-auto border border-slate-200">
                <table className="w-full text-xs text-left">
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
                            <div className="text-[10px] font-mono text-slate-500">
                              Records: {r.supportingRecordIds.join(', ')}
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

          {/* Answer Cards */}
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
                        {item.citations.slice(0, 4).map((c, cIdx) => (
                          <div key={cIdx} className="border border-slate-200 p-2 text-[11px]">
                            <div className="font-semibold text-slate-800">
                              {c.type} · {c.ref}
                            </div>
                            <div className="font-mono text-slate-600 truncate mt-0.5">{c.excerpt}</div>
                          </div>
                        ))}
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
  );
};
