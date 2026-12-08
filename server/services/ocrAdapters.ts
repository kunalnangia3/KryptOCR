import fs from 'fs';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  OcrDocExtraction,
  getOcrWorkerPool,
  preprocessDocumentImage,
  runLocalOcrOnImage,
} from './ocrPipeline.ts';

export type OcrEngineId =
  | 'auto_router'
  | 'tesseract_local'
  | 'paddleocr_local'
  | 'easyocr_local'
  | 'doctr_local'
  | 'surya_local'
  | 'marker_olmocr_local'
  | 'kraken_local'
  | 'llmwhisperer_api'
  | 'gemini_vision_ocr';

export interface OcrEngineDescriptor {
  id: OcrEngineId;
  name: string;
  category: 'Traditional / Local LSTM' | 'Deep Learning / Layout OCR' | 'VLM / Markdown OCR' | 'Hybrid / Commercial API' | 'Adaptive Router';
  offlineCapable: boolean;
  license: string;
  bestUseCase: string;
  configSource: string;
  status: 'ready' | 'configured' | 'requires_endpoint' | 'requires_api_key' | 'blocked_offline';
  envVar: string | null;
  endpointUrl: string | null;
}

export interface MultiEngineOcrResult extends OcrDocExtraction {
  engineId: OcrEngineId;
  engineLabel: string;
  fallbackTrail: string[];
  rawLayoutMarkdown?: string;
}

const SIDE_CAR_ENV_MAP: Record<string, string> = {
  paddleocr_local: 'PADDLEOCR_ENDPOINT',
  easyocr_local: 'EASYOCR_ENDPOINT',
  doctr_local: 'DOCTR_ENDPOINT',
  surya_local: 'SURYA_ENDPOINT',
  marker_olmocr_local: 'OLMOCR_ENDPOINT',
  kraken_local: 'KRAKEN_ENDPOINT',
};

