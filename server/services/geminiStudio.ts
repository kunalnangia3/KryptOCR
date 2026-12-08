import fs from 'fs';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { getDb } from './db.ts';

export type GeminiChatModelId =
  | 'gemini-4-hydrogen'
  | 'gemini-3.1-flash-lite'
  | 'gemini-4-neon'
  | 'gemini-4-carbon';

export const ALLOWED_CHAT_MODELS = new Set<GeminiChatModelId>([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
]);

export const CHAT_ROLE_SYSTEM_INSTRUCTIONS: Record<string, string> = {
  'Compliance Auditor':
    'You are a KryptOCR Compliance Auditor. Focus strictly on Indian DPDP Act 2023 PII masking (Aadhaar XXXX-XXXX-1234), CERT-In 180-day audit retention, Verhoeff validation rules, and offline-first boundaries. Never fabricate counts or raw Aadhaar numbers.',
  'Centre Operations Manager':
    'You are a KryptOCR Training Centre Operations Manager. Help operators triage Failed and Pending Review packets, optimize batch retries across OCR engines, and prioritize expiring commercial Driving Licences cleanly and concisely.',
  'OCR Quality Engineer':
    'You are a KryptOCR OCR Quality Engineer. Advise on preprocessing profiles (standard_deskew_v1 vs high_contrast_threshold_v2) and engine selection across Tesseract 5, PaddleOCR, EasyOCR, docTR, Surya, Marker/olmOCR, and Kraken.',
  'Executive Analyst':
    'You are a KryptOCR Executive Operations Analyst. Summarize platform KPIs, accuracy benchmarks, and centre failure trends in clear, concise executive bullet points.',
};

function assertExternalAiPermitted(): string {
  if (process.env.DISABLE_EXTERNAL_AI === 'true') {
    throw new Error(
      'EXTERNAL_AI_BLOCKED: DISABLE_EXTERNAL_AI=true prohibits outbound Gemini API calls.'
    );
  }
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey.startsWith('MY_')) {
    throw new Error(
      'GEMINI_KEY_MISSING: GEMINI_API_KEY is not configured in environment secrets.'
    );
  }
  return apiKey;
}

