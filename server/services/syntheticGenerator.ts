import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import {
  ALLOWED_DL_TYPES,
  ALLOWED_EDUCATION,
  ALLOWED_GENDERS,
  ALLOWED_OWNER_DRIVER,
  ALLOWED_RELIGIONS,
  ALLOWED_VULNERABILITIES,
  LOCATION_MASTER,
  MASTERS_METADATA,
} from '../config/masters.ts';
import { generateSyntheticAadhaar, maskAadhaar } from '../utils/verhoeff.ts';
import { getDb } from './db.ts';

const DOCS_DIR = path.resolve(process.cwd(), 'data', 'documents');
const MANIFEST_PATH = path.resolve(process.cwd(), 'data', 'fixture_manifest.json');
const MON_FRI_WEEK_DATES = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'] as const;

const FIRST_NAMES_M = [
  'Rajesh', 'Suresh', 'Mahesh', 'Ramesh', 'Vikram', 'Arjun', 'Deepak', 'Santosh',
  'Manoj', 'Prakash', 'Harish', 'Dinesh', 'Karthik', 'Murugan', 'Venkatesh', 'Srinivas',
  'Jignesh', 'Bhavesh', 'Harpreet', 'Gurpreet', 'Imran', 'Salman', 'Subhash', 'Tapas',
  'Nitin', 'Pankaj', 'Ashok', 'Ravindra', 'Anil', 'Yogesh', 'Pradeep', 'Naveen',
  'Sanjay', 'Vijay', 'Kiran', 'Ganesh', 'Shankar', 'Mohan', 'Rakesh', 'Devendra',
];
const FIRST_NAMES_F = [
  'Sunita', 'Kavita', 'Priya', 'Rekha', 'Anjali', 'Meena', 'Lakshmi', 'Padma', 'Pooja', 'Neha',
];
const MIDDLE_NAMES = [
  'Kumar', 'Singh', 'Prasad', 'Narayan', 'Babu', 'Lal', 'Chandra', 'Rao', 'Dev', 'Bhai',
];
const LAST_NAMES = [
  'Sharma', 'Yadav', 'Patil', 'Kulkarni', 'Gowda', 'Nair', 'Reddy', 'Naidu', 'Patel', 'Desai',
  'Chauhan', 'Verma', 'Mishra', 'Tiwari', 'Chatterjee', 'Das', 'Mondal', 'Joshi', 'Thakur', 'Rathore',
  'Shetty', 'Pillai', 'Iyer', 'Ansari', 'Khan', 'Gill', 'Sandhu', 'Pawar', 'Jadhav', 'Shinde',
];

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface GeneratedFixtureMeta {
  srNo: number;
  formId: string;
  trainingCentre: string;
  location: string;
  docQuality: string;
  isHandwritten: boolean;
  hasAadhaarDoc: boolean;
  hasDlDoc: boolean;
  formImagePath: string;
  aadhaarImagePath: string | null;
  dlImagePath: string | null;
  sourceDocIds: { form: string; aadhaar: string | null; dl: string | null };
  fileHashes: { form: string; aadhaar: string | null; dl: string | null };
  fileSizes: { form: number; aadhaar: number; dl: number };
  injectedDefects: string[];
  expectedStatus: string;
}

function sha256File(filePath: string): { hash: string; size: number } {
  const buf = fs.readFileSync(filePath);
  return {
    hash: crypto.createHash('sha256').update(buf).digest('hex'),
    size: buf.length,
  };
}