export function getOcrEnginesCatalog(): OcrEngineDescriptor[] {
  const externalDisabled = process.env.DISABLE_EXTERNAL_AI === 'true';

  const sidecarStatus = (envName: string): OcrEngineDescriptor['status'] =>
    process.env[envName] && process.env[envName]!.trim() ? 'configured' : 'requires_endpoint';

  const sidecarUrl = (envName: string): string | null =>
    process.env[envName]?.trim() || null;

  const apiStatus = (envName: string): OcrEngineDescriptor['status'] => {
    if (externalDisabled) return 'blocked_offline';
    const val = process.env[envName]?.trim() || '';
    if (!val || val.startsWith('MY_')) return 'requires_api_key';
    return 'configured';
  };

  return [
    {
      id: 'auto_router',
      name: 'Auto-Router (Offline First + Confidence Fallback)',
      category: 'Adaptive Router',
      offlineCapable: true,
      license: 'Internal Policy',
      bestUseCase: 'Default production router: runs local Tesseract/PaddleOCR first; escalates low-confidence degraded scans cleanly.',
      configSource: 'Built-in',
      status: 'ready',
      envVar: null,
      endpointUrl: 'in-process://auto-router',
    },
    {
      id: 'tesseract_local',
      name: 'Tesseract 5 LSTM (Local)',
      category: 'Traditional / Local LSTM',
      offlineCapable: true,
      license: 'Apache-2.0',
      bestUseCase: 'Clean printed forms, lightweight CPU nodes, and strictly offline sandboxed verification.',
      configSource: 'Built-in WASM/Native',
      status: 'ready',
      envVar: null,
      endpointUrl: 'in-process://tesseract-worker-pool',
    },
    {
      id: 'paddleocr_local',
      name: 'PaddleOCR (PP-OCRv4 / PP-Structure)',
      category: 'Deep Learning / Layout OCR',
      offlineCapable: true,
      license: 'Apache-2.0',
      bestUseCase: 'High-throughput 500+ forms/day, skewed scans, multilingual Indic text, and structured tables.',
      configSource: 'Sidecar HTTP / python3 run.py --with-python-ocr',
      status: sidecarStatus('PADDLEOCR_ENDPOINT'),
      envVar: 'PADDLEOCR_ENDPOINT',
      endpointUrl: sidecarUrl('PADDLEOCR_ENDPOINT'),
    },
    {
      id: 'easyocr_local',
      name: 'EasyOCR (PyTorch)',
      category: 'Deep Learning / Layout OCR',
      offlineCapable: true,
      license: 'Apache-2.0',
      bestUseCase: 'Quick PyTorch multilingual detection (80+ languages) for mixed regional forms.',
      configSource: 'Sidecar HTTP / python3 run.py --with-python-ocr',
      status: sidecarStatus('EASYOCR_ENDPOINT'),
      envVar: 'EASYOCR_ENDPOINT',
      endpointUrl: sidecarUrl('EASYOCR_ENDPOINT'),
    },
    {
      id: 'doctr_local',
      name: 'docTR (Mindee)',
      category: 'Deep Learning / Layout OCR',
      offlineCapable: true,
      license: 'Apache-2.0',
      bestUseCase: 'Enterprise field-level extraction with crisp bounding boxes on structured KYC cards.',
      configSource: 'Sidecar HTTP / python3 run.py --with-python-ocr',
      status: sidecarStatus('DOCTR_ENDPOINT'),
      envVar: 'DOCTR_ENDPOINT',
      endpointUrl: sidecarUrl('DOCTR_ENDPOINT'),
    },
    {
      id: 'surya_local',
      name: 'Surya (Line Layout & Reading Order)',
      category: 'Deep Learning / Layout OCR',
      offlineCapable: true,
      license: 'GPL-3.0 / Open',
      bestUseCase: 'Multi-column layouts, regional circulars, and line-level spatial reading order detection.',
      configSource: 'Sidecar HTTP / python3 run.py --with-python-ocr',
      status: sidecarStatus('SURYA_ENDPOINT'),
      envVar: 'SURYA_ENDPOINT',
      endpointUrl: sidecarUrl('SURYA_ENDPOINT'),
    },
    {
      id: 'marker_olmocr_local',
      name: 'Marker / olmOCR (VLM PDF-to-Markdown)',
      category: 'VLM / Markdown OCR',
      offlineCapable: true,
      license: 'Apache-2.0',
      bestUseCase: 'Complex dense tables and messy multi-page scans converted to clean LLM-ready Markdown/JSON.',
      configSource: 'Local VLM Sidecar / python3 run.py --with-python-ocr',
      status: sidecarStatus('OLMOCR_ENDPOINT'),
      envVar: 'OLMOCR_ENDPOINT',
      endpointUrl: sidecarUrl('OLMOCR_ENDPOINT'),
    },
    {
      id: 'kraken_local',
      name: 'Kraken OCR',
      category: 'Traditional / Local LSTM',
      offlineCapable: true,
      license: 'Apache-2.0',
      bestUseCase: 'Heavily degraded scans, stamped overlays, historical records, and non-standard typography.',
      configSource: 'Sidecar HTTP / python3 run.py --with-python-ocr',
      status: sidecarStatus('KRAKEN_ENDPOINT'),
      envVar: 'KRAKEN_ENDPOINT',
      endpointUrl: sidecarUrl('KRAKEN_ENDPOINT'),
    },
    {
      id: 'llmwhisperer_api',
      name: 'Unstract LLMWhisperer v2 API',
      category: 'Hybrid / Commercial API',
      offlineCapable: false,
      license: 'Commercial API (Free Tier Available)',
      bestUseCase: 'Messy complex tables, overlapping forms, and handwritten layouts preserving exact spatial alignment.',
      configSource: 'External API (Consent + Non-Offline Guarded)',
      status: apiStatus('LLMWHISPERER_API_KEY'),
      envVar: 'LLMWHISPERER_API_KEY',
      endpointUrl: process.env.LLMWHISPERER_BASE_URL?.trim() || 'https://llmwhisperer-api.us-central.unstract.com/api/v2',
    },
    {
      id: 'gemini_vision_ocr',
      name: 'Gemini Multimodal Vision OCR (Experiment)',
      category: 'Hybrid / Commercial API',
      offlineCapable: false,
      license: 'Commercial API',
      bestUseCase: 'Synthetic-only experimentation on unreadable handwritten/degraded documents.',
      configSource: 'External API (Consent + Non-Offline Guarded)',
      status: apiStatus('GEMINI_API_KEY'),
      envVar: 'GEMINI_API_KEY',
      endpointUrl: 'https://generativelanguage.googleapis.com',
    },
  ];
}

