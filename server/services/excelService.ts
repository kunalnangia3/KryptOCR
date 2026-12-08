import ExcelJS from 'exceljs';
import {
  ALLOWED_GENDERS,
  ALLOWED_OWNER_DRIVER,
  EXCEL_26_COLUMNS,
} from '../config/masters.ts';
import { evaluateAgainstGroundTruth } from './accuracyEvaluator.ts';
import { getDb } from './db.ts';

function maskAbha(raw: unknown): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 14) return `XX-XXXX-XXXX-${digits.slice(-4)}`;
  return `XX-${digits.slice(-4)}`;
}

export async function generateRefresherExcelBuffer(): Promise<Buffer> {
  const db = getDb();
  const trainees = db.prepare('SELECT * FROM trainees ORDER BY sr_no').all() as Record<string, unknown>[];
  const exceptions = db
    .prepare('SELECT * FROM validation_exceptions ORDER BY sr_no, id')
    .all() as Record<string, unknown>[];
  const auditLogs = db.prepare('SELECT * FROM audit_history ORDER BY id DESC').all() as Record<
    string,
    unknown
  >[];

  const wb = new ExcelJS.Workbook();
  wb.creator = 'KryptOCR Private AI & Document Intelligence Platform';
  wb.created = new Date();

  // Sheet 1: Primary Output Sheet — EXACTLY 26 COLUMNS in EXACT ORDER (zero metadata columns)
  const s1 = wb.addWorksheet('Trainee_Refresher_Data', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  s1.columns = EXCEL_26_COLUMNS.map((col) => ({
    header: col,
    key: col,
    width: Math.max(16, col.length + 5),
  }));

  const headerRow = s1.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };

  for (const t of trainees) {
    const rowObj: Record<string, unknown> = {
      'Sr No': Number(t.sr_no),
      Location: t.location,
      NAME: t.name,
      'Aadhaar no': t.aadhaar_masked, // Strictly masked XXXX-XXXX-1234
      'Date of Birth': t.dob,
      Gender: t.gender,
      Religion: t.religion,
      Vulnerability: t.vulnerability,
      'Annual Income': t.annual_income !== null && t.annual_income !== undefined ? Number(t.annual_income) : '',
      'Educational Qualification': t.education,
      'Contact no of Trainee': t.contact_no,
      'Assessment Date': t.assessment_date,
      'DL No': t.dl_no,
      'DL Type': t.dl_type,
      'LICENSE EXPIRY DATE': t.license_expiry_date,
      'No. Of Dependent Family Members': t.dependents !== null && t.dependents !== undefined ? Number(t.dependents) : '',
      'Owner / Driver': t.owner_driver,
      'ABHA no': maskAbha(t.abha_no), // Masked sensitive health identifier XX-XXXX-XXXX-1234
      'Job Role': 'NA',
      'Job code': 'NA',
      'Email Address of Trainee': t.email ?? '',
      'You Tube': t.youtube ?? '',
      Facebook: t.facebook ?? '',
      Instagram: t.instagram ?? '',
      'eKYC Status': t.ekyc_status,
      'eKYC Remarks': t.ekyc_remarks,
    };
    const added = s1.addRow(rowObj);
    const incomeCell = added.getCell(9);
    if (typeof rowObj['Annual Income'] === 'number') {
      incomeCell.numFmt = '#,##0';
    }
    const statusCell = added.getCell(25);
    if (t.ekyc_status === 'Verified') {
      statusCell.font = { bold: true, color: { argb: 'FF16A34A' } };
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
    } else if (t.ekyc_status === 'Pending review') {
      statusCell.font = { bold: true, color: { argb: 'FFD97706' } };
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } };
    } else {
      statusCell.font = { bold: true, color: { argb: 'FFDC2626' } };
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF2F2' } };
    }

    // Highlight expired or <=90 day DL expiry alert directly on LICENSE EXPIRY DATE cell
    const daysLeft = typeof t.days_to_expiry === 'number' ? t.days_to_expiry : null;
    if (daysLeft !== null && daysLeft <= 0) {
      added.getCell(15).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
      added.getCell(15).font = { bold: true, color: { argb: 'FFB91C1C' } };
    } else if (daysLeft !== null && daysLeft <= 90) {
      added.getCell(15).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
      added.getCell(15).font = { bold: true, color: { argb: 'FFB45309' } };
    }
  }

  const lastRow = Math.max(2, trainees.length + 1);
  s1.autoFilter = { from: 'A1', to: `Z${lastRow}` };

  // Data validation dropdowns for controlled columns
  const dv = (s1 as unknown as { dataValidations: { add: (ref: string, opts: Record<string, unknown>) => void } }).dataValidations;
  if (dv) {
    dv.add(`F2:F${lastRow}`, {
      type: 'list',
      allowBlank: false,
      formulae: [`"${ALLOWED_GENDERS.join(',')}"`],
    });
    dv.add(`Q2:Q${lastRow}`, {
      type: 'list',
      allowBlank: false,
      formulae: [`"${ALLOWED_OWNER_DRIVER.join(',')}"`],
    });
    dv.add(`Y2:Y${lastRow}`, {
      type: 'list',
      allowBlank: false,
      formulae: ['"Verified,Pending review,Failed"'],
    });
  }

  // Conditional formatting rules for eKYC Status column (Y)
  s1.addConditionalFormatting({
    ref: `Y2:Y${lastRow}`,
    rules: [
      {
        type: 'containsText',
        operator: 'containsText',
        text: 'Verified',
        priority: 1,
        style: { fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } } },
      },
      {
        type: 'containsText',
        operator: 'containsText',
        text: 'Pending review',
        priority: 2,
        style: { fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } } },
      },
      {
        type: 'containsText',
        operator: 'containsText',
        text: 'Failed',
        priority: 3,
        style: { fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF2F2' } } },
      },
    ],
  });

  // Sheet 2: Technical Validation Exceptions
  const s2 = wb.addWorksheet('Validation_Exceptions', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  s2.columns = [
    { header: 'Sr No', key: 'sr_no', width: 10 },
    { header: 'Form ID', key: 'form_id', width: 18 },
    { header: 'Training Centre', key: 'training_centre', width: 24 },
    { header: 'Field Name', key: 'field_name', width: 24 },
    { header: 'Extracted Value (Masked)', key: 'extracted_value_masked', width: 28 },
    { header: 'Validation Rule', key: 'validation_rule', width: 32 },
    { header: 'Confidence Score', key: 'confidence_score', width: 16 },
    { header: 'Exception Category', key: 'exception_category', width: 24 },
    { header: 'Reason for Flagging', key: 'reason', width: 46 },
    { header: 'Review Status', key: 'review_status', width: 16 },
    { header: 'Final Reviewer Decision', key: 'reviewer_decision', width: 24 },
  ];
  s2.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  s2.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  for (const ex of exceptions) s2.addRow(ex);

  // Sheet 3: OCR Confidence & Processing Telemetry
  const s3 = wb.addWorksheet('OCR_Confidence_Metrics', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  s3.columns = [
    { header: 'Sr No', key: 'sr_no', width: 10 },
    { header: 'Form ID', key: 'form_id', width: 18 },
    { header: 'Training Centre', key: 'training_centre', width: 24 },
    { header: 'Scan Quality', key: 'doc_quality', width: 20 },
    { header: 'Overall OCR Confidence %', key: 'overall_ocr_confidence', width: 22 },
    { header: 'Processing Time (ms)', key: 'processing_time_ms', width: 20 },
    { header: 'Days to DL Expiry', key: 'days_to_expiry', width: 18 },
    { header: 'Human Reviewed', key: 'human_reviewed', width: 16 },
    { header: 'eKYC Status', key: 'ekyc_status', width: 18 },
  ];
  s3.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  s3.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  for (const t of trainees) s3.addRow(t);

  // Sheet 4: Immutable Human-in-the-Loop Audit Trail
  const s4 = wb.addWorksheet('Audit_Correction_History', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  s4.columns = [
    { header: 'Audit ID', key: 'id', width: 10 },
    { header: 'Form ID', key: 'form_id', width: 18 },
    { header: 'Sr No', key: 'sr_no', width: 10 },
    { header: 'Field Name', key: 'field_name', width: 22 },
    { header: 'Original OCR Value', key: 'original_ocr_value', width: 26 },
    { header: 'Original Confidence', key: 'original_confidence', width: 18 },
    { header: 'Corrected Value', key: 'corrected_value', width: 26 },
    { header: 'Reviewer ID', key: 'reviewer_id', width: 20 },
    { header: 'Action', key: 'action_type', width: 16 },
    { header: 'Reason', key: 'reason', width: 34 },
    { header: 'Previous Status', key: 'previous_status', width: 18 },
    { header: 'New Status', key: 'new_status', width: 18 },
    { header: 'Timestamp', key: 'timestamp', width: 26 },
  ];
  s4.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  s4.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  for (const a of auditLogs) s4.addRow(a);

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export async function verifyRefresherExcelContract(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.getWorksheet('Trainee_Refresher_Data');
  if (!ws) {
    return { passed: false, reason: 'Primary worksheet Trainee_Refresher_Data missing' };
  }
  const headerVals: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headerVals[colNumber - 1] = String(cell.value || '');
  });

  const exactColumnCount = headerVals.length === 26;
  const exactOrderMatch = EXCEL_26_COLUMNS.every((col, idx) => headerVals[idx] === col);
  const dataRowCount = Math.max(0, ws.rowCount - 1);

  let unmaskedAadhaarFound = 0;
  let invalidJobNaFound = 0;
  let unmaskedAbhaFound = 0;
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const aadhaar = String(row.getCell(4).value || '');
    const abha = String(row.getCell(18).value || '');
    const jobRole = String(row.getCell(19).value || '');
    const jobCode = String(row.getCell(20).value || '');
    if (/^\d{12}$/.test(aadhaar.replace(/[\s-]/g, ''))) unmaskedAadhaarFound++;
    if (abha && /^\d{14}$/.test(abha.replace(/[\s-]/g, ''))) unmaskedAbhaFound++;
    if (jobRole !== 'NA' || jobCode !== 'NA') invalidJobNaFound++;
  }

  const passed =
    exactColumnCount &&
    exactOrderMatch &&
    dataRowCount >= 50 &&
    unmaskedAadhaarFound === 0 &&
    unmaskedAbhaFound === 0 &&
    invalidJobNaFound === 0;

  return {
    passed,
    worksheetName: ws.name,
    headerCount: headerVals.length,
    exactOrderMatch,
    dataRowCount,
    unmaskedAadhaarFound,
    unmaskedAbhaFound,
    invalidJobNaFound,
    autoFilterConfigured: Boolean(ws.autoFilter),
  };
}

