export type NavTab =
  | 'operations'
  | 'batch-history'
  | 'accuracy'
  | 'review'
  | 'excel'
  | 'rag'
  | 'audit'
  | 'deliverables';

export type UserRole =
  | 'Central Administrator'
  | 'Centre Manager'
  | 'Reviewer'
  | 'Centre Operator'
  | 'Auditor';

export interface MastersMetadata {
  version: string;
  lastUpdated: string;
  source: string;
  updatePolicy: string;
  workloadConsistencyNote: string;
  primaryBenchmarkCentre: string;
  dlCatalogueDisclaimer: string;
}

export interface ValidationPolicyInfo {
  startingHighConfidenceBand: number;
  highConfidenceThreshold: number;
  mediumConfidenceThreshold: number;
  trainingWeekStart: string;
  trainingWeekEnd: string;
  referenceDate: string;
  expiredLicensePolicy: string;
}

export interface OverviewResponse {
  summary: {
    total: number;
    verified: number;
    pending: number;
    failed: number;
    avg_ocr_confidence: number | null;
    avg_processing_ms: number | null;
    human_reviewed_count: number;
  };
  byCentre: {
    training_centre: string;
    total: number;
    verified: number;
    pending: number;
    failed: number;
  }[];
  exceptionCategories: {
    exception_category: string;
    severity: string;
    count: number;
  }[];
  recentBatches: {
    batch_id: string;
    source_type: string;
    status: string;
    total_forms: number;
    processed_forms: number;
    total_duration_ms: number;
    avg_duration_ms: number;
    started_at: string;
    completed_at: string | null;
  }[];
  liveProgress: BatchProgress;
}

export interface BatchProgress {
  batchId: string;
  status: 'idle' | 'generating' | 'processing' | 'completed' | 'failed';
  totalForms: number;
  processedForms: number;
  failedJobs: number;
  retryCount: number;
  workerConcurrency: number;
  totalDurationMs: number;
  avgDurationMs: number;
  lastUpdated: string;
}

export interface TraineeRecord {
  sr_no: number;
  form_id: string;
  batch_id: string;
  training_centre: string;
  location: string;
  name: string;
  aadhaar_masked: string;
  aadhaar_verhoeff_valid: number;
  dob: string;
  gender: string;
  religion: string;
  vulnerability: string;
  annual_income: number | null;
  education: string;
  contact_no: string;
  assessment_date: string;
  dl_no: string;
  dl_type: string;
  license_expiry_date: string;
  days_to_expiry: number | null;
  dependents: number | null;
  owner_driver: string;
  abha_no: string | null;
  job_role: string;
  job_code: string;
  email: string | null;
  youtube: string | null;
  facebook: string | null;
  instagram: string | null;
  ekyc_status: 'Verified' | 'Pending review' | 'Failed';
  ekyc_remarks: string;
  has_aadhaar_doc: number;
  has_dl_doc: number;
  doc_quality: string;
  overall_ocr_confidence: number;
  processing_time_ms: number;
  human_reviewed: number;
  reviewer_id: string | null;
  reviewed_at: string | null;
}

export interface ValidationException {
  id: number;
  sr_no: number;
  form_id: string;
  training_centre: string;
  field_name: string;
  extracted_value_masked: string;
  validation_rule: string;
  confidence_score: number;
  exception_category: string;
  reason: string;
  severity: string;
  review_status: string;
  reviewer_decision: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface AuditLogEntry {
  id: number;
  form_id: string;
  sr_no: number;
  field_name: string;
  original_ocr_value: string;
  original_confidence: number;
  corrected_value: string;
  reviewer_id: string;
  action_type: string;
  reason: string;
  previous_status: string;
  new_status: string;
  timestamp: string;
}

export interface AccuracyReportData {
  totalRecordsCompared: number;
  overallCerPct: number;
  overallWerPct: number;
  fieldExactMatchPct: number;
  extractionPrecisionPct: number;
  extractionRecallPct: number;
  extractionF1Pct: number;
  docClassificationAccuracyPct: number;
  exceptionDetectionPrecisionPct: number;
  exceptionDetectionRecallPct: number;
  exceptionDetectionF1Pct: number;
  falseAcceptanceRatePct: number;
  falseRejectionRatePct: number;
  humanCorrectionRatePct: number;
  humanReviewedRecords: number;
  avgProcessingTimeMs: number;
  measuredThroughputFormsPerHour: number;
  criticalFieldsAccuracy: { field: string; exactMatchPct: number; cerPct: number }[];
  byScanQuality: { quality: string; count: number; exactMatchPct: number; avgConfidence: number }[];
  printedVsHandwritten: { mode: string; count: number; exactMatchPct: number; cerPct: number }[];
  byDocType: {
    docType: string;
    docsProcessed: number;
    avgDocConfidence: number;
    avgClassificationConfidence: number;
    avgProcessingMs: number;
  }[];
  optionalBlankFieldsStats: {
    field: string;
    populatedGtCount: number;
    exactMatchWhenPopulatedPct: number;
    blankGtCount: number;
  }[];
  confidenceLayersNote: {
    layer: string;
    meaning: string;
  }[];
  methodologyAndDenominators: string;
  showcaseExamples: {
    category: string;
    srNo: number;
    formId: string;
    name: string;
    ocrConfidence: number;
    ekycStatus: string;
    note: string;
  }[];
  perRecordMetrics: {
    srNo: number;
    formId: string;
    scanQuality: string;
    isHandwritten: boolean;
    exactMatchPct: number;
    cerPct: number;
    ocrConfidence: number;
    ekycStatus: string;
    expectedStatus: string;
    mismatchedFields: string[];
  }[];
}