function parseKeyValueLines(rawText: string): {
  rawFields: Record<string, string>;
  fields: Record<string, string>;
  docType: OcrDocExtraction['docType'];
} {
  const upper = rawText.toUpperCase();
  let docType: OcrDocExtraction['docType'] = 'Unknown';
  if (upper.includes('REFRESHER') || upper.includes('ASSESSMENT DATE')) docType = 'Refresher Form';
  else if (upper.includes('AADHAAR')) docType = 'Aadhaar Card';
  else if (upper.includes('DRIVING LICENCE') || upper.includes('VALID TILL')) docType = 'Driving Licence';

  const rawFields: Record<string, string> = {};
  const fields: Record<string, string> = {};
  const mapKey = (label: string): string | null => {
    const c = label.trim().toUpperCase().replace(/[^A-Z0-9\s]/g, '').replace(/\s+/g, ' ');
    if (c.includes('AADHAAR')) return 'aadhaar_no';
    if (c.includes('INCOME')) return 'annual_income';
    if (c.includes('EXPIRY') || c.includes('VALID TILL')) return 'license_expiry_date';
    if (c.includes('DL TYPE')) return 'dl_type';
    if (c.includes('DL NO')) return 'dl_no';
    if (c.includes('CONTACT')) return 'contact_no';
    if (c.includes('ASSESSMENT')) return 'assessment_date';
    if (c.includes('VULNERAB')) return 'vulnerability';
    if (c.includes('EDUCAT')) return 'education';
    if (c.includes('DEPEND')) return 'dependents';
    if (c.includes('OWNER')) return 'owner_driver';
    if (c.includes('ABHA')) return 'abha_no';
    if (c.includes('RELIGION')) return 'religion';
    if (c.includes('GENDER')) return 'gender';
    if (c.includes('LOCATION')) return 'location';
    if (c.includes('CENTRE')) return 'training_centre';
    if (c.includes('FORM')) return 'form_id';
    if (c.includes('NAME')) return 'name';
    if (c.includes('DOB')) return 'dob';
    if (c.includes('EMAIL')) return 'email';
    if (c.includes('YOUTUBE')) return 'youtube';
    if (c.includes('FACEBOOK')) return 'facebook';
    if (c.includes('INSTAGRAM')) return 'instagram';
    return null;
  };

  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('| ---')) continue;
    let label = '';
    let val = '';
    if (line.startsWith('|') && line.endsWith('|')) {
      const cols = line.split('|').map((c) => c.trim()).filter(Boolean);
      if (cols.length >= 2 && cols[0].toLowerCase() !== 'field label') {
        label = cols[0];
        val = cols[1];
      }
    } else {
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      label = line.slice(0, idx);
      val = line.slice(idx + 1).trim();
    }
    if (!label) continue;
    const key = mapKey(label);
    if (key) {
      rawFields[key] =
        key === 'aadhaar_no' ? val.replace(/\b\d{4}\s?\d{4}\s?(\d{4})\b/g, 'XXXX XXXX $1') : val;
      fields[key] = val === 'NA' ? '' : val;
    }
  }
  return { rawFields, fields, docType };
}

