import crypto from 'crypto';
import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  ALLOWED_DL_TYPES,
  ALLOWED_EDUCATION,
  ALLOWED_GENDERS,
  ALLOWED_OWNER_DRIVER,
  ALLOWED_RELIGIONS,
  ALLOWED_ROLES,
  ALLOWED_VULNERABILITIES,
  EXCEL_26_COLUMNS,
  LOCATION_MASTER,
  MASTERS_METADATA,
  TRAINING_CENTRES,
  VALIDATION_POLICY,
} from './server/config/masters.ts';
import { evaluateAgainstGroundTruth } from './server/services/accuracyEvaluator.ts';
import {
  getLiveBatchProgress,
  isBatchRunning,
  retryFailedBatchForms,
  runFull50FormBatch,
} from './server/services/batchProcessor.ts';
import { buildCloudflareZipBuffer } from './server/services/cloudflareBundle.ts';
import { getDb } from './server/services/db.ts';
import {
  buildCentreDigestPayload,
  buildEmlFromDigestLog,
  DigestLogRow,
  dispatchDailyDigests,
  startDailyDigestScheduler,
} from './server/services/digestService.ts';
import {
  buildApproachNoteMarkdown,
  buildOfflineTestMarkdown,
  buildProductionDockerZipBuffer,
  getCompetitiveMoatAndIcpPlaybooks,
  getComplianceAndTraceability,
  getCostAndScalingModel,
  getCostOptimizationAndSavings,
  getCsoTeamAndOpsPlan,
  getTechDecisionComparisons,
} from './server/services/deliverablesBundle.ts';
import {
  generateAccuracyReportBuffer,
  generateExceptionReportBuffer,
  generateRefresherExcelBuffer,
} from './server/services/excelService.ts';
import {
  getLocalSidecarStatus,
  startLocalSidecarPreview,
  stopLocalSidecarPreview,
} from './server/services/localSidecarPreview.ts';
import {
  getOcrEnginesCatalog,
  OcrEngineId,
  runMultiEngineOcr,
} from './server/services/ocrAdapters.ts';
import {
  buildRagEvaluationReportMarkdown,
  executeHybridRagQuery,
  MANDATORY_15_QUESTIONS,
  run15QuestionBenchmark,
} from './server/services/ragEngine.ts';
import {
  ALLOWED_CHAT_MODELS,
  analyzeUploadedOfficeOrPdfDocument,
  CHAT_ROLE_SYSTEM_INSTRUCTIONS,
  runGeminiDecisionTriage,
  runGeminiMultiTurnChat,
} from './server/services/geminiStudio.ts';
import { generateBatchSummaryPdfBuffer } from './server/services/pdfSummaryService.ts';
import { runAutomatedVerificationSuite } from './server/services/testRunner.ts';
import { validateTraineeCrossDocument } from './server/services/validator.ts';
import {
  authenticateUser,
  destroySession,
  getProvisionedUsersCatalog,
  resolveRequestAcl,
} from './server/services/authService.ts';
import {
  getPlatformSettings,
  updatePlatformSettings,
} from './server/services/settingsService.ts';

const DOCS_DIR = path.resolve(process.cwd(), 'data', 'documents');
const PREPROC_DIR = path.resolve(process.cwd(), 'data', 'preprocessed');
const UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'uploads');

const upload = multer({
  dest: UPLOADS_DIR,
  limits: { fileSize: 10 * 1024 * 1024, files: 3 },
});

const docAnalyzeUpload = multer({
  dest: UPLOADS_DIR,
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
});

const CENTRE_RESTRICTED_ROLES = new Set([
  'Centre Operator',
  'Reviewer',
  'Centre Manager',
  'Centre Coordinator',
]);

const VALID_OCR_ENGINES = new Set<OcrEngineId>([
  'auto_router',
  'tesseract_local',
  'paddleocr_local',
  'easyocr_local',
  'doctr_local',
  'surya_local',
  'marker_olmocr_local',
  'kraken_local',
  'llmwhisperer_api',
  'gemini_vision_ocr',
]);

function resolveOcrEngine(raw: unknown, fallback: OcrEngineId = 'tesseract_local'): OcrEngineId {
  if (typeof raw === 'string' && VALID_OCR_ENGINES.has(raw as OcrEngineId)) {
    return raw as OcrEngineId;
  }
  return fallback;
}

function maskAadhaarInText(text: string): string {
  return text.replace(/\b(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})\b/g, 'XXXX-XXXX-$3');
}

function getRequestAcl(req: Request) {
  return resolveRequestAcl(req);
}

