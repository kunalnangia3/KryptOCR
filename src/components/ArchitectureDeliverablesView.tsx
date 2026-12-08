import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Cloud, Download, ExternalLink, Film, Play, ShieldCheck, TrendingDown, Video } from 'lucide-react';
import { NavTab } from '../types/platform';
import { fetchJson } from '../utils/api';

interface AutomatedTestCase {
  id: string;
  category: string;
  name: string;
  passed: boolean;
  details: string;
  durationMs: number;
}

interface DeliverablesPayload {
  scaling: {
    measuredPrototype: {
      formsProcessed: number;
      totalBatchDurationMs: number;
      avgTimePerFormMs: number;
      workerConcurrency: number;
      runtimeNote: string;
    };
    scalingProjections: {
      batchSize: number;
      status: string;
      totalTimeLabel: string;
      workers: string;
      notes: string;
    }[];
    costBreakdown: {
      prototypePerFormInr: Record<string, unknown>;
      production500PerDayInr: Record<string, unknown>;
      optionalCommercialApiExperimentInr?: number;
      manualBaselineInr: number;
    };
    hardwareSizing: {
      minimumPoc?: string;
      pilotHardware: string;
      productionHardware: string;
      topologyComparison?: string;
    };
  };
  decisions: {
    ocrComparison: {
      engine: string;
      accuracy: string;
      speed: string;
      hardware: string;
      offline: string;
      license: string;
      costPerDoc: string;
      verdict: string;
    }[];
    architectureComparisons: {
      layer: string;
      chosen: string;
      alternatives: string;
      rationale: string;
    }[];
  };
  governance: {
    complianceMatrix: {
      framework: string;
      officialSource?: string;
      sourceVersionDate?: string;
      relevantClause?: string;
      applicabilityAssumptions?: string;
      controlImplemented: string;
      operationalPolicy?: string;
      evidenceArtifact?: string;
      responsibleOwner?: string;
      remainingGap?: string;
      lastCheckedDate?: string;
      disclaimer: string;
      remainingAuditEvidence: string;
    }[];
    gapRegister?: {
      id: string;
      area: string;
      item: string;
      targetDate: string;
      owner: string;
    }[];
    traceabilityMatrix: {
      req: string;
      module: string;
      api: string;
      evidence: string;
      status: string;
    }[];
  };
  csoTeamAndOps?: {
    teamPlan: { role: string; ownership: string[] }[];
    first90Days: { window: string; focus: string }[];
    roadmap12Months: { milestone: string; scope: string }[];
    opsRunbooks: {
      backupRpoRto: string;
      monitoring: string;
      networkTiers: string[];
      maturityNote: string;
    };
  };
  costOptimization?: {
    headlineSavings: {
      manualCostPerPacketInr: number;
      pilotCostPerPacketInr: number;
      productionCostPerPacketInr: number;
      unitSavingsPct: number;
      monthlySavings10kInr: number;
      annualSavings10CentresInr: number;
      paybackMonths: number;
      annualCloudApiAvoidedInr: number;
    };
    optimizationLevers: { lever: string; savingsImpact: string; mechanism: string }[];
    architectureRationale: { component: string; alternativesRejected: string; whySelected: string }[];
  };
  moatAndIcp?: {
    moatPillars: { title: string; detail: string }[];
    competitorMatrix: {
      capability: string;
      kryptocr: string;
      hyperscalers: string;
      llmWrappers: string;
      legacyIdp: string;
      diyScripts: string;
    }[];
    icpPlaybooks: {
      id: string;
      industry: string;
      buyerPersona: string;
      volumeProfile: string;
      painPoint: string;
      kryptocrWorkflow: string;
      competitiveWin: string;
      recommendedTab: NavTab;
      ctaLabel: string;
    }[];
  };
  approachNoteMarkdown: string;
  offlineTestMarkdown: string;
}

interface Props {
  onOpenTab?: (tab: NavTab) => void;
}