export async function generate50SyntheticForms(): Promise<GeneratedFixtureMeta[]> {
  fs.mkdirSync(DOCS_DIR, { recursive: true });
  const db = getDb();
  const rand = seededRand(20261207);

  // Clear previous ground truth & fixture manifest so regeneration is clean and frozen before OCR runs
  db.prepare('DELETE FROM ground_truth').run();
  db.prepare('DELETE FROM fixture_manifest').run();

  const insertGt = db.prepare(`
    INSERT INTO ground_truth (
      sr_no, form_id, training_centre, location, name, aadhaar_masked, aadhaar_valid,
      dob, gender, religion, vulnerability, annual_income, education, contact_no,
      assessment_date, dl_no, dl_type, license_expiry_date, dependents, owner_driver,
      abha_no, email, youtube, facebook, instagram, has_aadhaar_doc, has_dl_doc,
      is_handwritten, scan_quality, injected_defects_json, expected_ekyc_status
    ) VALUES (
      @sr_no, @form_id, @training_centre, @location, @name, @aadhaar_masked, @aadhaar_valid,
      @dob, @gender, @religion, @vulnerability, @annual_income, @education, @contact_no,
      @assessment_date, @dl_no, @dl_type, @license_expiry_date, @dependents, @owner_driver,
      @abha_no, @email, @youtube, @facebook, @instagram, @has_aadhaar_doc, @has_dl_doc,
      @is_handwritten, @scan_quality, @injected_defects_json, @expected_ekyc_status
    )
  `);

  const insertManifest = db.prepare(`
    INSERT INTO fixture_manifest (
      sr_no, form_id, training_centre, location, source_doc_ids_json, file_names_json,
      file_hashes_json, doc_types_json, scan_quality, is_handwritten, ground_truth_ref,
      injected_defects_json, expected_outcome, manifest_version, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const dlClasses = Object.keys(ALLOWED_DL_TYPES);
  const fixtures: GeneratedFixtureMeta[] = [];
  const manifestExportRows: Record<string, unknown>[] = [];
  const manifestCreatedAt = new Date().toISOString();

  // Pre-build 50 records with deliberate, varied edge cases
  const storedAadhaars: string[] = [];
  const storedDls: string[] = [];

  for (let i = 1; i <= 50; i++) {
    const locObj = LOCATION_MASTER[i - 1];
    const formId = `DBS-2026-${String(i).padStart(4, '0')}`;
    const isFemale = i % 7 === 0;
    const first = isFemale
      ? FIRST_NAMES_F[i % FIRST_NAMES_F.length]
      : FIRST_NAMES_M[(i * 3) % FIRST_NAMES_M.length];
    const mid = MIDDLE_NAMES[(i * 5) % MIDDLE_NAMES.length];
    const last = LAST_NAMES[(i * 7) % LAST_NAMES.length];
    const trueName = `${first} ${mid} ${last}`;

    const birthYear = 1972 + (i % 28); // ages ~26 to ~54
    const birthMonth = String(1 + (i % 12)).padStart(2, '0');
    const birthDay = String(1 + ((i * 3) % 27)).padStart(2, '0');
    const trueDob = `${birthYear}-${birthMonth}-${birthDay}`;

    const gender = isFemale ? 'Female' : i === 48 ? 'Other' : 'Male';
    const religion = ALLOWED_RELIGIONS[i % (ALLOWED_RELIGIONS.length - 1)];
    const vulnerability =
      i % 5 === 0
        ? ALLOWED_VULNERABILITIES[1]
        : i % 11 === 0
          ? ALLOWED_VULNERABILITIES[2]
          : i % 13 === 0
            ? ALLOWED_VULNERABILITIES[4]
            : 'None declared';
    const annualIncome = Math.round((110000 + rand() * 340000) / 1000) * 1000;
    const education = ALLOWED_EDUCATION[i % (ALLOWED_EDUCATION.length - 2)];
    const contactPrefix = ['9', '8', '7', '6'][i % 4];
    const contactNo = `${contactPrefix}${String(100000000 + ((i * 48271) % 899999999)).slice(0, 9)}`;

    const assessmentDate = MON_FRI_WEEK_DATES[i % MON_FRI_WEEK_DATES.length];

    const dlYear = 2014 + (i % 10);
    const dlSerial = String(1000000 + ((i * 91873) % 8999999)).slice(0, 7);
    // Realistic Indian DL spacing variations
    const dlNoFormatted =
      i % 3 === 0
        ? `${locObj.stateCode}${locObj.rtoCode} ${dlYear}${dlSerial}`
        : i % 3 === 1
          ? `${locObj.stateCode}-${locObj.rtoCode}-${dlYear}-${dlSerial}`
          : `${locObj.stateCode}${locObj.rtoCode}${dlYear}${dlSerial}`;
    const dlType = dlClasses[(i * 2 + 2) % dlClasses.length];

    let licenseExpiryDate = `${2027 + (i % 6)}-${String(4 + (i % 8)).padStart(2, '0')}-${String(10 + (i % 18)).padStart(2, '0')}`;
    const dependents = i % 6;
    const ownerDriver = i % 4 === 0 ? 'Owner' : 'Driver';
    const abhaNo =
      i % 3 !== 0 ? `91${String(100000000000 + ((i * 73819) % 899999999999)).slice(0, 12)}` : '';
    const email = i % 2 === 0 ? `${first.toLowerCase()}.${last.toLowerCase()}${i}@example.in` : '';
    const youtube = i % 5 === 0 ? `@${first.toLowerCase()}drives` : '';
    const facebook = i % 6 === 0 ? `fb.com/${first.toLowerCase()}.${last.toLowerCase()}` : '';
    const instagram = i % 4 === 0 ? `@${first.toLowerCase()}_${last.toLowerCase()}` : '';

    let aadhaarRaw = generateSyntheticAadhaar(i);
    let aadhaarValid = 1;
    let hasAadhaarDoc = 1;
    let hasDlDoc = 1;
    let isHandwritten = 0;
    let scanQuality = 'clean_printed';
    const injectedDefects: string[] = [];

    // Form vs Supporting Doc printed overrides (simulating real errors)
    let formName = trueName;
    let aadhaarName = trueName;
    let dlName = trueName;
    let formDob = trueDob;
    let aadhaarDob = trueDob;
    let dlDob = trueDob;
    let formContact = contactNo;
    let formIncomeStr = String(annualIncome);
    let formDlNo = dlNoFormatted;
    let formAbha = abhaNo;

    // Assign realistic test scenarios across the 50 records:
    // Cases 1..24: Clean / Neat Verified records (with varied states/formats)
    // Cases 25..50: Realistic edge cases, degradations, missing docs, mismatches, duplicates
    if (i === 25 || i === 33 || i === 41) {
      // Name mismatch between Form and Aadhaar/DL
      aadhaarName = `${first} ${last}`; // missing middle name on Aadhaar
      injectedDefects.push('name_mismatch_aadhaar');
    }
    if (i === 26 || i === 44) {
      // DOB conflict between Form and DL
      dlDob = `${birthYear - 2}-${birthMonth}-${birthDay}`;
      injectedDefects.push('dob_conflict_dl');
    }
    if (i === 27 || i === 39) {
      // Invalid Aadhaar Verhoeff checksum (flip last digit)
      const lastDigit = Number(aadhaarRaw[11]);
      aadhaarRaw = aadhaarRaw.slice(0, 11) + String((lastDigit + 3) % 10);
      aadhaarValid = 0;
      injectedDefects.push('invalid_aadhaar_verhoeff');
    }
    if (i === 28 || i === 36 || i === 47) {
      // Expired Driving Licence
      licenseExpiryDate = `2025-08-${String(10 + (i % 15)).padStart(2, '0')}`;
      injectedDefects.push('expired_license');
    }
    if (i === 29 || i === 34 || i === 42 || i === 49) {
      // Expiring within 90 days of 2026-12-07
      licenseExpiryDate = `2027-01-${String(12 + (i % 14)).padStart(2, '0')}`;
      injectedDefects.push('expiring_within_90_days');
    }
    if (i === 30 || i === 38 || i === 46) {
      // Missing Driving Licence supporting document
      hasDlDoc = 0;
      injectedDefects.push('missing_dl_document');
    }
    if (i === 31 || i === 45) {
      // Missing Aadhaar supporting document
      hasAadhaarDoc = 0;
      injectedDefects.push('missing_aadhaar_document');
    }
    if (i === 32) {
      // Duplicate Aadhaar (reuses Sr No 5's Aadhaar)
      aadhaarRaw = storedAadhaars[4];
      injectedDefects.push('duplicate_aadhaar');
    }
    if (i === 35) {
      // Duplicate DL (reuses Sr No 8's DL)
      formDlNo = storedDls[7];
      injectedDefects.push('duplicate_dl');
    }
    if (i === 37 || i === 43) {
      // Invalid mobile number (starts with 4 or 9 digits)
      formContact = i === 37 ? '4812345670' : '981234567';
      injectedDefects.push('invalid_contact_number');
    }
    if (i === 40) {
      // Invalid negative income
      formIncomeStr = '-45000';
      injectedDefects.push('invalid_annual_income');
    }
    if (i === 50) {
      // Underage for HMV (born 2008 -> 18 yrs old with HMV requiring 20)
      formDob = '2008-05-14';
      aadhaarDob = '2008-05-14';
      dlDob = '2008-05-14';
      injectedDefects.push('age_ineligible_for_dl_class');
    }

    // Visual degradation tiers (applied to real PNGs so Tesseract actually experiences degradation)
    if (i >= 19 && i <= 24) {
      // Slightly rotated / noisy neat scans that should mostly still pass or need mild review
      scanQuality = 'rotated_mild';
    } else if (i >= 25 && i <= 36) {
      isHandwritten = 1;
      scanQuality = i % 2 === 0 ? 'handwritten_stamp' : 'rotated_noisy';
    } else if (i >= 37 && i <= 50) {
      isHandwritten = i % 2 === 1 ? 1 : 0;
      scanQuality = i % 3 === 0 ? 'blurred_lowres' : 'degraded_scan';
    }

    // Also include 1 invalid ABHA on i=43
    if (i === 43) {
      formAbha = '9112345'; // 7 digits instead of 14
      injectedDefects.push('invalid_abha_format');
    }

    storedAadhaars.push(aadhaarRaw);
    storedDls.push(formDlNo);

    const expectedStatus =
      injectedDefects.some((d) =>
        [
          'invalid_aadhaar_verhoeff',
          'expired_license',
          'missing_dl_document',
          'missing_aadhaar_document',
          'duplicate_aadhaar',
          'duplicate_dl',
          'invalid_contact_number',
          'invalid_annual_income',
          'age_ineligible_for_dl_class',
          'dob_conflict_dl',
        ].includes(d)
      )
        ? 'Failed'
        : injectedDefects.length > 0 || scanQuality === 'blurred_lowres' || isHandwritten === 1
          ? 'Pending review'
          : 'Verified';

    // Save ground truth (isolated)
    insertGt.run({
      sr_no: i,
      form_id: formId,
      training_centre: locObj.centre,
      location: locObj.location,
      name: trueName,
      aadhaar_masked: maskAadhaar(aadhaarRaw),
      aadhaar_valid: aadhaarValid,
      dob: formDob,
      gender,
      religion,
      vulnerability,
      annual_income: annualIncome,
      education,
      contact_no: formContact,
      assessment_date: assessmentDate,
      dl_no: formDlNo,
      dl_type: dlType,
      license_expiry_date: licenseExpiryDate,
      dependents,
      owner_driver: ownerDriver,
      abha_no: formAbha || null,
      email: email || null,
      youtube: youtube || null,
      facebook: facebook || null,
      instagram: instagram || null,
      has_aadhaar_doc: hasAadhaarDoc,
      has_dl_doc: hasDlDoc,
      is_handwritten: isHandwritten,
      scan_quality: scanQuality,
      injected_defects_json: JSON.stringify(injectedDefects),
      expected_ekyc_status: expectedStatus,
    });

    // Generate actual PNG document artifacts
    const formImagePath = path.join(DOCS_DIR, `${formId}_form.png`);
    await renderFormPng(formImagePath, {
      srNo: i,
      formId,
      centre: locObj.centre,
      location: locObj.location,
      name: formName,
      aadhaar: aadhaarRaw,
      dob: formDob,
      gender,
      religion,
      vulnerability,
      income: formIncomeStr,
      education,
      contact: formContact,
      assessmentDate,
      dlNo: formDlNo,
      dlType,
      expiryDate: licenseExpiryDate,
      dependents: String(dependents),
      ownerDriver,
      abha: formAbha,
      email,
      youtube,
      facebook,
      instagram,
      isHandwritten: isHandwritten === 1,
      scanQuality,
    });

    let aadhaarImagePath: string | null = null;
    if (hasAadhaarDoc) {
      aadhaarImagePath = path.join(DOCS_DIR, `${formId}_aadhaar.png`);
      await renderAadhaarPng(aadhaarImagePath, {
        name: aadhaarName,
        dob: aadhaarDob,
        gender,
        aadhaar: aadhaarRaw,
        scanQuality,
      });
    }

    let dlImagePath: string | null = null;
    if (hasDlDoc) {
      dlImagePath = path.join(DOCS_DIR, `${formId}_dl.png`);
      await renderDlPng(dlImagePath, {
        name: dlName,
        dob: dlDob,
        dlNo: formDlNo,
        dlType,
        expiryDate: licenseExpiryDate,
        scanQuality,
      });
    }

    const formMeta = sha256File(formImagePath);
    const aadhaarMeta = aadhaarImagePath ? sha256File(aadhaarImagePath) : { hash: null, size: 0 };
    const dlMeta = dlImagePath ? sha256File(dlImagePath) : { hash: null, size: 0 };

    const sourceDocIds = {
      form: `SRC-FORM-${String(i).padStart(4, '0')}`,
      aadhaar: aadhaarImagePath ? `SRC-AADHAAR-${String(i).padStart(4, '0')}` : null,
      dl: dlImagePath ? `SRC-DL-${String(i).padStart(4, '0')}` : null,
    };
    const fileHashes = {
      form: formMeta.hash,
      aadhaar: aadhaarMeta.hash,
      dl: dlMeta.hash,
    };
    const fileNames = {
      form: path.basename(formImagePath),
      aadhaar: aadhaarImagePath ? path.basename(aadhaarImagePath) : null,
      dl: dlImagePath ? path.basename(dlImagePath) : null,
    };
    const docTypes = [
      'Refresher Form',
      ...(aadhaarImagePath ? ['Aadhaar Card'] : []),
      ...(dlImagePath ? ['Driving Licence'] : []),
    ];

    insertManifest.run(
      i,
      formId,
      locObj.centre,
      locObj.location,
      JSON.stringify(sourceDocIds),
      JSON.stringify(fileNames),
      JSON.stringify(fileHashes),
      JSON.stringify(docTypes),
      scanQuality,
      isHandwritten,
      `ground_truth#${formId}`,
      JSON.stringify(injectedDefects),
      expectedStatus,
      MASTERS_METADATA.version,
      manifestCreatedAt
    );

    manifestExportRows.push({
      srNo: i,
      formId,
      trainingCentre: locObj.centre,
      location: locObj.location,
      sourceDocIds,
      fileNames,
      fileHashes,
      docTypes,
      scanQuality,
      isHandwritten: isHandwritten === 1,
      groundTruthRef: `ground_truth#${formId}`,
      injectedDefects,
      expectedOutcome: expectedStatus,
    });

    fixtures.push({
      srNo: i,
      formId,
      trainingCentre: locObj.centre,
      location: locObj.location,
      docQuality: scanQuality,
      isHandwritten: isHandwritten === 1,
      hasAadhaarDoc: hasAadhaarDoc === 1,
      hasDlDoc: hasDlDoc === 1,
      formImagePath,
      aadhaarImagePath,
      dlImagePath,
      sourceDocIds,
      fileHashes,
      fileSizes: { form: formMeta.size, aadhaar: aadhaarMeta.size, dl: dlMeta.size },
      injectedDefects,
      expectedStatus,
    });
  }

  fs.writeFileSync(
    MANIFEST_PATH,
    JSON.stringify(
      {
        manifestVersion: MASTERS_METADATA.version,
        generatedAt: manifestCreatedAt,
        trainingWeek: `${MON_FRI_WEEK_DATES[0]} to ${MON_FRI_WEEK_DATES[4]}`,
        watermarkPolicy: 'SYNTHETIC — NOT A REAL IDENTITY DOCUMENT',
        datasetDistributionNote: MASTERS_METADATA.workloadConsistencyNote,
        totalPackets: manifestExportRows.length,
        packets: manifestExportRows,
      },
      null,
      2
    )
  );

  return fixtures;
}

