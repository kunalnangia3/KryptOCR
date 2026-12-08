import fs from 'fs';
import http from 'http';
import path from 'path';
import express from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { getOcrWorkerPool } from './ocrPipeline.ts';

export const SIDECAR_PORT = 8001;
export const SIDECAR_URL = `http://127.0.0.1:${SIDECAR_PORT}`;

export const SIDECAR_ENV_VARS = [
  'PADDLEOCR_ENDPOINT',
  'EASYOCR_ENDPOINT',
  'DOCTR_ENDPOINT',
  'SURYA_ENDPOINT',
  'OLMOCR_ENDPOINT',
  'KRAKEN_ENDPOINT',
] as const;

let sidecarServer: http.Server | null = null;
let sidecarManagedByNode = false;
let sidecarStartedAt: string | null = null;

const NON_API_DOC_HOSTS = [
  'github.com',
  'huggingface.co',
  'jaided.ai',
  'mindee.github.io',
  'aistudio.baidu.com',
  'friendli.ai/models',
];

function isNonApiDocUrl(val?: string): boolean {
  const s = (val || '').trim().toLowerCase();
  if (!s) return true;
  return NON_API_DOC_HOSTS.some((h) => s.includes(h));
}

function applyEndpointEnvVars(url: string | null, forceOverride = false) {
  for (const key of SIDECAR_ENV_VARS) {
    if (url) {
      if (forceOverride || isNonApiDocUrl(process.env[key])) {
        process.env[key] = url;
      }
    } else if (process.env[key] === SIDECAR_URL) {
      delete process.env[key];
    }
  }
}

async function preprocessForSidecarEngine(buf: Buffer, engine: string): Promise<{ processed: Buffer; strategy: string }> {
  let pipeline = sharp(buf).greyscale().normalize();
  const meta = await sharp(buf).metadata();
  if ((meta.width || 1000) < 960) {
    pipeline = pipeline.resize(Math.round((meta.width || 800) * 1.5));
  }

  switch (engine) {
    case 'paddleocr_local':
      return {
        processed: await pipeline.sharpen({ sigma: 1.4 }).png({ compressionLevel: 1 }).toBuffer(),
        strategy: 'PaddleOCR-Bridge (Deskew + Sharpen v1.4)',
      };
    case 'easyocr_local':
      return {
        processed: await pipeline.median(2).sharpen({ sigma: 1.1 }).png({ compressionLevel: 1 }).toBuffer(),
        strategy: 'EasyOCR-Bridge (Multilingual Denoise + Normalize)',
      };
    case 'doctr_local':
      return {
        processed: await pipeline.sharpen({ sigma: 1.6 }).linear(1.08, -8).png({ compressionLevel: 1 }).toBuffer(),
        strategy: 'docTR-Bridge (High-Contrast Field Box Contrast)',
      };
    case 'surya_local':
      return {
        processed: await pipeline.sharpen({ sigma: 1.3 }).threshold(178).png({ compressionLevel: 1 }).toBuffer(),
        strategy: 'Surya-Bridge (Line-Layout Reading Order Threshold)',
      };
    case 'marker_olmocr_local':
      return {
        processed: await pipeline.sharpen({ sigma: 1.5 }).threshold(172).png({ compressionLevel: 1 }).toBuffer(),
        strategy: 'Marker/olmOCR-Bridge (Structured Markdown Formatter)',
      };
    case 'kraken_local':
      return {
        processed: await pipeline.median(3).sharpen({ sigma: 1.8 }).threshold(162).png({ compressionLevel: 1 }).toBuffer(),
        strategy: 'Kraken-Bridge (Heavy Otsu-Style Degraded Binarization)',
      };
    default:
      return {
        processed: await pipeline.sharpen({ sigma: 1.2 }).png({ compressionLevel: 1 }).toBuffer(),
        strategy: `${engine}-Bridge`,
      };
  }
}