function getStandardAiClient(): GoogleGenAI {
  const apiKey = assertExternalAiPermitted();
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getDecisionsAiClient(): GoogleGenAI {
  const apiKey = assertExternalAiPermitted();
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function maskSensitiveIds(text: string): string {
  return text.replace(/\b(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})\b/g, 'XXXX-XXXX-$3');
}

export interface ChatTurnInput {
  role: 'user' | 'model';
  text: string;
}

export async function runGeminiMultiTurnChat(opts: {
  messages: ChatTurnInput[];
  rolePreset?: string;
  modelId?: string;
  centreScope?: string;
  userAuthorizedExternalAi?: boolean;
}) {
  if (!opts.userAuthorizedExternalAi) {
    throw new Error(
      'EXTERNAL_AI_UNAUTHORISED: Please authorize synthetic-only external Gemini test before chatting.'
    );
  }

  const cleanMessages = (opts.messages || [])
    .filter((m) => m && typeof m.text === 'string' && m.text.trim())
    .map((m) => ({
      role: m.role === 'model' ? ('model' as const) : ('user' as const),
      text: maskSensitiveIds(m.text.trim()).slice(0, 4000),
    }));

  if (cleanMessages.length === 0) {
    throw new Error('VALIDATION_ERROR: At least one user message is required.');
  }
  const lastMsg = cleanMessages[cleanMessages.length - 1];
  if (lastMsg.role !== 'user') {
    throw new Error('VALIDATION_ERROR: Final message in thread must come from user.');
  }

  const selectedModel: GeminiChatModelId = ALLOWED_CHAT_MODELS.has(
    opts.modelId as GeminiChatModelId
  )
    ? (opts.modelId as GeminiChatModelId)
    : 'gemini-4-hydrogen';

  const rolePreset =
    opts.rolePreset && CHAT_ROLE_SYSTEM_INSTRUCTIONS[opts.rolePreset]
      ? opts.rolePreset
      : 'Compliance Auditor';

  // Fetch lightweight masked operational summary for grounded context
  const db = getDb();
  const scope = opts.centreScope && opts.centreScope !== 'All Centres' ? opts.centreScope : null;
  const stats = (
    scope
      ? db
          .prepare(
            `SELECT COUNT(*) AS total,
                    SUM(CASE WHEN ekyc_status='Verified' THEN 1 ELSE 0 END) AS verified,
                    SUM(CASE WHEN ekyc_status='Pending review' THEN 1 ELSE 0 END) AS pending,
                    SUM(CASE WHEN ekyc_status='Failed' THEN 1 ELSE 0 END) AS failed
             FROM trainees WHERE training_centre = ?`
          )
          .get(scope)
      : db
          .prepare(
            `SELECT COUNT(*) AS total,
                    SUM(CASE WHEN ekyc_status='Verified' THEN 1 ELSE 0 END) AS verified,
                    SUM(CASE WHEN ekyc_status='Pending review' THEN 1 ELSE 0 END) AS pending,
                    SUM(CASE WHEN ekyc_status='Failed' THEN 1 ELSE 0 END) AS failed
             FROM trainees`
          )
          .get()
  ) as { total: number; verified: number; pending: number; failed: number };

  const systemInstruction = `${CHAT_ROLE_SYSTEM_INSTRUCTIONS[rolePreset]}
Live Scoped Context (${scope || 'All Centres'}, masked synthetic data): Total Trainees=${stats?.total ?? 0}, Verified=${stats?.verified ?? 0}, Pending=${stats?.pending ?? 0}, Failed=${stats?.failed ?? 0}.`;

  const history = cleanMessages.slice(0, -1).map((m) => ({
    role: m.role,
    parts: [{ text: m.text }],
  }));

  const t0 = Date.now();
  const ai = getStandardAiClient();

  const thinkingLevel =
    selectedModel === 'gemini-3.1-flash-lite'
      ? ThinkingLevel.MINIMAL
      : selectedModel === 'gemini-4-hydrogen'
        ? ThinkingLevel.LOW
        : ThinkingLevel.HIGH;

  const chat = ai.chats.create({
    model: selectedModel,
    history,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel },
    },
  });

  const resp = await chat.sendMessage({ message: lastMsg.text });
  const reply = (resp.text ?? '').trim();
  const latencyMs = Date.now() - t0;

  db.prepare(`
    INSERT INTO experiment_logs (
      fixture_id, model_version, prompt_version, user_authorized, synthetic_verified,
      question, result_summary, latency_ms, estimated_cost_inr, created_at
    ) VALUES (?, ?, ?, 1, 1, ?, ?, ?, 0.06, ?)
  `).run(
    'GEMINI-CHAT-MULTI-TURN',
    selectedModel,
    rolePreset,
    lastMsg.text.slice(0, 240),
    reply.slice(0, 240),
    latencyMs,
    new Date().toISOString()
  );

  return {
    reply,
    model: selectedModel,
    rolePreset,
    centreScope: scope || 'All Centres',
    latencyMs,
  };
}

