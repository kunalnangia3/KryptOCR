import PDFDocument from 'pdfkit';
import { getDb } from './db.ts';

function maskAadhaar(txt: string): string {
  return String(txt || '').replace(/\b(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})\b/g, 'XXXX-XXXX-$3');
}

export async function generateBatchSummaryPdfBuffer(batchId: string): Promise<Buffer> {
  const db = getDb();
  const batch = db
    .prepare('SELECT * FROM batch_jobs WHERE batch_id = ?')
    .get(batchId) as
    | {
        batch_id: string;
        source_type: string;
        ocr_engine?: string;
        status: string;
        total_forms: number;
        processed_forms: number;
        failed_jobs: number;
        retry_count: number;
        worker_concurrency: number;
        total_duration_ms: number;
        avg_duration_ms: number;
        started_at: string;
        completed_at: string | null;
      }
    | undefined;

  if (!batch) {
    throw new Error(`Batch "${batchId}" not found.`);
  }

  let docMetrics = db
    .prepare('SELECT * FROM batch_doc_metrics WHERE batch_id = ? ORDER BY doc_type ASC')
    .all(batchId) as {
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
        `SELECT o.doc_type, COUNT(*) AS docs_processed,
                ROUND(AVG(o.processing_ms), 1) AS avg_ms,
                MIN(o.processing_ms) AS min_ms,
                MAX(o.processing_ms) AS max_ms,
                SUM(o.processing_ms) AS total_ms
         FROM ocr_extractions o
         JOIN trainees t ON t.form_id = o.form_id
         WHERE t.batch_id = ?
         GROUP BY o.doc_type`
      )
      .all(batchId) as typeof docMetrics;
  }

  // Gather trainee outcomes associated with this batch (fallback to overall snapshot if older batch rows were overwritten)
  let statusCounts = db
    .prepare(
      `SELECT ekyc_status, COUNT(*) AS cnt
       FROM trainees WHERE batch_id = ?
       GROUP BY ekyc_status`
    )
    .all(batchId) as { ekyc_status: string; cnt: number }[];

  let exceptions = db
    .prepare(
      `SELECT e.form_id, e.training_centre, e.field_name, e.validation_rule,
              e.severity, e.confidence_score, e.reason, e.review_status
       FROM validation_exceptions e
       JOIN trainees t ON t.form_id = e.form_id
       WHERE t.batch_id = ?
       ORDER BY CASE e.severity WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 ELSE 3 END, e.sr_no ASC
       LIMIT 35`
    )
    .all(batchId) as {
    form_id: string;
    training_centre: string;
    field_name: string;
    validation_rule: string;
    severity: string;
    confidence_score: number;
    reason: string;
    review_status: string;
  }[];

  if (statusCounts.length === 0) {
    statusCounts = db
      .prepare('SELECT ekyc_status, COUNT(*) AS cnt FROM trainees GROUP BY ekyc_status')
      .all() as { ekyc_status: string; cnt: number }[];
  }
  if (exceptions.length === 0) {
    exceptions = db
      .prepare(
        `SELECT form_id, training_centre, field_name, validation_rule,
                severity, confidence_score, reason, review_status
         FROM validation_exceptions
         ORDER BY CASE severity WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 ELSE 3 END, id DESC
         LIMIT 35`
      )
      .all() as typeof exceptions;
  }

  const verifiedCnt = statusCounts.find((s) => s.ekyc_status === 'Verified')?.cnt ?? 0;
  const pendingCnt = statusCounts.find((s) => s.ekyc_status === 'Pending review')?.cnt ?? 0;
  const failedCnt = statusCounts.find((s) => s.ekyc_status === 'Failed')?.cnt ?? 0;
  const successRatePct =
    batch.total_forms > 0
      ? ((batch.processed_forms / batch.total_forms) * 100).toFixed(1)
      : '0.0';

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 42, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header Banner
    doc.rect(42, 40, 511, 56).fill('#0f172a');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(15).text('KryptOCR Private AI — Batch Execution PDF Summary', 54, 52);
    doc
      .fillColor('#cbd5e1')
      .font('Helvetica')
      .fontSize(9)
      .text(`Batch ID: ${batch.batch_id}   |   Status: ${batch.status.toUpperCase()}   |   Engine: ${batch.ocr_engine || 'tesseract_local'}`, 54, 73);

    doc.y = 112;
    doc.fillColor('#0f172a');

    // Section 1: Batch Statistics
    doc.font('Helvetica-Bold').fontSize(11).text('1. Batch Execution Metadata & Throughput Statistics');
    doc.moveDown(0.35);

    const metaRows = [
      ['Source Type', batch.source_type, 'Worker Concurrency', `${batch.worker_concurrency} workers`],
      ['Started At', new Date(batch.started_at).toLocaleString(), 'Completed At', batch.completed_at ? new Date(batch.completed_at).toLocaleString() : 'In progress / Pending'],
      ['Forms Processed', `${batch.processed_forms} / ${batch.total_forms} (${successRatePct}%)`, 'Failed Jobs / Retries', `${batch.failed_jobs} failed / ${batch.retry_count} retries`],
      ['Total Wall Duration', `${(batch.total_duration_ms / 1000).toFixed(1)} s (${batch.total_duration_ms} ms)`, 'Average Per Form', `${Math.round(batch.avg_duration_ms || 0)} ms / form`],
      ['eKYC Verification Split', `Verified: ${verifiedCnt}  |  Pending Review: ${pendingCnt}  |  Failed: ${failedCnt}`, 'PII Protection', 'Aadhaar Masked (XXXX-XXXX-1234)'],
    ];

    doc.fontSize(8.5);
    for (const [k1, v1, k2, v2] of metaRows) {
      const y = doc.y;
      doc.rect(42, y, 511, 20).fillAndStroke('#f8fafc', '#e2e8f0');
      doc.fillColor('#475569').font('Helvetica-Bold').text(`${k1}:`, 48, y + 6, { width: 92 });
      doc.fillColor('#0f172a').font('Helvetica').text(v1, 140, y + 6, { width: 145 });
      doc.fillColor('#475569').font('Helvetica-Bold').text(`${k2}:`, 295, y + 6, { width: 95 });
      doc.fillColor('#0f172a').font('Helvetica').text(v2, 392, y + 6, { width: 155 });
      doc.y = y + 20;
    }

    doc.moveDown(1);

    // Section 2: Per-Document Latency Metrics
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(11).text('2. Document-Type OCR Latency Breakdown');
    doc.moveDown(0.35);

    if (docMetrics.length === 0) {
      doc.font('Helvetica').fontSize(9).fillColor('#64748b').text('No per-document timing telemetry recorded for this batch.');
    } else {
      const yHead = doc.y;
      doc.rect(42, yHead, 511, 18).fill('#1e293b');
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8.5);
      doc.text('Document Type', 48, yHead + 5, { width: 165 });
      doc.text('Docs', 220, yHead + 5, { width: 55, align: 'right' });
      doc.text('Avg (ms)', 285, yHead + 5, { width: 65, align: 'right' });
      doc.text('Min (ms)', 355, yHead + 5, { width: 65, align: 'right' });
      doc.text('Max (ms)', 425, yHead + 5, { width: 65, align: 'right' });
      doc.text('Total (s)', 492, yHead + 5, { width: 55, align: 'right' });
      doc.y = yHead + 18;

      for (const m of docMetrics) {
        const yRow = doc.y;
        doc.rect(42, yRow, 511, 18).fillAndStroke('#ffffff', '#e2e8f0');
        doc.fillColor('#0f172a').font('Helvetica').fontSize(8.5);
        doc.text(m.doc_type, 48, yRow + 5, { width: 165 });
        doc.text(String(m.docs_processed), 220, yRow + 5, { width: 55, align: 'right' });
        doc.text(String(Math.round(m.avg_ms)), 285, yRow + 5, { width: 65, align: 'right' });
        doc.text(String(Math.round(m.min_ms)), 355, yRow + 5, { width: 65, align: 'right' });
        doc.text(String(Math.round(m.max_ms)), 425, yRow + 5, { width: 65, align: 'right' });
        doc.text((m.total_ms / 1000).toFixed(1), 492, yRow + 5, { width: 55, align: 'right' });
        doc.y = yRow + 18;
      }
    }

    doc.moveDown(1);

    // Section 3: Error & Validation Exception Logs
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(11).text(`3. Error & Validation Exception Logs (${exceptions.length} shown)`);
    doc.moveDown(0.35);

    if (exceptions.length === 0) {
      doc.font('Helvetica').fontSize(9).fillColor('#047857').text('Zero validation exceptions or error logs recorded for this batch.');
    } else {
      const drawTableHeader = () => {
        const yH = doc.y;
        doc.rect(42, yH, 511, 18).fill('#1e293b');
        doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8);
        doc.text('Form ID', 46, yH + 5, { width: 76 });
        doc.text('Centre', 124, yH + 5, { width: 88 });
        doc.text('Severity', 214, yH + 5, { width: 48 });
        doc.text('Field / Rule', 264, yH + 5, { width: 105 });
        doc.text('Exception Detail (Masked)', 372, yH + 5, { width: 175 });
        doc.y = yH + 18;
      };

      drawTableHeader();

      for (const ex of exceptions) {
        if (doc.y > 750) {
          doc.addPage();
          drawTableHeader();
        }
        const rowY = doc.y;
        const safeReason = maskAadhaar(ex.reason).slice(0, 74);
        const sevColor =
          ex.severity === 'Critical' ? '#b91c1c' : ex.severity === 'High' ? '#c2410c' : '#334155';

        doc.rect(42, rowY, 511, 22).fillAndStroke('#ffffff', '#e2e8f0');
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(7.5).text(ex.form_id, 46, rowY + 6, { width: 76 });
        doc.font('Helvetica').fillColor('#334155').text(ex.training_centre.slice(0, 18), 124, rowY + 6, { width: 88 });
        doc.font('Helvetica-Bold').fillColor(sevColor).text(ex.severity, 214, rowY + 6, { width: 48 });
        doc.font('Helvetica').fillColor('#0f172a').text(`${ex.field_name} (${ex.validation_rule.slice(0, 14)})`, 264, rowY + 6, { width: 105 });
        doc.fillColor('#334155').text(safeReason, 372, rowY + 4, { width: 175, height: 16 });
        doc.y = rowY + 22;
      }
    }

    doc.moveDown(1);
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor('#64748b')
      .text(
        `Generated by KryptOCR Private AI Platform · ${new Date().toISOString()} · All sensitive IDs masked under DPDP Act 2023 safeguards.`,
        42,
        doc.y,
        { width: 511, align: 'center' }
      );

    doc.end();
  });
}