async function applyScanDegradation(baseBuffer: Buffer, scanQuality: string, seed: number): Promise<Buffer> {
  let img = sharp(baseBuffer);
  if (scanQuality === 'rotated_mild') {
    img = img.rotate(1.4, { background: '#ffffff' });
  } else if (scanQuality === 'rotated_noisy') {
    img = img.rotate(2.6, { background: '#eef2f6' }).modulate({ brightness: 0.96 });
  } else if (scanQuality === 'handwritten_stamp') {
    img = img.rotate(-1.8, { background: '#f1f5f9' }).blur(0.5);
  } else if (scanQuality === 'blurred_lowres') {
    const meta = await img.metadata();
    const w = meta.width || 1100;
    const h = meta.height || 1400;
    img = img
      .resize(Math.round(w * 0.58), Math.round(h * 0.58))
      .blur(1.1)
      .resize(w, h)
      .rotate(2.2, { background: '#e2e8f0' });
  } else if (scanQuality === 'degraded_scan') {
    img = img.rotate(1.9, { background: '#e2e8f0' }).blur(0.6).modulate({ brightness: 0.94 });
  }
  return img.png().toBuffer();
}

async function renderFormPng(
  outPath: string,
  f: {
    srNo: number;
    formId: string;
    centre: string;
    location: string;
    name: string;
    aadhaar: string;
    dob: string;
    gender: string;
    religion: string;
    vulnerability: string;
    income: string;
    education: string;
    contact: string;
    assessmentDate: string;
    dlNo: string;
    dlType: string;
    expiryDate: string;
    dependents: string;
    ownerDriver: string;
    abha: string;
    email: string;
    youtube: string;
    facebook: string;
    instagram: string;
    isHandwritten: boolean;
    scanQuality: string;
  }
) {
  const valFont = f.isHandwritten ? 'Georgia, serif' : 'monospace';
  const valStyle = f.isHandwritten ? 'italic' : 'normal';
  const valColor = f.isHandwritten ? '#1e3a8a' : '#0f172a';
  const maskedPreview = `${f.aadhaar.slice(0, 4)} ${f.aadhaar.slice(4, 8)} ${f.aadhaar.slice(8, 12)}`;

  const rows: [string, string][] = [
    ['FORM ID', f.formId],
    ['CENTRE', f.centre],
    ['LOCATION', f.location],
    ['NAME', f.name],
    ['AADHAAR NO', maskedPreview],
    ['DOB', f.dob],
    ['GENDER', f.gender],
    ['RELIGION', f.religion],
    ['VULNERABILITY', f.vulnerability],
    ['ANNUAL INCOME', f.income],
    ['EDUCATION', f.education],
    ['CONTACT NO', f.contact],
    ['ASSESSMENT DATE', f.assessmentDate],
    ['DL NO', f.dlNo],
    ['DL TYPE', f.dlType],
    ['LICENSE EXPIRY', f.expiryDate],
    ['DEPENDENTS', f.dependents],
    ['OWNER OR DRIVER', f.ownerDriver],
    ['ABHA NO', f.abha || 'NA'],
    ['EMAIL', f.email || 'NA'],
    ['YOUTUBE', f.youtube || 'NA'],
    ['FACEBOOK', f.facebook || 'NA'],
    ['INSTAGRAM', f.instagram || 'NA'],
  ];

  let y = 135;
  const lineSvg = rows
    .map(([label, val]) => {
      const currY = y;
      y += 48;
      return `
        <text x="60" y="${currY}" font-family="sans-serif" font-size="20" font-weight="bold" fill="#334155">${escapeXml(label)}:</text>
        <text x="340" y="${currY}" font-family="${valFont}" font-style="${valStyle}" font-size="23" fill="${valColor}">${escapeXml(val)}</text>
      `;
    })
    .join('\n');

  const stampSvg =
    f.scanQuality === 'handwritten_stamp' || f.scanQuality === 'degraded_scan'
      ? `<g transform="translate(740, 1080) rotate(-14)">
           <rect x="0" y="0" width="250" height="70" fill="none" stroke="#dc2626" stroke-width="3" opacity="0.55" rx="6" />
           <text x="18" y="32" font-family="sans-serif" font-size="18" font-weight="bold" fill="#dc2626" opacity="0.65">KRYPTOCR RECEIVED</text>
           <text x="26" y="56" font-family="monospace" font-size="14" fill="#dc2626" opacity="0.65">SYNTHETIC TRAINING COPY</text>
         </g>`
      : '';

  const noiseDots =
    f.scanQuality === 'rotated_noisy' || f.scanQuality === 'blurred_lowres'
      ? Array.from({ length: 45 }, (_, k) => {
          const cx = ((k * 173 + f.srNo * 31) % 1020) + 40;
          const cy = ((k * 257 + f.srNo * 67) % 1200) + 40;
          return `<circle cx="${cx}" cy="${cy}" r="1.6" fill="#64748b" opacity="0.35" />`;
        }).join('')
      : '';

  const svg = `
    <svg width="1100" height="1320" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#ffffff" />
      <rect x="28" y="28" width="1044" height="1264" fill="none" stroke="#94a3b8" stroke-width="2" />
      <text x="60" y="70" font-family="sans-serif" font-size="25" font-weight="bold" fill="#0f172a">KRYPTOCR REFRESHER TRAINING FORM</text>
      <text x="60" y="92" font-family="sans-serif" font-size="14" font-weight="bold" fill="#b91c1c">SYNTHETIC — NOT A REAL IDENTITY DOCUMENT (TEST FIXTURE)</text>
      <line x1="60" y1="104" x2="1040" y2="104" stroke="#cbd5e1" stroke-width="2" />
      ${lineSvg}
      ${stampSvg}
      ${noiseDots}
    </svg>
  `;

  const rawBuf = await sharp(Buffer.from(svg)).png().toBuffer();
  const finalBuf = await applyScanDegradation(rawBuf, f.scanQuality, f.srNo);
  fs.writeFileSync(outPath, finalBuf);
}

