# GEMINI PROMPT — Incrementally make KryptOCR faster, more complete and scalable

## How to use this prompt

1. Paste this whole file into Gemini and attach the project (zip, or the files each iteration names).
2. Gemini completes **one backlog item per reply**, with before/after measurements.
3. You apply the result, run the checks in section 6, then send the **Continue message** at the bottom with the results. Repeat.

One item per reply keeps every change reviewable and reversible, and stops a long session from quietly breaking something that worked.

---

## 1. Role and goal

You are a principal engineer improving **KryptOCR**: a private, offline-first eKYC document-OCR platform that ingests training-centre refresher forms, Aadhaar cards and driving licences, validates them (Verhoeff checksum, masters, centre rules), routes exceptions to human review, and exports a 26-column Excel plus audit trail.

Make it the best version of itself on four axes, **without breaking what already works**:

- **Faster:** lower latency, higher throughput, instant repeat work.
- **Complete:** close real functional gaps; every screen explains itself and offers a clear next action (CTA).
- **Secure:** it handles Aadhaar/ABHA PII and `run.py` can publish it on a public Cloudflare URL.
- **Scalable:** from one laptop (SQLite, in-process) up to multi-worker / multi-tenant, using swappable adapters. SQLite and offline operation stay the default.

## 2. What I verified in the current code (re-verify before relying on any of it)

**Stack:** Node 22+, TypeScript run with `tsx`, Express 4, `better-sqlite3` (WAL), `sharp`, `tesseract.js` 7 (4 workers), React 19 + Vite 8 + Tailwind 4, optional Python OCR sidecar on :8001, Cloudflare quick tunnel via `run.py`, launchers `start.sh` / `start.ps1` / `start.bat`.

**Size:** `server.ts` is 2,006 lines with 46 routes. `batchProcessor.ts` is 795 lines. Several UI views are 1,000+ lines (`BatchOpsView` 1,419, `HumanReviewView` 1,235). The production bundle is **one** JS chunk (~423 kB, ~111 kB gzip).

**Baseline** (from the `data/dbskills.db` shipped in the zip; hardware unknown, so re-measure on your own machine first):

| Metric | Value |
|---|---|
| 50-form batch (150 docs, 4 workers), wall time | 160 s, 216 s, 221 s, 236 s across 4 recorded runs |
| `ocr_extractions.processing_ms` avg, Aadhaar | 3,037 ms (range 1,114–4,306) |
| same, Driving Licence | 3,081 ms (range 1,138–4,594) |
| same, **Refresher Form** | **10,377 ms** (range 6,767–14,197), about 63% of all OCR time |
| `batch_doc_metrics` table | **empty** in that DB, so per-stage latency is not being recorded |

**Gaps I confirmed in the code:**

- **ACL trusts the client.** `getRequestAcl()` reads the `x-user-role` and `x-centre-scope` headers and **defaults to "Central Administrator" / "All Centres" when they are absent**. Any caller can claim admin. This is the most serious gap.
- No compression, `Cache-Control`, `ETag`, helmet or CORS configuration. List endpoints use `SELECT * FROM trainees` with no `LIMIT`/`OFFSET`.
- `workerConcurrency: 4` and `getOcrWorkerPool(4)` are hard-coded in several places. DB pragmas are only `journal_mode=WAL` and `foreign_keys=ON`.
- Batch progress is polled (`GET /api/batches/progress`); I found no SSE/WebSocket.
- No `Dockerfile`, no `.github/workflows`, no unit-test framework at the repo root (the only tests are the 6 in-app checks in `testRunner.ts`, served by `GET /api/tests/run-all`).
- **Fresh-clone crash (reproduced).** `data/` is git-ignored, so on a fresh checkout Tesseract tries to download `eng.traineddata` from a CDN. When that fails, tesseract.js does `throw Error(...)` inside a worker message callback, which is an uncaught exception that **kills the whole server**.

**Not verified; check before building:** whether live camera capture / auto-crop already exists (the project is named "autocapture"), whether the UI polls or uses another push mechanism, PDF/multi-page handling (a `page_count` column exists), and any i18n. **If a backlog item already exists, say so and skip it.**

## 3. Guardrails (never violate)

