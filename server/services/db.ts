import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'dbskills.db');

let dbInstance: Database.Database | null = null;

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(path.join(DATA_DIR, 'documents'), { recursive: true });
  fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });
  fs.mkdirSync(path.join(DATA_DIR, 'tessdata'), { recursive: true });

  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  initSchema(db);
  seedKnowledgeBase(db);
  dbInstance = db;
  return db;
}

function initSchema(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS batch_jobs (
      batch_id TEXT PRIMARY KEY,
      idempotency_key TEXT UNIQUE NOT NULL,
      source_type TEXT NOT NULL,
      status TEXT NOT NULL,
      total_forms INTEGER NOT NULL DEFAULT 0,
      processed_forms INTEGER NOT NULL DEFAULT 0,
      failed_jobs INTEGER NOT NULL DEFAULT 0,
      retry_count INTEGER NOT NULL DEFAULT 0,
      worker_concurrency INTEGER NOT NULL DEFAULT 4,
      total_duration_ms INTEGER NOT NULL DEFAULT 0,
      avg_duration_ms REAL NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS trainees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sr_no INTEGER UNIQUE NOT NULL,
      form_id TEXT UNIQUE NOT NULL,
      batch_id TEXT NOT NULL,
      training_centre TEXT NOT NULL,
      location TEXT NOT NULL,
      name TEXT NOT NULL,
      aadhaar_masked TEXT NOT NULL,
      aadhaar_hash TEXT NOT NULL,
      aadhaar_verhoeff_valid INTEGER NOT NULL DEFAULT 0,
      dob TEXT NOT NULL,
      gender TEXT NOT NULL,
      religion TEXT NOT NULL,
      vulnerability TEXT NOT NULL,
      annual_income REAL,
      education TEXT NOT NULL,
      contact_no TEXT NOT NULL,
      assessment_date TEXT NOT NULL,
      dl_no TEXT NOT NULL,
      dl_type TEXT NOT NULL,
      license_expiry_date TEXT NOT NULL,
      days_to_expiry INTEGER,
      dependents INTEGER,
      owner_driver TEXT NOT NULL,
      abha_no TEXT,
      job_role TEXT NOT NULL DEFAULT 'NA',
      job_code TEXT NOT NULL DEFAULT 'NA',
      email TEXT,
      youtube TEXT,
      facebook TEXT,
      instagram TEXT,
      ekyc_status TEXT NOT NULL,
      ekyc_remarks TEXT NOT NULL,
      has_aadhaar_doc INTEGER NOT NULL DEFAULT 1,
      has_dl_doc INTEGER NOT NULL DEFAULT 1,
      doc_quality TEXT NOT NULL DEFAULT 'clean_printed',
      overall_ocr_confidence REAL NOT NULL DEFAULT 0,
      processing_time_ms INTEGER NOT NULL DEFAULT 0,
      human_reviewed INTEGER NOT NULL DEFAULT 0,
      reviewer_id TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ocr_extractions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      form_id TEXT NOT NULL,
      doc_type TEXT NOT NULL,
      source_doc_id TEXT,
      original_filename TEXT,
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      file_hash_sha256 TEXT,
      page_count INTEGER NOT NULL DEFAULT 1,
      preprocessing_profile TEXT NOT NULL DEFAULT 'standard_deskew_v1',
      image_path TEXT NOT NULL,
      preprocessed_path TEXT NOT NULL,
      raw_ocr_text TEXT NOT NULL,
      raw_ocr_value_json TEXT,
      normalized_value_json TEXT,
      accepted_value_json TEXT,
      extracted_json TEXT NOT NULL,
      field_confidences_json TEXT NOT NULL,
      bbox_summary_json TEXT,
      doc_confidence REAL NOT NULL,
      classification_confidence REAL NOT NULL DEFAULT 98.0,
      skew_angle REAL NOT NULL DEFAULT 0,
      blur_score REAL NOT NULL DEFAULT 0,
      ocr_engine TEXT NOT NULL DEFAULT 'Tesseract.js-LSTM-Local-v7',
      processing_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fixture_manifest (
      sr_no INTEGER PRIMARY KEY,
      form_id TEXT UNIQUE NOT NULL,
      training_centre TEXT NOT NULL,
      location TEXT NOT NULL,
      source_doc_ids_json TEXT NOT NULL,
      file_names_json TEXT NOT NULL,
      file_hashes_json TEXT NOT NULL,
      doc_types_json TEXT NOT NULL,
      scan_quality TEXT NOT NULL,
      is_handwritten INTEGER NOT NULL,
      ground_truth_ref TEXT NOT NULL,
      injected_defects_json TEXT NOT NULL,
      expected_outcome TEXT NOT NULL,
      manifest_version TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS experiment_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fixture_id TEXT NOT NULL,
      model_version TEXT NOT NULL,
      prompt_version TEXT NOT NULL,
      user_authorized INTEGER NOT NULL,
      synthetic_verified INTEGER NOT NULL,
      question TEXT NOT NULL,
      result_summary TEXT NOT NULL,
      latency_ms INTEGER NOT NULL,
      estimated_cost_inr REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS validation_exceptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sr_no INTEGER NOT NULL,
      form_id TEXT NOT NULL,
      training_centre TEXT NOT NULL,
      field_name TEXT NOT NULL,
      extracted_value_masked TEXT NOT NULL,
      validation_rule TEXT NOT NULL,
      confidence_score REAL NOT NULL,
      exception_category TEXT NOT NULL,
      reason TEXT NOT NULL,
      severity TEXT NOT NULL,
      review_status TEXT NOT NULL DEFAULT 'Open',
      reviewer_decision TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      form_id TEXT NOT NULL,
      sr_no INTEGER NOT NULL,
      field_name TEXT NOT NULL,
      original_ocr_value TEXT NOT NULL,
      original_confidence REAL NOT NULL,
      corrected_value TEXT NOT NULL,
      reviewer_id TEXT NOT NULL,
      action_type TEXT NOT NULL,
      reason TEXT NOT NULL,
      previous_status TEXT NOT NULL,
      new_status TEXT NOT NULL,
      timestamp TEXT NOT NULL
    );

    -- Strictly isolated from the OCR & extraction pipeline; only queried by accuracyEvaluator.ts
    CREATE TABLE IF NOT EXISTS ground_truth (
      sr_no INTEGER PRIMARY KEY,
      form_id TEXT UNIQUE NOT NULL,
      training_centre TEXT NOT NULL,
      location TEXT NOT NULL,
      name TEXT NOT NULL,
      aadhaar_masked TEXT NOT NULL,
      aadhaar_valid INTEGER NOT NULL,
      dob TEXT NOT NULL,
      gender TEXT NOT NULL,
      religion TEXT NOT NULL,
      vulnerability TEXT NOT NULL,
      annual_income REAL NOT NULL,
      education TEXT NOT NULL,
      contact_no TEXT NOT NULL,
      assessment_date TEXT NOT NULL,
      dl_no TEXT NOT NULL,
      dl_type TEXT NOT NULL,
      license_expiry_date TEXT NOT NULL,
      dependents INTEGER NOT NULL,
      owner_driver TEXT NOT NULL,
      abha_no TEXT,
      email TEXT,
      youtube TEXT,
      facebook TEXT,
      instagram TEXT,
      has_aadhaar_doc INTEGER NOT NULL,
      has_dl_doc INTEGER NOT NULL,
      is_handwritten INTEGER NOT NULL,
      scan_quality TEXT NOT NULL,
      injected_defects_json TEXT NOT NULL,
      expected_ekyc_status TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS kb_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doc_code TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      department_scope TEXT NOT NULL,
      page_ref TEXT NOT NULL,
      content TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rag_query_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_role TEXT NOT NULL,
      centre_scope TEXT NOT NULL,
      question TEXT NOT NULL,
      intent_type TEXT NOT NULL,
      sql_executed TEXT,
      mode TEXT NOT NULL,
      answer TEXT NOT NULL,
      citations_json TEXT NOT NULL,
      latency_ms INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Non-destructive column migrations for pre-existing dbskills.db databases
  const ocrMigrations = [
    'ALTER TABLE ocr_extractions ADD COLUMN source_doc_id TEXT',
    'ALTER TABLE ocr_extractions ADD COLUMN original_filename TEXT',
    'ALTER TABLE ocr_extractions ADD COLUMN file_size_bytes INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE ocr_extractions ADD COLUMN file_hash_sha256 TEXT',
    'ALTER TABLE ocr_extractions ADD COLUMN page_count INTEGER NOT NULL DEFAULT 1',
    "ALTER TABLE ocr_extractions ADD COLUMN preprocessing_profile TEXT NOT NULL DEFAULT 'standard_deskew_v1'",
    'ALTER TABLE ocr_extractions ADD COLUMN raw_ocr_value_json TEXT',
    'ALTER TABLE ocr_extractions ADD COLUMN normalized_value_json TEXT',
    'ALTER TABLE ocr_extractions ADD COLUMN accepted_value_json TEXT',
    'ALTER TABLE ocr_extractions ADD COLUMN bbox_summary_json TEXT',
    'ALTER TABLE ocr_extractions ADD COLUMN classification_confidence REAL NOT NULL DEFAULT 98.0',
  ];
  for (const sql of ocrMigrations) {
    try {
      db.exec(sql);
    } catch {
      // Column already exists
    }
  }
}

function seedKnowledgeBase(db: Database.Database) {
  const count = db.prepare('SELECT COUNT(*) as c FROM kb_documents').get() as { c: number };
  if (count.c > 0) return;

  const docs = [
    {
      doc_code: 'SOP-IDP-001',
      title: 'Driver Refresher Form & eKYC Standard Operating Procedure',
      category: 'SOP',
      department_scope: 'All Centres',
      page_ref: 'SOP-IDP-001 · Section 3.2 (p. 4)',
      content:
        'All commercial vehicle refresher trainees must submit a signed Refresher Training Form along with supporting identity and driving licence copies. Staff must never invent or silently alter unreadable handwritten entries. Records with OCR confidence below 95% or any cross-document discrepancy (name spelling variance, DOB conflict, invalid Verhoeff checksum, expired DL, or DL expiring within 90 days) must be routed to the human verification queue.',
    },
    {
      doc_code: 'POL-PRIV-002',
      title: 'Aadhaar Act 2016 & DPDP Act 2023 Data Protection Policy',
      category: 'Compliance',
      department_scope: 'All Centres',
      page_ref: 'POL-PRIV-002 · Clause 4.1 (p. 7)',
      content:
        'Aadhaar numbers are sensitive personal identifiers. In accordance with UIDAI masking norms and the Digital Personal Data Protection Act, 2023, only the last 4 digits (XXXX-XXXX-1234) may be displayed in UI tables, Excel workbooks, logs, and exception reports. Verhoeff checksum validation confirms mathematical structure on synthetic test fixtures only and does not constitute UIDAI authentication. Sensitive demographic fields such as religion require explicit documented lawful purpose prior to production retention.',
    },
    {
      doc_code: 'CIR-MORTH-2026',
      title: 'MoRTH Commercial Driving Licence Eligibility & Refresher Circular',
      category: 'Government Circular',
      department_scope: 'All Centres',
      page_ref: 'MoRTH/TR/2026/18 · Para 2 (p. 2)',
      content:
        'Transport and Heavy Motor Vehicle categories (HMV, HGMV, HPMV, HTV, LMV-TR, TRANS, MGV) require minimum age 20 years on the assessment date. Light Motor Vehicle (LMV) and Motorcycle (MCWG) require minimum age 18 years. Driving licences that are expired as of the assessment date fail refresher clearance immediately; licences expiring within 90 days must be flagged Pending review for renewal advisory.',
    },
    {
      doc_code: 'SOP-OPS-004',
      title: 'Offline Deployment, CERT-In Logging & 500 Forms/Day Scaling Guide',
      category: 'Operations',
      department_scope: 'All Centres',
      page_ref: 'SOP-OPS-004 · Section 6 (p. 11)',
      content:
        'Normal operations average 30 trainees per centre per day across 10 centres (1,500/week over Monday-Friday), peaking at 500 forms/day (~63 forms/hour over 8 hours). Production servers operate on an isolated internal Docker network with outbound internet egress blocked at OS firewall level. System and audit logs are retained locally in India for at least 180 days per CERT-In April 2022 Directions.',
    },
    {
      doc_code: 'SOP-HITL-005',
      title: 'Human-in-the-Loop Exception Resolution Protocol',
      category: 'SOP',
      department_scope: 'All Centres',
      page_ref: 'SOP-HITL-005 · Section 2 (p. 3)',
      content:
        'Reviewers inspecting flagged records must cross-check the scanned refresher form against the Aadhaar and Driving Licence previews. Any manual edit must record reviewer ID, timestamp, and reason while preserving the original OCR extracted text and confidence score immutably in audit_history. Saving a correction automatically re-triggers deterministic cross-document validation and updates eKYC Status.',
    },
  ];

  const insert = db.prepare(`
    INSERT INTO kb_documents (doc_code, title, category, department_scope, page_ref, content, updated_at)
    VALUES (@doc_code, @title, @category, @department_scope, @page_ref, @content, @updated_at)
  `);
  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    for (const d of docs) {
      insert.run({ ...d, updated_at: now });
    }
  });
  tx();
}