export async function generateExceptionReportBuffer(): Promise<Buffer> {
  const db = getDb();
  const exceptions = db
    .prepare('SELECT * FROM validation_exceptions ORDER BY sr_no, id')
    .all() as Record<string, unknown>[];

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Exception_Report', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  ws.columns = [
    { header: 'Sr No', key: 'sr_no', width: 10 },
    { header: 'Synthetic Form ID', key: 'form_id', width: 18 },
    { header: 'Training Centre', key: 'training_centre', width: 24 },
    { header: 'Field Name', key: 'field_name', width: 24 },
    { header: 'Extracted Value (Masked)', key: 'extracted_value_masked', width: 30 },
    { header: 'Validation Rule', key: 'validation_rule', width: 32 },
    { header: 'Confidence Score', key: 'confidence_score', width: 16 },
    { header: 'Exception Category', key: 'exception_category', width: 24 },
    { header: 'Reason for Flagging', key: 'reason', width: 48 },
    { header: 'Review Status', key: 'review_status', width: 16 },
    { header: 'Final Reviewer Decision', key: 'reviewer_decision', width: 24 },
  ];
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  for (const ex of exceptions) {
    ws.addRow({
      ...ex,
      reviewer_decision: ex.reviewer_decision ?? 'Pending',
    });
  }

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export async function generateAccuracyReportBuffer(): Promise<Buffer> {
  const report = evaluateAgainstGroundTruth();
  const wb = new ExcelJS.Workbook();

  const summary = wb.addWorksheet('Accuracy_Summary');
  summary.columns = [
    { header: 'Metric', key: 'metric', width: 38 },
    { header: 'Measured Value', key: 'value', width: 22 },
  ];
  summary.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  summary.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };

  summary.addRows([
    { metric: 'Total Records Compared Against Isolated Ground Truth', value: report.totalRecordsCompared },
    { metric: 'Overall Character Error Rate (CER %)', value: `${report.overallCerPct}%` },
    { metric: 'Overall Word Error Rate (WER %)', value: `${report.overallWerPct}%` },
    { metric: 'Field-Level Exact Match Accuracy (%)', value: `${report.fieldExactMatchPct}%` },
    { metric: 'Extraction Precision (%)', value: `${report.extractionPrecisionPct}%` },
    { metric: 'Extraction Recall (%)', value: `${report.extractionRecallPct}%` },
    { metric: 'Extraction F1 Score (%)', value: `${report.extractionF1Pct}%` },
    { metric: 'False Acceptance Rate (%)', value: `${report.falseAcceptanceRatePct}%` },
    { metric: 'False Rejection Rate (%)', value: `${report.falseRejectionRatePct}%` },
    { metric: 'Exception Detection Recall (%)', value: `${report.exceptionDetectionRecallPct}%` },
  ]);

  const perRec = wb.addWorksheet('Per_Record_Ground_Truth');
  perRec.columns = [
    { header: 'Sr No', key: 'srNo', width: 10 },
    { header: 'Form ID', key: 'formId', width: 18 },
    { header: 'Scan Quality', key: 'scanQuality', width: 20 },
    { header: 'Handwritten', key: 'isHandwritten', width: 14 },
    { header: 'Exact Match %', key: 'exactMatchPct', width: 16 },
    { header: 'CER %', key: 'cerPct', width: 12 },
    { header: 'OCR Confidence %', key: 'ocrConfidence', width: 18 },
    { header: 'Actual eKYC Status', key: 'ekycStatus', width: 18 },
    { header: 'Expected Status', key: 'expectedStatus', width: 18 },
    { header: 'Mismatched Fields', key: 'mismatchedFields', width: 36 },
  ];
  perRec.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  perRec.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  for (const r of report.perRecordMetrics) {
    perRec.addRow({ ...r, mismatchedFields: r.mismatchedFields.join(', ') });
  }

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