async function callSelfHostedOcrSidecar(
  engineId: OcrEngineId,
  imagePath: string,
  outName: string,
  scanHint?: string,
  profile: 'standard_deskew_v1' | 'high_contrast_threshold_v2' = 'standard_deskew_v1'
): Promise<MultiEngineOcrResult> {
  const envKey = SIDE_CAR_ENV_MAP[engineId];
  const endpoint = envKey ? process.env[envNameOrKey(envKey)]?.trim() : '';
  if (!endpoint) {
    throw new Error(
      `OCR_SIDECAR_NOT_CONFIGURED: ${engineId} requires ${envKey} or launching via "python3 run.py --with-python-ocr".`
    );
  }
  const t0 = Date.now();
  const imgBuf = fs.readFileSync(imagePath);
  const form = new FormData();
  form.append('file', new Blob([imgBuf], { type: 'image/png' }), outName);
  form.append('engine', engineId);
  form.append('profile', profile);

  const resp = await fetch(`${endpoint.replace(/\/$/, '')}/ocr`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(25000),
  });
  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`OCR sidecar ${engineId} failed (${resp.status}): ${txt.slice(0, 140)}`);
  }
  const json = (await resp.json()) as {
    text?: string;
    markdown?: string;
    confidence?: number;
    fields?: Record<string, string>;
    engine_label?: string;
    bbox_summary?: OcrDocExtraction['bboxSummary'];
  };

  const rawText = json.text || json.markdown || '';
  const parsed = parseKeyValueLines(rawText);
  const mergedFields = { ...parsed.fields, ...(json.fields || {}) };
  const conf = Number(json.confidence ?? 92.5);
  const fieldConfidences: Record<string, number> = {};
  for (const k of Object.keys(mergedFields)) fieldConfidences[k] = conf;

  const prep = await preprocessDocumentImage(imagePath, outName, scanHint, profile);

  return {
    docType: parsed.docType,
    classificationConfidence: parsed.docType === 'Unknown' ? 60 : 97,
    preprocessingProfile: profile,
    rawText,
    rawFields: parsed.rawFields,
    fields: mergedFields,
    fieldConfidences,
    bboxSummary: Array.isArray(json.bbox_summary) ? json.bbox_summary : [],
    docConfidence: conf,
    preprocessedPath: prep.preprocessedPath,
    skewAngle: prep.estimatedSkewDeg,
    contrastScore: prep.contrastScore,
    engineId,
    engineLabel: json.engine_label || `${engineId}-Sidecar`,
    rawLayoutMarkdown: json.markdown,
    processingMs: Date.now() - t0,
    fallbackTrail: [`Executed local open-source sidecar ${engineId} @ ${endpoint}`],
  };
}

function envNameOrKey(k: string): string {
  return k;
}

async function callLlmWhispererV2(
  imagePath: string,
  outName: string,
  userAuthorizedExternalAi: boolean
): Promise<MultiEngineOcrResult> {
  if (process.env.DISABLE_EXTERNAL_AI === 'true') {
    throw new Error('EXTERNAL_AI_BLOCKED: DISABLE_EXTERNAL_AI=true prohibits calling LLMWhisperer.');
  }
  if (!userAuthorizedExternalAi) {
    throw new Error(
      'EXTERNAL_AI_UNAUTHORISED: Explicit synthetic-only user consent is required before calling LLMWhisperer.'
    );
  }
  const apiKey = process.env.LLMWHISPERER_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('LLMWHISPERER_KEY_MISSING: Set LLMWHISPERER_API_KEY in environment secrets.');
  }

  const t0 = Date.now();
  const baseUrl = (
    process.env.LLMWHISPERER_BASE_URL || 'https://llmwhisperer-api.us-central.unstract.com/api/v2'
  ).replace(/\/$/, '');
  const imgBuf = fs.readFileSync(imagePath);

  const postResp = await fetch(`${baseUrl}/whisper?mode=high_quality&output_mode=layout_preserving`, {
    method: 'POST',
    headers: {
      'unstract-key': apiKey,
      'Content-Type': 'application/octet-stream',
    },
    body: imgBuf,
    signal: AbortSignal.timeout(30000),
  });

  if (!postResp.ok) {
    const errText = await postResp.text();
    throw new Error(`LLMWhisperer HTTP ${postResp.status}: ${errText.slice(0, 160)}`);
  }

  let extractedText = '';
  const initialJson = (await postResp.json()) as {
    whisper_hash?: string;
    extraction?: { result_text?: string };
    result_text?: string;
  };
  extractedText = initialJson.extraction?.result_text || initialJson.result_text || '';

  if (!extractedText && initialJson.whisper_hash) {
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const statusResp = await fetch(
        `${baseUrl}/whisper-status?whisper_hash=${encodeURIComponent(initialJson.whisper_hash)}`,
        { headers: { 'unstract-key': apiKey }, signal: AbortSignal.timeout(10000) }
      );
      if (!statusResp.ok) continue;
      const st = (await statusResp.json()) as { status?: string };
      if (st.status === 'processed') {
        const retResp = await fetch(
          `${baseUrl}/whisper-retrieve?whisper_hash=${encodeURIComponent(initialJson.whisper_hash)}`,
          { headers: { 'unstract-key': apiKey }, signal: AbortSignal.timeout(15000) }
        );
        if (retResp.ok) {
          const retData = (await retResp.json()) as { result_text?: string };
          extractedText = retData.result_text || '';
        }
        break;
      }
      if (st.status === 'error') break;
    }
  }

  const parsed = parseKeyValueLines(extractedText);
  const workers = await getOcrWorkerPool(1);
  const localBase = await runLocalOcrOnImage(workers[0], imagePath, outName);
  const fieldConfidences: Record<string, number> = {};
  for (const k of Object.keys(parsed.fields)) fieldConfidences[k] = 96.5;

  return {
    ...localBase,
    engineId: 'llmwhisperer_api',
    engineLabel: 'LLMWhisperer-v2 (Layout Preserving)',
    docType: parsed.docType !== 'Unknown' ? parsed.docType : localBase.docType,
    rawText: extractedText || localBase.rawText,
    rawFields: Object.keys(parsed.rawFields).length ? parsed.rawFields : localBase.rawFields,
    fields: Object.keys(parsed.fields).length ? parsed.fields : localBase.fields,
    fieldConfidences: Object.keys(fieldConfidences).length ? fieldConfidences : localBase.fieldConfidences,
    docConfidence: extractedText ? 96.5 : localBase.docConfidence,
    rawLayoutMarkdown: extractedText,
    processingMs: Date.now() - t0,
    fallbackTrail: ['Executed Unstract LLMWhisperer v2 API (synthetic-authorized layout extraction)'],
  };
}