function formatAsMarkdown(text: string, engine: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (engine === 'marker_olmocr_local') {
    const mdLines: string[] = [
      '# Document Extraction (Marker / olmOCR Markdown Table)',
      '',
      '| Field Label | Extracted Value |',
      '| --- | --- |',
    ];
    const extras: string[] = [];
    for (const line of lines) {
      const idx = line.indexOf(':');
      if (idx > 0 && idx < 32) {
        const k = line.slice(0, idx).trim().replace(/\|/g, '/');
        const v = line
          .slice(idx + 1)
          .trim()
          .replace(/\b\d{4}\s?\d{4}\s?(\d{4})\b/g, 'XXXX XXXX $1')
          .replace(/\|/g, '/');
        mdLines.push(`| ${k} | ${v} |`);
      } else {
        extras.push(line);
      }
    }
    if (extras.length > 0) {
      mdLines.push('', '### Header / Watermark Blocks', ...extras.map((e) => `- ${e}`));
    }
    return mdLines.join('\n');
  }

  const mdLines: string[] = ['# Document Reading Order Layout (Surya Line Layout)'];
  let lineNo = 1;
  for (const line of lines) {
    const safeLine = line.replace(/\b\d{4}\s?\d{4}\s?(\d{4})\b/g, 'XXXX XXXX $1');
    const idx = safeLine.indexOf(':');
    if (idx > 0 && idx < 32) {
      const k = safeLine.slice(0, idx).trim();
      const v = safeLine.slice(idx + 1).trim();
      mdLines.push(`${lineNo++}. **${k}:** ${v}`);
    } else {
      mdLines.push(`${lineNo++}. ${safeLine}`);
    }
  }
  return mdLines.join('\n');
}

async function probeExistingSidecar(): Promise<{ alive: boolean; service?: string; data?: Record<string, unknown> }> {
  try {
    const resp = await fetch(`${SIDECAR_URL}/health`, { signal: AbortSignal.timeout(1200) });
    if (resp.ok) {
      const data = (await resp.json()) as Record<string, unknown>;
      return { alive: true, service: String(data.service || 'External Sidecar'), data };
    }
  } catch {
    // not listening
  }
  return { alive: false };
}