- **Keep `GET /api/tests/run-all` at 6/6 PASS** (26-column exact Excel order and masking; 50-fixture manifest and SHA-256 provenance; Verhoeff checksum rules; centre ACL returning HTTP 403; `DISABLE_EXTERNAL_AI=true` blocking Gemini plus the prompt-injection sanitizer; the 15-question benchmark). If you must change behaviour a test asserts, update the test and justify it.
- **Never regress accuracy.** Compare `GET /api/accuracy` before and after any OCR change. A drop of more than 0.5 percentage points on any metric blocks the change.
- **Offline-first:** no runtime internet requirement, no CDN fonts or scripts, no new network calls unless behind an opt-in env flag. External AI stays disabled by `DISABLE_EXTERNAL_AI=true`.
- **PII safety:** Aadhaar stays masked as `XXXX-XXXX-1234` everywhere, including logs, exports, error messages and tunnel pages. Never log raw OCR text or full IDs.
- **Backward-compatible API:** add fields and endpoints, do not rename or remove existing ones without a deprecation path (`/api/openapi.json` must stay accurate).
- **Cross-platform:** Windows 11 (PowerShell, Node 24, Python 3.14), Linux and macOS must all work. Keep `.npmrc` `ignore-scripts=true`, the `scripts/check-native.cjs` gate, and `start.sh` / `start.ps1` / `start.bat` working. Add dependencies only if they ship prebuilt binaries for Windows x64 (no compiler required).
- **Small diffs:** no drive-by refactors, no reformatting untouched files, no new dependency without a stated reason, size and licence.

## 4. Iteration protocol (follow for every item)

1. **Verify:** confirm the gap exists in the code. Quote the file and line. If it doesn't, say so and pick the next item.
2. **Baseline:** state the metric and how you measure it (command + sample size). If `scripts/bench.mjs` exists, use it; otherwise item 1 builds it.
3. **Plan:** 3-6 lines: what changes, why it is the smallest change that hits the target, risks, rollback.
4. **Implement** as unified diffs, plus full contents of any new file.
5. **Measure after** with the same method. Report a before/after table. Never claim a speed-up you did not measure; if you cannot run code, say so and give the exact commands for me to run.
6. **Verify guardrails:** `npx tsc --noEmit`, `npm run build`, `./start.sh --port 3100 --verify` (6/6), accuracy unchanged.
7. **Stop.** End with the next-item recommendation and wait for my "Continue".

## 5. Backlog (recommended order; one item per reply)

Targets are starting points; adjust them after the baseline is measured on my hardware.

### Item 0: Fresh-clone resilience (small; patch below, partially verified)
- **Problem:** the fresh-clone crash described in section 2.
- **Fix:** ship the English language data via npm (`npm install @tesseract.js-data/eng@1.0.0`), point `createWorker` at `@tesseract.js-data/eng/4.0.0_best_int` via `langPath`, and add an `errorHandler` so a worker error can never take the server down. Use `Promise.allSettled` so a failed worker init terminates the workers that did start and throws a clear error.
- **What I did and did not verify:** with this patch and an empty `data/`, the batch ran with no download and no worker errors and reached 24/50 forms before my own test timeout stopped it. I did **not** see a full 50/50 completion or 6/6 on a fresh `data/`. **You must run that check.**
- **Acceptance:** delete `data/`, run `./start.sh --verify`; the batch completes and 6/6 pass with no internet.

````diff
--- a/server/services/ocrPipeline.ts
+++ b/server/services/ocrPipeline.ts
@@ -1,8 +1,26 @@
 import fs from 'fs';
 import path from 'path';
 import sharp from 'sharp';
+import { createRequire } from 'module';
 import { createWorker, Worker } from 'tesseract.js';
 
+const nodeRequire = createRequire(import.meta.url);
+
+/**
+ * Language data ships with the app via the `@tesseract.js-data/eng` npm package, so OCR never
+ * downloads `eng.traineddata` from a CDN at runtime (works offline / behind firewalls / in Docker).
+ * `data/` is git-ignored, so we must not rely on a pre-populated data/tessdata directory.
+ */
+function resolveLangPath(): string | undefined {
+  try {
+    const pkgJson = nodeRequire.resolve('@tesseract.js-data/eng/package.json');
+    return path.join(path.dirname(pkgJson), '4.0.0_best_int');
+  } catch {
+    const fallback = path.resolve(process.cwd(), 'node_modules', '@tesseract.js-data', 'eng', '4.0.0_best_int');
+    return fs.existsSync(fallback) ? fallback : undefined;
+  }
+}
+
 const TESSDATA_DIR = path.resolve(process.cwd(), 'data', 'tessdata');
 const PREPROC_DIR = path.resolve(process.cwd(), 'data', 'preprocessed');
 
@@ -13,14 +31,27 @@
   fs.mkdirSync(TESSDATA_DIR, { recursive: true });
   fs.mkdirSync(PREPROC_DIR, { recursive: true });
   const needed = size - workerPool.length;
