import crypto from 'crypto';
import path from 'path';
import { getDb } from './db.ts';
import { OcrEngineId, runMultiEngineOcr } from './ocrAdapters.ts';
import { getOcrWorkerPool, OcrDocExtraction, runLocalOcrOnImage } from './ocrPipeline.ts';
import { generate50SyntheticForms, GeneratedFixtureMeta } from './syntheticGenerator.ts';
import { validateTraineeCrossDocument } from './validator.ts';
import { getPlatformSettings } from './settingsService.ts';

export interface BatchProgressState {
  batchId: string;
  status: 'idle' | 'generating' | 'processing' | 'completed' | 'failed';
  ocrEngine?: string;
  totalForms: number;
  processedForms: number;
  failedJobs: number;
  retryCount: number;
  workerConcurrency: number;
  totalDurationMs: number;
  avgDurationMs: number;
  lastUpdated: string;
}

let liveProgress: BatchProgressState = {
  batchId: '',
  status: 'idle',
  totalForms: 0,
  processedForms: 0,
  failedJobs: 0,
  retryCount: 0,
  workerConcurrency: 4,
  totalDurationMs: 0,
  avgDurationMs: 0,
  lastUpdated: new Date().toISOString(),
};

export function getLiveBatchProgress(): BatchProgressState {
  return liveProgress;
}

export function isBatchRunning(): boolean {
  return liveProgress.status === 'generating' || liveProgress.status === 'processing';
}