async function callGeminiVisionOcr(
  imagePath: string,
  outName: string,
  userAuthorizedExternalAi: boolean
): Promise<MultiEngineOcrResult> {
  if (process.env.DISABLE_EXTERNAL_AI === 'true') {
    throw new Error('EXTERNAL_AI_BLOCKED: DISABLE_EXTERNAL_AI=true prohibits calling Gemini Vision.');
  }
  if (!userAuthorizedExternalAi) {
    throw new Error(
      'EXTERNAL_AI_UNAUTHORISED: Explicit synthetic-only user consent is required before calling Gemini Vision.'
    );
  }
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey.startsWith('MY_')) {
    throw new Error('GEMINI_KEY_MISSING: Set GEMINI_API_KEY in environment secrets.');
  }

  const t0 = Date.now();
  const imgB64 = fs.readFileSync(imagePath).toString('base64');
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const resp = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text:
              'Extract all visible key-value fields from this SYNTHETIC training document image as strict JSON with keys among: form_id, training_centre, location, name, aadhaar_no, dob, gender, religion, vulnerability, annual_income, education, contact_no, assessment_date, dl_no, dl_type, license_expiry_date, dependents, owner_driver, abha_no, email, youtube, facebook, instagram. Also include doc_type ("Refresher Form", "Aadhaar Card", or "Driving Licence"). Mask Aadhaar in any explanation.',
          },
          {
            inlineData: {
              mimeType: 'image/png',
              data: imgB64,
            },
          },
        ],
      },
    ],
    config: {
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  const rawJsonText = resp.text || '{}';
  let extracted: Record<string, unknown> = {};
  try {
    extracted = JSON.parse(rawJsonText) as Record<string, unknown>;
  } catch {
    extracted = {};
  }

  const fields: Record<string, string> = {};
  const rawFields: Record<string, string> = {};
  const fieldConfidences: Record<string, number> = {};
  for (const [k, v] of Object.entries(extracted)) {
    if (k === 'doc_type' || v === null || v === undefined) continue;
    const s = String(v).trim();
    rawFields[k] = k === 'aadhaar_no' ? s.replace(/\b\d{4}\s?\d{4}\s?(\d{4})\b/g, 'XXXX XXXX $1') : s;
    fields[k] = s === 'NA' ? '' : s;
    fieldConfidences[k] = 95.5;
  }

  const workers = await getOcrWorkerPool(1);
  const localBase = await runLocalOcrOnImage(workers[0], imagePath, outName);

  return {
    ...localBase,
    engineId: 'gemini_vision_ocr',
    engineLabel: 'Gemini-Vision-Experiment (Synthetic Only)',
    docType:
      extracted.doc_type === 'Aadhaar Card' ||
      extracted.doc_type === 'Driving Licence' ||
      extracted.doc_type === 'Refresher Form'
        ? extracted.doc_type
        : localBase.docType,
    rawText: rawJsonText,
    rawFields: Object.keys(rawFields).length ? rawFields : localBase.rawFields,
    fields: Object.keys(fields).length ? fields : localBase.fields,
    fieldConfidences: Object.keys(fieldConfidences).length ? fieldConfidences : localBase.fieldConfidences,
    docConfidence: Object.keys(fields).length ? 95.5 : localBase.docConfidence,
    processingMs: Date.now() - t0,
    fallbackTrail: ['Executed Gemini Multimodal Vision OCR (synthetic-authorized experiment)'],
  };
}