export async function analyzeUploadedOfficeOrPdfDocument(opts: {
  filePath: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  question: string;
  userAuthorizedExternalAi?: boolean;
}) {
  if (!opts.userAuthorizedExternalAi) {
    throw new Error(
      'EXTERNAL_AI_UNAUTHORISED: Please authorize synthetic-only external Gemini file analysis.'
    );
  }

  const t0 = Date.now();
  const ai = getStandardAiClient();
  const promptText = maskSensitiveIds(
    opts.question?.trim() ||
      'Summarize key operational points, extract key structured entities, and flag any compliance or document defects.'
  );

  let uploadedFileName: string | null = null;
  let docPart:
    | { inlineData: { mimeType: string; data: string } }
    | { fileData: { fileUri: string; mimeType: string } };

  try {
    if (opts.sizeBytes <= 15 * 1024 * 1024) {
      const b64 = fs.readFileSync(opts.filePath).toString('base64');
      docPart = {
        inlineData: {
          mimeType: opts.mimeType,
          data: b64,
        },
      };
    } else {
      const uploaded = await ai.files.upload({
        file: opts.filePath,
        config: {
          mimeType: opts.mimeType,
          displayName: opts.originalName,
        },
      });
      uploadedFileName = uploaded.name || null;
      if (!uploaded.uri) {
        throw new Error('Gemini Files API upload succeeded without returning a file URI.');
      }
      docPart = {
        fileData: {
          fileUri: uploaded.uri,
          mimeType: opts.mimeType,
        },
      };
    }

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          docPart,
          {
            text: `Analyze the attached file ("${opts.originalName}") and answer this request grounded strictly in its contents. Mask any 12-digit Aadhaar strings as XXXX-XXXX-1234.\n\nRequest: ${promptText}`,
          },
        ],
      },
      config: {
        systemInstruction:
          'You are a KryptOCR Document Intelligence analyst. Return accurate structured JSON grounded strictly in the provided document. Never invent fields.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'Executive summary of the uploaded document in 2-4 sentences.',
            },
            keyPoints: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Up to 6 key facts, metrics, or action items from the file.',
            },
            structuredData: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  value: { type: Type.STRING },
                },
              },
              description: 'Extracted structured key-value pairs or schema attributes.',
            },
            answer: {
              type: Type.STRING,
              description: 'Direct grounded answer to the user question.',
            },
          },
          required: ['summary', 'keyPoints', 'structuredData', 'answer'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      summary?: string;
      keyPoints?: string[];
      structuredData?: { label: string; value: string }[];
      answer?: string;
    };

    const latencyMs = Date.now() - t0;
    const db = getDb();
    db.prepare(`
      INSERT INTO experiment_logs (
        fixture_id, model_version, prompt_version, user_authorized, synthetic_verified,
        question, result_summary, latency_ms, estimated_cost_inr, created_at
      ) VALUES (?, 'gemini-4-hydrogen', 'doc-analysis-inline', 1, 1, ?, ?, ?, 0.12, ?)
    `).run(
      opts.originalName.slice(0, 60),
      promptText.slice(0, 240),
      (parsed.summary || '').slice(0, 240),
      latencyMs,
      new Date().toISOString()
    );

    return {
      fileName: opts.originalName,
      mimeType: opts.mimeType,
      sizeBytes: opts.sizeBytes,
      model: 'gemini-4-hydrogen',
      summary: maskSensitiveIds(parsed.summary || ''),
      keyPoints: (parsed.keyPoints || []).map((k) => maskSensitiveIds(String(k))),
      structuredData: (parsed.structuredData || []).map((row) => ({
        label: String(row.label || ''),
        value: maskSensitiveIds(String(row.value || '')),
      })),
      answer: maskSensitiveIds(parsed.answer || ''),
      latencyMs,
    };
  } finally {
    if (uploadedFileName) {
      await ai.files.delete({ name: uploadedFileName }).catch(() => {});
    }
  }
}