export async function runFull50FormBatch(
  idempotencyKey?: string,
  ocrEngine: OcrEngineId = 'tesseract_local'
): Promise<BatchProgressState> {
  if (isBatchRunning()) {
    return liveProgress;
  }
  const db = getDb();
  const key = idempotencyKey || `batch-50-${Date.now()}`;

  // Idempotency check
  const existing = db.prepare('SELECT * FROM batch_jobs WHERE idempotency_key = ?').get(key) as
    | { batch_id: string; ocr_engine?: string; status: string; total_forms: number; processed_forms: number; total_duration_ms: number; avg_duration_ms: number }
    | undefined;
  if (existing && existing.status === 'completed') {
    return {
      batchId: existing.batch_id,
      status: 'completed',
      ocrEngine: existing.ocr_engine || ocrEngine,
      totalForms: existing.total_forms,
      processedForms: existing.processed_forms,
      failedJobs: 0,
      retryCount: 0,
      workerConcurrency: 4,
      totalDurationMs: existing.total_duration_ms,
      avgDurationMs: existing.avg_duration_ms,
      lastUpdated: new Date().toISOString(),
    };
  }

  const batchId = `BATCH-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const tBatchStart = Date.now();
  const startedAt = new Date().toISOString();

  liveProgress = {
    batchId,
    status: 'generating',
    ocrEngine,
    totalForms: 50,
    processedForms: 0,
    failedJobs: 0,
    retryCount: 0,
    workerConcurrency: 4,
    totalDurationMs: 0,
    avgDurationMs: 0,
    lastUpdated: startedAt,
  };

  db.prepare(`
    INSERT INTO batch_jobs (batch_id, idempotency_key, source_type, ocr_engine, status, total_forms, worker_concurrency, started_at)
    VALUES (?, ?, 'synthetic_50_batch', ?, 'processing', 50, 4, ?)
  `).run(batchId, key, ocrEngine, startedAt);

  // Clear previous operational tables before fresh 50-form batch run
  db.exec(`
    DELETE FROM trainees;
    DELETE FROM ocr_extractions;
    DELETE FROM validation_exceptions;
    DELETE FROM audit_history;
  `);

  // Step 1: Generate 50 realistic synthetic PNG document sets + isolated ground truth
  const fixtures: GeneratedFixtureMeta[] = await generate50SyntheticForms();

  // Step 2: Warm 4 local Tesseract.js OCR workers
  liveProgress.status = 'processing';
  const workers = await getOcrWorkerPool(4);

  // Step 3: Process concurrently in a 4-worker pool with retry handling
  const ocrResults: {
    fixture: GeneratedFixtureMeta;
    formOcr: OcrDocExtraction & { engineLabel?: string };
    aadhaarOcr: (OcrDocExtraction & { engineLabel?: string }) | null;
    dlOcr: (OcrDocExtraction & { engineLabel?: string }) | null;
    durationMs: number;
    retries: number;
  }[] = new Array(fixtures.length);

  let nextIdx = 0;
  async function runDocOcr(
    workerIdx: number,
    imagePath: string,
    outName: string,
    scanHint: string
  ): Promise<OcrDocExtraction & { engineLabel?: string }> {
    if (ocrEngine === 'tesseract_local') {
      return runLocalOcrOnImage(workers[workerIdx], imagePath, outName, scanHint);
    }
    return runMultiEngineOcr({
      engineId: ocrEngine,
      imagePath,
      outName,
      scanHint,
      profile: 'standard_deskew_v1',
    });
  }

  async function workerLoop(workerIdx: number) {
    while (true) {
      const idx = nextIdx++;
      if (idx >= fixtures.length) break;
      const fx = fixtures[idx];
      const tFormStart = Date.now();
      let retries = 0;
      let done = false;

      while (!done && retries <= 2) {
        try {
          const formOcr = await runDocOcr(
            workerIdx,
            fx.formImagePath,
            `${fx.formId}_form_pre.png`,
            fx.docQuality
          );
          const aadhaarOcr = fx.aadhaarImagePath
            ? await runDocOcr(
                workerIdx,
                fx.aadhaarImagePath,
                `${fx.formId}_aadhaar_pre.png`,
                fx.docQuality
              )
            : null;
          const dlOcr = fx.dlImagePath
            ? await runDocOcr(
                workerIdx,
                fx.dlImagePath,
                `${fx.formId}_dl_pre.png`,
                fx.docQuality
              )
            : null;

          ocrResults[idx] = {
            fixture: fx,
            formOcr,
            aadhaarOcr,
            dlOcr,
            durationMs: Date.now() - tFormStart,
            retries,
          };
          done = true;
        } catch {
          retries++;
          liveProgress.retryCount++;
          if (retries > 2) {
            liveProgress.failedJobs++;
          }
        }
      }

      liveProgress.processedForms++;
      liveProgress.totalDurationMs = Date.now() - tBatchStart;
      liveProgress.avgDurationMs = Math.round(
        liveProgress.totalDurationMs / Math.max(1, liveProgress.processedForms)
      );
      liveProgress.lastUpdated = new Date().toISOString();
    }
  }

  await Promise.all([0, 1, 2, 3].map((w) => workerLoop(w)));

  // Step 4: Run deterministic cross-document validation sequentially in Sr No order for accurate duplicate detection
  const seenAadhaar = new Map<string, number>();
  const seenDl = new Map<string, number>();

  const insertTrainee = db.prepare(`
    INSERT INTO trainees (
      sr_no, form_id, batch_id, training_centre, location, name, aadhaar_masked, aadhaar_hash,
      aadhaar_verhoeff_valid, dob, gender, religion, vulnerability, annual_income, education,
      contact_no, assessment_date, dl_no, dl_type, license_expiry_date, days_to_expiry,
      dependents, owner_driver, abha_no, job_role, job_code, email, youtube, facebook, instagram,
      ekyc_status, ekyc_remarks, has_aadhaar_doc, has_dl_doc, doc_quality, overall_ocr_confidence,
      processing_time_ms, created_at, updated_at, assigned_reviewer, review_priority, sla_due_at
    ) VALUES (
      @sr_no, @form_id, @batch_id, @training_centre, @location, @name, @aadhaar_masked, @aadhaar_hash,
      @aadhaar_verhoeff_valid, @dob, @gender, @religion, @vulnerability, @annual_income, @education,
      @contact_no, @assessment_date, @dl_no, @dl_type, @license_expiry_date, @days_to_expiry,
      @dependents, @owner_driver, @abha_no, @job_role, @job_code, @email, @youtube, @facebook, @instagram,
      @ekyc_status, @ekyc_remarks, @has_aadhaar_doc, @has_dl_doc, @doc_quality, @overall_ocr_confidence,
      @processing_time_ms, @created_at, @updated_at, @assigned_reviewer, @review_priority, @sla_due_at
    )
  `);

  const insertOcr = db.prepare(`
    INSERT INTO ocr_extractions (
      form_id, doc_type, source_doc_id, original_filename, file_size_bytes, file_hash_sha256,
      page_count, preprocessing_profile, image_path, preprocessed_path, raw_ocr_text,
      raw_ocr_value_json, normalized_value_json, accepted_value_json, extracted_json,
      field_confidences_json, bbox_summary_json, doc_confidence, classification_confidence,
      skew_angle, blur_score, ocr_engine, processing_ms, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertException = db.prepare(`
    INSERT INTO validation_exceptions (
      sr_no, form_id, training_centre, field_name, extracted_value_masked, validation_rule,
      confidence_score, exception_category, reason, severity, review_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?)
  `);

  const nowIso = new Date().toISOString();
  const tx = db.transaction(() => {
    for (const item of ocrResults) {
      if (!item) continue;
      const { fixture, formOcr, aadhaarOcr, dlOcr, durationMs } = item;

      const confDocs = [formOcr.docConfidence];
      if (aadhaarOcr) confDocs.push(aadhaarOcr.docConfidence);
      if (dlOcr) confDocs.push(dlOcr.docConfidence);
      const avgConf = Math.round((confDocs.reduce((a, b) => a + b, 0) / confDocs.length) * 100) / 100;

      const outcome = validateTraineeCrossDocument({
        srNo: fixture.srNo,
        formId: fixture.formId,
        trainingCentre: fixture.trainingCentre,
        location: fixture.location,
        formFields: formOcr.fields,
        aadhaarFields: aadhaarOcr ? aadhaarOcr.fields : null,
        dlFields: dlOcr ? dlOcr.fields : null,
        fieldConfidences: formOcr.fieldConfidences,
        overallOcrConfidence: avgConf,
        hasAadhaarDoc: fixture.hasAadhaarDoc,
        hasDlDoc: fixture.hasDlDoc,
        docQuality: fixture.docQuality,
        existingAadhaarHashes: seenAadhaar,
        existingDlNos: seenDl,
      });

      const rec = outcome.normalizedRecord;
      if (rec.aadhaar_verhoeff_valid && !seenAadhaar.has(rec.aadhaar_hash)) {
        seenAadhaar.set(rec.aadhaar_hash, rec.sr_no);
      }
      const normDl = rec.dl_no.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (normDl && !seenDl.has(normDl)) {
        seenDl.set(normDl, rec.sr_no);
      }

      const platformSettings = getPlatformSettings();
      let reviewPriority: 'High' | 'Medium' | 'Standard' = 'Standard';
      let slaDueAt: string | null = null;
      if (rec.ekyc_status === 'Failed') {
        reviewPriority = 'High';
        const slaHours = Math.max(12, Math.round((platformSettings.slaHours || 48) / 2));
        slaDueAt = new Date(Date.now() + slaHours * 3600 * 1000).toISOString();
      } else if (rec.ekyc_status === 'Pending review') {
        reviewPriority = 'Medium';
        const slaHours = platformSettings.slaHours || 48;
        slaDueAt = new Date(Date.now() + slaHours * 3600 * 1000).toISOString();
      }

      insertTrainee.run({
        ...rec,
        batch_id: batchId,
        has_aadhaar_doc: fixture.hasAadhaarDoc ? 1 : 0,
        has_dl_doc: fixture.hasDlDoc ? 1 : 0,
        doc_quality: fixture.docQuality,
        overall_ocr_confidence: avgConf,
        processing_time_ms: durationMs,
        created_at: nowIso,
        updated_at: nowIso,
        assigned_reviewer: null,
        review_priority: reviewPriority,
        sla_due_at: slaDueAt,
      });

      const acceptedSummary = JSON.stringify({
        name: rec.name,
        aadhaar_masked: rec.aadhaar_masked,
        dob: rec.dob,
        dl_no: rec.dl_no,
        dl_type: rec.dl_type,
        license_expiry_date: rec.license_expiry_date,
        ekyc_status: rec.ekyc_status,
      });

      const docRows: {
        dType: string;
        imgFile: string;
        srcId: string;
        hash: string;
        size: number;
        ocrRes: OcrDocExtraction & { engineLabel?: string };
      }[] = [
        {
          dType: 'Refresher Form',
          imgFile: path.basename(fixture.formImagePath),
          srcId: fixture.sourceDocIds.form,
          hash: fixture.fileHashes.form,
          size: fixture.fileSizes.form,
          ocrRes: formOcr,
        },
      ];
      if (aadhaarOcr && fixture.aadhaarImagePath) {
        docRows.push({
          dType: 'Aadhaar Card',
          imgFile: path.basename(fixture.aadhaarImagePath),
          srcId: fixture.sourceDocIds.aadhaar || `SRC-AADHAAR-${fixture.srNo}`,
          hash: fixture.fileHashes.aadhaar || '',
          size: fixture.fileSizes.aadhaar,
          ocrRes: aadhaarOcr,
        });
      }
      if (dlOcr && fixture.dlImagePath) {
        docRows.push({
          dType: 'Driving Licence',
          imgFile: path.basename(fixture.dlImagePath),
          srcId: fixture.sourceDocIds.dl || `SRC-DL-${fixture.srNo}`,
          hash: fixture.fileHashes.dl || '',
          size: fixture.fileSizes.dl,
          ocrRes: dlOcr,
        });
      }

      for (const row of docRows) {
        const { dType, imgFile, srcId, hash, size, ocrRes } = row;
        const maskedRawText = ocrRes.rawText.replace(/\b\d{4}\s?\d{4}\s?(\d{4})\b/g, 'XXXX XXXX $1');
        const safeFields = { ...ocrRes.fields };
        if (safeFields.aadhaar_no) {
          safeFields.aadhaar_no = `XXXX-XXXX-${safeFields.aadhaar_no.replace(/\D/g, '').slice(-4)}`;
        }
        insertOcr.run(
          fixture.formId,
          dType,
          srcId,
          imgFile,
          size,
          hash,
          ocrRes.preprocessingProfile,
          imgFile,
          path.basename(ocrRes.preprocessedPath),
          maskedRawText,
          JSON.stringify(ocrRes.rawFields),
          JSON.stringify(safeFields),
          acceptedSummary,
          JSON.stringify(safeFields),
          JSON.stringify(ocrRes.fieldConfidences),
          JSON.stringify(ocrRes.bboxSummary),
          ocrRes.docConfidence,
          ocrRes.classificationConfidence,
          ocrRes.skewAngle,
          ocrRes.contrastScore,
          ocrRes.engineLabel || 'Tesseract.js-LSTM-Local-v7',
          ocrRes.processingMs,
          nowIso
        );
      }

      for (const ex of outcome.exceptions) {
        insertException.run(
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
    }
  });
  tx();

  // Record per-document-type latency metrics for Batch History charts
  const docLatencyAgg: Record<string, number[]> = {
    'Refresher Form': [],
    'Aadhaar Card': [],
    'Driving Licence': [],
  };
  for (const item of ocrResults) {
    if (!item) continue;
    docLatencyAgg['Refresher Form'].push(item.formOcr.processingMs);
    if (item.aadhaarOcr) docLatencyAgg['Aadhaar Card'].push(item.aadhaarOcr.processingMs);
    if (item.dlOcr) docLatencyAgg['Driving Licence'].push(item.dlOcr.processingMs);
  }
  const insertMetric = db.prepare(`
    INSERT INTO batch_doc_metrics (batch_id, doc_type, docs_processed, avg_ms, max_ms, min_ms, total_ms, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const completedAt = new Date().toISOString();
  for (const [docType, times] of Object.entries(docLatencyAgg)) {
    if (times.length === 0) continue;
    const sum = times.reduce((a, b) => a + b, 0);
    insertMetric.run(
      batchId,
      docType,
      times.length,
      Math.round((sum / times.length) * 10) / 10,
      Math.max(...times),
      Math.min(...times),
      sum,
      completedAt
    );
  }

  const totalDurationMs = Date.now() - tBatchStart;
  const avgDurationMs = Math.round(totalDurationMs / 50);

  db.prepare(`
    UPDATE batch_jobs
    SET status = 'completed', processed_forms = 50, failed_jobs = ?, retry_count = ?,
        total_duration_ms = ?, avg_duration_ms = ?, completed_at = ?
    WHERE batch_id = ?
  `).run(
    liveProgress.failedJobs,
    liveProgress.retryCount,
    totalDurationMs,
    avgDurationMs,
    completedAt,
    batchId
  );

  liveProgress = {
    ...liveProgress,
    status: 'completed',
    totalDurationMs,
    avgDurationMs,
    lastUpdated: completedAt,
  };

  return liveProgress;
}

export async function retryFailedBatchForms(options: {
  parentBatchId?: string;
  includePending?: boolean;
  centreScope?: string;
  ocrEngine?: OcrEngineId;
  idempotencyKey?: string;
}): Promise<BatchProgressState> {
  if (isBatchRunning()) {
    return liveProgress;
  }
  const db = getDb();
  const key = options.idempotencyKey || `retry-failed-${Date.now()}`;
  const retryEngine: OcrEngineId = options.ocrEngine || 'tesseract_local';

  const statuses = options.includePending ? `('Failed', 'Pending review')` : `('Failed')`;
  const conditions: string[] = [`ekyc_status IN ${statuses}`];
  const params: unknown[] = [];

  if (options.parentBatchId && options.parentBatchId !== 'ALL') {
    conditions.push('batch_id = ?');
    params.push(options.parentBatchId);
  }
  if (options.centreScope && options.centreScope !== 'All Centres') {
    conditions.push('training_centre = ?');
    params.push(options.centreScope);
  }

  const targets = db
    .prepare(`SELECT * FROM trainees WHERE ${conditions.join(' AND ')} ORDER BY sr_no ASC`)
    .all(...params) as Record<string, unknown>[];

  if (targets.length === 0) {
    return {
      batchId: options.parentBatchId || 'NONE',
      status: 'completed',
      ocrEngine: retryEngine,
      totalForms: 0,
      processedForms: 0,
      failedJobs: 0,
      retryCount: 0,
      workerConcurrency: 4,
      totalDurationMs: 0,
      avgDurationMs: 0,
      lastUpdated: new Date().toISOString(),
    };
  }

  const retryBatchId = `RETRY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const parentRef =
    options.parentBatchId && options.parentBatchId !== 'ALL'
      ? options.parentBatchId
      : String(targets[0].batch_id || 'LATEST');
  const tStart = Date.now();
  const startedAt = new Date().toISOString();

  liveProgress = {
    batchId: retryBatchId,
    status: 'processing',
    ocrEngine: retryEngine,
    totalForms: targets.length,
    processedForms: 0,
    failedJobs: 0,
    retryCount: 0,
    workerConcurrency: 4,
    totalDurationMs: 0,
    avgDurationMs: 0,
    lastUpdated: startedAt,
  };

  db.prepare(`
    INSERT INTO batch_jobs
      (batch_id, idempotency_key, source_type, ocr_engine, status, total_forms, worker_concurrency, started_at, retry_parent_batch_id)
    VALUES (?, ?, 'retry_failed_subset', ?, 'processing', ?, 4, ?, ?)
  `).run(retryBatchId, key, retryEngine, targets.length, startedAt, parentRef);

  const docsDir = path.resolve(process.cwd(), 'data', 'documents');
  const workers = await getOcrWorkerPool(4);
  const existingTrainees = db
    .prepare('SELECT sr_no, aadhaar_hash, dl_no FROM trainees')
    .all() as { sr_no: number; aadhaar_hash: string; dl_no: string }[];
  const baseAadhaar = new Map(existingTrainees.map((t) => [t.aadhaar_hash, t.sr_no]));
  const baseDl = new Map(
    existingTrainees.map((t) => [t.dl_no.toUpperCase().replace(/[^A-Z0-9]/g, ''), t.sr_no])
  );

  const retryResults: {
    trainee: Record<string, unknown>;
    formOcr: OcrDocExtraction & { engineLabel?: string };
    aadhaarOcr: (OcrDocExtraction & { engineLabel?: string }) | null;
    dlOcr: (OcrDocExtraction & { engineLabel?: string }) | null;
    durationMs: number;
  }[] = new Array(targets.length);

  async function runRetryDoc(
    workerIdx: number,
    imgPath: string,
    outName: string,
    scanHint: string
  ): Promise<OcrDocExtraction & { engineLabel?: string }> {
    if (retryEngine === 'tesseract_local') {
      return runLocalOcrOnImage(
        workers[workerIdx],
        imgPath,
        outName,
        scanHint,
        'high_contrast_threshold_v2'
      );
    }
    return runMultiEngineOcr({
      engineId: retryEngine,
      imagePath: imgPath,
      outName,
      scanHint,
      profile: 'high_contrast_threshold_v2',
    });
  }

  let nextIdx = 0;
  async function workerLoop(workerIdx: number) {
    while (true) {
      const idx = nextIdx++;
      if (idx >= targets.length) break;
      const t = targets[idx];
      const formId = String(t.form_id);
      const tFormStart = Date.now();
      const formImg = path.join(docsDir, `${formId}_form.png`);
      const aadImg = path.join(docsDir, `${formId}_aadhaar.png`);
      const dlImg = path.join(docsDir, `${formId}_dl.png`);

      try {
        const formOcr = await runRetryDoc(
          workerIdx,
          formImg,
          `${formId}_form_pre_retry.png`,
          String(t.doc_quality || '')
        );
        const aadhaarOcr =
          Number(t.has_aadhaar_doc) === 1
            ? await runRetryDoc(
                workerIdx,
                aadImg,
                `${formId}_aadhaar_pre_retry.png`,
                String(t.doc_quality || '')
              )
            : null;
        const dlOcr =
          Number(t.has_dl_doc) === 1
            ? await runRetryDoc(
                workerIdx,
                dlImg,
                `${formId}_dl_pre_retry.png`,
                String(t.doc_quality || '')
              )
            : null;

        retryResults[idx] = {
          trainee: t,
          formOcr,
          aadhaarOcr,
          dlOcr,
          durationMs: Date.now() - tFormStart,
        };
      } catch {
        liveProgress.failedJobs++;
      }

      liveProgress.processedForms++;
      liveProgress.retryCount++;
      liveProgress.totalDurationMs = Date.now() - tStart;
      liveProgress.avgDurationMs = Math.round(
        liveProgress.totalDurationMs / Math.max(1, liveProgress.processedForms)
      );
      liveProgress.lastUpdated = new Date().toISOString();
    }
  }

  await Promise.all([0, 1, 2, 3].map((w) => workerLoop(w)));

  const nowIso = new Date().toISOString();
  const docLatencyAgg: Record<string, number[]> = {
    'Refresher Form': [],
    'Aadhaar Card': [],
    'Driving Licence': [],
  };

  const tx = db.transaction(() => {
    for (const item of retryResults) {
      if (!item) continue;
      const { trainee: t, formOcr, aadhaarOcr, dlOcr, durationMs } = item;
      const srNo = Number(t.sr_no);
      const formId = String(t.form_id);

      docLatencyAgg['Refresher Form'].push(formOcr.processingMs);
      if (aadhaarOcr) docLatencyAgg['Aadhaar Card'].push(aadhaarOcr.processingMs);
      if (dlOcr) docLatencyAgg['Driving Licence'].push(dlOcr.processingMs);

      const confDocs = [formOcr.docConfidence];
      if (aadhaarOcr) confDocs.push(aadhaarOcr.docConfidence);
      if (dlOcr) confDocs.push(dlOcr.docConfidence);
      const avgConf = Math.round((confDocs.reduce((a, b) => a + b, 0) / confDocs.length) * 100) / 100;

      // Exclude self from duplicate maps
      const selfAadhaarMap = new Map(Array.from(baseAadhaar.entries()).filter(([, sr]) => sr !== srNo));
      const selfDlMap = new Map(Array.from(baseDl.entries()).filter(([, sr]) => sr !== srNo));

      const outcome = validateTraineeCrossDocument({
        srNo,
        formId,
        trainingCentre: String(t.training_centre),
        location: String(t.location),
        formFields: formOcr.fields,
        aadhaarFields: aadhaarOcr ? aadhaarOcr.fields : null,
        dlFields: dlOcr ? dlOcr.fields : null,
        fieldConfidences: formOcr.fieldConfidences,
        overallOcrConfidence: avgConf,
        hasAadhaarDoc: Number(t.has_aadhaar_doc) === 1,
        hasDlDoc: Number(t.has_dl_doc) === 1,
        docQuality: String(t.doc_quality || 'clean_printed'),
        existingAadhaarHashes: selfAadhaarMap,
        existingDlNos: selfDlMap,
      });

      const rec = outcome.normalizedRecord;
      const prevStatus = String(t.ekyc_status);

      db.prepare(`
        UPDATE trainees SET
          batch_id = ?, name = ?, dob = ?, gender = ?, annual_income = ?, contact_no = ?,
          dl_no = ?, dl_type = ?, license_expiry_date = ?, days_to_expiry = ?,
          ekyc_status = ?, ekyc_remarks = ?, overall_ocr_confidence = ?,
          processing_time_ms = ?, updated_at = ?
        WHERE form_id = ?
      `).run(
        retryBatchId,
        rec.name,
        rec.dob,
        rec.gender,
        rec.annual_income,
        rec.contact_no,
        rec.dl_no,
        rec.dl_type,
        rec.license_expiry_date,
        rec.days_to_expiry,
        rec.ekyc_status,
        `[Retried ${retryBatchId} HC-v2] ${rec.ekyc_remarks}`,
        avgConf,
        durationMs,
        nowIso,
        formId
      );

      db.prepare('DELETE FROM validation_exceptions WHERE form_id = ?').run(formId);
      const insertEx = db.prepare(`
        INSERT INTO validation_exceptions (
          sr_no, form_id, training_centre, field_name, extracted_value_masked, validation_rule,
          confidence_score, exception_category, reason, severity, review_status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?)
      `);
      for (const ex of outcome.exceptions) {
        insertEx.run(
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

      db.prepare(`
        INSERT INTO audit_history (
          form_id, sr_no, field_name, original_ocr_value, original_confidence,
          corrected_value, reviewer_id, action_type, reason, previous_status, new_status, timestamp
        ) VALUES (?, ?, 'SELECTIVE_BATCH_RETRY', ?, ?, ?, 'system-retry-worker', 'batch_retry_failed', ?, ?, ?, ?)
      `).run(
        formId,
        srNo,
        `${t.overall_ocr_confidence}% (${prevStatus})`,
        Number(t.overall_ocr_confidence || 0),
        `${avgConf}% (${rec.ekyc_status})`,
        `Selective retry run ${retryBatchId} (parent ${parentRef}) with high_contrast_threshold_v2`,
        prevStatus,
        rec.ekyc_status,
        nowIso
      );
    }
  });
  tx();

  const completedAt = new Date().toISOString();
  const insertMetric = db.prepare(`
    INSERT INTO batch_doc_metrics (batch_id, doc_type, docs_processed, avg_ms, max_ms, min_ms, total_ms, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const [docType, times] of Object.entries(docLatencyAgg)) {
    if (times.length === 0) continue;
    const sum = times.reduce((a, b) => a + b, 0);
    insertMetric.run(
      retryBatchId,
      docType,
      times.length,
      Math.round((sum / times.length) * 10) / 10,
      Math.max(...times),
      Math.min(...times),
      sum,
      completedAt
    );
  }

  const totalDurationMs = Date.now() - tStart;
  const avgDurationMs = Math.round(totalDurationMs / Math.max(1, targets.length));

  db.prepare(`
    UPDATE batch_jobs
    SET status = 'completed', processed_forms = ?, failed_jobs = ?, retry_count = ?,
        total_duration_ms = ?, avg_duration_ms = ?, completed_at = ?
    WHERE batch_id = ?
  `).run(
    liveProgress.processedForms,
    liveProgress.failedJobs,
    liveProgress.retryCount,
    totalDurationMs,
    avgDurationMs,
    completedAt,
    retryBatchId
  );

  liveProgress = {
    ...liveProgress,
    status: 'completed',
    totalDurationMs,
    avgDurationMs,
    lastUpdated: completedAt,
  };

  return liveProgress;
}