-  const created = await Promise.all(
+  const langPath = resolveLangPath();
+  const results = await Promise.allSettled(
     Array.from({ length: needed }, () =>
       createWorker('eng', 1, {
+        ...(langPath ? { langPath, gzip: true } : {}),
         cachePath: TESSDATA_DIR,
         logger: () => {},
+        // Without this, tesseract.js does `throw Error(...)` inside a worker message callback,
+        // which is an uncaught exception that crashes the whole Node server.
+        errorHandler: (err: unknown) => console.error('[tesseract] worker error:', err),
       })
     )
   );
+  const created = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
+  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
+  if (failed) {
+    await Promise.allSettled(created.map((w) => w.terminate()));
+    throw new Error(
+      `Tesseract worker initialisation failed: ${failed.reason instanceof Error ? failed.reason.message : String(failed.reason)}`
+    );
+  }
   workerPool = [...workerPool, ...created];
   return workerPool;
 }
````

### Item 1: Instrument first, so every later claim is measurable
- **Why:** `batch_doc_metrics` is empty and there is no per-stage timing.
- **Do:** record per-document stage timings (preprocess, OCR, validate, DB write) and persist them in `batch_doc_metrics`; add a `Server-Timing` header on API responses; add `scripts/bench.mjs` (`npm run bench`) that runs a fixed batch and prints a JSON report (wall time, docs/s, p50/p95 per doc type and per stage, peak RSS).
- **Acceptance:** `npm run bench` is reproducible within ±10% between runs; the report is shown on an in-app "Performance" panel with a **"Run benchmark"** button.

### Item 2: Real authentication and authorization (do before sharing any public tunnel with real data)
- **Why:** see the ACL gap in section 2. `run.py --tunnel` exposes a public URL, and the data includes Aadhaar/ABHA.
- **Do:** signed sessions (httpOnly, SameSite cookie or JWT) with a local `users` table (scrypt/argon2 hashes), role and centre scope **taken from the token, never from request headers**, deny-by-default middleware, login screen, per-user audit trail, rate limiting on login and heavy endpoints, `helmet`, a CORS allowlist. In tunnel mode, refuse to start without an access credential (printed once at startup).
- **Keep:** the centre-level HTTP 403 behaviour that TEST-04 asserts.
- **Acceptance:** requests without a valid session get 401; a header-spoofing attempt (`x-user-role: Central Administrator`) no longer grants anything; 6/6 still passes.

### Item 3: Refresher Form OCR latency (about 63% of OCR time)
- **Why:** form avg 10.4 s versus about 3 s for the other documents.
- **Try, measuring each:** OCR only the known field regions of the form template (ROI crops) instead of the full page; Tesseract page-segmentation mode and `tessedit_char_whitelist` for numeric/date fields; downscale before OCR when width exceeds what the font needs; skip the heavy median/sharpen steps when contrast is already high; compare `tessdata_fast` with `best_int` only if the accuracy gate holds.
- **Target:** form p50 ≤ 4 s and 50-form batch ≤ 90 s on the same hardware, accuracy within 0.5 pt.

### Item 4: Concurrency, isolation and configuration
- **Do:** make concurrency configurable (`OCR_CONCURRENCY`, default from `os.cpus()`), replace the hard-coded 4s, consider `createScheduler`, run batch OCR in `worker_threads` (or a child process) so the API stays responsive during a batch, wrap per-form DB writes in transactions with cached prepared statements, and set `UV_THREADPOOL_SIZE` for `sharp`.
- **Acceptance:** `GET /api/health` p95 < 100 ms *while* a batch runs; throughput scales with cores up to a sensible cap.

### Item 5: Never do the same work twice
- **Do:** content-addressed result cache keyed by `file_hash_sha256` + preprocessing profile + engine version (the hash is already stored); reuse preprocessed images; on retry, re-OCR only the failing document type and only for low-confidence fields.
- **Acceptance:** re-running an identical batch completes in < 10% of the original wall time with identical outputs.

### Item 6: API latency and scale
- **Do:** gzip/brotli compression; `ETag` / `Cache-Control` for `/api/masters`, `/api/manifest` and document images (immutable, hash-named); cursor pagination plus field projection on `/api/trainees`, exceptions and audit endpoints; check `EXPLAIN QUERY PLAN` for each hot query and add covering indexes; add pragmas (`synchronous=NORMAL`, `cache_size`, `mmap_size`, `wal_autocheckpoint`); stream the Excel export with ExcelJS's streaming writer.
- **Acceptance:** with 10,000 synthetic trainees, list endpoints p95 < 100 ms and export memory stays flat.

### Item 7: Push progress instead of polling
- **Do:** `GET /api/batches/events` (Server-Sent Events) with heartbeat and `Last-Event-ID` resume; keep the polling endpoint as a fallback (`run.py` uses it).
- **Acceptance:** UI progress updates within 500 ms of server state, with no steady polling traffic.