export const ArchitectureDeliverablesView: React.FC<Props> = ({ onOpenTab }) => {
  const [data, setData] = useState<DeliverablesPayload | null>(null);
  const [subTab, setSubTab] = useState<'workflow' | 'icp_moat' | 'scaling' | 'decisions' | 'compliance' | 'ops' | 'demo' | 'docs'>('workflow');
  const [testSuite, setTestSuite] = useState<{
    executedAt: string;
    totalTests: number;
    passedTests: number;
    failedTests: number;
    tests: AutomatedTestCase[];
  } | null>(null);
  const [runningTests, setRunningTests] = useState(false);

  useEffect(() => {
    fetchJson<DeliverablesPayload>('/api/deliverables')
      .then(setData)
      .catch(() => {});
  }, []);

  async function handleRunAllTests() {
    setRunningTests(true);
    try {
      const res = await fetchJson<{
        executedAt: string;
        totalTests: number;
        passedTests: number;
        failedTests: number;
        tests: AutomatedTestCase[];
      }>('/api/tests/run-all');
      setTestSuite(res);
    } finally {
      setRunningTests(false);
    }
  }

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 p-8 text-xs text-slate-500">
        Loading architecture, scaling projections, CSO plan, and compliance deliverables...
      </div>
    );
  }

  const prodCost = data.scaling.costBreakdown.production500PerDayInr;
  const protoCost = data.scaling.costBreakdown.prototypePerFormInr;

  return (
    <div className="space-y-6">
      {/* Header + Download Strip */}
      <div className="bg-white border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">
            Enterprise Architecture · Unit Economics, Competitive Moat &amp; Compliance Bundles
          </p>
          <h1 className="text-xl font-bold text-slate-900">
            Platform Architecture, Multi-Industry ICPs &amp; Deliverables
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/export/cloudflare-bundle"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap"
          >
            <Cloud className="w-3.5 h-3.5" />
            Cloudflare Workers + D1 App (.zip)
          </a>
          <a
            href="/api/export/docker-bundle"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 bg-white text-slate-900 text-xs font-medium hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            FastAPI + Docker Offline (.zip)
          </a>
          <a
            href="/api/export/approach-note"
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Approach Note (.md)
          </a>
          <a
            href="/api/export/offline-test"
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            OFFLINE_TEST.md
          </a>
          <a
            href="/api/docs"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            OpenAPI Docs
          </a>
          <button
            type="button"
            onClick={() => setSubTab('demo')}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-emerald-300 bg-emerald-50/70 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap cursor-pointer"
          >
            <Video className="w-3.5 h-3.5" />
            5-Min Video Demo
          </button>
          {onOpenTab && (
            <>
              <button
                type="button"
                onClick={() => onOpenTab('operations')}
                className="inline-flex items-center gap-1 px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                Batch Ops
              </button>
              <button
                type="button"
                onClick={() => onOpenTab('digest')}
                className="inline-flex items-center gap-1 px-3 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                Daily Digest
              </button>
            </>
          )}
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="overflow-x-auto pb-1">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 min-w-max">
          {(
            [
              ['workflow', 'One-Page Workflow'],
              ['icp_moat', 'ICP, Moat & Cost Savings'],
              ['scaling', '500/Day Scaling & TCO'],
              ['decisions', 'Architecture & OCR Rationale'],
              ['compliance', 'Regulatory, Matrix & Tests'],
              ['ops', 'Operations & Deployment Plan'],
              ['demo', '5-Min Product Demo'],
              ['docs', 'Approach Note & Offline Proof'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setSubTab(id)}
              className={`px-3.5 py-2 text-xs font-medium cursor-pointer whitespace-nowrap ${
                subTab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'workflow' && (
        <div className="bg-white border border-slate-200 p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                One-Page Operational Workflow: Trainee Paper Form to Verified Excel &amp; Private AI
              </h2>
              <p className="text-xs text-slate-600">
                Designed for 30 forms/day normal load per centre and 500 forms/day peak across 10 training centres (~63/hr).
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500">Outbound Internet: BLOCKED</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {[
              {
                step: '01. Training Centre Intake',
                actor: 'Centre Operator · Local Scanner',
                detail: 'Scans Refresher Form + Aadhaar + DL into centre-scoped upload portal. SHA-256 provenance & idempotency key logged.',
              },
              {
                step: '02. Queue & Image Cleaning',
                actor: 'Redis / Celery · OpenCV / Sharp',
                detail: 'Decouples intake from compute. Applies greyscale, contrast stretch, median filter, and skew angle correction.',
              },
              {
                step: '03. Local OCR & Layout Parse',
                actor: 'PaddleOCR / Tesseract.js (Offline)',
                detail: 'Classifies Form/Aadhaar/DL, extracts fields + bbox regions. Masks Aadhaar immediately; never stores raw digits in UI.',
              },
              {
                step: '04. Deterministic Validation',
                actor: 'Python / TypeScript Rules Engine',
                detail: 'Verhoeff checksum, Name/DOB cross-doc diff, DL regex & age class check, expiry (>90d vs <=90d vs expired), duplicate HMAC.',
              },
              {
                step: '05. Confidence & Rule Routing',
                actor: 'Routing Gate (Never Guessing)',
                detail: 'High band >=95% (calibrated 90%) + zero failures -> Verified. Medium 80-94.99% or warning -> Pending review. <80% or critical fail -> Failed.',
              },
              {
                step: '06. Human-in-the-Loop Review',
                actor: 'Reviewer / Centre Manager',
                detail: 'Side-by-side scan preview vs extracted fields, high-contrast reprocess, or mark N/A. Preserves original OCR immutably in audit_history.',
              },
              {
                step: '07. Vault & 26-Col Excel',
                actor: 'PostgreSQL / SQLite / D1 · ExcelJS',
                detail: 'Encrypted local storage with 180-day CERT-In audit logs. Exports exact 26-column workbook with filters, validations & Exception Report.',
              },
              {
                step: '08. Hybrid SQL + RAG Assistant',
                actor: 'Allowlisted SQL + Local Embeddings/LLM',
                detail: 'SQL computes exact counts; vector search retrieves SOPs/circulars; HTTP 403 RBAC restricts answers by role and centre.',
              },
            ].map((item) => (
              <div key={item.step} className="border border-slate-200 p-4 bg-slate-50 flex flex-col justify-between">
                <div>
                  <div className="text-xs font-bold text-slate-900">{item.step}</div>
                  <div className="text-[11px] font-mono text-slate-500 mt-0.5">{item.actor}</div>
                  <p className="text-xs text-slate-700 mt-2 leading-relaxed">{item.detail}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="border border-slate-200 p-4 bg-white text-xs text-slate-700 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <strong className="text-slate-900">Privacy Protection at Every Step:</strong> Aadhaar displayed as{' '}
              <code className="font-mono">XXXX-XXXX-1234</code>; ABHA masked on Excel; zero outbound AI API calls in production.
            </div>
            <div>
              <strong className="text-slate-900">Unreadable Handwriting Policy:</strong> Low-confidence or illegible handwritten entries are never guessed—flagged automatically for human transcription.
            </div>
            <div>
              <strong className="text-slate-900">50 → 500 Scaling Strategy:</strong> Horizontal CPU OCR workers separated from GPU LLM inference (vLLM) so chat queries never block batch ingestion.
            </div>
          </div>
        </div>
      )}

      {subTab === 'icp_moat' && data.costOptimization && data.moatAndIcp && (
        <div className="space-y-6">
          {/* Headline Cost Savings Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 p-4">
              <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                <TrendingDown className="w-3.5 h-3.5 text-emerald-600" /> Production Cost / Packet
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                INR {data.costOptimization.headlineSavings.productionCostPerPacketInr.toFixed(2)}
              </div>
              <div className="text-[11px] text-slate-600 mt-1">
                -{data.costOptimization.headlineSavings.unitSavingsPct}% vs INR {data.costOptimization.headlineSavings.manualCostPerPacketInr.toFixed(2)} manual
              </div>
            </div>
            <div className="bg-white border border-slate-200 p-4">
              <div className="text-[11px] font-medium text-slate-500">Annualized 10-Centre Savings</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                INR {(data.costOptimization.headlineSavings.annualSavings10CentresInr / 100000).toFixed(2)}L / yr
              </div>
              <div className="text-[11px] text-slate-600 mt-1">
                ~INR {data.costOptimization.headlineSavings.monthlySavings10kInr.toLocaleString()} saved / month
              </div>
            </div>
            <div className="bg-white border border-slate-200 p-4">
              <div className="text-[11px] font-medium text-slate-500">Hardware Capex Payback</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {data.costOptimization.headlineSavings.paybackMonths} Months
              </div>
              <div className="text-[11px] text-slate-600 mt-1">
                Zero recurring seat or cloud OCR fees
              </div>
            </div>
            <div className="bg-white border border-slate-200 p-4">
              <div className="text-[11px] font-medium text-slate-500">Cloud API Fees Avoided</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                INR {(data.costOptimization.headlineSavings.annualCloudApiAvoidedInr / 100000).toFixed(2)}L / yr
              </div>
              <div className="text-[11px] text-slate-600 mt-1">
                8 open-source engines vs INR 1.20+/page APIs
              </div>
            </div>
          </div>

          {/* Cost Optimization Levers */}
          <div className="bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Cost Optimization Levers &amp; Engineering Savings</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                How KryptOCR reduces total cost of ownership by 76.4% while eliminating outbound cloud OCR fees.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {data.costOptimization.optimizationLevers.map((item) => (
                <div key={item.lever} className="border border-slate-200 bg-slate-50 p-4 flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-bold text-slate-900">{item.lever}</div>
                    <div className="text-[11px] font-mono font-semibold text-emerald-700 mt-1">{item.savingsImpact}</div>
                    <p className="text-xs text-slate-700 mt-2 leading-relaxed">{item.mechanism}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Competitive Moat & Market Differentiation */}
          <div className="bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  Competitive Moat vs. Available Market Solutions
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Side-by-side differentiation against Hyperscaler Cloud OCR, LLM Wrappers, Legacy Enterprise IDP, and DIY Scripts.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {data.moatAndIcp.moatPillars.map((m) => (
                <div key={m.title} className="border border-slate-200 p-3.5 bg-slate-50">
                  <div className="text-xs font-bold text-slate-900">{m.title}</div>
                  <p className="text-xs text-slate-700 mt-1.5 leading-relaxed">{m.detail}</p>
                </div>
              ))}
            </div>

            <div className="overflow-x-auto border border-slate-200">
              <table className="w-full text-xs text-left min-w-[780px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Capability</th>
                    <th className="py-2.5 px-3 font-bold text-slate-900 bg-emerald-50/70">KryptOCR Private AI</th>
                    <th className="py-2.5 px-3 font-semibold">Cloud OCR (Textract/DocAI)</th>
                    <th className="py-2.5 px-3 font-semibold">Cloud LLM Wrappers</th>
                    <th className="py-2.5 px-3 font-semibold">Legacy IDP (ABBYY/Kofax)</th>
                    <th className="py-2.5 px-3 font-semibold">DIY Scripts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.moatAndIcp.competitorMatrix.map((row) => (
                    <tr key={row.capability} className="align-top">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">{row.capability}</td>
                      <td className="py-2.5 px-3 font-semibold text-emerald-800 bg-emerald-50/40">{row.kryptocr}</td>
                      <td className="py-2.5 px-3 text-slate-700">{row.hyperscalers}</td>
                      <td className="py-2.5 px-3 text-slate-700">{row.llmWrappers}</td>
                      <td className="py-2.5 px-3 text-slate-700">{row.legacyIdp}</td>
                      <td className="py-2.5 px-3 text-slate-700">{row.diyScripts}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Multi-Industry ICP Playbooks */}
          <div className="bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Multi-Industry ICPs, End-User Pain Points &amp; KryptOCR Solutions
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Ready-to-deploy operational playbooks across 6 regulated Indian &amp; global document-heavy verticals. Jump straight into each workflow.
              </p>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {data.moatAndIcp.icpPlaybooks.map((icp) => (
                <div key={icp.id} className="border border-slate-200 bg-slate-50 p-4 flex flex-col justify-between space-y-3">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold text-slate-900">{icp.industry}</h3>
                        <div className="text-[11px] font-mono text-slate-500 mt-0.5">{icp.buyerPersona}</div>
                      </div>
                      <span className="text-[10px] font-mono bg-white border border-slate-200 px-2 py-0.5 text-slate-700">
                        {icp.volumeProfile}
                      </span>
                    </div>
                    <div className="text-xs text-slate-700">
                      <strong className="text-slate-900">End-User Pain Point:</strong> {icp.painPoint}
                    </div>
                    <div className="text-xs text-slate-700">
                      <strong className="text-slate-900">KryptOCR Workflow:</strong> {icp.kryptocrWorkflow}
                    </div>
                    <div className="text-xs text-emerald-800 bg-emerald-50/60 border border-emerald-200 p-2">
                      <strong>Market Advantage:</strong> {icp.competitiveWin}
                    </div>
                  </div>
                  {onOpenTab && (
                    <div className="pt-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => onOpenTab(icp.recommendedTab)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
                      >
                        {icp.ctaLabel} <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'scaling' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-900">
                Measured 50-Form Baseline &amp; 500 Forms/Day Load Projections
              </h2>
              <p className="text-xs text-slate-600">{data.scaling.measuredPrototype.runtimeNote}</p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-2">Batch Size</th>
                      <th className="py-2 px-2">Status</th>
                      <th className="py-2 px-2">Duration</th>
                      <th className="py-2 pl-2">Workers</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.scaling.scalingProjections.map((row) => (
                      <tr key={row.batchSize}>
                        <td className="py-2 pr-2 font-mono font-semibold">{row.batchSize} forms</td>
                        <td className="py-2 px-2">{row.status}</td>
                        <td className="py-2 px-2 font-mono tabular-nums">{row.totalTimeLabel}</td>
                        <td className="py-2 pl-2 text-slate-600">{row.workers}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="text-xs text-slate-700 pt-2 border-t border-slate-200 space-y-1.5">
                {data.scaling.hardwareSizing.minimumPoc && (
                  <div><strong>Minimum POC:</strong> {data.scaling.hardwareSizing.minimumPoc}</div>
                )}
                <div><strong>Pilot Hardware:</strong> {data.scaling.hardwareSizing.pilotHardware}</div>
                <div><strong>Production Hardware:</strong> {data.scaling.hardwareSizing.productionHardware}</div>
                {data.scaling.hardwareSizing.topologyComparison && (
                  <div><strong>Topology Note:</strong> {data.scaling.hardwareSizing.topologyComparison}</div>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-900">
                Full TCO Cost Per Form (INR) — Pilot vs. 500/Day Production
              </h2>
              <p className="text-xs text-slate-600">
                Manual baseline ~INR {data.scaling.costBreakdown.manualBaselineInr.toFixed(2)}/form. Optional external experiment API (~INR{' '}
                {data.scaling.costBreakdown.optionalCommercialApiExperimentInr?.toFixed(2) ?? '0.85'}/form) is disabled in production.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-2">Cost Component</th>
                      <th className="py-2 px-2 text-right">50/Day Pilot (INR)</th>
                      <th className="py-2 px-2 text-right">500/Day Prod (INR)</th>
                      <th className="py-2 pl-2 text-right">Behavior</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    <tr>
                      <td className="py-2 pr-2 font-sans">Hardware Amortisation (36 mo)</td>
                      <td className="py-2 px-2 text-right">{String(protoCost.hardwareAmortisation)}</td>
                      <td className="py-2 px-2 text-right">{String(prodCost.hardwareAmortisation)}</td>
                      <td className="py-2 pl-2 text-right font-sans text-slate-500">Fixed</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-2 font-sans">Electricity &amp; Cooling</td>
                      <td className="py-2 px-2 text-right">{String(protoCost.electricity)}</td>
                      <td className="py-2 px-2 text-right">{String(prodCost.electricity)}</td>
                      <td className="py-2 pl-2 text-right font-sans text-slate-500">Semi-variable</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-2 font-sans">NAS / MinIO Storage &amp; Backup</td>
                      <td className="py-2 px-2 text-right">{String(protoCost.storageAndBackup)}</td>
                      <td className="py-2 px-2 text-right">{String(prodCost.storageAndBackup)}</td>
                      <td className="py-2 pl-2 text-right font-sans text-slate-500">Variable</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-2 font-sans">Software Licensing</td>
                      <td className="py-2 px-2 text-right">0.00</td>
                      <td className="py-2 px-2 text-right">0.00</td>
                      <td className="py-2 pl-2 text-right font-sans text-slate-500">Apache/MIT</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-2 font-sans">Infra Maintenance &amp; Offline Ops</td>
                      <td className="py-2 px-2 text-right">{String(protoCost.maintenanceAndOps)}</td>
                      <td className="py-2 px-2 text-right">{String(prodCost.maintenanceAndOps)}</td>
                      <td className="py-2 pl-2 text-right font-sans text-slate-500">Fixed</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-2 font-sans">Human Exception Review Time</td>
                      <td className="py-2 px-2 text-right">{String(protoCost.humanReviewTime)}</td>
                      <td className="py-2 px-2 text-right">{String(prodCost.humanReviewTime)}</td>
                      <td className="py-2 pl-2 text-right font-sans text-slate-500">Variable</td>
                    </tr>
                    <tr className="bg-slate-50 font-bold text-slate-900">
                      <td className="py-2.5 pr-2 font-sans">Total Cost Per Form</td>
                      <td className="py-2.5 px-2 text-right">INR {String(protoCost.totalPerFormInr)}</td>
                      <td className="py-2.5 px-2 text-right text-emerald-700">INR {String(prodCost.totalPerFormInr)}</td>
                      <td className="py-2.5 pl-2 text-right font-sans">-76.4% vs Manual</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'decisions' && (
        <div className="space-y-6">
          {data.costOptimization?.architectureRationale && (
            <div className="bg-white border border-slate-200 p-4 sm:p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-3">
                Why Each Architectural Component Was Selected
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {data.costOptimization.architectureRationale.map((item) => (
                  <div key={item.component} className="border border-slate-200 p-4 bg-slate-50 space-y-1.5">
                    <div className="text-xs font-bold text-slate-900">{item.component}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      Rejected Alternatives: {item.alternativesRejected}
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed">{item.whySelected}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 p-4 sm:p-5">
            <h2 className="text-sm font-bold text-slate-900 mb-3">
              OCR Stack Trade-Off Comparison
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left min-w-[700px]">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3">Engine</th>
                    <th className="py-2 px-2">Accuracy Profile</th>
                    <th className="py-2 px-2">Speed</th>
                    <th className="py-2 px-2">Hardware</th>
                    <th className="py-2 px-2">Offline</th>
                    <th className="py-2 px-2">License</th>
                    <th className="py-2 pl-2">Engineering Verdict</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.decisions.ocrComparison.map((o) => (
                    <tr key={o.engine}>
                      <td className="py-2.5 pr-3 font-semibold text-slate-900">{o.engine}</td>
                      <td className="py-2.5 px-2">{o.accuracy}</td>
                      <td className="py-2.5 px-2 font-mono">{o.speed}</td>
                      <td className="py-2.5 px-2">{o.hardware}</td>
                      <td className="py-2.5 px-2">{o.offline}</td>
                      <td className="py-2.5 px-2 font-mono">{o.license}</td>
                      <td className="py-2.5 pl-2 font-medium text-slate-900">{o.verdict}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 p-4 sm:p-5">
            <h2 className="text-sm font-bold text-slate-900 mb-3">
              Platform Architecture Decisions &amp; Alternatives Evaluated
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {data.decisions.architectureComparisons.map((a) => (
                <div key={a.layer} className="border border-slate-200 p-4 bg-slate-50">
                  <div className="text-xs font-bold text-slate-900">{a.layer}: {a.chosen}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Alternatives: {a.alternatives}</div>
                  <p className="text-xs text-slate-700 mt-2">{a.rationale}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'compliance' && (
        <div className="space-y-6">
          {/* Live Automated Verification Suite (TEST-01..06) */}
          <div className="bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Live Automated Contract, ACL, Offline Guard &amp; RAG Verification Suite
                </h2>
                <p className="text-xs text-slate-600">
                  Executes TEST-01 (Excel 26-Col Contract), TEST-02 (50-Fixture SHA-256 Manifest), TEST-03 (Verhoeff Parity), TEST-04 (HTTP 403 Centre ACL), TEST-05 (DISABLE_EXTERNAL_AI + Sanitizer), TEST-06 (15-Q SQL/RAG Benchmark).
                </p>
              </div>
              <button
                onClick={handleRunAllTests}
                disabled={runningTests}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
                {runningTests ? 'Running Verification...' : 'Run Live Automated Tests'}
              </button>
            </div>

            {testSuite && (
              <div className="space-y-3">
                <div className="text-xs font-mono font-semibold text-slate-800">
                  Executed {testSuite.executedAt} · {testSuite.passedTests}/{testSuite.totalTests} Passed ({testSuite.failedTests} Failed)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {testSuite.tests.map((t) => (
                    <div
                      key={t.id}
                      className={`border p-3 text-xs ${
                        t.passed ? 'border-emerald-300 bg-emerald-50/40' : 'border-red-300 bg-red-50'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold">
                        <span>
                          {t.id} · {t.name}
                        </span>
                        <span className={t.passed ? 'text-emerald-700' : 'text-red-700'}>
                          {t.passed ? 'PASS' : 'FAIL'} ({t.durationMs} ms)
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-700 mt-1">{t.details}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 p-4 sm:p-5">
            <h2 className="text-sm font-bold text-slate-900 mb-3">
              Indian Regulatory Compliance Evidence Matrix
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left min-w-[740px]">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3">Framework &amp; Source</th>
                    <th className="py-2 px-2">Relevant Clause</th>
                    <th className="py-2 px-2">Implemented Technical Controls</th>
                    <th className="py-2 px-2">Operational Policy &amp; Owner</th>
                    <th className="py-2 px-2">Evidence &amp; Prototype Boundary</th>
                    <th className="py-2 pl-2">Remaining Gap (Checked)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.governance.complianceMatrix.map((c) => (
                    <tr key={c.framework} className="align-top">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-slate-900">{c.framework}</div>
                        {c.officialSource && <div className="text-[11px] text-slate-500">{c.officialSource}</div>}
                        {c.sourceVersionDate && <div className="text-[10px] font-mono text-slate-400">{c.sourceVersionDate}</div>}
                      </td>
                      <td className="py-2.5 px-2 text-[11px] text-slate-700">
                        <div>{c.relevantClause || 'Core controls'}</div>
                        {c.applicabilityAssumptions && (
                          <div className="text-slate-500 mt-1">{c.applicabilityAssumptions}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-2">{c.controlImplemented}</td>
                      <td className="py-2.5 px-2 text-[11px]">
                        <div>{c.operationalPolicy || 'Documented SOP'}</div>
                        {c.responsibleOwner && (
                          <div className="font-mono text-slate-500 mt-1">Owner: {c.responsibleOwner}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-[11px]">
                        {c.evidenceArtifact && <div className="font-mono text-slate-700">{c.evidenceArtifact}</div>}
                        <div className="text-amber-800 mt-1">{c.disclaimer}</div>
                      </td>
                      <td className="py-2.5 pl-2 text-[11px] text-slate-700">
                        <div>{c.remainingGap || c.remainingAuditEvidence}</div>
                        {c.lastCheckedDate && (
                          <div className="font-mono text-slate-400 mt-1">Checked: {c.lastCheckedDate}</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {data.governance.gapRegister && (
            <div className="bg-white border border-slate-200 p-4 sm:p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-3">Compliance &amp; Security Gap Register</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left min-w-[540px]">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2">Gap ID</th>
                      <th className="py-2">Area</th>
                      <th className="py-2">Action Item</th>
                      <th className="py-2">Target Window</th>
                      <th className="py-2">Owner</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.governance.gapRegister.map((g) => (
                      <tr key={g.id}>
                        <td className="py-2 font-mono font-semibold">{g.id}</td>
                        <td className="py-2">{g.area}</td>
                        <td className="py-2 text-slate-800">{g.item}</td>
                        <td className="py-2 font-mono">{g.targetDate}</td>
                        <td className="py-2 text-slate-600">{g.owner}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 p-4 sm:p-5">
            <h2 className="text-sm font-bold text-slate-900 mb-3">
              Platform Capability &amp; Verification Traceability Matrix
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3">Evaluation Metric</th>
                    <th className="py-2 px-2">Module</th>
                    <th className="py-2 px-2">Endpoint</th>
                    <th className="py-2 px-2">Verification Evidence</th>
                    <th className="py-2 pl-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.governance.traceabilityMatrix.map((t) => {
                    const cls =
                      t.status === 'Implemented and tested'
                        ? 'text-emerald-700'
                        : t.status === 'Blocked by environment or external dependency'
                          ? 'text-amber-700'
                          : 'text-slate-700';
                    return (
                      <tr key={t.req}>
                        <td className="py-2 pr-3 font-semibold text-slate-900">{t.req}</td>
                        <td className="py-2 px-2 font-mono">{t.module}</td>
                        <td className="py-2 px-2 font-mono">{t.api}</td>
                        <td className="py-2 px-2">{t.evidence}</td>
                        <td className={`py-2 pl-2 font-semibold ${cls}`}>{t.status}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'ops' && data.csoTeamAndOps && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 p-5">
            <h2 className="text-sm font-bold text-slate-900 mb-3">
              CSO Technical Leadership &amp; 3-Intern Ownership Matrix
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {data.csoTeamAndOps.teamPlan.map((member) => (
                <div key={member.role} className="border border-slate-200 p-4 bg-slate-50">
                  <div className="text-xs font-bold text-slate-900">{member.role}</div>
                  <ul className="mt-2 space-y-1 text-xs text-slate-700 list-disc pl-4">
                    {member.ownership.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-3">First 90-Day Execution Plan</h2>
              <div className="divide-y divide-slate-100 text-xs">
                {data.csoTeamAndOps.first90Days.map((d) => (
                  <div key={d.window} className="py-2.5 flex gap-3">
                    <span className="font-mono font-semibold text-slate-900 w-24 shrink-0">{d.window}</span>
                    <span className="text-slate-700">{d.focus}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 p-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 mb-2">12-Month Milestone Roadmap</h2>
                <div className="space-y-2 text-xs">
                  {data.csoTeamAndOps.roadmap12Months.map((m) => (
                    <div key={m.milestone} className="border border-slate-200 p-3 bg-slate-50">
                      <div className="font-semibold text-slate-900">{m.milestone}</div>
                      <div className="text-slate-700 mt-0.5">{m.scope}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-200 pt-3 text-xs space-y-1.5 text-slate-700">
                <h3 className="font-bold text-slate-900">Single-Command Unified Launcher (run.py)</h3>
                <pre className="font-mono text-[11px] bg-slate-900 text-slate-100 p-3 overflow-x-auto">
{`python3 run.py                   # Auto-install, build & launch full platform
python3 run.py --with-python-ocr # Auto-inject :8001 URLs & start PaddleOCR/EasyOCR/docTR sidecar
python3 run.py --with-all-ocr    # Also install Surya, Marker/olmOCR & Kraken handlers on :8001
python3 run.py --offline         # Enforce DISABLE_EXTERNAL_AI=true
python3 run.py --verify          # Boot, run 50-form batch & execute TEST-01..06`}
                </pre>
              </div>

              <div className="border-t border-slate-200 pt-3 text-xs space-y-1.5 text-slate-700">
                <h3 className="font-bold text-slate-900">Production Ops Runbooks (ITIL 4 / CMMI L2 Aligned)</h3>
                <div><strong>Backup / RPO / RTO:</strong> {data.csoTeamAndOps.opsRunbooks.backupRpoRto}</div>
                <div><strong>Monitoring:</strong> {data.csoTeamAndOps.opsRunbooks.monitoring}</div>
                <div>
                  <strong>Network Isolation Tiers:</strong>
                  <ul className="list-disc pl-4 mt-1 space-y-0.5">
                    {data.csoTeamAndOps.opsRunbooks.networkTiers.map((t, i) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                </div>
                <div className="text-[11px] text-slate-500 pt-1">{data.csoTeamAndOps.opsRunbooks.maturityNote}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'demo' && (
        <div className="bg-white border border-slate-200 p-4 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Film className="w-4 h-4 text-slate-700" />
                5-Minute Voiced End-to-End Product Walkthrough
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Full end-user journey recorded directly on the running platform with voice narration across all 9 modules, multi-engine OCR switching, HITL BBox verification, Gemini Studio, Daily Digests, and mobile responsiveness.
              </p>
            </div>
            <a
              href="/demo/kryptocr-5min-demo.mp4"
              download="KryptOCR_5Min_EndToEnd_Demo.mp4"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download 5-Min MP4
            </a>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 border border-slate-200 bg-slate-950 overflow-hidden">
              <video
                src="/demo/kryptocr-5min-demo.mp4"
                controls
                preload="metadata"
                className="w-full aspect-video bg-black"
              >
                Your browser does not support embedded MP4 playback. Use the Download button above.
              </video>
            </div>
            <div className="lg:col-span-4 border border-slate-200 bg-slate-50 p-4 space-y-2.5 text-xs">
              <div className="font-bold text-slate-900">Guided Chapters (5m+ End-User Tour)</div>
              <ol className="space-y-1.5 text-slate-700 font-mono text-[11px]">
                <li>01 · Batch Operations &amp; 50-Form Runner</li>
                <li>02 · Multi-Engine OCR Switch &amp; Failure Drilldown</li>
                <li>03 · Batch History, Sorting, Trends &amp; CSV/PDF</li>
                <li>04 · Accuracy Lab &amp; 26-Col Excel/Exceptions</li>
                <li>05 · Human Review Search &amp; Side-by-Side Modal</li>
                <li>06 · Private AI 15-Q Benchmark &amp; Gemini Studio</li>
                <li>07 · Daily Digest Alerts &amp; CERT-In Audit Trail</li>
                <li>08 · ICPs, Competitive Moat &amp; 76% TCO Savings</li>
                <li>09 · Mobile Drawer &amp; Responsive Walkthrough</li>
              </ol>
            </div>
          </div>
        </div>
      )}

      {subTab === 'docs' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 p-4 sm:p-5">
            <h2 className="text-sm font-bold text-slate-900 mb-2">Platform Architecture &amp; Approach Note</h2>
            <pre className="text-xs font-mono whitespace-pre-wrap text-slate-700 bg-slate-50 border border-slate-200 p-4 max-h-[540px] overflow-y-auto">
              {data.approachNoteMarkdown}
            </pre>
          </div>
          <div className="bg-white border border-slate-200 p-4 sm:p-5">
            <h2 className="text-sm font-bold text-slate-900 mb-2">OFFLINE_TEST.md (Network Egress Proof)</h2>
            <pre className="text-xs font-mono whitespace-pre-wrap text-slate-700 bg-slate-50 border border-slate-200 p-4 max-h-[540px] overflow-y-auto">
              {data.offlineTestMarkdown}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
