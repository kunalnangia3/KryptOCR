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
import { getLiveBatchProgress, isBatchRunning, runFull50FormBatch } from './server/services/batchProcessor.ts';
import { buildCloudflareZipBuffer } from './server/services/cloudflareBundle.ts';
import { getDb } from './server/services/db.ts';
import {
  buildApproachNoteMarkdown,
  buildOfflineTestMarkdown,
  buildProductionDockerZipBuffer,
  getComplianceAndTraceability,
  getCostAndScalingModel,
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
import { runAutomatedVerificationSuite } from './server/services/testRunner.ts';
import { validateTraineeCrossDocument } from './server/services/validator.ts';

const DOCS_DIR = path.resolve(process.cwd(), 'data', 'documents');
const PREPROC_DIR = path.resolve(process.cwd(), 'data', 'preprocessed');
const UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'uploads');

const upload = multer({
  dest: UPLOADS_DIR,
  limits: { fileSize: 10 * 1024 * 1024, files: 3 },
});

const CENTRE_RESTRICTED_ROLES = new Set([
  'Centre Operator',
  'Reviewer',
  'Centre Manager',
  'Centre Coordinator',
]);

function getRequestAcl(req: Request) {
  const role =
    typeof req.headers['x-user-role'] === 'string' && req.headers['x-user-role'].trim()
      ? req.headers['x-user-role'].trim()
      : 'Central Administrator';
  const scope =
    typeof req.headers['x-centre-scope'] === 'string' && req.headers['x-centre-scope'].trim()
      ? req.headers['x-centre-scope'].trim()
      : 'All Centres';
  return {
    role,
    scope,
    isRestricted: CENTRE_RESTRICTED_ROLES.has(role),
  };
}

async function startServer() {
  const db = getDb();
  const app = express();
  app.use(express.json({ limit: '2mb' }));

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
    const batches = db.prepare('SELECT * FROM batch_jobs ORDER BY started_at DESC').all();
    res.json({ batches });
  });

  app.get('/api/batches/:batchId/export', async (req: Request, res: Response) => {
    const { batchId } = req.params;
    const buf = await generateRefresherExcelBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="KryptOCR_Batch_${batchId}.xlsx"`);
    res.send(buf);
  });

  app.post('/api/batches/run-50', (req: Request, res: Response) => {
    try {
      const idempotencyKey =
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined;
      if (!isBatchRunning()) {
        void runFull50FormBatch(idempotencyKey).catch((err) => {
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

  app.post('/api/ocr/compare', async (req: Request, res: Response) => {
    try {
      const {
        formId = 'DBS-2026-0001',
        engines = ['tesseract_local', 'auto_router', 'paddleocr_local', 'doctr_local', 'llmwhisperer_api'],
        userAuthorizedExternalAi = false,
      } = req.body as {
        formId?: string;
        engines?: OcrEngineId[];
        userAuthorizedExternalAi?: boolean;
      };

      const safeFormId = path.basename(String(formId));
      const formImg = path.join(DOCS_DIR, `${safeFormId}_form.png`);
      if (!fs.existsSync(formImg)) {
        res.status(404).json({ error: `Document scan ${safeFormId}_form.png not found. Run 50-form batch first.` });
        return;
      }

      const comparisons = [];
      for (const eng of engines) {
        try {
          const r = await runMultiEngineOcr({
            engineId: eng,
            imagePath: formImg,
            outName: `${safeFormId}_cmp_${eng}.png`,
            userAuthorizedExternalAi: Boolean(userAuthorizedExternalAi),
          });
          comparisons.push({
            engineId: eng,
            engineLabel: r.engineLabel,
            status: 'ok',
            docType: r.docType,
            docConfidence: r.docConfidence,
            processingMs: r.processingMs,
            extractedFieldsCount: Object.keys(r.fields).length,
            sampleFields: {
              name: r.fields.name || '',
              dob: r.fields.dob || '',
              dl_no: r.fields.dl_no || '',
            },
            fallbackTrail: r.fallbackTrail,
          });
        } catch (err) {
          comparisons.push({
            engineId: eng,
            engineLabel: eng,
            status: 'skipped_or_blocked',
            error: (err as Error).message,
          });
        }
      }

      res.json({ formId: safeFormId, comparisons });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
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
                processing_time_ms, human_reviewed, reviewer_id, reviewed_at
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

    res.json({ trainee, extractions, exceptions, auditLogs });
  });

  // Human-in-the-Loop Correction / Approval / Rejection / High-Contrast Reprocessing / Optional N/A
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
    } = req.body as {
      action: 'correct_and_revalidate' | 'approve' | 'reject' | 'reprocess' | 'mark_na';
      reviewerId?: string;
      reason?: string;
      updates?: Record<string, string>;
      ocrEngine?: OcrEngineId;
      userAuthorizedExternalAi?: boolean;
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
        '/api/batches/run-50': { post: { summary: 'Generate & process 50 synthetic trainee document sets' } },
        '/api/batches/upload': { post: { summary: 'Upload custom scanned refresher packet for local OCR' } },
        '/api/trainees': { get: { summary: 'List processed trainee records (masked Aadhaar)' } },
        '/api/trainees/{formId}/review': { post: { summary: 'Submit auditable HITL correction/approval' } },
        '/api/accuracy': { get: { summary: 'Evaluate OCR extractions against isolated ground truth' } },
        '/api/rag/query': { post: { summary: 'Execute centre-scoped hybrid SQL + semantic RAG query' } },
        '/api/rag/benchmark': { post: { summary: 'Run 15 mandatory test questions against live DB' } },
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
        <li><code>POST /api/batches/run-50</code> — Run 50-form synthetic OCR + validation batch</li>
        <li><code>POST /api/batches/upload</code> — Upload custom scanned form/Aadhaar/DL images</li>
        <li><code>GET /api/trainees</code> — Query masked trainee records</li>
        <li><code>POST /api/trainees/:formId/review</code> — Human-in-the-loop correction &amp; audit trail</li>
        <li><code>GET /api/accuracy</code> — Isolated Ground-Truth CER/WER/F1 report</li>
        <li><code>POST /api/rag/query</code> — Hybrid allowlisted SQL + semantic RAG query</li>
        <li><code>POST /api/rag/benchmark</code> — Run 15 mandatory test questions</li>
        <li><code>GET /api/export/excel</code> — Download exact 26-column Excel workbook</li>
        <li><code>GET /api/export/exceptions</code> — Download Exception Report</li>
        <li><code>GET /api/export/docker-bundle</code> — Download FastAPI + PostgreSQL + Docker offline bundle</li>
      </ul></body></html>`);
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