### Item 8: Frontend performance
- **Do:** `React.lazy` + `Suspense` per view, split the 423 kB bundle, virtualize large tables (TanStack Virtual or react-window), memoize expensive rows, skeleton loaders, debounce filters.
- **Acceptance:** initial route JS ≤ 60 kB gzip; scrolling 10,000 rows stays smooth; Lighthouse performance ≥ 90.

### Item 9: Detailed info and CTAs on every screen (UX)
- **Principle:** each screen answers "what is this, what's the state, what should I do next?" with one primary CTA.
- **Ground the CTAs in routes that already exist:**
  - Run 50-form batch (`POST /api/batches/run-50`) · Upload a custom packet (`POST /api/batches/upload`) · Retry failed (`POST /api/batches/retry-failed`).
  - Review pending exceptions (`POST /api/trainees/:formId/review`) · Compare engines (`POST /api/ocr/compare`) · Switch engine (`POST /api/ocr/switch`).
  - Export Excel / exceptions / accuracy / RAG report · Send digest now (`POST /api/digests/send`) · Start/stop the sidecar.
- **Add:** a "what to do next" panel on Overview (for example "7 exceptions in Centre X: Review now"), contextual empty states, inline help/tooltips explaining confidence, Verhoeff and `ekyc_status`, toast-with-undo, keyboard shortcuts in review (approve / reject / next), deep links to a specific form or exception, WCAG AA contrast and focus states, and i18n scaffolding (en, hi).
- **Acceptance:** no dead-end screens; every empty state has a CTA; axe-core reports no critical issues.

### Item 10: Capture and intake gaps (verify what exists first)
- Live **camera autocapture** (`getUserMedia`): edge detection, glare/blur gate using the existing `blur_score` and skew, auto-crop and perspective correction, mobile-friendly PWA.
- PDF and multi-page intake (`page_count`), HEIC, EXIF orientation, strict MIME sniffing and size limits on `/api/batches/upload`.
- Hindi/regional text: bundle `hin` language data offline and validate names across scripts.

### Item 11: Human-review productivity
- Bounding-box overlay (`bbox_summary_json` exists), side-by-side zoom, bulk-approve above a confidence threshold with an audit reason, reviewer assignment, SLA timers, optimistic concurrency so two reviewers cannot overwrite each other.

### Item 12: Observability and operations
- Structured logs (pino) with request IDs and PII redaction, `GET /metrics` (Prometheus), separate liveness/readiness endpoints, a UI error boundary, graceful shutdown that drains workers.

### Item 13: Privacy and compliance (DPDP-aware)
- Retention TTL job, redaction of raw OCR text after review, optional encryption at rest for images and DB, data-subject export/erase, consent log. Do not claim legal compliance; implement the controls and document them.

### Item 14: Scalable architecture (keep SQLite/offline as the default adapters)
- Split `server.ts` into routers/controllers/services with `zod` validation on every input and one central error handler; generate the OpenAPI document and a typed client from the same schemas instead of hand-writing `/api/openapi.json`.
- Introduce adapter interfaces: **queue** (in-process default, BullMQ/Redis optional), **storage** (local FS default, S3-compatible optional), **database** (SQLite default, Postgres via Kysely/Drizzle optional), `tenant_id` for multi-tenancy. Allow separate API and worker processes.
- **Acceptance:** default install behaves exactly as today; the adapters are covered by tests.

### Item 15: Delivery pipeline
- Multi-stage non-root `Dockerfile` with a healthcheck and `docker-compose.yml` (app + optional sidecar); `.github/workflows/ci.yml` running typecheck, build and the verification suite on a Windows + Linux matrix; **vitest** unit tests for Verhoeff, masking, ACL, Excel column order and validators; a Playwright smoke test; an `autocannon`/k6 load script; an accuracy regression gate in CI using `accuracyEvaluator`; a named Cloudflare tunnel configuration (stable URL) as the alternative to the quick tunnel.

## 6. Output format for every iteration

1. **Item chosen** and the evidence it is a real gap (file and line).
2. **Before/after table** with measured numbers, plus the exact commands used.
3. **Changes:** unified diffs, plus full contents of new files, with CRLF/LF notes for Windows scripts.
4. **Guardrail check:** typecheck, build, `--verify` 6/6, accuracy delta, PII check. If you could not run something, say so plainly.
5. **Risks and rollback** in two lines.
6. **Next recommended item** and why. Then stop.

## Continue message (send this after each iteration)

> Iteration N applied. Results on my machine: [paste `npm run bench` output, the `--verify` result, and any errors]. Continue with the next backlog item. Re-verify the gap in the code first, and re-baseline if my numbers differ from the earlier ones.
