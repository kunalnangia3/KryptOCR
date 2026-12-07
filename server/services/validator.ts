import {
  ALLOWED_DL_TYPES,
  ALLOWED_EDUCATION,
  ALLOWED_GENDERS,
  ALLOWED_OWNER_DRIVER,
  ALLOWED_RELIGIONS,
  ALLOWED_VULNERABILITIES,
  LOCATION_MASTER,
  VALIDATION_POLICY,
} from '../config/masters.ts';
import { hashSensitiveId, maskAadhaar, validateVerhoeff } from '../utils/verhoeff.ts';

export interface CrossDocPayload {
  srNo: number;
  formId: string;
  trainingCentre: string;
  location: string;
  formFields: Record<string, string>;
  aadhaarFields: Record<string, string> | null;
  dlFields: Record<string, string> | null;
  fieldConfidences: Record<string, number>;
  overallOcrConfidence: number;
  hasAadhaarDoc: boolean;
  hasDlDoc: boolean;
  docQuality: string;
  existingAadhaarHashes: Map<string, number>; // hash -> first srNo
  existingDlNos: Map<string, number>; // normalized dl -> first srNo
}

export interface ExceptionItem {
  srNo: number;
  formId: string;
  trainingCentre: string;
  fieldName: string;
  extractedValueMasked: string;
  validationRule: string;
  confidenceScore: number;
  exceptionCategory: string;
  reason: string;
  severity: 'Critical' | 'Warning';
}

export interface ValidationOutcome {
  normalizedRecord: {
    sr_no: number;
    form_id: string;
    training_centre: string;
    location: string;
    name: string;
    aadhaar_masked: string;
    aadhaar_hash: string;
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
  };
  exceptions: ExceptionItem[];
}

function normalizeName(s: string | undefined): string {
  return (s || '').trim().replace(/\s+/g, ' ').toUpperCase();
}

function normalizeDl(s: string | undefined): string {
  return (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function parseIsoDate(raw: string | undefined): Date | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\//g, '-');
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleaned);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return dt;
}

function diffDays(a: Date, b: Date): number {
  return Math.round((a.getTime() - b.getTime()) / (1000 * 60 * 60 * 24));
}

function calcAgeYears(dob: Date, refDate: Date): number {
  let age = refDate.getUTCFullYear() - dob.getUTCFullYear();
  const mDiff = refDate.getUTCMonth() - dob.getUTCMonth();
  if (mDiff < 0 || (mDiff === 0 && refDate.getUTCDate() < dob.getUTCDate())) {
    age--;
  }
  return age;
}