async function startServer() {
  const db = getDb();
  startDailyDigestScheduler();
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use((_req: Request, res: Response, next) => {
    const startNs = process.hrtime.bigint();
    const origWriteHead = res.writeHead.bind(res);
    res.writeHead = ((...args: unknown[]) => {
      if (!res.headersSent) {
        const durMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
        res.setHeader('Server-Timing', `app;dur=${durMs.toFixed(2)}`);
      }
      return origWriteHead(...(args as Parameters<typeof res.writeHead>));
    }) as typeof res.writeHead;
    next();
  });

  // Health & Masters
  app.get('/api/health', (_req: Request, res: Response) => {
    const counts = db.prepare('SELECT COUNT(*) as total FROM trainees').get() as { total: number };
    const disabledByEnv = process.env.DISABLE_EXTERNAL_AI === 'true';
    res.json({
      status: 'ok',
      runtime: 'Node.js + SQLite + Tesseract.js Local',
      traineesLoaded: counts.total,
      geminiExperimentAvailable: Boolean(process.env.GEMINI_API_KEY) && !disabledByEnv,
      externalAiInProduction: false,
      externalAiBlockedByEnv: disabledByEnv,
      mastersVersion: MASTERS_METADATA.version,
    });
  });

  app.get('/api/masters', (_req: Request, res: Response) => {
    res.json({
      columns26: EXCEL_26_COLUMNS,
      trainingCentres: TRAINING_CENTRES,
      locationsCount: LOCATION_MASTER.length,
      genders: ALLOWED_GENDERS,
      religions: ALLOWED_RELIGIONS,
      vulnerabilities: ALLOWED_VULNERABILITIES,
      education: ALLOWED_EDUCATION,
      ownerDriver: ALLOWED_OWNER_DRIVER,
      dlTypes: Object.keys(ALLOWED_DL_TYPES),
      mandatoryQuestions: MANDATORY_15_QUESTIONS,
      mastersMetadata: MASTERS_METADATA,
      allowedRoles: ALLOWED_ROLES,
      validationPolicy: VALIDATION_POLICY,
    });
  });

  app.get('/api/manifest', (_req: Request, res: Response) => {
    const manifestRows = db.prepare('SELECT * FROM fixture_manifest ORDER BY sr_no ASC').all();
    res.json({
      mastersVersion: MASTERS_METADATA.version,
      workloadConsistencyNote: MASTERS_METADATA.workloadConsistencyNote,
      totalFixtures: manifestRows.length,
      fixtures: manifestRows,
    });
  });

  // Authentication & Server Session Management
  app.post('/api/auth/login', (req: Request, res: Response) => {
    try {
      const { email, password } = req.body || {};
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }
      const clientIp = req.ip || req.socket.remoteAddress || '127.0.0.1';
      const result = authenticateUser(email, password, clientIp);
      res.json(result);
    } catch (err) {
      const msg = (err as Error).message;
      const status = msg.includes('RATE_LIMITED') ? 429 : 401;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const authHeader = req.headers['authorization'];
    let token = '';
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (typeof req.headers['x-session-token'] === 'string') {
      token = req.headers['x-session-token'].trim();
    }
    if (token) {
      destroySession(token);
    }
    res.json({ status: 'ok', message: 'Logged out successfully.' });
  });

  app.get('/api/auth/session', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    res.json({
      isAuthenticated: acl.isAuthenticated,
      isDemoMode: acl.isDemoMode,
      role: acl.role,
      centreScope: acl.scope,
      userEmail: acl.userEmail,
      userName: acl.userName,
    });
  });

  app.get('/api/auth/provisioned-catalog', (_req: Request, res: Response) => {
    res.json({ users: getProvisionedUsersCatalog() });
  });

  // Settings & Configuration Endpoints (SQLite Persisted)
  app.get('/api/settings', (_req: Request, res: Response) => {
    res.json(getPlatformSettings());
  });

  app.post('/api/settings', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    if (acl.role === 'Auditor' || acl.role === 'Reviewer') {
      res.status(403).json({
        error: `Forbidden: Role "${acl.role}" cannot modify platform configuration. Central Administrator or Manager required.`,
      });
      return;
    }
    try {
      const updated = updatePlatformSettings(req.body || {}, acl.userName || acl.role);
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Overview KPIs
  app.get('/api/overview', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    const centre = typeof req.query.centre === 'string' ? req.query.centre : 'All Centres';
    if (acl.isRestricted && (centre === 'All Centres' || centre !== acl.scope)) {
      res.status(403).json({
        error: `Forbidden: Role "${acl.role}" scoped to "${acl.scope}" cannot query "${centre}".`,
      });
      return;
    }
    const scoped = centre !== 'All Centres';
    const whereClause = scoped ? ' WHERE training_centre = ?' : '';
    const params = scoped ? [centre] : [];

    const summary = db
      .prepare(
        `SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN ekyc_status = 'Verified' THEN 1 ELSE 0 END) AS verified,
          SUM(CASE WHEN ekyc_status = 'Pending review' THEN 1 ELSE 0 END) AS pending,
          SUM(CASE WHEN ekyc_status = 'Failed' THEN 1 ELSE 0 END) AS failed,
          ROUND(AVG(overall_ocr_confidence), 1) AS avg_ocr_confidence,
          ROUND(AVG(processing_time_ms), 0) AS avg_processing_ms,
          SUM(CASE WHEN human_reviewed = 1 THEN 1 ELSE 0 END) AS human_reviewed_count
        FROM trainees${whereClause}`
      )
      .get(...params) as Record<string, number>;

    const byCentre = db
      .prepare(
        `SELECT training_centre,
          COUNT(*) AS total,
          SUM(CASE WHEN ekyc_status = 'Verified' THEN 1 ELSE 0 END) AS verified,
          SUM(CASE WHEN ekyc_status = 'Pending review' THEN 1 ELSE 0 END) AS pending,
          SUM(CASE WHEN ekyc_status = 'Failed' THEN 1 ELSE 0 END) AS failed
        FROM trainees GROUP BY training_centre ORDER BY training_centre`
      )
      .all();

    const exceptionCategories = db
      .prepare(
        `SELECT exception_category, severity, COUNT(*) AS count
         FROM validation_exceptions${scoped ? ' WHERE training_centre = ?' : ''}
         GROUP BY exception_category, severity ORDER BY count DESC`
      )
      .all(...params);

    const recentBatches = db
      .prepare('SELECT * FROM batch_jobs ORDER BY started_at DESC LIMIT 5')
      .all();

    res.json({
      summary,
      byCentre,
      exceptionCategories,
      recentBatches,
      liveProgress: getLiveBatchProgress(),
    });
  });

  // Batch Progress & Execution
  app.get('/api/batches/progress', (_req: Request, res: Response) => {
    res.json(getLiveBatchProgress());
  });

  app.get('/api/batches', (_req: Request, res: Response) => {
    const batches = db.prepare('SELECT * FROM batch_jobs ORDER BY started_at DESC').all() as Record<string, unknown>[];
    const docMetrics = db
      .prepare('SELECT * FROM batch_doc_metrics ORDER BY created_at ASC, doc_type ASC')
      .all() as {
      batch_id: string;
      doc_type: string;
      docs_processed: number;
      avg_ms: number;
      max_ms: number;
      min_ms: number;
      total_ms: number;
    }[];

    // Fallback synthesis from ocr_extractions if older batch_jobs lack batch_doc_metrics rows
    const metricsByBatch = new Map<string, typeof docMetrics>();
    for (const m of docMetrics) {
      const list = metricsByBatch.get(m.batch_id) || [];
      list.push(m);
      metricsByBatch.set(m.batch_id, list);
    }

    const fallbackAgg = db
      .prepare(`
        SELECT t.batch_id, o.doc_type,
               COUNT(*) AS docs_processed,
               ROUND(AVG(o.processing_ms), 1) AS avg_ms,
               MAX(o.processing_ms) AS max_ms,
               MIN(o.processing_ms) AS min_ms,
               SUM(o.processing_ms) AS total_ms
        FROM ocr_extractions o
        JOIN trainees t ON t.form_id = o.form_id
        GROUP BY t.batch_id, o.doc_type
      `)
      .all() as {
      batch_id: string;
      doc_type: string;
      docs_processed: number;
      avg_ms: number;
      max_ms: number;
      min_ms: number;
      total_ms: number;
    }[];

    for (const row of fallbackAgg) {
      if (!metricsByBatch.has(row.batch_id)) {
        metricsByBatch.set(row.batch_id, []);
      }
      const existing = metricsByBatch.get(row.batch_id)!;
      if (!existing.some((x) => x.doc_type === row.doc_type)) {
        existing.push(row);
      }
    }

    const enrichedBatches = batches.map((b) => {
      const bid = String(b.batch_id);
      return {
        ...b,
        docMetrics: metricsByBatch.get(bid) || [],
      };
    });

    res.json({ batches: enrichedBatches });
  });

  app.get('/api/batches/centre-trends', (_req: Request, res: Response) => {
    try {
      const rows = db.prepare(`
        SELECT b.batch_id, b.started_at, t.training_centre,
               COUNT(*) AS total,
               SUM(CASE WHEN t.ekyc_status = 'Verified' THEN 1 ELSE 0 END) AS verified
        FROM trainees t
        JOIN batch_jobs b ON b.batch_id = t.batch_id
        GROUP BY b.batch_id, t.training_centre
        ORDER BY b.started_at ASC
      `).all() as { batch_id: string; started_at: string; training_centre: string; total: number; verified: number }[];

      const map = new Map<string, Record<string, string | number>>();
      for (const r of rows) {
        const key = r.batch_id;
        let entry = map.get(key);
        if (!entry) {
          entry = {
            batchId: r.batch_id,
            date: r.started_at ? r.started_at.slice(5, 16).replace('T', ' ') : '2026-12-08',
          };
          map.set(key, entry);
        }
        const rate = r.total > 0 ? Math.round((r.verified / r.total) * 1000) / 10 : 0;
        entry[r.training_centre] = rate;
      }
      res.json({ trends: Array.from(map.values()) });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/batches/:batchId/export', async (req: Request, res: Response) => {
    const safeBatchId = String(req.params.batchId || 'LATEST').replace(/[^A-Za-z0-9_-]/g, '');
    const buf = await generateRefresherExcelBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="KryptOCR_Batch_${safeBatchId}.xlsx"`);
    res.send(buf);
  });

  app.get('/api/batches/:batchId/summary-pdf', async (req: Request, res: Response) => {
    try {
      const rawBatchId = String(req.params.batchId || '').trim();
      if (!rawBatchId) {
        res.status(400).json({ error: 'batchId is required.' });
        return;
      }
      const safeBatchId = rawBatchId.replace(/[^A-Za-z0-9_-]/g, '');
      const pdfBuf = await generateBatchSummaryPdfBuffer(rawBatchId);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="KryptOCR_Batch_Summary_${safeBatchId || 'BATCH'}.pdf"`
      );
      res.send(pdfBuf);
    } catch (err) {
      const msg = (err as Error).message;
      res.status(msg.includes('not found') ? 404 : 500).json({ error: msg });
    }
  });

  app.get('/api/batches/:batchId/summary-csv', (req: Request, res: Response) => {
    try {
      const rawBatchId = String(req.params.batchId || '').trim();
      if (!rawBatchId) {
        res.status(400).json({ error: 'batchId is required.' });
        return;
      }
      const batch = db.prepare('SELECT * FROM batch_jobs WHERE batch_id = ?').get(rawBatchId) as
        | {
            batch_id: string;
            source_type: string;
            ocr_engine?: string;
            retry_parent_batch_id?: string | null;
            worker_concurrency: number;
            status: string;
            total_forms: number;
            processed_forms: number;
            failed_jobs: number;
            total_duration_ms: number;
            avg_duration_ms: number;
            started_at: string;
            completed_at: string | null;
          }
        | undefined;
      if (!batch) {
        res.status(404).json({ error: `Batch ${rawBatchId} not found.` });
        return;
      }

      const statusCounts = db
        .prepare(
          `SELECT
            COUNT(*) AS trainees_in_batch,
            SUM(CASE WHEN ekyc_status = 'Verified' THEN 1 ELSE 0 END) AS verified_count,
            SUM(CASE WHEN ekyc_status = 'Pending review' THEN 1 ELSE 0 END) AS pending_count,
            SUM(CASE WHEN ekyc_status = 'Failed' THEN 1 ELSE 0 END) AS failed_count,
            ROUND(AVG(overall_ocr_confidence), 2) AS avg_ocr_confidence
           FROM trainees WHERE batch_id = ?`
        )
        .get(rawBatchId) as {
        trainees_in_batch: number;
        verified_count: number | null;
        pending_count: number | null;
        failed_count: number | null;
        avg_ocr_confidence: number | null;
      };

      let docMetrics = db
        .prepare('SELECT doc_type, docs_processed, avg_ms, min_ms, max_ms, total_ms FROM batch_doc_metrics WHERE batch_id = ? ORDER BY doc_type ASC')
        .all(rawBatchId) as {
        doc_type: string;
        docs_processed: number;
        avg_ms: number;
        min_ms: number;
        max_ms: number;
        total_ms: number;
      }[];

      if (docMetrics.length === 0) {
        docMetrics = db
          .prepare(
            `SELECT o.doc_type,
                    COUNT(*) AS docs_processed,
                    ROUND(AVG(o.processing_ms), 1) AS avg_ms,
                    MIN(o.processing_ms) AS min_ms,
                    MAX(o.processing_ms) AS max_ms,
                    SUM(o.processing_ms) AS total_ms
             FROM ocr_extractions o
             JOIN trainees t ON t.form_id = o.form_id
             WHERE t.batch_id = ?
             GROUP BY o.doc_type
             ORDER BY o.doc_type ASC`
          )
          .all(rawBatchId) as typeof docMetrics;
      }

      const exceptions = db
        .prepare(
          `SELECT v.form_id, v.training_centre, v.field_name, v.exception_category,
                  v.severity, v.validation_rule, v.review_status, v.reason
           FROM validation_exceptions v
           JOIN trainees t ON t.form_id = v.form_id
           WHERE t.batch_id = ?
           ORDER BY CASE v.severity WHEN 'Critical' THEN 0 ELSE 1 END, v.sr_no ASC`
        )
        .all(rawBatchId) as Record<string, unknown>[];

      const escCsv = (val: unknown): string => {
        const str = val === null || val === undefined ? '' : String(val);
        if (/[",\r\n]/.test(str)) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      };

      const successRatePct =
        batch.total_forms > 0 ? Math.round((batch.processed_forms / batch.total_forms) * 1000) / 10 : 0;

      const lines: string[] = [];
      lines.push('SECTION,METRIC,VALUE');
      const summaryRows: [string, string | number][] = [
        ['Batch ID', batch.batch_id],
        ['Status', batch.status],
        ['Source Type', batch.source_type],
        ['OCR Engine', batch.ocr_engine || 'tesseract_local'],
        ['Retry Parent Batch', batch.retry_parent_batch_id || 'None'],
        ['Worker Concurrency', batch.worker_concurrency],
        ['Total Forms', batch.total_forms],
        ['Processed Forms', batch.processed_forms],
        ['Failed Jobs', batch.failed_jobs],
        ['Completion Success Rate (%)', successRatePct],
        ['Total Duration (ms)', Math.round(batch.total_duration_ms || 0)],
        ['Avg Duration Per Form (ms)', Math.round(batch.avg_duration_ms || 0)],
        ['Trainees Matched in DB', statusCounts.trainees_in_batch || 0],
        ['eKYC Verified Count', statusCounts.verified_count || 0],
        ['eKYC Pending Review Count', statusCounts.pending_count || 0],
        ['eKYC Failed Count', statusCounts.failed_count || 0],
        ['Avg OCR Confidence (%)', statusCounts.avg_ocr_confidence ?? 0],
        ['Validation Exceptions Count', exceptions.length],
        ['Started At (UTC)', batch.started_at],
        ['Completed At (UTC)', batch.completed_at || 'In progress'],
        ['Exported At (UTC)', new Date().toISOString()],
      ];
      for (const [k, v] of summaryRows) {
        lines.push(['BATCH_SUMMARY', escCsv(k), escCsv(v)].join(','));
      }

      lines.push('');
      lines.push('DOCUMENT_LATENCY,Document Type,Docs Processed,Avg (ms),Min (ms),Max (ms),Total (ms)');
      for (const m of docMetrics) {
        lines.push(
          [
            'DOC_METRIC',
            escCsv(m.doc_type),
            escCsv(m.docs_processed),
            escCsv(Math.round(m.avg_ms || 0)),
            escCsv(Math.round(m.min_ms || 0)),
            escCsv(Math.round(m.max_ms || 0)),
            escCsv(Math.round(m.total_ms || 0)),
          ].join(',')
        );
      }

      lines.push('');
      lines.push(
        'EXCEPTION_LOG,Form ID,Training Centre,Field Name,Category,Severity,Validation Rule,Review Status,Reason'
      );
      for (const ex of exceptions) {
        lines.push(
          [
            'EXCEPTION',
            escCsv(ex.form_id),
            escCsv(ex.training_centre),
            escCsv(ex.field_name),
            escCsv(ex.exception_category),
            escCsv(ex.severity),
            escCsv(ex.validation_rule),
            escCsv(ex.review_status),
            escCsv(ex.reason),
          ].join(',')
        );
      }

      const safeBatchId = rawBatchId.replace(/[^A-Za-z0-9_-]/g, '');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="KryptOCR_Batch_Summary_${safeBatchId || 'BATCH'}.csv"`
      );
      res.send(lines.join('\r\n'));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/bench/run', (_req: Request, res: Response) => {
    const t0 = performance.now();
    const probeTimes: number[] = [];
    for (let i = 0; i < 8; i++) {
      const s = performance.now();
      db.prepare('SELECT COUNT(*) AS cnt FROM trainees').get();
      db.prepare('SELECT form_id, ekyc_status, overall_ocr_confidence FROM trainees LIMIT 50').all();
      probeTimes.push(performance.now() - s);
    }
    probeTimes.sort((a, b) => a - b);
    const p50DbMs = Math.round(probeTimes[Math.floor(probeTimes.length * 0.5)] * 100) / 100;
    const p95DbMs = Math.round(probeTimes[Math.min(probeTimes.length - 1, Math.floor(probeTimes.length * 0.95))] * 100) / 100;

    const latestBatch = db
      .prepare('SELECT * FROM batch_jobs ORDER BY started_at DESC LIMIT 1')
      .get() as
      | {
          batch_id: string;
          ocr_engine?: string;
          status: string;
          total_forms: number;
          processed_forms: number;
          total_duration_ms: number;
          avg_duration_ms: number;
        }
      | undefined;

    const docMetrics = latestBatch
      ? (db
          .prepare('SELECT * FROM batch_doc_metrics WHERE batch_id = ? ORDER BY doc_type ASC')
          .all(latestBatch.batch_id) as Record<string, unknown>[])
      : [];

    const accuracyStart = performance.now();
    const acc = evaluateAgainstGroundTruth();
    const accuracyEvalMs = Math.round((performance.now() - accuracyStart) * 100) / 100;

    const counts = db.prepare('SELECT COUNT(*) AS total FROM trainees').get() as { total: number };
    const batchesCount = db.prepare('SELECT COUNT(*) AS total FROM batch_jobs').get() as { total: number };
    const rssMb = Math.round((process.memoryUsage().rss / 1024 / 1024) * 10) / 10;

    res.json({
      measuredAt: new Date().toISOString(),
      traineesLoaded: counts.total,
      batchesRecorded: batchesCount.total,
      sqlitePragmas: { journalMode: 'WAL', synchronous: 'NORMAL', tempStore: 'MEMORY' },
      dbProbeLatency: { samples: probeTimes.length, p50Ms: p50DbMs, p95Ms: p95DbMs },
      accuracyEvalMs,
      fieldExactMatchPct: acc.fieldExactMatchPct,
      latestBatch: latestBatch
        ? {
            batchId: latestBatch.batch_id,
            ocrEngine: latestBatch.ocr_engine || 'tesseract_local',
            status: latestBatch.status,
            totalForms: latestBatch.total_forms,
            processedForms: latestBatch.processed_forms,
            totalDurationMs: latestBatch.total_duration_ms,
            avgDurationPerFormMs: latestBatch.avg_duration_ms,
            docsPerSec:
              latestBatch.total_duration_ms > 0
                ? Math.round(
                    ((latestBatch.total_forms * 3) / (latestBatch.total_duration_ms / 1000)) * 100
                  ) / 100
                : 0,
            docMetrics,
          }
        : null,
      rssMb,
      totalBenchmarkMs: Math.round((performance.now() - t0) * 100) / 100,
    });
  });

  app.post('/api/batches/run-50', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    if (acl.role === 'Auditor') {
      res.status(403).json({ error: 'Forbidden: Auditor role cannot start OCR batches.' });
      return;
    }
    try {
      const idempotencyKey =
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined;
      const ocrEngine = resolveOcrEngine(req.body?.ocrEngine, 'tesseract_local');
      if (!isBatchRunning()) {
        void runFull50FormBatch(idempotencyKey, ocrEngine).catch((err) => {
          console.error('Background 50-form batch error:', err);
        });
      }
      // Yield a tick so liveProgress reflects generating status
      setTimeout(() => {
        res.status(202).json(getLiveBatchProgress());
      }, 25);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/batches/retry-failed', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    if (acl.role === 'Auditor') {
      res.status(403).json({ error: 'Forbidden: Auditor role cannot trigger batch retries.' });
      return;
    }
    try {
      const parentBatchId =
        typeof req.body?.batchId === 'string' && req.body.batchId.trim()
          ? req.body.batchId.trim()
          : 'ALL';
      const includePending = Boolean(req.body?.includePending);
      const ocrEngine = resolveOcrEngine(req.body?.ocrEngine, 'tesseract_local');
      const requestedCentre =
        typeof req.body?.centreScope === 'string' && req.body.centreScope.trim()
          ? req.body.centreScope.trim()
          : acl.isRestricted
            ? acl.scope
            : 'All Centres';

      if (acl.isRestricted && requestedCentre !== acl.scope) {
        res.status(403).json({
          error: `Forbidden: Role "${acl.role}" scoped to "${acl.scope}" cannot retry "${requestedCentre}".`,
        });
        return;
      }

      if (!isBatchRunning()) {
        void retryFailedBatchForms({
          parentBatchId,
          includePending,
          centreScope: requestedCentre,
          idempotencyKey:
            typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
          ocrEngine,
        }).catch((err) => {
          console.error('Selective retry failed batch error:', err);
        });
      }
      setTimeout(() => {
        res.status(202).json(getLiveBatchProgress());
      }, 25);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/batches/retry-bulk', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    if (acl.role === 'Auditor') {
      res.status(403).json({ error: 'Forbidden: Auditor role cannot trigger bulk retries.' });
      return;
    }
    try {
      const batchIds = req.body?.batchIds;
      if (!Array.isArray(batchIds) || batchIds.length === 0) {
        res.status(400).json({ error: 'batchIds array is required.' });
        return;
      }
      const ocrEngine = resolveOcrEngine(req.body?.ocrEngine, 'tesseract_local');

      if (!isBatchRunning()) {
        (async () => {
          for (const bid of batchIds) {
            const cleanBid = String(bid || '').trim();
            if (!cleanBid) continue;
            try {
              await retryFailedBatchForms({
                parentBatchId: cleanBid,
                includePending: false,
                centreScope: acl.isRestricted ? acl.scope : 'All Centres',
                ocrEngine,
              });
            } catch (e) {
              console.error(`Bulk retry error for batch ${cleanBid}:`, e);
            }
          }
        })().catch((err) => {
          console.error('Background bulk retry execution error:', err);
        });
      }

      setTimeout(() => {
        res.status(202).json({
          status: 'queued',
          message: `Queued bulk retry for ${batchIds.length} batch(es) using OCR engine ${ocrEngine}.`,
          progress: getLiveBatchProgress(),
        });
      }, 25);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Training Centre Failure Root-Cause Drill-Down API
  app.get('/api/centres/:centre/failures', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    const centre = decodeURIComponent(String(req.params.centre || ''));
    if (acl.isRestricted && centre !== acl.scope) {
      res.status(403).json({
        error: `Forbidden: Role "${acl.role}" scoped to "${acl.scope}" cannot drill into "${centre}".`,
      });
      return;
    }

    const trainees = db
      .prepare(
        `SELECT sr_no, form_id, batch_id, training_centre, location, name, aadhaar_masked,
                aadhaar_verhoeff_valid, dob, gender, annual_income, contact_no,
                dl_no, dl_type, license_expiry_date, days_to_expiry, dependents,
                owner_driver, abha_no, email, ekyc_status, ekyc_remarks,
                has_aadhaar_doc, has_dl_doc, doc_quality, overall_ocr_confidence,
                processing_time_ms, human_reviewed, reviewer_id, reviewed_at
         FROM trainees
         WHERE training_centre = ? AND ekyc_status IN ('Failed', 'Pending review')
         ORDER BY CASE ekyc_status WHEN 'Failed' THEN 0 ELSE 1 END, sr_no ASC`
      )
      .all(centre) as Record<string, unknown>[];

    const exceptions = db
      .prepare(
        `SELECT * FROM validation_exceptions
         WHERE training_centre = ?
         ORDER BY CASE severity WHEN 'Critical' THEN 0 ELSE 1 END, sr_no ASC`
      )
      .all(centre) as Record<string, unknown>[];

    const rootCauseBreakdown = db
      .prepare(
        `SELECT exception_category, severity, COUNT(*) as count
         FROM validation_exceptions
         WHERE training_centre = ?
         GROUP BY exception_category, severity
         ORDER BY count DESC`
      )
      .all(centre);

    const exByForm = new Map<string, Record<string, unknown>[]>();
    for (const ex of exceptions) {
      const fId = String(ex.form_id);
      const list = exByForm.get(fId) || [];
      list.push(ex);
      exByForm.set(fId, list);
    }

    const records = trainees.map((t) => ({
      ...t,
      exceptions: exByForm.get(String(t.form_id)) || [],
    }));

    res.json({
      centre,
      totalFlagged: records.length,
      failedCount: records.filter((r: Record<string, unknown>) => r.ekyc_status === 'Failed').length,
      pendingCount: records.filter((r: Record<string, unknown>) => r.ekyc_status === 'Pending review').length,
      rootCauseBreakdown,
      records,
    });
  });

  // Multi-Engine OCR Catalog, Local Sidecar (:8001) Controls & Side-by-Side Engine Comparison
  app.get('/api/ocr/engines', async (_req: Request, res: Response) => {
    res.json({
      engines: getOcrEnginesCatalog(),
      externalAiBlockedByEnv: process.env.DISABLE_EXTERNAL_AI === 'true',
      sidecar: await getLocalSidecarStatus(),
    });
  });

  app.get('/api/ocr/sidecar/status', async (_req: Request, res: Response) => {
    res.json(await getLocalSidecarStatus());
  });

  app.post('/api/ocr/sidecar/start', async (_req: Request, res: Response) => {
    try {
      const started = await startLocalSidecarPreview();
      res.json({
        ...(await getLocalSidecarStatus()),
        startedMode: started.mode,
        engines: getOcrEnginesCatalog(),
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/ocr/sidecar/stop', async (_req: Request, res: Response) => {
    try {
      await stopLocalSidecarPreview();
      res.json({
        ...(await getLocalSidecarStatus()),
        engines: getOcrEnginesCatalog(),
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/ocr/benchmarks', (req: Request, res: Response) => {
    const formId = typeof req.query.formId === 'string' ? path.basename(req.query.formId.trim()) : '';
    const rows = formId
      ? db
          .prepare('SELECT * FROM ocr_benchmark_runs WHERE form_id = ? ORDER BY id DESC LIMIT 40')
          .all(formId)
      : db.prepare('SELECT * FROM ocr_benchmark_runs ORDER BY id DESC LIMIT 40').all();
    res.json({ benchmarks: rows });
  });

  app.post('/api/ocr/compare', async (req: Request, res: Response) => {
    try {
      const {
        formId,
        engines = [
          'tesseract_local',
          'auto_router',
          'paddleocr_local',
          'easyocr_local',
          'doctr_local',
          'surya_local',
          'marker_olmocr_local',
          'kraken_local',
        ],
        userAuthorizedExternalAi = false,
      } = req.body as {
        formId?: string;
        engines?: OcrEngineId[];
        userAuthorizedExternalAi?: boolean;
      };

      let safeFormId = formId ? path.basename(String(formId)) : 'DBS-2026-0001';
      let formImg = path.join(DOCS_DIR, `${safeFormId}_form.png`);
      if (!fs.existsSync(formImg)) {
        const firstRow = db.prepare('SELECT form_id FROM trainees ORDER BY sr_no ASC LIMIT 1').get() as
          | { form_id: string }
          | undefined;
        if (firstRow) {
          safeFormId = path.basename(firstRow.form_id);
          formImg = path.join(DOCS_DIR, `${safeFormId}_form.png`);
        }
      }
      if (!fs.existsSync(formImg)) {
        res.status(404).json({ error: `Document scan ${safeFormId}_form.png not found. Run 50-form batch first.` });
        return;
      }

      const nowIso = new Date().toISOString();
      const insertBench = db.prepare(`
        INSERT INTO ocr_benchmark_runs (
          form_id, engine_id, engine_label, doc_type, doc_confidence, processing_ms,
          extracted_fields_count, sample_fields_json, raw_preview_text, raw_markdown,
          status, error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const comparisons = [];
      for (const rawEng of Array.isArray(engines) ? engines : []) {
        const eng = resolveOcrEngine(rawEng, 'tesseract_local');
        try {
          const r = await runMultiEngineOcr({
            engineId: eng,
            imagePath: formImg,
            outName: `${safeFormId}_cmp_${eng}.png`,
            userAuthorizedExternalAi: Boolean(userAuthorizedExternalAi),
          });
          const sampleFields = {
            name: r.fields.name || '',
            aadhaar_no: maskAadhaarInText(r.fields.aadhaar_no || r.rawFields.aadhaar_no || ''),
            dob: r.fields.dob || '',
            dl_no: r.fields.dl_no || '',
            dl_type: r.fields.dl_type || '',
            license_expiry_date: r.fields.license_expiry_date || '',
            contact_no: r.fields.contact_no || '',
            annual_income: r.fields.annual_income || '',
          };
          const rawPreviewText = maskAadhaarInText(r.rawText || '').slice(0, 1400);
          const rawLayoutMarkdown = maskAadhaarInText(r.rawLayoutMarkdown || r.rawText || '').slice(0, 1800);

          insertBench.run(
            safeFormId,
            eng,
            r.engineLabel,
            r.docType,
            r.docConfidence,
            r.processingMs,
            Object.keys(r.fields).length,
            JSON.stringify(sampleFields),
            rawPreviewText,
            rawLayoutMarkdown,
            'ok',
            null,
            nowIso
          );

          comparisons.push({
            engineId: eng,
            engineLabel: r.engineLabel,
            status: 'ok',
            docType: r.docType,
            docConfidence: r.docConfidence,
            processingMs: r.processingMs,
            extractedFieldsCount: Object.keys(r.fields).length,
            bboxCount: r.bboxSummary.length,
            preprocessingProfile: r.preprocessingProfile,
            sampleFields,
            rawPreviewText,
            rawLayoutMarkdown,
            fallbackTrail: r.fallbackTrail,
          });
        } catch (err) {
          const errMsg = (err as Error).message;
          insertBench.run(
            safeFormId,
            eng,
            eng,
            'Unknown',
            0,
            0,
            0,
            '{}',
            '',
            '',
            'skipped_or_blocked',
            errMsg,
            nowIso
          );
          comparisons.push({
            engineId: eng,
            engineLabel: eng,
            status: 'skipped_or_blocked',
            error: errMsg,
          });
        }
      }

      res.json({ formId: safeFormId, comparisons });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/ocr/switch', async (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    const {
      formId,
      engineId = 'paddleocr_local',
      applyToRecord = false,
      userAuthorizedExternalAi = false,
      reviewerId = 'reviewer-ops-01',
    } = (req.body || {}) as {
      formId?: string;
      engineId?: string;
      applyToRecord?: boolean;
      userAuthorizedExternalAi?: boolean;
      reviewerId?: string;
    };

    if (!formId || typeof formId !== 'string') {
      res.status(400).json({ error: 'formId is required.' });
      return;
    }
    const safeFormId = path.basename(formId.trim());
    const trainee = db.prepare('SELECT * FROM trainees WHERE form_id = ?').get(safeFormId) as
      | Record<string, unknown>
      | undefined;
    if (!trainee) {
      res.status(404).json({ error: `Trainee ${safeFormId} not found.` });
      return;
    }
    if (acl.isRestricted && trainee.training_centre !== acl.scope) {
      res.status(403).json({
        error: `Forbidden: Record ${safeFormId} belongs to "${trainee.training_centre}", outside your "${acl.scope}" scope.`,
      });
      return;
    }
    if (applyToRecord && acl.role === 'Auditor') {
      res.status(403).json({
        error: 'Forbidden: Auditor role cannot modify trainee records.',
      });
      return;
    }

    const resolvedEngine = resolveOcrEngine(engineId, 'paddleocr_local');
    const formImg = path.join(DOCS_DIR, `${safeFormId}_form.png`);
    if (!fs.existsSync(formImg)) {
      res.status(404).json({ error: `Document scan ${safeFormId}_form.png not found.` });
      return;
    }

    try {
      const formRes = await runMultiEngineOcr({
        engineId: resolvedEngine,
        imagePath: formImg,
        outName: `${safeFormId}_sw_${resolvedEngine}_form.png`,
        scanHint: String(trainee.doc_quality || ''),
        userAuthorizedExternalAi: Boolean(userAuthorizedExternalAi),
      });

      let aadRes = null;
      let dlRes = null;
      if (applyToRecord) {
        const aadImg = path.join(DOCS_DIR, `${safeFormId}_aadhaar.png`);
        if (fs.existsSync(aadImg)) {
          aadRes = await runMultiEngineOcr({
            engineId: resolvedEngine,
            imagePath: aadImg,
            outName: `${safeFormId}_sw_${resolvedEngine}_aadhaar.png`,
            scanHint: String(trainee.doc_quality || ''),
            userAuthorizedExternalAi: Boolean(userAuthorizedExternalAi),
          });
        }
        const dlImg = path.join(DOCS_DIR, `${safeFormId}_dl.png`);
        if (fs.existsSync(dlImg)) {
          dlRes = await runMultiEngineOcr({
            engineId: resolvedEngine,
            imagePath: dlImg,
            outName: `${safeFormId}_sw_${resolvedEngine}_dl.png`,
            scanHint: String(trainee.doc_quality || ''),
            userAuthorizedExternalAi: Boolean(userAuthorizedExternalAi),
          });
        }
      }

      const nowIso = new Date().toISOString();
      const sampleFields = {
        name: formRes.fields.name || '',
        aadhaar_no: maskAadhaarInText(formRes.fields.aadhaar_no || formRes.rawFields.aadhaar_no || ''),
        dob: formRes.fields.dob || '',
        dl_no: formRes.fields.dl_no || '',
        dl_type: formRes.fields.dl_type || '',
        license_expiry_date: formRes.fields.license_expiry_date || '',
        contact_no: formRes.fields.contact_no || '',
        annual_income: formRes.fields.annual_income || '',
        gender: formRes.fields.gender || '',
        owner_driver: formRes.fields.owner_driver || '',
      };
      const rawPreviewText = maskAadhaarInText(formRes.rawText || '').slice(0, 1600);
      const rawLayoutMarkdown = maskAadhaarInText(
        formRes.rawLayoutMarkdown || formRes.rawText || ''
      ).slice(0, 2200);

      db.prepare(`
        INSERT INTO ocr_benchmark_runs (
          form_id, engine_id, engine_label, doc_type, doc_confidence, processing_ms,
          extracted_fields_count, sample_fields_json, raw_preview_text, raw_markdown,
          status, error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ok', NULL, ?)
      `).run(
        safeFormId,
        resolvedEngine,
        formRes.engineLabel,
        formRes.docType,
        formRes.docConfidence,
        formRes.processingMs,
        Object.keys(formRes.fields).length,
        JSON.stringify(sampleFields),
        rawPreviewText,
        rawLayoutMarkdown,
        nowIso
      );

      let updatedTrainee = trainee;
      if (applyToRecord) {
        const avgConf =
          Math.round(
            (([formRes.docConfidence, aadRes?.docConfidence, dlRes?.docConfidence].filter(
              (x): x is number => typeof x === 'number'
            ).reduce((a, b) => a + b, 0)) /
              (1 + (aadRes ? 1 : 0) + (dlRes ? 1 : 0))) *
              100
          ) / 100;

        const outcome = validateTraineeCrossDocument({
          srNo: Number(trainee.sr_no),
          formId: safeFormId,
          trainingCentre: String(trainee.training_centre),
          location: String(trainee.location),
          formFields: {
            ...formRes.fields,
            name: formRes.fields.name || String(trainee.name || ''),
            dob: formRes.fields.dob || String(trainee.dob || ''),
            dl_no: formRes.fields.dl_no || String(trainee.dl_no || ''),
            dl_type: formRes.fields.dl_type || String(trainee.dl_type || ''),
            license_expiry_date:
              formRes.fields.license_expiry_date || String(trainee.license_expiry_date || ''),
          },
          aadhaarFields: aadRes ? aadRes.fields : null,
          dlFields: dlRes ? dlRes.fields : null,
          fieldConfidences: formRes.fieldConfidences,
          overallOcrConfidence: avgConf,
          hasAadhaarDoc: Number(trainee.has_aadhaar_doc) === 1,
          hasDlDoc: Number(trainee.has_dl_doc) === 1,
          docQuality: String(trainee.doc_quality || 'clean'),
          existingAadhaarHashes: new Map(),
          existingDlNos: new Map(),
        });

        const rec = outcome.normalizedRecord;
        const buf = fs.readFileSync(formImg);
        const fileHash = crypto.createHash('sha256').update(buf).digest('hex');

        const txApply = db.transaction(() => {
          db.prepare(`
            INSERT INTO ocr_extractions (
              form_id, doc_type, source_doc_id, original_filename, file_size_bytes, file_hash_sha256,
              page_count, preprocessing_profile, image_path, preprocessed_path, raw_ocr_text,
              raw_ocr_value_json, normalized_value_json, accepted_value_json, extracted_json,
              field_confidences_json, bbox_summary_json, doc_confidence, classification_confidence,
              skew_angle, blur_score, ocr_engine, processing_ms, created_at
            ) VALUES (?, 'Refresher Form', ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            safeFormId,
            `${safeFormId}-DOC-SW-${resolvedEngine.toUpperCase()}`,
            `${safeFormId}_form.png`,
            buf.length,
            fileHash,
            formRes.preprocessingProfile,
            path.basename(formImg),
            path.basename(formRes.preprocessedPath),
            rawPreviewText,
            JSON.stringify(formRes.rawFields),
            JSON.stringify(formRes.fields),
            JSON.stringify(rec),
            JSON.stringify(formRes.fields),
            JSON.stringify(formRes.fieldConfidences),
            JSON.stringify(formRes.bboxSummary),
            formRes.docConfidence,
            formRes.classificationConfidence,
            formRes.skewAngle,
            formRes.contrastScore,
            formRes.engineLabel,
            formRes.processingMs,
            nowIso
          );

          db.prepare(`
            UPDATE trainees SET
              overall_ocr_confidence = ?, ekyc_status = ?, ekyc_remarks = ?,
              updated_at = ?
            WHERE form_id = ?
          `).run(
            avgConf,
            rec.ekyc_status,
            `Engine switched to ${formRes.engineLabel}: ${rec.ekyc_remarks}`,
            nowIso,
            safeFormId
          );

          db.prepare(`
            INSERT INTO audit_history (
              form_id, sr_no, field_name, original_ocr_value, original_confidence,
              corrected_value, reviewer_id, action_type, reason, previous_status, new_status, timestamp
            ) VALUES (?, ?, 'OCR_ENGINE_SWITCH', ?, ?, ?, ?, 'ocr_engine_switch', ?, ?, ?, ?)
          `).run(
            safeFormId,
            Number(trainee.sr_no),
            `${trainee.overall_ocr_confidence}% (${trainee.ekyc_status})`,
            Number(trainee.overall_ocr_confidence),
            `${avgConf}% via ${formRes.engineLabel} (${rec.ekyc_status})`,
            reviewerId,
            `Switched active OCR engine to ${formRes.engineLabel}`,
            String(trainee.ekyc_status),
            String(rec.ekyc_status),
            nowIso
          );
        });
        txApply();
        updatedTrainee = db.prepare('SELECT * FROM trainees WHERE form_id = ?').get(safeFormId) as Record<
          string,
          unknown
        >;
      }

      res.json({
        formId: safeFormId,
        engineId: resolvedEngine,
        engineLabel: formRes.engineLabel,
        status: 'ok',
        docType: formRes.docType,
        docConfidence: formRes.docConfidence,
        processingMs: formRes.processingMs,
        extractedFieldsCount: Object.keys(formRes.fields).length,
        bboxCount: formRes.bboxSummary.length,
        preprocessingProfile: formRes.preprocessingProfile,
        sampleFields,
        fields: formRes.fields,
        fieldConfidences: formRes.fieldConfidences,
        rawPreviewText,
        rawLayoutMarkdown,
        fallbackTrail: formRes.fallbackTrail,
        appliedToRecord: Boolean(applyToRecord),
        trainee: updatedTrainee,
      });
    } catch (err) {
      const msg = (err as Error).message;
      res.status(msg.includes('EXTERNAL_AI_') ? 403 : 400).json({ error: msg });
    }
  });

  // Real Custom Document Upload (Refresher Form + Optional Aadhaar + Optional DL) with Multi-Engine Routing
  app.post(
    '/api/batches/upload',
    upload.fields([
      { name: 'formImage', maxCount: 1 },
      { name: 'aadhaarImage', maxCount: 1 },
      { name: 'dlImage', maxCount: 1 },
    ]),
    async (req: Request, res: Response) => {
      try {
        const files = req.files as Record<string, Express.Multer.File[]> | undefined;
        const formFile = files?.formImage?.[0];
        if (!formFile) {
          res.status(400).json({ error: 'formImage is required.' });
          return;
        }

        const engineId = (
          typeof req.body?.ocrEngine === 'string' && req.body.ocrEngine ? req.body.ocrEngine : 'auto_router'
        ) as OcrEngineId;
        const userAuthorizedExternalAi =
          req.body?.userAuthorizedExternalAi === 'true' || req.body?.userAuthorizedExternalAi === true;

        const t0 = Date.now();
        const maxSr = db.prepare('SELECT COALESCE(MAX(sr_no), 0) AS m FROM trainees').get() as { m: number };
        const srNo = maxSr.m + 1;
        const formId = `DBS-UPL-${String(srNo).padStart(4, '0')}`;

        const formDest = path.join(DOCS_DIR, `${formId}_form.png`);
        fs.copyFileSync(formFile.path, formDest);
        fs.unlinkSync(formFile.path);
        const formOcr = await runMultiEngineOcr({
          engineId,
          imagePath: formDest,
          outName: `${formId}_form_pre.png`,
          userAuthorizedExternalAi,
        });

        let aadhaarOcr = null;
        const aadhaarFile = files?.aadhaarImage?.[0];
        if (aadhaarFile) {
          const aadDest = path.join(DOCS_DIR, `${formId}_aadhaar.png`);
          fs.copyFileSync(aadhaarFile.path, aadDest);
          fs.unlinkSync(aadhaarFile.path);
          aadhaarOcr = await runMultiEngineOcr({
            engineId,
            imagePath: aadDest,
            outName: `${formId}_aadhaar_pre.png`,
            userAuthorizedExternalAi,
          });
        }

        let dlOcr = null;
        const dlFile = files?.dlImage?.[0];
        if (dlFile) {
          const dlDest = path.join(DOCS_DIR, `${formId}_dl.png`);
          fs.copyFileSync(dlFile.path, dlDest);
          fs.unlinkSync(dlFile.path);
          dlOcr = await runMultiEngineOcr({
            engineId,
            imagePath: dlDest,
            outName: `${formId}_dl_pre.png`,
            userAuthorizedExternalAi,
          });
        }

        const existingTrainees = db
          .prepare('SELECT sr_no, aadhaar_hash, dl_no FROM trainees')
          .all() as { sr_no: number; aadhaar_hash: string; dl_no: string }[];
        const seenAadhaar = new Map(existingTrainees.map((t) => [t.aadhaar_hash, t.sr_no]));
        const seenDl = new Map(
          existingTrainees.map((t) => [t.dl_no.toUpperCase().replace(/[^A-Z0-9]/g, ''), t.sr_no])
        );

        const avgConf =
          Math.round(
            (([formOcr.docConfidence, aadhaarOcr?.docConfidence, dlOcr?.docConfidence].filter(
              (x): x is number => typeof x === 'number'
            ).reduce((a, b) => a + b, 0)) /
              (1 + (aadhaarOcr ? 1 : 0) + (dlOcr ? 1 : 0))) *
              100
          ) / 100;

        const chosenLoc = LOCATION_MASTER[0];
        const outcome = validateTraineeCrossDocument({
          srNo,
          formId,
          trainingCentre:
            typeof req.body?.trainingCentre === 'string' && req.body.trainingCentre
              ? req.body.trainingCentre
              : chosenLoc.centre,
          location: chosenLoc.location,
          formFields: formOcr.fields,
          aadhaarFields: aadhaarOcr ? aadhaarOcr.fields : null,
          dlFields: dlOcr ? dlOcr.fields : null,
          fieldConfidences: formOcr.fieldConfidences,
          overallOcrConfidence: avgConf,
          hasAadhaarDoc: Boolean(aadhaarOcr),
          hasDlDoc: Boolean(dlOcr),
          docQuality: 'uploaded_scan',
          existingAadhaarHashes: seenAadhaar,
          existingDlNos: seenDl,
        });

        const nowIso = new Date().toISOString();
        const rec = outcome.normalizedRecord;
        db.prepare(`
          INSERT INTO trainees (
            sr_no, form_id, batch_id, training_centre, location, name, aadhaar_masked, aadhaar_hash,
            aadhaar_verhoeff_valid, dob, gender, religion, vulnerability, annual_income, education,
            contact_no, assessment_date, dl_no, dl_type, license_expiry_date, days_to_expiry,
            dependents, owner_driver, abha_no, job_role, job_code, email, youtube, facebook, instagram,
            ekyc_status, ekyc_remarks, has_aadhaar_doc, has_dl_doc, doc_quality, overall_ocr_confidence,
            processing_time_ms, created_at, updated_at
          ) VALUES (
            @sr_no, @form_id, 'UPLOAD-LIVE', @training_centre, @location, @name, @aadhaar_masked, @aadhaar_hash,
            @aadhaar_verhoeff_valid, @dob, @gender, @religion, @vulnerability, @annual_income, @education,
            @contact_no, @assessment_date, @dl_no, @dl_type, @license_expiry_date, @days_to_expiry,
            @dependents, @owner_driver, @abha_no, @job_role, @job_code, @email, @youtube, @facebook, @instagram,
            @ekyc_status, @ekyc_remarks, @has_aadhaar_doc, @has_dl_doc, 'uploaded_scan', @overall_ocr_confidence,
            @processing_time_ms, @created_at, @updated_at
          )
        `).run({
          ...rec,
          has_aadhaar_doc: aadhaarOcr ? 1 : 0,
          has_dl_doc: dlOcr ? 1 : 0,
          overall_ocr_confidence: avgConf,
          processing_time_ms: Date.now() - t0,
          created_at: nowIso,
          updated_at: nowIso,
        });

        for (const ex of outcome.exceptions) {
          db.prepare(`
            INSERT INTO validation_exceptions (
              sr_no, form_id, training_centre, field_name, extracted_value_masked, validation_rule,
              confidence_score, exception_category, reason, severity, review_status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?)
          `).run(
            ex.srNo,
            ex.formId,
            ex.trainingCentre,
            ex.fieldName,
            ex.extractedValueMasked,
            ex.validationRule,
            ex.confidenceScore,
            ex.exceptionCategory,
            ex.reason,
            ex.severity,
            nowIso
          );
        }

        res.json({
          formId,
          srNo,
          status: rec.ekyc_status,
          remarks: rec.ekyc_remarks,
          ocrConfidence: avgConf,
          engineUsed: formOcr.engineLabel,
          fallbackTrail: formOcr.fallbackTrail,
          processingMs: Date.now() - t0,
        });
      } catch (err) {
        const msg = (err as Error).message;
        const code = msg.includes('EXTERNAL_AI_') ? 403 : 500;
        res.status(code).json({ error: msg });
      }
    }
  );

  // Trainees List & Detail (Masked Aadhaar Only + Backend Centre ACL)
  app.get('/api/trainees', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    const centre = typeof req.query.centre === 'string' ? req.query.centre : 'All Centres';
    if (acl.isRestricted && (centre === 'All Centres' || centre !== acl.scope)) {
      res.status(403).json({
        error: `Forbidden: Role "${acl.role}" scoped to "${acl.scope}" cannot access "${centre}".`,
      });
      return;
    }
    const status = typeof req.query.status === 'string' ? req.query.status : 'All';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (centre && centre !== 'All Centres') {
      conditions.push('training_centre = ?');
      params.push(centre);
    }
    if (status && status !== 'All') {
      conditions.push('ekyc_status = ?');
      params.push(status);
    }
    if (search) {
      conditions.push('(LOWER(name) LIKE ? OR LOWER(form_id) LIKE ? OR LOWER(location) LIKE ? OR LOWER(dl_no) LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }

    const where = conditions.length > 0 ? ` WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT sr_no, form_id, batch_id, training_centre, location, name, aadhaar_masked,
                aadhaar_verhoeff_valid, dob, gender, religion, vulnerability, annual_income,
                education, contact_no, assessment_date, dl_no, dl_type, license_expiry_date,
                days_to_expiry, dependents, owner_driver, abha_no, job_role, job_code,
                email, youtube, facebook, instagram, ekyc_status, ekyc_remarks,
                has_aadhaar_doc, has_dl_doc, doc_quality, overall_ocr_confidence,
                processing_time_ms, human_reviewed, reviewer_id, reviewed_at,
                assigned_reviewer, review_priority, sla_due_at
         FROM trainees${where} ORDER BY sr_no ASC`
      )
      .all(...params);

    res.json({ trainees: rows });
  });

  app.get('/api/trainees/:formId', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    const { formId } = req.params;
    const trainee = db.prepare('SELECT * FROM trainees WHERE form_id = ?').get(formId) as
      | Record<string, unknown>
      | undefined;
    if (!trainee) {
      res.status(404).json({ error: 'Trainee record not found' });
      return;
    }
    if (acl.isRestricted && trainee.training_centre !== acl.scope) {
      res.status(403).json({
        error: `Forbidden: Record ${formId} belongs to "${trainee.training_centre}", outside your "${acl.scope}" scope.`,
      });
      return;
    }
    const extractions = db
      .prepare('SELECT * FROM ocr_extractions WHERE form_id = ? ORDER BY id ASC')
      .all(formId);
    const exceptions = db
      .prepare('SELECT * FROM validation_exceptions WHERE form_id = ? ORDER BY id ASC')
      .all(formId);
    const auditLogs = db
      .prepare('SELECT * FROM audit_history WHERE form_id = ? ORDER BY id DESC')
      .all(formId);
    const savedAnnotations = db
      .prepare('SELECT * FROM review_annotations WHERE form_id = ? ORDER BY id ASC')
      .all(formId);

    res.json({ trainee, extractions, exceptions, auditLogs, savedAnnotations });
  });

  // Human-in-the-Loop Correction / Approval / Rejection / Reprocessing / Reviewer Assignment / Escalation
  app.post('/api/trainees/:formId/review', async (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    const { formId } = req.params;
    const {
      action,
      reviewerId = 'reviewer-ops-01',
      reason = 'Manual verification review',
      updates = {},
      ocrEngine = 'tesseract_local',
      userAuthorizedExternalAi = false,
      annotations = [],
    } = req.body as {
      action: 'correct_and_revalidate' | 'approve' | 'reject' | 'reprocess' | 'mark_na' | 'assign_reviewer' | 'escalate';
      reviewerId?: string;
      reason?: string;
      updates?: Record<string, string>;
      ocrEngine?: OcrEngineId;
      userAuthorizedExternalAi?: boolean;
      annotations?: {
        fieldKey?: string;
        docType?: string;
        xPct?: number;
        yPct?: number;
        wPct?: number;
        hPct?: number;
        label?: string;
      }[];
    };

    const trainee = db.prepare('SELECT * FROM trainees WHERE form_id = ?').get(formId) as
      | Record<string, unknown>
      | undefined;
    if (!trainee) {
      res.status(404).json({ error: 'Trainee record not found' });
      return;
    }
    if (acl.isRestricted && trainee.training_centre !== acl.scope) {
      res.status(403).json({
        error: `Forbidden: Cannot review ${formId} (${trainee.training_centre}) from "${acl.scope}".`,
      });
      return;
    }
    if (acl.role === 'Auditor') {
      res.status(403).json({
        error: 'Forbidden: Auditor role is strictly read-only and cannot modify trainee records.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const prevStatus = String(trainee.ekyc_status);

    if (action === 'assign_reviewer') {
      const assigned = typeof req.body?.assignedReviewer === 'string' ? req.body.assignedReviewer.trim() : reviewerId;
      const priority = typeof req.body?.priority === 'string' ? req.body.priority : 'Standard';
      db.prepare(`
        UPDATE trainees SET
          assigned_reviewer = ?,
          review_priority = ?,
          updated_at = ?
        WHERE form_id = ?
      `).run(assigned, priority, nowIso, formId);

      db.prepare(`
        INSERT INTO audit_history (
          form_id, sr_no, field_name, original_ocr_value, original_confidence,
          corrected_value, reviewer_id, action_type, reason, previous_status, new_status, timestamp
        ) VALUES (?, ?, 'ASSIGNED_REVIEWER', ?, ?, ?, ?, 'assign_reviewer', ?, ?, ?, ?)
      `).run(
        formId,
        Number(trainee.sr_no),
        String(trainee.assigned_reviewer || 'Unassigned'),
        Number(trainee.overall_ocr_confidence),
        `${assigned} (Priority: ${priority})`,
        reviewerId,
        reason || 'Reviewer assignment updated',
        prevStatus,
        prevStatus,
        nowIso
      );

      const updated = db.prepare('SELECT * FROM trainees WHERE form_id = ?').get(formId);
      res.json({ trainee: updated, newStatus: prevStatus, remarks: `Assigned to ${assigned}` });
      return;
    }

    if (action === 'escalate') {
      const note = typeof req.body?.escalationNote === 'string' ? req.body.escalationNote.trim() : reason;
      const nextRemarks = `Supervisor Escalation: ${note}`;
      db.prepare(`
        UPDATE trainees SET
          review_priority = 'High',
          ekyc_remarks = ?,
          updated_at = ?
        WHERE form_id = ?
      `).run(nextRemarks, nowIso, formId);

      db.prepare(`
        INSERT INTO audit_history (
          form_id, sr_no, field_name, original_ocr_value, original_confidence,
          corrected_value, reviewer_id, action_type, reason, previous_status, new_status, timestamp
        ) VALUES (?, ?, 'SUPERVISOR_ESCALATION', ?, ?, ?, ?, 'escalate', ?, ?, ?, ?)
      `).run(
        formId,
        Number(trainee.sr_no),
        String(trainee.ekyc_remarks),
        Number(trainee.overall_ocr_confidence),
        nextRemarks,
        reviewerId,
        reason || 'Escalated to Centre Manager for review',
        prevStatus,
        prevStatus,
        nowIso
      );

      const updated = db.prepare('SELECT * FROM trainees WHERE form_id = ?').get(formId);
      res.json({ trainee: updated, newStatus: prevStatus, remarks: nextRemarks });
      return;
    }
    const editableFields = [
      'name',
      'dob',
      'gender',
      'annual_income',
      'contact_no',
      'dl_no',
      'dl_type',
      'license_expiry_date',
      'dependents',
      'owner_driver',
      'abha_no',
      'email',
    ];

    const insertAudit = db.prepare(`
      INSERT INTO audit_history (
        form_id, sr_no, field_name, original_ocr_value, original_confidence,
        corrected_value, reviewer_id, action_type, reason, previous_status, new_status, timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const merged: Record<string, string> = {
      location: String(trainee.location ?? ''),
      name: String(trainee.name ?? ''),
      dob: String(trainee.dob ?? ''),
      gender: String(trainee.gender ?? ''),
      religion: String(trainee.religion ?? ''),
      vulnerability: String(trainee.vulnerability ?? ''),
      annual_income: trainee.annual_income !== null ? String(trainee.annual_income) : '',
      education: String(trainee.education ?? ''),
      contact_no: String(trainee.contact_no ?? ''),
      assessment_date: String(trainee.assessment_date ?? ''),
      dl_no: String(trainee.dl_no ?? ''),
      dl_type: String(trainee.dl_type ?? ''),
      license_expiry_date: String(trainee.license_expiry_date ?? ''),
      dependents: trainee.dependents !== null ? String(trainee.dependents) : '',
      owner_driver: String(trainee.owner_driver ?? ''),
      abha_no: String(trainee.abha_no ?? ''),
      email: String(trainee.email ?? ''),
      youtube: String(trainee.youtube ?? ''),
      facebook: String(trainee.facebook ?? ''),
      instagram: String(trainee.instagram ?? ''),
    };

    const changedEntries: [string, string, string][] = [];
    for (const key of editableFields) {
      if (typeof updates[key] === 'string' && updates[key].trim() !== merged[key]) {
        changedEntries.push([key, merged[key], updates[key].trim()]);
        merged[key] = updates[key].trim();
      }
    }

    let nextStatus = prevStatus;
    let nextRemarks = String(trainee.ekyc_remarks);

    if (action === 'reprocess') {
      const formImg = path.join(DOCS_DIR, `${formId}_form.png`);
      if (!fs.existsSync(formImg)) {
        res.status(404).json({ error: `Source scan file ${formId}_form.png not found for reprocessing.` });
        return;
      }
      let formRe;
      let aadRe = null;
      let dlRe = null;
      try {
        formRe = await runMultiEngineOcr({
          engineId: ocrEngine,
          imagePath: formImg,
          outName: `${formId}_form_pre_hc.png`,
          scanHint: String(trainee.doc_quality || ''),
          profile: 'high_contrast_threshold_v2',
          userAuthorizedExternalAi: Boolean(userAuthorizedExternalAi),
        });
        const aadImg = path.join(DOCS_DIR, `${formId}_aadhaar.png`);
        if (fs.existsSync(aadImg)) {
          aadRe = await runMultiEngineOcr({
            engineId: ocrEngine,
            imagePath: aadImg,
            outName: `${formId}_aadhaar_pre_hc.png`,
            scanHint: String(trainee.doc_quality || ''),
            profile: 'high_contrast_threshold_v2',
            userAuthorizedExternalAi: Boolean(userAuthorizedExternalAi),
          });
        }
        const dlImg = path.join(DOCS_DIR, `${formId}_dl.png`);
        if (fs.existsSync(dlImg)) {
          dlRe = await runMultiEngineOcr({
            engineId: ocrEngine,
            imagePath: dlImg,
            outName: `${formId}_dl_pre_hc.png`,
            scanHint: String(trainee.doc_quality || ''),
            profile: 'high_contrast_threshold_v2',
            userAuthorizedExternalAi: Boolean(userAuthorizedExternalAi),
          });
        }
      } catch (err) {
        const msg = (err as Error).message;
        res.status(msg.includes('EXTERNAL_AI_') ? 403 : 400).json({ error: msg });
        return;
      }

      const avgConf =
        Math.round(
          (([formRe.docConfidence, aadRe?.docConfidence, dlRe?.docConfidence].filter(
            (x): x is number => typeof x === 'number'
          ).reduce((a, b) => a + b, 0)) /
            (1 + (aadRe ? 1 : 0) + (dlRe ? 1 : 0))) *
            100
        ) / 100;

      const outcome = validateTraineeCrossDocument({
        srNo: Number(trainee.sr_no),
        formId: String(trainee.form_id),
        trainingCentre: String(trainee.training_centre),
        location: merged.location,
        formFields: { ...merged, ...formRe.fields },
        aadhaarFields: aadRe ? aadRe.fields : null,
        dlFields: dlRe ? dlRe.fields : null,
        fieldConfidences: formRe.fieldConfidences,
        overallOcrConfidence: avgConf,
        hasAadhaarDoc: Boolean(aadRe),
        hasDlDoc: Boolean(dlRe),
        docQuality: String(trainee.doc_quality),
        existingAadhaarHashes: new Map(),
        existingDlNos: new Map(),
      });

      const rec = outcome.normalizedRecord;
      const buf = fs.readFileSync(formImg);
      const fileHash = crypto.createHash('sha256').update(buf).digest('hex');

      const txRe = db.transaction(() => {
        db.prepare(`
          INSERT INTO ocr_extractions (
            form_id, doc_type, source_doc_id, original_filename, file_size_bytes, file_hash_sha256,
            page_count, preprocessing_profile, image_path, preprocessed_path, raw_ocr_text,
            raw_ocr_value_json, normalized_value_json, accepted_value_json, extracted_json,
            field_confidences_json, bbox_summary_json, doc_confidence, classification_confidence,
            skew_angle, blur_score, ocr_engine, processing_ms, created_at
          ) VALUES (?, 'Refresher Form', ?, ?, ?, ?, 1, 'high_contrast_threshold_v2', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          formId,
          `${formId}-DOC-FORM-HC`,
          `${formId}_form.png`,
          buf.length,
          fileHash,
          path.basename(formImg),
          path.basename(formRe.preprocessedPath),
          formRe.rawText,
          JSON.stringify(formRe.rawFields),
          JSON.stringify(formRe.fields),
          JSON.stringify(rec),
          JSON.stringify(formRe.fields),
          JSON.stringify(formRe.fieldConfidences),
          JSON.stringify(formRe.bboxSummary),
          formRe.docConfidence,
          formRe.classificationConfidence,
          formRe.skewAngle,
          formRe.contrastScore,
          formRe.engineLabel,
          formRe.processingMs,
          nowIso
        );

        db.prepare(`
          UPDATE trainees SET
            overall_ocr_confidence = ?, ekyc_status = ?, ekyc_remarks = ?,
            human_reviewed = 1, reviewer_id = ?, reviewed_at = ?, updated_at = ?
          WHERE form_id = ?
        `).run(avgConf, rec.ekyc_status, `Reprocessed (${formRe.engineLabel}): ${rec.ekyc_remarks}`, reviewerId, nowIso, nowIso, formId);

        insertAudit.run(
          formId,
          Number(trainee.sr_no),
          'OCR_REPROCESS',
          `${trainee.overall_ocr_confidence}% (${prevStatus})`,
          Number(trainee.overall_ocr_confidence),
          `${avgConf}% via ${formRe.engineLabel} (${rec.ekyc_status})`,
          reviewerId,
          'reprocess',
          reason || `Reprocessing requested with ${formRe.engineLabel}`,
          prevStatus,
          rec.ekyc_status,
          nowIso
        );
      });
      txRe();

      const updated = db.prepare('SELECT * FROM trainees WHERE form_id = ?').get(formId);
      res.json({ trainee: updated, newStatus: rec.ekyc_status, remarks: rec.ekyc_remarks, engineUsed: formRe.engineLabel });
      return;
    }

    if (action === 'mark_na') {
      const optFields = ['abha_no', 'email', 'youtube', 'facebook', 'instagram'] as const;
      for (const optKey of optFields) {
        if (merged[optKey]) {
          changedEntries.push([optKey, merged[optKey], 'NA (Cleared by Reviewer)']);
          merged[optKey] = '';
        }
      }
      nextRemarks = `Optional noisy fields marked N/A by ${reviewerId}: ${reason}`;
    } else if (action === 'approve') {
      nextStatus = 'Verified';
      nextRemarks = `Manually approved by ${reviewerId}: ${reason}`;
    } else if (action === 'reject') {
      nextStatus = 'Failed';
      nextRemarks = `Rejected by ${reviewerId}: ${reason}`;
    } else if (action === 'correct_and_revalidate') {
      const outcome = validateTraineeCrossDocument({
        srNo: Number(trainee.sr_no),
        formId: String(trainee.form_id),
        trainingCentre: String(trainee.training_centre),
        location: merged.location,
        formFields: merged,
        aadhaarFields: Number(trainee.has_aadhaar_doc) ? { name: merged.name, dob: merged.dob } : null,
        dlFields: Number(trainee.has_dl_doc)
          ? {
              name: merged.name,
              dob: merged.dob,
              dl_no: merged.dl_no,
              dl_type: merged.dl_type,
              license_expiry_date: merged.license_expiry_date,
            }
          : null,
        fieldConfidences: {},
        overallOcrConfidence: Math.max(96, Number(trainee.overall_ocr_confidence)),
        hasAadhaarDoc: Number(trainee.has_aadhaar_doc) === 1,
        hasDlDoc: Number(trainee.has_dl_doc) === 1,
        docQuality: String(trainee.doc_quality),
        existingAadhaarHashes: new Map(),
        existingDlNos: new Map(),
      });

      const criticalEx = outcome.exceptions.filter(
        (e) => e.fieldName !== 'Aadhaar no' && e.severity === 'Critical'
      );
      if (Number(trainee.aadhaar_verhoeff_valid) === 0) {
        criticalEx.push({
          srNo: Number(trainee.sr_no),
          formId: String(trainee.form_id),
          trainingCentre: String(trainee.training_centre),
          fieldName: 'Aadhaar no',
          extractedValueMasked: String(trainee.aadhaar_masked),
          validationRule: 'Verhoeff Checksum',
          confidenceScore: 100,
          exceptionCategory: 'Invalid Aadhaar checksum',
          reason: `Masked Aadhaar ${trainee.aadhaar_masked} remains invalid Verhoeff checksum`,
          severity: 'Critical',
        });
      }

      const warnEx = outcome.exceptions.filter(
        (e) => e.fieldName !== 'Aadhaar no' && e.severity === 'Warning'
      );

      nextStatus = criticalEx.length > 0 ? 'Failed' : warnEx.length > 0 ? 'Pending review' : 'Verified';
      nextRemarks =
        criticalEx.length === 0 && warnEx.length === 0
          ? `Corrected & Verified by ${reviewerId}: ${reason}`
          : [...criticalEx, ...warnEx].map((e) => e.reason).join('; ');
    }

    const tx = db.transaction(() => {
      db.prepare(`
        UPDATE trainees SET
          name = ?, dob = ?, gender = ?, annual_income = ?, contact_no = ?,
          dl_no = ?, dl_type = ?, license_expiry_date = ?, dependents = ?,
          owner_driver = ?, abha_no = ?, email = ?, ekyc_status = ?, ekyc_remarks = ?,
          human_reviewed = 1, reviewer_id = ?, reviewed_at = ?, updated_at = ?
        WHERE form_id = ?
      `).run(
        merged.name,
        merged.dob,
        merged.gender,
        merged.annual_income ? Number(merged.annual_income) : null,
        merged.contact_no,
        merged.dl_no,
        merged.dl_type,
        merged.license_expiry_date,
        merged.dependents ? Number(merged.dependents) : null,
        merged.owner_driver,
        merged.abha_no || null,
        merged.email || null,
        nextStatus,
        nextRemarks,
        reviewerId,
        nowIso,
        nowIso,
        formId
      );

      if (changedEntries.length === 0) {
        insertAudit.run(
          formId,
          Number(trainee.sr_no),
          'RECORD_DECISION',
          prevStatus,
          Number(trainee.overall_ocr_confidence),
          nextStatus,
          reviewerId,
          action,
          reason,
          prevStatus,
          nextStatus,
          nowIso
        );
      } else {
        for (const [fName, oldVal, newVal] of changedEntries) {
          insertAudit.run(
            formId,
            Number(trainee.sr_no),
            fName,
            oldVal,
            Number(trainee.overall_ocr_confidence),
            newVal,
            reviewerId,
            action,
            reason,
            prevStatus,
            nextStatus,
            nowIso
          );
        }
      }

      if (nextStatus === 'Verified') {
        db.prepare(`
          UPDATE validation_exceptions
          SET review_status = 'Resolved', reviewer_decision = ?, resolved_at = ?
          WHERE form_id = ?
        `).run(`${action} by ${reviewerId}`, nowIso, formId);
      } else {
        db.prepare(`
          UPDATE validation_exceptions
          SET review_status = ?, reviewer_decision = ?
          WHERE form_id = ?
        `).run(action === 'reject' ? 'Rejected' : 'Reviewed', `${action} by ${reviewerId}`, formId);
      }

      if (Array.isArray(annotations) && annotations.length > 0) {
        const insertAnno = db.prepare(`
          INSERT INTO review_annotations
            (form_id, doc_type, field_key, x_pct, y_pct, w_pct, h_pct, label, reviewer_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const a of annotations) {
          insertAnno.run(
            formId,
            String(a.docType || 'Refresher Form'),
            String(a.fieldKey || 'name'),
            Number(a.xPct || 0),
            Number(a.yPct || 0),
            Number(a.wPct || 0),
            Number(a.hPct || 0),
            String(a.label || a.fieldKey || 'FIELD'),
            reviewerId,
            nowIso
          );
        }
      }
    });
    tx();

    const updated = db.prepare('SELECT * FROM trainees WHERE form_id = ?').get(formId);
    res.json({ trainee: updated, newStatus: nextStatus, remarks: nextRemarks });
  });

  // Strictly confined document preview endpoint (prevents path traversal)
  app.get('/api/documents/image/:filename', (req: Request, res: Response) => {
    const filename = path.basename(String(req.params.filename || ''));
    const candidateDoc = path.resolve(DOCS_DIR, filename);
    const candidatePre = path.resolve(PREPROC_DIR, filename);

    if (candidateDoc.startsWith(DOCS_DIR + path.sep) && fs.existsSync(candidateDoc)) {
      res.sendFile(candidateDoc);
      return;
    }
    if (candidatePre.startsWith(PREPROC_DIR + path.sep) && fs.existsSync(candidatePre)) {
      res.sendFile(candidatePre);
      return;
    }
    res.status(404).json({ error: 'Document image not found' });
  });

  // Ground-Truth Accuracy Lab
  app.get('/api/accuracy', (_req: Request, res: Response) => {
    res.json(evaluateAgainstGroundTruth());
  });

  // Exception Report JSON (with Backend Centre ACL)
  app.get('/api/exceptions', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    const centre = typeof req.query.centre === 'string' ? req.query.centre : 'All Centres';
    if (acl.isRestricted && (centre === 'All Centres' || centre !== acl.scope)) {
      res.status(403).json({
        error: `Forbidden: Role "${acl.role}" scoped to "${acl.scope}" cannot query exceptions for "${centre}".`,
      });
      return;
    }
    const where = centre !== 'All Centres' ? ' WHERE training_centre = ?' : '';
    const params = centre !== 'All Centres' ? [centre] : [];

    const exceptions = db
      .prepare(`SELECT * FROM validation_exceptions${where} ORDER BY sr_no ASC, id ASC`)
      .all(...params);
    const auditHistory = db.prepare('SELECT * FROM audit_history ORDER BY id DESC LIMIT 100').all();

    res.json({ exceptions, auditHistory });
  });

  // Hybrid SQL + RAG Query & 15-Question Benchmark
  app.post('/api/rag/query', async (req: Request, res: Response) => {
    try {
      const {
        question,
        userRole = 'Central Administrator',
        centreScope = 'All Centres',
        useGeminiExperiment = false,
        userAuthorizedExternalAi = false,
        experimentFixtureId,
      } = req.body || {};
      if (!question || typeof question !== 'string') {
        res.status(400).json({ error: 'question string is required' });
        return;
      }
      const result = await executeHybridRagQuery({
        question,
        userRole,
        centreScope,
        useGeminiExperiment: Boolean(useGeminiExperiment),
        userAuthorizedExternalAi: Boolean(userAuthorizedExternalAi),
        experimentFixtureId,
      });
      res.json(result);
    } catch (err) {
      const msg = (err as Error).message;
      const status = msg.includes('RBAC_SCOPE_REQUIRED') || msg.includes('EXTERNAL_AI_') ? 403 : 500;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/rag/benchmark', async (_req: Request, res: Response) => {
    try {
      const results = await run15QuestionBenchmark();
      res.json({
        totalQuestions: results.length,
        passedQuestions: results.filter((r) => r.verifiedPass).length,
        results,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/rag/logs', (_req: Request, res: Response) => {
    const logs = db.prepare('SELECT * FROM rag_query_logs ORDER BY id DESC LIMIT 50').all();
    const experimentLogs = db.prepare('SELECT * FROM experiment_logs ORDER BY id DESC LIMIT 50').all();
    res.json({ logs, experimentLogs });
  });

  // Gemini AI Studio Capabilities (Multi-Turn Chat, Decisions Triage, Document Analysis)
  app.get('/api/gemini/capabilities', (_req: Request, res: Response) => {
    const disabledByEnv = process.env.DISABLE_EXTERNAL_AI === 'true';
    const hasKey = Boolean(process.env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY.startsWith('MY_'));
    res.json({
      geminiAvailable: hasKey && !disabledByEnv,
      externalAiBlockedByEnv: disabledByEnv,
      models: Array.from(ALLOWED_CHAT_MODELS),
      rolePresets: Object.keys(CHAT_ROLE_SYSTEM_INSTRUCTIONS),
      decisionsModel: 'gemini-decision-1',
      docAnalysisModel: 'gemini-4-hydrogen',
    });
  });

  app.post('/api/gemini/chat', async (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    try {
      const {
        messages,
        rolePreset = 'Compliance Auditor',
        modelId = 'gemini-4-hydrogen',
        centreScope = 'All Centres',
        userAuthorizedExternalAi = false,
      } = (req.body || {}) as {
        messages?: { role: 'user' | 'model'; text: string }[];
        rolePreset?: string;
        modelId?: string;
        centreScope?: string;
        userAuthorizedExternalAi?: boolean;
      };

      const effectiveScope = acl.isRestricted ? acl.scope : centreScope;
      if (acl.isRestricted && centreScope !== 'All Centres' && centreScope !== acl.scope) {
        res.status(403).json({
          error: `Forbidden: Role "${acl.role}" scoped to "${acl.scope}" cannot query "${centreScope}".`,
        });
        return;
      }

      const result = await runGeminiMultiTurnChat({
        messages: Array.isArray(messages) ? messages : [],
        rolePreset,
        modelId,
        centreScope: effectiveScope,
        userAuthorizedExternalAi: Boolean(userAuthorizedExternalAi),
      });
      res.json(result);
    } catch (err) {
      const msg = (err as Error).message;
      const status = msg.includes('EXTERNAL_AI_')
        ? 403
        : msg.includes('VALIDATION_ERROR') || msg.includes('GEMINI_KEY_MISSING')
          ? 400
          : 502;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/gemini/decide', async (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    try {
      const {
        formId,
        customInput,
        userAuthorizedExternalAi = false,
      } = (req.body || {}) as {
        formId?: string;
        customInput?: string;
        userAuthorizedExternalAi?: boolean;
      };

      if (formId) {
        const trainee = db
          .prepare('SELECT training_centre FROM trainees WHERE form_id = ?')
          .get(formId) as { training_centre: string } | undefined;
        if (!trainee) {
          res.status(404).json({ error: `Trainee ${formId} not found.` });
          return;
        }
        if (acl.isRestricted && trainee.training_centre !== acl.scope) {
          res.status(403).json({
            error: `Forbidden: Record ${formId} belongs to "${trainee.training_centre}", outside your "${acl.scope}" scope.`,
          });
          return;
        }
      }

      const result = await runGeminiDecisionTriage({
        formId: formId?.trim() || undefined,
        customInput,
        userAuthorizedExternalAi: Boolean(userAuthorizedExternalAi),
      });
      res.json(result);
    } catch (err) {
      const msg = (err as Error).message;
      const status = msg.includes('EXTERNAL_AI_')
        ? 403
        : msg.includes('GEMINI_KEY_MISSING') || msg.includes('Provide either')
          ? 400
          : 502;
      res.status(status).json({ error: msg });
    }
  });

  const DOC_MIME_BY_EXT: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.csv': 'text/csv',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
  };

  app.post(
    '/api/gemini/analyze-document',
    docAnalyzeUpload.single('file'),
    async (req: Request, res: Response) => {
      const file = req.file;
      try {
        if (!file) {
          res.status(400).json({ error: 'No file uploaded. Attach a .pdf, .docx, .xlsx, or .pptx file.' });
          return;
        }
        const ext = path.extname(file.originalname || '').toLowerCase();
        const canonicalMime = DOC_MIME_BY_EXT[ext];
        if (!canonicalMime) {
          res.status(400).json({
            error: `Unsupported file type "${ext || 'unknown'}". Allowed: .pdf, .docx, .xlsx, .pptx, .csv, .png, .jpg.`,
          });
          return;
        }

        const userAuthorizedExternalAi =
          req.body?.userAuthorizedExternalAi === true ||
          req.body?.userAuthorizedExternalAi === 'true';
        const question =
          typeof req.body?.question === 'string'
            ? req.body.question
            : 'Summarize key points and extract structured data.';

        const result = await analyzeUploadedOfficeOrPdfDocument({
          filePath: file.path,
          originalName: path.basename(file.originalname || `upload${ext}`),
          mimeType: canonicalMime,
          sizeBytes: file.size,
          question,
          userAuthorizedExternalAi,
        });
        res.json(result);
      } catch (err) {
        const msg = (err as Error).message;
        const status = msg.includes('EXTERNAL_AI_')
          ? 403
          : msg.includes('GEMINI_KEY_MISSING')
            ? 400
            : 502;
        res.status(status).json({ error: msg });
      } finally {
        if (file?.path && fs.existsSync(file.path)) {
          fs.unlinkSync(file.path);
        }
      }
    }
  );

  // Daily Digest Automation API (Centre Manager Summaries & Exception Logs)
  app.get('/api/digests', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    const centreParam = typeof req.query.centre === 'string' ? req.query.centre : 'All Centres';
    if (acl.isRestricted && (centreParam === 'All Centres' || centreParam !== acl.scope)) {
      res.status(403).json({
        error: `Forbidden: Role "${acl.role}" scoped to "${acl.scope}" cannot view digests for "${centreParam}".`,
      });
      return;
    }

    const configs = acl.isRestricted
      ? db.prepare('SELECT * FROM daily_digest_configs WHERE centre_name = ? ORDER BY id ASC').all(acl.scope)
      : db.prepare('SELECT * FROM daily_digest_configs ORDER BY id ASC').all();
    const logs = acl.isRestricted
      ? db.prepare('SELECT * FROM daily_digest_logs WHERE centre_name = ? ORDER BY id DESC LIMIT 50').all(acl.scope)
      : db.prepare('SELECT * FROM daily_digest_logs ORDER BY id DESC LIMIT 50').all();
    const livePreview = buildCentreDigestPayload(acl.isRestricted ? acl.scope : centreParam);

    res.json({
      configs,
      logs,
      livePreview,
      externalAiBlocked: process.env.DISABLE_EXTERNAL_AI === 'true',
      smtpConfigured: Boolean(process.env.DIGEST_WEBHOOK_URL),
    });
  });

  app.post('/api/digests/configs', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    if (acl.role === 'Auditor') {
      res.status(403).json({ error: 'Forbidden: Auditor role cannot modify digest configurations.' });
      return;
    }
    const { centreName, managerName, managerEmail, scheduleTime = '08:30', includeCriticalOnly = false } =
      req.body || {};
    if (!centreName || !managerName || !managerEmail) {
      res.status(400).json({ error: 'centreName, managerName, and managerEmail are required.' });
      return;
    }
    if (acl.isRestricted && centreName !== acl.scope) {
      res.status(403).json({ error: `Forbidden: Cannot configure digests outside "${acl.scope}".` });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO daily_digest_configs
        (centre_name, manager_name, manager_email, schedule_time, enabled, include_critical_only, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?, ?)
      ON CONFLICT(centre_name, manager_email) DO UPDATE SET
        manager_name = excluded.manager_name,
        schedule_time = excluded.schedule_time,
        include_critical_only = excluded.include_critical_only,
        enabled = 1,
        updated_at = excluded.updated_at
    `).run(
      String(centreName).trim(),
      String(managerName).trim(),
      String(managerEmail).trim(),
      String(scheduleTime).trim(),
      includeCriticalOnly ? 1 : 0,
      now,
      now
    );
    const configs = db.prepare('SELECT * FROM daily_digest_configs ORDER BY id ASC').all();
    res.json({ configs });
  });

  app.patch('/api/digests/configs/:id', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    if (acl.role === 'Auditor') {
      res.status(403).json({ error: 'Forbidden: Auditor role cannot modify digest configurations.' });
      return;
    }
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM daily_digest_configs WHERE id = ?').get(id) as
      | { centre_name: string; enabled: number; include_critical_only: number; schedule_time: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Digest config not found.' });
      return;
    }
    if (acl.isRestricted && existing.centre_name !== acl.scope) {
      res.status(403).json({ error: `Forbidden: Cannot edit config for "${existing.centre_name}".` });
      return;
    }
    const nextEnabled = typeof req.body?.enabled === 'boolean' ? (req.body.enabled ? 1 : 0) : existing.enabled;
    const nextCritical =
      typeof req.body?.includeCriticalOnly === 'boolean'
        ? req.body.includeCriticalOnly
          ? 1
          : 0
        : existing.include_critical_only;
    const nextTime =
      typeof req.body?.scheduleTime === 'string' && req.body.scheduleTime.trim()
        ? req.body.scheduleTime.trim()
        : existing.schedule_time;
    db.prepare(
      'UPDATE daily_digest_configs SET enabled = ?, include_critical_only = ?, schedule_time = ?, updated_at = ? WHERE id = ?'
    ).run(nextEnabled, nextCritical, nextTime, new Date().toISOString(), id);
    res.json({ ok: true });
  });

  app.delete('/api/digests/configs/:id', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    if (acl.role === 'Auditor') {
      res.status(403).json({ error: 'Forbidden: Auditor role cannot delete digest configurations.' });
      return;
    }
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM daily_digest_configs WHERE id = ?').get(id) as
      | { centre_name: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Digest config not found.' });
      return;
    }
    if (acl.isRestricted && existing.centre_name !== acl.scope) {
      res.status(403).json({ error: `Forbidden: Cannot delete config for "${existing.centre_name}".` });
      return;
    }
    db.prepare('DELETE FROM daily_digest_configs WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  app.post('/api/digests/send', async (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    if (acl.role === 'Auditor') {
      res.status(403).json({ error: 'Forbidden: Auditor role cannot send digests.' });
      return;
    }
    const configId = typeof req.body?.configId === 'number' ? req.body.configId : undefined;
    const centreName =
      typeof req.body?.centreName === 'string' && req.body.centreName.trim()
        ? req.body.centreName.trim()
        : acl.isRestricted
          ? acl.scope
          : undefined;
    if (acl.isRestricted && centreName && centreName !== acl.scope) {
      res.status(403).json({ error: `Forbidden: Scoped to "${acl.scope}".` });
      return;
    }
    const sent = await dispatchDailyDigests({ configId, centreName });
    res.json({ dispatchedCount: sent.length, logs: sent });
  });

  app.get('/api/digests/logs/:id/eml', (req: Request, res: Response) => {
    const acl = getRequestAcl(req);
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM daily_digest_logs WHERE id = ?').get(id) as
      | DigestLogRow
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Digest log not found.' });
      return;
    }
    if (acl.isRestricted && row.centre_name !== acl.scope) {
      res.status(403).json({ error: `Forbidden: Log belongs to "${row.centre_name}".` });
      return;
    }
    const eml = buildEmlFromDigestLog(row);
    const safeCentre = row.centre_name.replace(/[^A-Za-z0-9_-]/g, '_');
    res.setHeader('Content-Type', 'message/rfc822; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="KryptOCR_Digest_${safeCentre}_${row.digest_date}.eml"`
    );
    res.send(eml);
  });

  // Automated Verification Test Suite (TEST-01..TEST-06)
  app.get('/api/tests/run-all', async (req: Request, res: Response) => {
    try {
      const port = Number(process.env.PORT || 3000);
      const baseUrl = `http://127.0.0.1:${port}`;
      const suite = await runAutomatedVerificationSuite(baseUrl);
      res.json(suite);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // CSO Deliverables & Architecture API
  app.get('/api/deliverables', (_req: Request, res: Response) => {
    res.json({
      scaling: getCostAndScalingModel(),
      decisions: getTechDecisionComparisons(),
      governance: getComplianceAndTraceability(),
      csoTeamAndOps: getCsoTeamAndOpsPlan(),
      costOptimization: getCostOptimizationAndSavings(),
      moatAndIcp: getCompetitiveMoatAndIcpPlaybooks(),
      approachNoteMarkdown: buildApproachNoteMarkdown(),
      offlineTestMarkdown: buildOfflineTestMarkdown(),
    });
  });

  // File Downloads (26-Col Excel, Exception Report, Accuracy Report, Approach Note, Offline Test, RAG Report, Docker Zip, Cloudflare Zip)
  app.get('/api/export/excel', async (_req: Request, res: Response) => {
    const buf = await generateRefresherExcelBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="KryptOCR_Refresher_Output_50.xlsx"');
    res.send(buf);
  });

  app.get('/api/export/exceptions', async (_req: Request, res: Response) => {
    const buf = await generateExceptionReportBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="KryptOCR_Exception_Report.xlsx"');
    res.send(buf);
  });

  app.get('/api/export/accuracy', async (_req: Request, res: Response) => {
    const buf = await generateAccuracyReportBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="KryptOCR_Ground_Truth_Accuracy.xlsx"');
    res.send(buf);
  });

  app.get('/api/export/approach-note', (_req: Request, res: Response) => {
    const md = buildApproachNoteMarkdown();
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="KryptOCR_CSO_Approach_Note.md"');
    res.send(md);
  });

  app.get('/api/export/brd-prd', (_req: Request, res: Response) => {
    try {
      const brdPath = path.resolve(process.cwd(), 'BRD_PRD.md');
      const md = fs.existsSync(brdPath) ? fs.readFileSync(brdPath, 'utf8') : '# BRD & PRD Not Found';
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="KryptOCR_BRD_PRD.md"');
      res.send(md);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/export/offline-test', (_req: Request, res: Response) => {
    const md = buildOfflineTestMarkdown();
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="OFFLINE_TEST.md"');
    res.send(md);
  });

  app.get('/api/export/rag-report', async (_req: Request, res: Response) => {
    const md = await buildRagEvaluationReportMarkdown();
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="KryptOCR_RAG_15Q_Evaluation_Report.md"');
    res.send(md);
  });

  app.get('/api/export/docker-bundle', async (_req: Request, res: Response) => {
    const zipBuf = await buildProductionDockerZipBuffer();
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="kryptocr-private-ai-offline-bundle.zip"');
    res.send(zipBuf);
  });

  app.get('/api/export/cloudflare-bundle', async (_req: Request, res: Response) => {
    const zipBuf = await buildCloudflareZipBuffer();
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="kryptocr-cloudflare-app.zip"');
    res.send(zipBuf);
  });

  // Swagger / OpenAPI Documentation
  app.get('/api/openapi.json', (_req: Request, res: Response) => {
    res.json({
      openapi: '3.0.3',
      info: {
        title: 'KryptOCR Private AI & Document Intelligence API',
        version: '1.0.0',
        description:
          'Offline-capable IDP, cross-document eKYC verification, 26-column Excel generation, and hybrid SQL + RAG API.',
      },
      paths: {
        '/api/health': { get: { summary: 'System health & offline mode check' } },
        '/api/batches': { get: { summary: 'List historical batches with per-doc latency breakdown' } },
        '/api/batches/{batchId}/summary-pdf': { get: { summary: 'Download executive PDF summary of batch statistics and error logs' } },
        '/api/batches/{batchId}/summary-csv': { get: { summary: 'Download CSV summary statistics, latency breakdown, and exception logs for a specific batch' } },
        '/api/bench/run': { get: { summary: 'Run server-side SQLite/throughput benchmark probe' } },
        '/api/batches/run-50': { post: { summary: 'Generate & process 50 synthetic trainee document sets with selectable OCR engine' } },
        '/api/batches/retry-failed': { post: { summary: 'Selectively retry failed/pending records with chosen OCR engine' } },
        '/api/batches/upload': { post: { summary: 'Upload custom scanned refresher packet for local OCR' } },
        '/api/centres/{centre}/failures': { get: { summary: 'Centre-scoped failed/pending root-cause breakdown' } },
        '/api/ocr/engines': { get: { summary: 'List available local sidecar & external OCR engines' } },
        '/api/ocr/compare': { post: { summary: 'Run multi-engine OCR comparison and persist benchmark runs' } },
        '/api/ocr/switch': { post: { summary: 'Switch active OCR engine for a trainee scan and optionally apply to DB' } },
        '/api/ocr/benchmarks': { get: { summary: 'Read persisted OCR engine comparison/switch runs' } },
        '/api/digests': { get: { summary: 'List daily digest schedules, dispatch logs, and live preview' } },
        '/api/digests/send': { post: { summary: 'Trigger immediate daily digest generation & outbox dispatch' } },
        '/api/trainees': { get: { summary: 'List processed trainee records (masked Aadhaar)' } },
        '/api/trainees/{formId}/review': { post: { summary: 'Submit auditable HITL correction/approval/bbox annotations' } },
        '/api/accuracy': { get: { summary: 'Evaluate OCR extractions against isolated ground truth' } },
        '/api/rag/query': { post: { summary: 'Execute centre-scoped hybrid SQL + semantic RAG query' } },
        '/api/rag/benchmark': { post: { summary: 'Run 15 mandatory test questions against live DB' } },
        '/api/gemini/capabilities': { get: { summary: 'List Gemini Studio models, role presets, and availability' } },
        '/api/gemini/chat': { post: { summary: 'Multi-turn Gemini chatbot with role presets and model selection' } },
        '/api/gemini/decide': { post: { summary: 'Calibrated Gemini Decisions API triage & severity scoring (gemini-decision-1)' } },
        '/api/gemini/analyze-document': { post: { summary: 'Upload PDF/DOCX/XLSX/PPTX document for grounded Gemini analysis' } },
        '/api/export/excel': { get: { summary: 'Download exact 26-column Excel workbook' } },
        '/api/export/exceptions': { get: { summary: 'Download Exception Report (.xlsx)' } },
        '/api/export/docker-bundle': { get: { summary: 'Download FastAPI/Postgres/Docker offline production bundle' } },
      },
    });
  });

  app.get('/api/docs', (_req: Request, res: Response) => {
    res.type('html').send(`<!doctype html><html><head><title>KryptOCR API Docs</title>
      <style>body{font-family:sans-serif;max-width:860px;margin:40px auto;padding:0 20px;color:#0f172a}
      code{background:#f1f5f9;padding:2px 6px;border-radius:4px}pre{background:#f8fafc;border:1px solid #e2e8f0;padding:14px;overflow:auto}</style>
      </head><body><h1>KryptOCR Private AI & Document Intelligence — OpenAPI</h1>
      <p>Machine-readable schema available at <a href="/api/openapi.json">/api/openapi.json</a>.</p>
      <ul>
        <li><code>POST /api/batches/run-50</code> — Run 50-form synthetic OCR + validation batch (selectable engine)</li>
        <li><code>POST /api/batches/retry-failed</code> — Selective retry of failed/pending records</li>
        <li><code>GET /api/batches/:batchId/summary-pdf</code> — Download PDF summary of batch stats and error logs</li>
        <li><code>GET /api/batches/:batchId/summary-csv</code> — Export CSV summary statistics, doc latencies, and exceptions</li>
        <li><code>GET /api/bench/run</code> — Live server latency, throughput, and RSS memory benchmark</li>
        <li><code>POST /api/ocr/switch</code> — Switch OCR engine on a trainee document (Tesseract, PaddleOCR, EasyOCR, docTR, Surya, Marker, Kraken)</li>
        <li><code>POST /api/ocr/compare</code> — Multi-engine side-by-side benchmark persisted to SQLite</li>
        <li><code>GET /api/centres/:centre/failures</code> — Centre failure root-cause drill-down</li>
        <li><code>GET /api/digests</code> &amp; <code>POST /api/digests/send</code> — Daily Digest automation &amp; .eml export</li>
        <li><code>POST /api/batches/upload</code> — Upload custom scanned form/Aadhaar/DL images</li>
        <li><code>GET /api/trainees</code> — Query masked trainee records (search by ID/name/DL/location)</li>
        <li><code>POST /api/trainees/:formId/review</code> — Human-in-the-loop correction, bbox annotations &amp; audit trail</li>
        <li><code>GET /api/accuracy</code> — Isolated Ground-Truth CER/WER/F1 report</li>
        <li><code>POST /api/rag/query</code> — Hybrid allowlisted SQL + semantic RAG query</li>
        <li><code>POST /api/rag/benchmark</code> — Run 15 mandatory test questions</li>
        <li><code>POST /api/gemini/chat</code>, <code>POST /api/gemini/decide</code>, <code>POST /api/gemini/analyze-document</code> — Opt-in Gemini AI Studio endpoints</li>
        <li><code>GET /api/export/excel</code> — Download exact 26-column Excel workbook</li>
        <li><code>GET /api/export/exceptions</code> — Download Exception Report</li>
        <li><code>GET /api/export/docker-bundle</code> — Download FastAPI + PostgreSQL + Docker offline bundle</li>
      </ul></body></html>`);
  });

  // Ensure unknown /api/* requests return JSON 404 instead of Vite SPA HTML fallback
  app.use('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Vite Dev Middleware or Static Production Dist
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  if (process.env.DISABLE_AUTO_SIDECAR !== 'true') {
    try {
      const sc = await startLocalSidecarPreview();
      console.log(`Local HTTP OCR Sidecar active at ${sc.url} (${sc.mode}) -> 6 endpoint vars injected`);
    } catch (err) {
      console.warn('Local HTTP OCR Sidecar skipped:', (err as Error).message);
    }
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KryptOCR Private AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