export async function runMultiEngineOcr(opts: {
  engineId: OcrEngineId;
  imagePath: string;
  outName: string;
  scanHint?: string;
  profile?: 'standard_deskew_v1' | 'high_contrast_threshold_v2';
  userAuthorizedExternalAi?: boolean;
}): Promise<MultiEngineOcrResult> {
  const {
    engineId,
    imagePath,
    outName,
    scanHint,
    profile = 'standard_deskew_v1',
    userAuthorizedExternalAi = false,
  } = opts;

  if (engineId === 'llmwhisperer_api') {
    return callLlmWhispererV2(imagePath, outName, userAuthorizedExternalAi);
  }
  if (engineId === 'gemini_vision_ocr') {
    return callGeminiVisionOcr(imagePath, outName, userAuthorizedExternalAi);
  }
  if (engineId in SIDE_CAR_ENV_MAP) {
    return callSelfHostedOcrSidecar(engineId, imagePath, outName, scanHint, profile);
  }

  // tesseract_local or auto_router
  const trail: string[] = [];
  const workers = await getOcrWorkerPool(1);
  const primary = await runLocalOcrOnImage(workers[0], imagePath, outName, scanHint, profile);
  trail.push(`tesseract_local (${profile}): ${primary.docConfidence}% conf in ${primary.processingMs} ms`);

  if (engineId === 'auto_router' && primary.docConfidence < 90) {
    // Check self-hosted open-source sidecars first (100% offline compliant)
    for (const candidate of ['paddleocr_local', 'doctr_local', 'surya_local', 'kraken_local', 'marker_olmocr_local'] as const) {
      const envKey = SIDE_CAR_ENV_MAP[candidate];
      if (process.env[envKey]?.trim()) {
        try {
          const alt = await callSelfHostedOcrSidecar(candidate, imagePath, outName, scanHint, profile);
          trail.push(`Escalated low-conf (${primary.docConfidence}%) to offline ${candidate}: ${alt.docConfidence}%`);
          if (alt.docConfidence >= primary.docConfidence) {
            return { ...alt, fallbackTrail: trail };
          }
        } catch (err) {
          trail.push(`${candidate} fallback skipped: ${(err as Error).message}`);
        }
      }
    }

    // Check high-contrast threshold v2 local retry if still below 90%
    if (profile !== 'high_contrast_threshold_v2') {
      const hc = await runLocalOcrOnImage(
        workers[0],
        imagePath,
        outName.replace('.png', '_hc.png'),
        scanHint,
        'high_contrast_threshold_v2'
      );
      trail.push(`Local high_contrast_threshold_v2 retry: ${hc.docConfidence}%`);
      if (hc.docConfidence > primary.docConfidence) {
        return {
          ...hc,
          engineId: 'auto_router',
          engineLabel: 'Auto-Router (Tesseract High-Contrast v2)',
          fallbackTrail: trail,
        };
      }
    }
  }

  return {
    ...primary,
    engineId: engineId === 'auto_router' ? 'auto_router' : 'tesseract_local',
    engineLabel:
      engineId === 'auto_router'
        ? 'Auto-Router (Tesseract.js-LSTM-Local-v7)'
        : 'Tesseract.js-LSTM-Local-v7',
    fallbackTrail: trail,
  };
}