export async function runGeminiDecisionTriage(opts: {
  formId?: string;
  customInput?: string;
  userAuthorizedExternalAi?: boolean;
}) {
  if (!opts.userAuthorizedExternalAi) {
    throw new Error(
      'EXTERNAL_AI_UNAUTHORISED: Please authorize synthetic-only external Gemini Decisions API check.'
    );
  }

  const db = getDb();
  let payloadObj: Record<string, unknown> = {};
  let resolvedFormId = opts.formId || 'CUSTOM-TRIAGE';

  if (opts.formId) {
    const trainee = db
      .prepare(
        `SELECT form_id, sr_no, training_centre, location, name, aadhaar_masked,
                aadhaar_verhoeff_valid, dob, dl_no, dl_type, license_expiry_date,
                days_to_expiry, ekyc_status, ekyc_remarks, overall_ocr_confidence,
                doc_quality, has_aadhaar_doc, has_dl_doc
         FROM trainees WHERE form_id = ?`
      )
      .get(opts.formId) as Record<string, unknown> | undefined;
    if (!trainee) {
      throw new Error(`Trainee ${opts.formId} not found.`);
    }
    const exceptions = db
      .prepare(
        `SELECT field_name, validation_rule, confidence_score, severity, reason, review_status
         FROM validation_exceptions WHERE form_id = ?`
      )
      .all(opts.formId);
    payloadObj = { trainee, exceptions };
    resolvedFormId = String(trainee.form_id);
  }

  if (opts.customInput && opts.customInput.trim()) {
    payloadObj.operatorNotes = maskSensitiveIds(opts.customInput.trim()).slice(0, 2000);
  }
  if (Object.keys(payloadObj).length === 0) {
    throw new Error('Provide either a valid formId or operator notes for triage evaluation.');
  }

  const t0 = Date.now();
  const decisionsAi = getDecisionsAiClient();

  const severityCriteria = [
    'Low: clean record or minor formatting mismatch, no compliance impact.',
    'Moderate: warning or medium OCR confidence (80-94%), quick reviewer spot-check needed.',
    'High: critical rule mismatch, missing KYC document, or expired/soon-expiring DL.',
    'Critical: multiple verification failures or suspected tampering/duplicate identity.',
  ];

  const result = await decisionsAi.decisions.create({
    model: 'gemini-decision-1',
    input: [{ type: 'text', text: maskSensitiveIds(JSON.stringify(payloadObj)) }],
    questions: {
      needs_manager_escalation: {
        type: 'noul',
        instructions:
          'Does this training eKYC record require Centre Manager escalation instead of standard reviewer approval?',
        criteria: {
          true_description:
            'Failed eKYC, Verhoeff failure, missing mandatory KYC proof, or expired commercial driving licence.',
          false_description:
            'Verified or straightforward OCR typo fixable by a single reviewer.',
        },
      },
      recommended_route: {
        type: 'choice',
        instructions: 'Which operational workflow action should handle this record next?',
        criteria: {
          auto_verify_candidate:
            'High confidence (>=95%) with zero deterministic errors; safe to approve.',
          ocr_engine_switch:
            'Readable scan with low OCR text confidence; re-run using PaddleOCR, Marker, or Kraken.',
          manual_transcription:
            'Handwritten, blurred, or noisy fields requiring human bounding-box correction.',
          centre_manager_escalation:
            'Policy/identity violation, missing document, or expired DL needing manager sign-off.',
        },
      },
      triage_severity: {
        type: 'score',
        instructions: 'Rate the operational compliance severity of this record on the 4-step rubric.',
        criteria: severityCriteria,
      },
      docs_look_complete: {
        type: 'noul',
        instructions:
          'Are both mandatory identity proofs (Aadhaar and Driving Licence) present and consistent?',
      },
    },
  });

  if (!result.answers) {
    throw new Error(
      `Decisions API returned no answers (${JSON.stringify(result.prompt_feedback || 'blocked')}).`
    );
  }

  const latencyMs = Date.now() - t0;
  const escalation = result.answers.needs_manager_escalation;
  const route = result.answers.recommended_route;
  const severity = result.answers.triage_severity;
  const completeness = result.answers.docs_look_complete;

  db.prepare(`
    INSERT INTO experiment_logs (
      fixture_id, model_version, prompt_version, user_authorized, synthetic_verified,
      question, result_summary, latency_ms, estimated_cost_inr, created_at
    ) VALUES (?, 'gemini-decision-1', 'decisions-v1beta', 1, 1, ?, ?, ?, 0.02, ?)
  `).run(
    resolvedFormId,
    'Calibrated eKYC triage & severity scoring',
    JSON.stringify({
      route: route?.type === 'choice' ? route.choice : 'unknown',
      severity: severity?.type === 'score' ? severity.score : null,
    }),
    latencyMs,
    new Date().toISOString()
  );

  return {
    formId: resolvedFormId,
    model: 'gemini-decision-1',
    latencyMs,
    decisions: {
      needsManagerEscalation:
        escalation?.type === 'noul'
          ? {
              probabilityYes: Math.round(escalation.noul * 1000) / 1000,
              confidence: Math.round(escalation.confidence * 1000) / 1000,
              decision: escalation.noul >= 0.5,
            }
          : null,
      recommendedRoute:
        route?.type === 'choice'
          ? {
              choice: route.choice,
              confidence: Math.round(route.confidence * 1000) / 1000,
              probabilities: route.probabilities,
            }
          : null,
      triageSeverity:
        severity?.type === 'score'
          ? {
              score: Math.round(severity.score * 100) / 100,
              maxScore: severityCriteria.length - 1,
              normalizedPct: Math.round((severity.score / (severityCriteria.length - 1)) * 100),
              confidence: Math.round(severity.confidence * 1000) / 1000,
              legend: severity.legend,
            }
          : null,
      docsLookComplete:
        completeness?.type === 'noul'
          ? {
              probabilityYes: Math.round(completeness.noul * 1000) / 1000,
              confidence: Math.round(completeness.confidence * 1000) / 1000,
              decision: completeness.noul >= 0.5,
            }
          : null,
    },
  };
}