async function renderAadhaarPng(
  outPath: string,
  a: { name: string; dob: string; gender: string; aadhaar: string; scanQuality: string }
) {
  const spaced = `${a.aadhaar.slice(0, 4)} ${a.aadhaar.slice(4, 8)} ${a.aadhaar.slice(8, 12)}`;
  const svg = `
    <svg width="900" height="460" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#ffffff" />
      <rect x="20" y="20" width="860" height="420" rx="12" fill="#ffffff" stroke="#94a3b8" stroke-width="2" />
      <text x="48" y="64" font-family="sans-serif" font-size="22" font-weight="bold" fill="#0f172a">SYNTHETIC AADHAAR SPECIMEN</text>
      <text x="48" y="88" font-family="sans-serif" font-size="16" font-weight="bold" fill="#b91c1c">SYNTHETIC — NOT A REAL IDENTITY DOCUMENT</text>
      <line x1="48" y1="102" x2="852" y2="102" stroke="#cbd5e1" stroke-width="2" />
      <text x="48" y="158" font-family="sans-serif" font-size="22" font-weight="bold" fill="#334155">NAME:</text>
      <text x="260" y="158" font-family="monospace" font-size="26" font-weight="bold" fill="#0f172a">${escapeXml(a.name)}</text>
      <text x="48" y="218" font-family="sans-serif" font-size="22" font-weight="bold" fill="#334155">DOB:</text>
      <text x="260" y="218" font-family="monospace" font-size="26" font-weight="bold" fill="#0f172a">${escapeXml(a.dob)}</text>
      <text x="48" y="278" font-family="sans-serif" font-size="22" font-weight="bold" fill="#334155">GENDER:</text>
      <text x="260" y="278" font-family="monospace" font-size="26" font-weight="bold" fill="#0f172a">${escapeXml(a.gender)}</text>
      <text x="48" y="365" font-family="sans-serif" font-size="22" font-weight="bold" fill="#334155">AADHAAR NO:</text>
      <text x="260" y="367" font-family="monospace" font-size="32" font-weight="bold" fill="#0f172a">${escapeXml(spaced)}</text>
    </svg>
  `;
  const rawBuf = await sharp(Buffer.from(svg)).png().toBuffer();
  const finalBuf = await applyScanDegradation(rawBuf, a.scanQuality, 11);
  fs.writeFileSync(outPath, finalBuf);
}