export function validateTraineeCrossDocument(input: CrossDocPayload): ValidationOutcome {
  const f = input.formFields;
  const a = input.aadhaarFields;
  const d = input.dlFields;
  const exceptions: ExceptionItem[] = [];

  const conf = (field: string) =>
    input.fieldConfidences[field] ?? input.overallOcrConfidence ?? 0;

  const locationMasterHit = LOCATION_MASTER.find(
    (m) => m.location.toLowerCase() === (f.location || input.location || '').trim().toLowerCase()
  );
  const location = locationMasterHit ? locationMasterHit.location : (f.location || input.location || '').trim();
  const trainingCentre = locationMasterHit ? locationMasterHit.centre : input.trainingCentre;

  if (!locationMasterHit) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Location',
      extractedValueMasked: location || '(missing)',
      validationRule: 'Location Master Consistency Check',
      confidenceScore: conf('location'),
      exceptionCategory: 'Invalid format',
      reason: `Location "${location}" does not match predefined 50-location master`,
      severity: 'Warning',
    });
  }

  // Supporting documents presence
  if (!input.hasAadhaarDoc || !a) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Aadhaar Document',
      extractedValueMasked: 'MISSING',
      validationRule: 'Mandatory Supporting Document Presence',
      confidenceScore: 0,
      exceptionCategory: 'Missing supporting document',
      reason: 'Supporting Aadhaar card image was not submitted',
      severity: 'Critical',
    });
  }
  if (!input.hasDlDoc || !d) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Driving Licence Document',
      extractedValueMasked: 'MISSING',
      validationRule: 'Mandatory Supporting Document Presence',
      confidenceScore: 0,
      exceptionCategory: 'Missing supporting document',
      reason: 'Supporting Driving Licence image was not submitted',
      severity: 'Critical',
    });
  }

  // 3. NAME cross-document check
  const formName = (f.name || '').trim();
  const aadhaarName = (a?.name || '').trim();
  const dlName = (d?.name || '').trim();

  if (!formName) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'NAME',
      extractedValueMasked: '(missing)',
      validationRule: 'Required Field & Cross-Doc Name Match',
      confidenceScore: conf('name'),
      exceptionCategory: 'Missing required field',
      reason: 'Trainee name missing or unreadable on refresher form',
      severity: 'Critical',
    });
  } else {
    if (a && aadhaarName && normalizeName(formName) !== normalizeName(aadhaarName)) {
      exceptions.push({
        srNo: input.srNo,
        formId: input.formId,
        trainingCentre,
        fieldName: 'NAME',
        extractedValueMasked: `${formName} vs Aadhaar: ${aadhaarName}`,
        validationRule: 'Cross-Document Name Match (Form vs Aadhaar)',
        confidenceScore: conf('name'),
        exceptionCategory: 'Name mismatch',
        reason: `Form name "${formName}" differs from Aadhaar name "${aadhaarName}"`,
        severity: 'Warning',
      });
    }
    if (d && dlName && normalizeName(formName) !== normalizeName(dlName)) {
      exceptions.push({
        srNo: input.srNo,
        formId: input.formId,
        trainingCentre,
        fieldName: 'NAME',
        extractedValueMasked: `${formName} vs DL: ${dlName}`,
        validationRule: 'Cross-Document Name Match (Form vs DL)',
        confidenceScore: conf('name'),
        exceptionCategory: 'Name mismatch',
        reason: `Form name "${formName}" differs from DL name "${dlName}"`,
        severity: 'Warning',
      });
    }
  }

  // 4. Aadhaar no: 12 digits + Verhoeff + Duplicate + Mask
  const rawAadhaarDigits = (a?.aadhaar_no || f.aadhaar_no || '').replace(/\D/g, '');
  const aadhaarMasked = rawAadhaarDigits ? maskAadhaar(rawAadhaarDigits) : 'XXXX-XXXX-XXXX';
  const aadhaarHash = rawAadhaarDigits ? hashSensitiveId(rawAadhaarDigits) : `missing_${input.srNo}`;
  const verhoeffOk = rawAadhaarDigits.length === 12 && validateVerhoeff(rawAadhaarDigits);

  if (!rawAadhaarDigits) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Aadhaar no',
      extractedValueMasked: 'MISSING',
      validationRule: '12-Digit Format & Verhoeff Checksum',
      confidenceScore: conf('aadhaar_no'),
      exceptionCategory: 'Missing required field',
      reason: 'Aadhaar number could not be extracted',
      severity: 'Critical',
    });
  } else if (!verhoeffOk) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Aadhaar no',
      extractedValueMasked: aadhaarMasked,
      validationRule: '12-Digit Format & Verhoeff Checksum',
      confidenceScore: conf('aadhaar_no'),
      exceptionCategory: 'Invalid Aadhaar checksum',
      reason: `Masked Aadhaar ${aadhaarMasked} failed 12-digit Verhoeff checksum validation`,
      severity: 'Critical',
    });
  } else if (input.existingAadhaarHashes.has(aadhaarHash)) {
    const firstSr = input.existingAadhaarHashes.get(aadhaarHash);
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Aadhaar no',
      extractedValueMasked: aadhaarMasked,
      validationRule: 'Duplicate Aadhaar Identifier Check',
      confidenceScore: conf('aadhaar_no'),
      exceptionCategory: 'Duplicate record',
      reason: `Duplicate Aadhaar (${aadhaarMasked}) already registered under Sr No ${firstSr}`,
      severity: 'Critical',
    });
  }

  // 5. DOB cross-check + age vs DL class
  const formDobStr = (f.dob || '').trim();
  const aadhaarDobStr = (a?.dob || '').trim();
  const dlDobStr = (d?.dob || '').trim();
  const formDob = parseIsoDate(formDobStr);
  const aadhaarDob = parseIsoDate(aadhaarDobStr);
  const dlDob = parseIsoDate(dlDobStr);

  if (!formDob) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Date of Birth',
      extractedValueMasked: formDobStr || '(missing)',
      validationRule: 'Valid ISO Date Format',
      confidenceScore: conf('dob'),
      exceptionCategory: 'Invalid format',
      reason: `Invalid or missing Date of Birth "${formDobStr}"`,
      severity: 'Critical',
    });
  } else {
    if (aadhaarDob && formDobStr !== aadhaarDobStr) {
      exceptions.push({
        srNo: input.srNo,
        formId: input.formId,
        trainingCentre,
        fieldName: 'Date of Birth',
        extractedValueMasked: `${formDobStr} vs Aadhaar ${aadhaarDobStr}`,
        validationRule: 'Cross-Document DOB Match (Form vs Aadhaar)',
        confidenceScore: conf('dob'),
        exceptionCategory: 'Date-of-birth mismatch',
        reason: `Form DOB (${formDobStr}) conflicts with Aadhaar DOB (${aadhaarDobStr})`,
        severity: 'Critical',
      });
    }
    if (dlDob && formDobStr !== dlDobStr) {
      exceptions.push({
        srNo: input.srNo,
        formId: input.formId,
        trainingCentre,
        fieldName: 'Date of Birth',
        extractedValueMasked: `${formDobStr} vs DL ${dlDobStr}`,
        validationRule: 'Cross-Document DOB Match (Form vs DL)',
        confidenceScore: conf('dob'),
        exceptionCategory: 'Date-of-birth mismatch',
        reason: `Form DOB (${formDobStr}) conflicts with Driving Licence DOB (${dlDobStr})`,
        severity: 'Critical',
      });
    }
  }

  // 6..10 Controlled masters
  const gender = ALLOWED_GENDERS.includes(f.gender as (typeof ALLOWED_GENDERS)[number])
    ? f.gender
    : 'Not specified';
  if (!ALLOWED_GENDERS.includes(f.gender as (typeof ALLOWED_GENDERS)[number])) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Gender',
      extractedValueMasked: f.gender || '(missing)',
      validationRule: 'Gender Allowed-Value Master',
      confidenceScore: conf('gender'),
      exceptionCategory: 'Invalid format',
      reason: `Gender "${f.gender || ''}" is not in allowed master`,
      severity: 'Warning',
    });
  }

  const religion = ALLOWED_RELIGIONS.includes(f.religion as (typeof ALLOWED_RELIGIONS)[number])
    ? f.religion
    : 'Not specified';
  const vulnerability = ALLOWED_VULNERABILITIES.includes(
    f.vulnerability as (typeof ALLOWED_VULNERABILITIES)[number]
  )
    ? f.vulnerability
    : 'Not specified';
  const education = ALLOWED_EDUCATION.includes(f.education as (typeof ALLOWED_EDUCATION)[number])
    ? f.education
    : 'Not specified';

  // 9. Annual Income
  const rawIncome = (f.annual_income || '').replace(/[,₹\s]/g, '');
  const parsedIncome = rawIncome !== '' && /^-?\d+(\.\d+)?$/.test(rawIncome) ? Number(rawIncome) : null;
  if (
    parsedIncome === null ||
    parsedIncome < VALIDATION_POLICY.minIncomeInr ||
    parsedIncome > VALIDATION_POLICY.maxIncomeInr
  ) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Annual Income',
      extractedValueMasked: f.annual_income || '(unreadable)',
      validationRule: `Numeric INR (${VALIDATION_POLICY.minIncomeInr} - ${VALIDATION_POLICY.maxIncomeInr})`,
      confidenceScore: conf('annual_income'),
      exceptionCategory: parsedIncome !== null && parsedIncome < 0 ? 'Invalid format' : 'Unreadable or out-of-range value',
      reason: `Annual income "${f.annual_income || ''}" is invalid or outside plausible INR range`,
      severity: 'Critical',
    });
  }

  // 11. Contact no
  const contactDigits = (f.contact_no || '').replace(/\D/g, '');
  if (!/^[6-9]\d{9}$/.test(contactDigits)) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Contact no of Trainee',
      extractedValueMasked: f.contact_no || '(missing)',
      validationRule: '10-Digit Mobile Starting with 6-9',
      confidenceScore: conf('contact_no'),
      exceptionCategory: 'Invalid contact number',
      reason: `Contact number "${f.contact_no || ''}" must be 10 digits starting with 6-9`,
      severity: 'Critical',
    });
  }

  // 12. Assessment Date
  const assessStr = (f.assessment_date || '').trim();
  const assessDate = parseIsoDate(assessStr);
  const refDate = parseIsoDate(VALIDATION_POLICY.referenceDate)!;
  const weekStart = parseIsoDate(VALIDATION_POLICY.trainingWeekStart)!;
  const weekEnd = parseIsoDate(VALIDATION_POLICY.trainingWeekEnd)!;

  if (!assessDate) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Assessment Date',
      extractedValueMasked: assessStr || '(missing)',
      validationRule: 'Valid Date Within Training Week',
      confidenceScore: conf('assessment_date'),
      exceptionCategory: 'Invalid format',
      reason: `Invalid assessment date "${assessStr}"`,
      severity: 'Critical',
    });
  } else if (assessDate > refDate || assessDate < weekStart || assessDate > weekEnd) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Assessment Date',
      extractedValueMasked: assessStr,
      validationRule: 'Assessment Date Not Future & Within Training Week',
      confidenceScore: conf('assessment_date'),
      exceptionCategory: 'Conflicting dates',
      reason: `Assessment date ${assessStr} falls outside training week (${VALIDATION_POLICY.trainingWeekStart} to ${VALIDATION_POLICY.trainingWeekEnd})`,
      severity: 'Warning',
    });
  }

  // 13. DL No
  const rawDl = (d?.dl_no || f.dl_no || '').trim();
  const normDl = normalizeDl(rawDl);
  const dlRegex = /^[A-Z]{2}\d{2}(19|20)\d{2}\d{7}$/;
  if (!normDl || !dlRegex.test(normDl)) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'DL No',
      extractedValueMasked: rawDl || '(missing)',
      validationRule: 'Indian State+RTO+Year+Serial DL Format',
      confidenceScore: conf('dl_no'),
      exceptionCategory: 'Invalid licence format',
      reason: `DL number "${rawDl || ''}" does not match Indian state/RTO/year/serial format`,
      severity: 'Critical',
    });
  } else if (input.existingDlNos.has(normDl)) {
    const firstSr = input.existingDlNos.get(normDl);
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'DL No',
      extractedValueMasked: rawDl,
      validationRule: 'Duplicate Driving Licence Check',
      confidenceScore: conf('dl_no'),
      exceptionCategory: 'Duplicate record',
      reason: `Duplicate DL No "${rawDl}" already registered under Sr No ${firstSr}`,
      severity: 'Critical',
    });
  }

  // 14. DL Type + Age check
  const dlType = (d?.dl_type || f.dl_type || '').trim().toUpperCase();
  const dlSpec = ALLOWED_DL_TYPES[dlType];
  if (!dlSpec) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'DL Type',
      extractedValueMasked: dlType || '(missing)',
      validationRule: 'Recognised Indian Licence Class Master',
      confidenceScore: conf('dl_type'),
      exceptionCategory: 'Invalid licence format',
      reason: `DL class "${dlType}" is not in recognised Indian DL reference master`,
      severity: 'Critical',
    });
  } else if (formDob && assessDate) {
    const age = calcAgeYears(formDob, assessDate);
    if (age < dlSpec.minAge) {
      exceptions.push({
        srNo: input.srNo,
        formId: input.formId,
        trainingCentre,
        fieldName: 'Date of Birth',
        extractedValueMasked: `Age ${age} for ${dlType}`,
        validationRule: `Minimum Age >= ${dlSpec.minAge} for ${dlType}`,
        confidenceScore: conf('dob'),
        exceptionCategory: 'Age eligibility mismatch',
        reason: `Trainee age (${age}) is below minimum ${dlSpec.minAge} years required for ${dlType}`,
        severity: 'Critical',
      });
    }
  }

  // 15. LICENSE EXPIRY DATE (credential/eligibility finding, not identity fraud)
  const expiryStr = (d?.license_expiry_date || f.license_expiry_date || '').trim();
  const expiryDate = parseIsoDate(expiryStr);
  let daysRemaining: number | null = null;
  if (!expiryDate) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'LICENSE EXPIRY DATE',
      extractedValueMasked: expiryStr || '(missing)',
      validationRule: 'Valid Licence Expiry Date',
      confidenceScore: conf('license_expiry_date'),
      exceptionCategory: 'Invalid format',
      reason: `Licence expiry date "${expiryStr}" is missing or invalid`,
      severity: 'Critical',
    });
  } else if (assessDate) {
    daysRemaining = diffDays(expiryDate, assessDate);
    if (daysRemaining <= 0) {
      exceptions.push({
        srNo: input.srNo,
        formId: input.formId,
        trainingCentre,
        fieldName: 'LICENSE EXPIRY DATE',
        extractedValueMasked: `${expiryStr} (${daysRemaining}d)`,
        validationRule: `Licence Active on Assessment Date (Policy: ${VALIDATION_POLICY.expiredLicensePolicy})`,
        confidenceScore: conf('license_expiry_date'),
        exceptionCategory: 'Expired licence',
        reason: `Driving licence expired on ${expiryStr} (${Math.abs(daysRemaining)} days before assessment; eligibility finding, not identity fraud)`,
        severity: VALIDATION_POLICY.expiredLicensePolicy === 'Failed' ? 'Critical' : 'Warning',
      });
    } else if (daysRemaining <= VALIDATION_POLICY.expiryWarningDays) {
      exceptions.push({
        srNo: input.srNo,
        formId: input.formId,
        trainingCentre,
        fieldName: 'LICENSE EXPIRY DATE',
        extractedValueMasked: `${expiryStr} (${daysRemaining}d left)`,
        validationRule: 'Licence Expiry > 90 Days Advisory',
        confidenceScore: conf('license_expiry_date'),
        exceptionCategory: 'Expiring within 90 days',
        reason: `Driving licence expires in ${daysRemaining} days (${expiryStr}) — renewal advisory required`,
        severity: 'Warning',
      });
    }
  }

  // 16. Dependents
  const depRaw = (f.dependents || '').trim();
  const parsedDep = depRaw !== '' && /^\d+$/.test(depRaw) ? Number(depRaw) : null;
  if (
    parsedDep === null ||
    parsedDep < VALIDATION_POLICY.minDependents ||
    parsedDep > VALIDATION_POLICY.maxDependents
  ) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'No. Of Dependent Family Members',
      extractedValueMasked: depRaw || '(missing)',
      validationRule: `Whole Number (${VALIDATION_POLICY.minDependents}..${VALIDATION_POLICY.maxDependents})`,
      confidenceScore: conf('dependents'),
      exceptionCategory: 'Invalid format',
      reason: `Dependent count "${depRaw}" is invalid or unreadable`,
      severity: 'Warning',
    });
  }

  // 17. Owner / Driver
  const ownerDriver = ALLOWED_OWNER_DRIVER.includes(f.owner_driver as (typeof ALLOWED_OWNER_DRIVER)[number])
    ? f.owner_driver
    : 'Driver';

  // 18. ABHA optional 14 digits
  const abhaDigits = (f.abha_no || '').replace(/\D/g, '');
  if ((f.abha_no || '').trim() !== '' && abhaDigits.length !== 14) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'ABHA no',
      extractedValueMasked: f.abha_no || '',
      validationRule: 'Optional 14-Digit ABHA Format',
      confidenceScore: conf('abha_no'),
      exceptionCategory: 'Invalid format',
      reason: `Optional ABHA "${f.abha_no}" must be exactly 14 digits when provided`,
      severity: 'Warning',
    });
  }

  // 21. Email optional
  const email = (f.email || '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Email Address of Trainee',
      extractedValueMasked: email,
      validationRule: 'Optional Email Format',
      confidenceScore: conf('email'),
      exceptionCategory: 'Invalid format',
      reason: `Email "${email}" failed format validation`,
      severity: 'Warning',
    });
  }

  // 22..24. Optional Social Handles / URLs (YouTube, Facebook, Instagram)
  const yt = (f.youtube || '').trim();
  if (yt && yt.toUpperCase() !== 'NA' && !/^(@[A-Za-z0-9_.-]{2,40}|(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be)\/\S+)$/i.test(yt)) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'You Tube',
      extractedValueMasked: yt,
      validationRule: 'Optional Handle or URL Format',
      confidenceScore: conf('youtube'),
      exceptionCategory: 'Invalid format',
      reason: `YouTube handle/URL "${yt}" failed optional format validation`,
      severity: 'Warning',
    });
  }
  const fb = (f.facebook || '').trim();
  if (fb && fb.toUpperCase() !== 'NA' && !/^(@?[A-Za-z0-9_.-]{3,50}|(https?:\/\/)?(www\.)?(facebook\.com|fb\.com|fb\.me)\/\S+)$/i.test(fb)) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Facebook',
      extractedValueMasked: fb,
      validationRule: 'Optional Handle or URL Format',
      confidenceScore: conf('facebook'),
      exceptionCategory: 'Invalid format',
      reason: `Facebook handle/URL "${fb}" failed optional format validation`,
      severity: 'Warning',
    });
  }
  const ig = (f.instagram || '').trim();
  if (ig && ig.toUpperCase() !== 'NA' && !/^(@[A-Za-z0-9_.]{2,35}|(https?:\/\/)?(www\.)?instagram\.com\/\S+)$/i.test(ig)) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Instagram',
      extractedValueMasked: ig,
      validationRule: 'Optional Handle or URL Format',
      confidenceScore: conf('instagram'),
      exceptionCategory: 'Invalid format',
      reason: `Instagram handle/URL "${ig}" failed optional format validation`,
      severity: 'Warning',
    });
  }

  // OCR Confidence Routing Rule (high confidence NEVER overrides failed validation)
  if (input.overallOcrConfidence < VALIDATION_POLICY.mediumConfidenceThreshold) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Document OCR Quality',
      extractedValueMasked: `${input.overallOcrConfidence.toFixed(1)}% (${input.docQuality})`,
      validationRule: `Minimum OCR Confidence >= ${VALIDATION_POLICY.mediumConfidenceThreshold}%`,
      confidenceScore: input.overallOcrConfidence,
      exceptionCategory: 'Low OCR confidence',
      reason: `Overall OCR confidence (${input.overallOcrConfidence.toFixed(1)}%) below 80% threshold (${input.docQuality})`,
      severity: 'Warning',
    });
  } else if (input.overallOcrConfidence < VALIDATION_POLICY.highConfidenceThreshold) {
    exceptions.push({
      srNo: input.srNo,
      formId: input.formId,
      trainingCentre,
      fieldName: 'Document OCR Quality',
      extractedValueMasked: `${input.overallOcrConfidence.toFixed(1)}% (${input.docQuality})`,
      validationRule: `Auto-Approval OCR Confidence >= ${VALIDATION_POLICY.highConfidenceThreshold}%`,
      confidenceScore: input.overallOcrConfidence,
      exceptionCategory: 'Medium OCR confidence',
      reason: `OCR confidence (${input.overallOcrConfidence.toFixed(1)}%) in ${VALIDATION_POLICY.mediumConfidenceThreshold}-${(VALIDATION_POLICY.highConfidenceThreshold - 0.01).toFixed(2)}% band — human check required`,
      severity: 'Warning',
    });
  }

  const hasCritical = exceptions.some((e) => e.severity === 'Critical');
  const hasWarning = exceptions.some((e) => e.severity === 'Warning');

  let ekycStatus: 'Verified' | 'Pending review' | 'Failed' = 'Verified';
  if (hasCritical) ekycStatus = 'Failed';
  else if (hasWarning) ekycStatus = 'Pending review';

  const ekycRemarks =
    exceptions.length === 0
      ? 'All configured format and cross-document consistency checks passed (synthetic validation only; not UIDAI/ABHA auth).'
      : exceptions.map((e) => e.reason).join('; ');

  return {
    normalizedRecord: {
      sr_no: input.srNo,
      form_id: input.formId,
      training_centre: trainingCentre,
      location,
      name: formName || aadhaarName || dlName || 'UNREADABLE',
      aadhaar_masked: aadhaarMasked,
      aadhaar_hash: aadhaarHash,
      aadhaar_verhoeff_valid: verhoeffOk ? 1 : 0,
      dob: formDobStr,
      gender,
      religion,
      vulnerability,
      annual_income: parsedIncome,
      education,
      contact_no: contactDigits || f.contact_no || '',
      assessment_date: assessStr,
      dl_no: rawDl,
      dl_type: dlType,
      license_expiry_date: expiryStr,
      days_to_expiry: daysRemaining,
      dependents: parsedDep,
      owner_driver: ownerDriver,
      abha_no: abhaDigits || null,
      job_role: 'NA',
      job_code: 'NA',
      email: email || null,
      youtube: (f.youtube || '').trim() || null,
      facebook: (f.facebook || '').trim() || null,
      instagram: (f.instagram || '').trim() || null,
      ekyc_status: ekycStatus,
      ekyc_remarks: ekycRemarks,
    },
    exceptions,
  };
}
