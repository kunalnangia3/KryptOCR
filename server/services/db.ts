import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'dbskills.db');

let dbInstance: Database.Database | null = null;

function openAndInitDb(): Database.Database {
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('temp_store = MEMORY');
  db.pragma('cache_size = -16000');
  db.pragma('foreign_keys = ON');
  initSchema(db);
  seedKnowledgeBase(db);
  return db;
}

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(path.join(DATA_DIR, 'documents'), { recursive: true });
  fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });
  fs.mkdirSync(path.join(DATA_DIR, 'tessdata'), { recursive: true });

  try {
    dbInstance = openAndInitDb();
    return dbInstance;
  } catch (err) {
    const errMsg = (err as Error).message || '';
    if (errMsg.includes('malformed') || errMsg.includes('corrupt') || errMsg.includes('file is not a database')) {
      console.warn('Malformed SQLite DB detected, performing auto-recovery:', errMsg);
      try {
        if (dbInstance) {
          try { (dbInstance as Database.Database).close(); } catch {}
          dbInstance = null;
        }
        for (const suffix of ['', '-wal', '-shm']) {
          const p = `${DB_PATH}${suffix}`;
          if (fs.existsSync(p)) fs.unlinkSync(p);
        }
      } catch (cleanErr) {
        console.error('Error removing corrupted database files:', cleanErr);
      }
      dbInstance = openAndInitDb();
      return dbInstance;
    }
    throw err;
  }
}

function initSchema(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS batch_jobs (
      batch_id TEXT PRIMARY KEY,
      idempotency_key TEXT UNIQUE NOT NULL,
      source_type TEXT NOT NULL,
      ocr_engine TEXT NOT NULL DEFAULT 'tesseract_local',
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

    CREATE TABLE IF NOT EXISTS batch_doc_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id TEXT NOT NULL,
      doc_type TEXT NOT NULL,
      docs_processed INTEGER NOT NULL DEFAULT 0,
      avg_ms REAL NOT NULL DEFAULT 0,
      max_ms INTEGER NOT NULL DEFAULT 0,
      min_ms INTEGER NOT NULL DEFAULT 0,
      total_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_digest_configs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      centre_name TEXT NOT NULL,
      manager_name TEXT NOT NULL,
      manager_email TEXT NOT NULL,
      schedule_time TEXT NOT NULL DEFAULT '08:30',
      enabled INTEGER NOT NULL DEFAULT 1,
      include_critical_only INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(centre_name, manager_email)
    );

    CREATE TABLE IF NOT EXISTS daily_digest_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      digest_date TEXT NOT NULL,
      centre_name TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      total_forms INTEGER NOT NULL DEFAULT 0,
      verified_count INTEGER NOT NULL DEFAULT 0,
      pending_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      success_rate_pct REAL NOT NULL DEFAULT 0,
      critical_exceptions_count INTEGER NOT NULL DEFAULT 0,
      subject TEXT NOT NULL,
      body_text TEXT NOT NULL,
      body_html TEXT NOT NULL,
      delivery_status TEXT NOT NULL,
      sent_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS review_annotations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      form_id TEXT NOT NULL,
      doc_type TEXT NOT NULL,
      field_key TEXT NOT NULL,
      x_pct REAL NOT NULL,
      y_pct REAL NOT NULL,
      w_pct REAL NOT NULL,
      h_pct REAL NOT NULL,
      label TEXT NOT NULL,
      reviewer_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ocr_benchmark_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      form_id TEXT NOT NULL,
      engine_id TEXT NOT NULL,
      engine_label TEXT NOT NULL,
      doc_type TEXT NOT NULL DEFAULT 'Refresher Form',
      doc_confidence REAL NOT NULL DEFAULT 0,
      processing_ms INTEGER NOT NULL DEFAULT 0,
      extracted_fields_count INTEGER NOT NULL DEFAULT 0,
      sample_fields_json TEXT NOT NULL,
      raw_preview_text TEXT NOT NULL,
      raw_markdown TEXT,
      status TEXT NOT NULL,
      error_message TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_trainees_centre_status ON trainees(training_centre, ekyc_status);
    CREATE INDEX IF NOT EXISTS idx_trainees_batch_id ON trainees(batch_id);
    CREATE INDEX IF NOT EXISTS idx_exceptions_centre_form ON validation_exceptions(training_centre, form_id);
    CREATE INDEX IF NOT EXISTS idx_ocr_form_doctype ON ocr_extractions(form_id, doc_type);
    CREATE INDEX IF NOT EXISTS idx_audit_form_ts ON audit_history(form_id, timestamp);
    CREATE INDEX IF NOT EXISTS idx_batch_doc_metrics_batch ON batch_doc_metrics(batch_id);
    CREATE INDEX IF NOT EXISTS idx_ocr_bench_form ON ocr_benchmark_runs(form_id, created_at);
  `);

  // Non-destructive column migrations for pre-existing databases
  const schemaMigrations = [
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
    'ALTER TABLE batch_jobs ADD COLUMN retry_parent_batch_id TEXT',
    "ALTER TABLE batch_jobs ADD COLUMN ocr_engine TEXT NOT NULL DEFAULT 'tesseract_local'",
    'ALTER TABLE trainees ADD COLUMN assigned_reviewer TEXT',
    "ALTER TABLE trainees ADD COLUMN review_priority TEXT NOT NULL DEFAULT 'Standard'",
    'ALTER TABLE trainees ADD COLUMN sla_due_at TEXT',
  ];
  for (const sql of schemaMigrations) {
    try {
      db.exec(sql);
    } catch {
      // Column already exists
    }
  }

  seedDigestDefaults(db);
}

function seedDigestDefaults(db: Database.Database) {
  const count = db.prepare('SELECT COUNT(*) as c FROM daily_digest_configs').get() as { c: number };
  if (count.c > 0) return;

  const now = new Date().toISOString();
  const defaults = [
    { centre: 'Kharghar Navi Mumbai', name: 'Rajesh Kulkarni (CM)', email: 'cm.kharghar@kryptocr.local', time: '08:30' },
    { centre: 'Pune Pimpri-Chinchwad', name: 'Sneha Deshmukh (CM)', email: 'cm.pune@kryptocr.local', time: '08:30' },
    { centre: 'Bengaluru Peenya', name: 'Karthik Rao (CM)', email: 'cm.bengaluru@kryptocr.local', time: '08:30' },
    { centre: 'All Centres', name: 'Central Operations Director', email: 'ops.director@kryptocr.local', time: '09:00' },
  ];
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO daily_digest_configs
      (centre_name, manager_name, manager_email, schedule_time, enabled, include_critical_only, created_at, updated_at)
    VALUES (?, ?, ?, ?, 1, 0, ?, ?)
  `);
  for (const d of defaults) {
    stmt.run(d.centre, d.name, d.email, d.time, now, now);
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