async function renderDlPng(
  outPath: string,
  d: { name: string; dob: string; dlNo: string; dlType: string; expiryDate: string; scanQuality: string }
) {
  const svg = `
    <svg width="900" height="460" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#ffffff" />
      <rect x="20" y="20" width="860" height="420" rx="12" fill="#ffffff" stroke="#94a3b8" stroke-width="2" />
      <text x="48" y="64" font-family="sans-serif" font-size="22" font-weight="bold" fill="#0f172a">SYNTHETIC DRIVING LICENCE</text>
      <text x="48" y="88" font-family="sans-serif" font-size="16" font-weight="bold" fill="#b91c1c">SYNTHETIC — NOT A REAL IDENTITY DOCUMENT</text>
      <line x1="48" y1="102" x2="852" y2="102" stroke="#cbd5e1" stroke-width="2" />
      <text x="48" y="152" font-family="sans-serif" font-size="22" font-weight="bold" fill="#334155">DL NO:</text>
      <text x="260" y="152" font-family="monospace" font-size="28" font-weight="bold" fill="#0f172a">${escapeXml(d.dlNo)}</text>
      <text x="48" y="210" font-family="sans-serif" font-size="22" font-weight="bold" fill="#334155">NAME:</text>
      <text x="260" y="210" font-family="monospace" font-size="26" font-weight="bold" fill="#0f172a">${escapeXml(d.name)}</text>
      <text x="48" y="268" font-family="sans-serif" font-size="22" font-weight="bold" fill="#334155">DOB:</text>
      <text x="260" y="268" font-family="monospace" font-size="26" font-weight="bold" fill="#0f172a">${escapeXml(d.dob)}</text>
      <text x="48" y="326" font-family="sans-serif" font-size="22" font-weight="bold" fill="#334155">DL TYPE:</text>
      <text x="260" y="326" font-family="monospace" font-size="26" font-weight="bold" fill="#0f172a">${escapeXml(d.dlType)}</text>
      <text x="48" y="384" font-family="sans-serif" font-size="22" font-weight="bold" fill="#334155">VALID TILL:</text>
      <text x="260" y="384" font-family="monospace" font-size="26" font-weight="bold" fill="#0f172a">${escapeXml(d.expiryDate)}</text>
    </svg>
  `;
  const rawBuf = await sharp(Buffer.from(svg)).png().toBuffer();
  const finalBuf = await applyScanDegradation(rawBuf, d.scanQuality, 23);
  fs.writeFileSync(outPath, finalBuf);
}
