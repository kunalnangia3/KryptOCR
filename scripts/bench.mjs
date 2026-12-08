#!/usr/bin/env node
import { performance } from 'perf_hooks';

const BASE_URL = process.env.BENCH_URL || 'http://127.0.0.1:3000';

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[idx] * 10) / 10;
}

async function measureEndpoint(path, iterations = 10) {
  const times = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    const res = await fetch(`${BASE_URL}${path}`);
    await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} on ${path}`);
    }
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return {
    endpoint: path,
    samples: iterations,
    p50Ms: percentile(times, 50),
    p95Ms: percentile(times, 95),
    maxMs: Math.round(times[times.length - 1] * 10) / 10,
  };
}

async function main() {
  const tStart = performance.now();
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  if (!healthRes.ok) {
    console.error(`Server unreachable at ${BASE_URL} (HTTP ${healthRes.status})`);
    process.exit(1);
  }
  const health = await healthRes.json();

  const batchesRes = await fetch(`${BASE_URL}/api/batches`);
  const batchesData = await batchesRes.json();
  const latestBatch = batchesData.batches?.[0] || null;

  const endpoints = await Promise.all([
    measureEndpoint('/api/health', 12),
    measureEndpoint('/api/overview?centre=All%20Centres', 8),
    measureEndpoint('/api/trainees?centre=All%20Centres', 8),
    measureEndpoint('/api/batches', 8),
    measureEndpoint('/api/accuracy', 5),
  ]);

  const mem = process.memoryUsage();
  const report = {
    measuredAt: new Date().toISOString(),
    targetBaseUrl: BASE_URL,
    traineesLoaded: health.traineesLoaded,
    latestBatchSummary: latestBatch
      ? {
          batchId: latestBatch.batch_id,
          ocrEngine: latestBatch.ocr_engine || 'tesseract_local',
          totalForms: latestBatch.total_forms,
          totalDurationMs: latestBatch.total_duration_ms,
          avgDurationPerFormMs: latestBatch.avg_duration_ms,
          docsPerSec:
            latestBatch.total_duration_ms > 0
              ? Math.round(((latestBatch.total_forms * 3) / (latestBatch.total_duration_ms / 1000)) * 100) / 100
              : 0,
          docMetrics: latestBatch.docMetrics || [],
        }
      : null,
    apiLatency: endpoints,
    benchTotalWallMs: Math.round(performance.now() - tStart),
    benchRssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
  };

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