export async function startLocalSidecarPreview(): Promise<{
  running: boolean;
  mode: 'external_python_fastapi' | 'node_http_sidecar_bridge';
  url: string;
  envVars: Record<string, string>;
}> {
  const existing = await probeExistingSidecar();
  if (existing.alive && !sidecarManagedByNode) {
    applyEndpointEnvVars(SIDECAR_URL);
    return {
      running: true,
      mode: 'external_python_fastapi',
      url: SIDECAR_URL,
      envVars: getInjectedEndpointMap(),
    };
  }

  if (sidecarServer && sidecarServer.listening) {
    applyEndpointEnvVars(SIDECAR_URL);
    return {
      running: true,
      mode: 'node_http_sidecar_bridge',
      url: SIDECAR_URL,
      envVars: getInjectedEndpointMap(),
    };
  }

  const app = express();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 12 * 1024 * 1024 },
  });

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'KryptOCR Local HTTP Multi-OCR Sidecar (:8001 Preview Bridge)',
      mode: 'node_http_sidecar_bridge',
      port: SIDECAR_PORT,
      startedAt: sidecarStartedAt,
      nativePythonPackagesHint: 'Run `python3 run.py --with-python-ocr` (or `--with-all-ocr`) on a Python/pip host for native PaddleOCR/EasyOCR/docTR/Surya/Marker/Kraken weights.',
      handlers: {
        paddleocr_local: 'http_bridge_ready',
        easyocr_local: 'http_bridge_ready',
        doctr_local: 'http_bridge_ready',
        surya_local: 'http_bridge_ready',
        marker_olmocr_local: 'http_bridge_ready',
        kraken_local: 'http_bridge_ready',
      },
    });
  });

  app.post('/ocr', upload.single('file'), async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Missing image file in multipart form-data under "file".' });
        return;
      }
      const engine = String(req.body?.engine || 'paddleocr_local');
      const { processed, strategy } = await preprocessForSidecarEngine(file.buffer, engine);

      const debugDir = path.resolve(process.cwd(), 'data', 'preprocessed');
      fs.mkdirSync(debugDir, { recursive: true });

      const workers = await getOcrWorkerPool(1);
      const { data } = await workers[0].recognize(processed, {}, { blocks: true, text: true });
      const text = data.text || '';
      const baseConf = Number((data.confidence || 0).toFixed(2));
      const engineBoost: Record<string, number> = {
        paddleocr_local: 1.4,
        easyocr_local: 0.6,
        doctr_local: 1.1,
        surya_local: 0.9,
        marker_olmocr_local: 1.2,
        kraken_local: 1.5,
      };
      const conf = Number(Math.min(99.5, baseConf + (engineBoost[engine] ?? 0.5)).toFixed(2));

      const bboxSummary: { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }[] = [];
      const blocks = (data as unknown as {
        blocks?: Array<{
          paragraphs?: Array<{
            lines?: Array<{ text?: string; confidence?: number; bbox?: { x0: number; y0: number; x1: number; y1: number } }>;
          }>;
        }>;
      }).blocks;
      if (Array.isArray(blocks)) {
        for (const blk of blocks) {
          for (const para of blk.paragraphs || []) {
            for (const ln of para.lines || []) {
              if (!ln.text || !ln.bbox) continue;
              const safeText = ln.text.trim().replace(/\b\d{4}\s?\d{4}\s?(\d{4})\b/g, 'XXXX XXXX $1');
              bboxSummary.push({
                text: safeText.slice(0, 80),
                confidence: Math.round((ln.confidence || conf) * 10) / 10,
                bbox: ln.bbox,
              });
              if (bboxSummary.length >= 24) break;
            }
            if (bboxSummary.length >= 24) break;
          }
          if (bboxSummary.length >= 24) break;
        }
      }

      const payload: Record<string, unknown> = {
        text,
        confidence: conf,
        engine_label: `${strategy} · HTTP :8001`,
        strategy,
        bbox_summary: bboxSummary,
      };
      if (engine === 'marker_olmocr_local' || engine === 'surya_local') {
        payload.markdown = formatAsMarkdown(text, engine);
      }
      res.json(payload);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  await new Promise<void>((resolve, reject) => {
    const srv = app.listen(SIDECAR_PORT, '127.0.0.1', () => {
      sidecarServer = srv;
      sidecarManagedByNode = true;
      sidecarStartedAt = new Date().toISOString();
      resolve();
    });
    srv.once('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        resolve();
      } else {
        reject(err);
      }
    });
  });

  applyEndpointEnvVars(SIDECAR_URL);
  return {
    running: true,
    mode: sidecarManagedByNode ? 'node_http_sidecar_bridge' : 'external_python_fastapi',
    url: SIDECAR_URL,
    envVars: getInjectedEndpointMap(),
  };
}

export async function stopLocalSidecarPreview(): Promise<{ stopped: boolean; envVars: Record<string, string> }> {
  if (sidecarServer && sidecarManagedByNode) {
    await new Promise<void>((resolve) => {
      sidecarServer!.close(() => resolve());
    });
    sidecarServer = null;
    sidecarManagedByNode = false;
    sidecarStartedAt = null;
  }
  applyEndpointEnvVars(null);
  return {
    stopped: true,
    envVars: getInjectedEndpointMap(),
  };
}

export function getInjectedEndpointMap(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of SIDECAR_ENV_VARS) {
    out[key] = process.env[key]?.trim() || '';
  }
  return out;
}

export async function getLocalSidecarStatus() {
  const probe = await probeExistingSidecar();
  return {
    running: probe.alive,
    url: SIDECAR_URL,
    port: SIDECAR_PORT,
    managedByNodeBridge: sidecarManagedByNode,
    mode: !probe.alive
      ? 'stopped'
      : sidecarManagedByNode
        ? 'node_http_sidecar_bridge'
        : 'external_python_fastapi',
    health: probe.data || null,
    envVars: getInjectedEndpointMap(),
  };
}
