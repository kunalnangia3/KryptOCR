# KryptOCR Private AI — Document Intelligence, eKYC Verification & Hybrid RAG Platform

> **Air-Gapped-First Multi-Engine OCR · Deterministic Cross-Document Validation · Human-in-the-Loop Annotation Workbench · Hybrid Parameterized SQL + RAG Assistant · Automated Daily Digest & 26-Column Excel Compliance Engine**

KryptOCR is an end-to-end full-stack document intelligence platform engineered for high-compliance training centres, commercial driver refresher academies, skill-development networks, and regulated enterprises. It automates intake from scanned paper forms + identity proofs (Aadhaar & Driving Licence) through preprocessing, switchable local OCR engines, deterministic Indian statutory validation, interactive human review, exception reporting, and private conversational analytics—without leaking PII to external clouds.

---

## Table of Contents

1. [One-Click Setup & Launch (Local + Cloudflare)](#1-one-click-setup--launch-local--cloudflare)
2. [5-Minute End-to-End Voiced Demo](#2-5-minute-end-to-end-voiced-demo)
3. [End-to-End Platform Workflows](#3-end-to-end-platform-workflows)
4. [Full-Stack Technical Architecture & Selection Rationale](#4-full-stack-technical-architecture--selection-rationale)
5. [Database Schema (15 SQLite Tables)](#5-database-schema-15-sqlite-tables)
6. [Complete REST API & OpenAPI Surface](#6-complete-rest-api--openapi-surface)
7. [3rd-Party APIs, Open-Source Engines & Integrations](#7-3rd-party-apis-open-source-engines--integrations)
8. [Security, RBAC & Indian Regulatory Compliance](#8-security-rbac--indian-regulatory-compliance)
9. [Competitive Moat, Cost Optimization & Multi-Industry ICPs](#9-competitive-moat-cost-optimization--multi-industry-icps)
10. [Automated Verification Suite](#10-automated-verification-suite)

---

## 1. One-Click Setup & Launch (Local + Cloudflare)

Prerequisites: **Node.js 20+** (22 LTS recommended) and **Python 3.9+**. No C++ build tools or Visual Studio compilers are required—`better-sqlite3` and `sharp` install from prebuilt binaries via `.npmrc` (`ignore-scripts=true`).

### Click & Run Launchers

| Platform | Command / Action | What It Does Automatically |
| :--- | :--- | :--- |
| **Windows (Double-Click)** | Double-click **`start.bat`** (or run `.\start.ps1`) | Creates `.env` from `.env.example`, installs verified prebuilt Node dependencies, builds `dist/`, starts full-stack server + OCR bridge, downloads `cloudflared.exe`, launches public `https://*.trycloudflare.com` tunnel, and opens your browser. |
| **macOS / Linux** | Run **`./start.sh`** or **`./run.sh`** | Same zero-config setup on macOS (extracts `cloudflared-darwin-*.tgz`) and Linux (`cloudflared-linux-*`), starts the platform + Cloudflare Quick Tunnel, and opens browser on desktop sessions. |
| **Unified Python CLI** | Run **`./run.py`** or `python3 run.py` | Direct cross-platform orchestrator with full flag control over offline isolation, Python OCR sidecar installation, tunnels, Docker, and automated verification. |

### Launcher CLI Flags (`start.bat`, `start.sh`, `run.sh`, `run.py`)

| Flag | Purpose |
| :--- | :--- |
| *(no flags)* | Install dependencies, build frontend, start server on `:3000`, launch **Cloudflare Quick Tunnel** (`trycloudflare.com`). |
| `--open` | Automatically open default browser once local server / tunnel is live (`start.bat` & desktop `.sh` enable this by default). |
| `--no-tunnel` | Run locally on `http://localhost:3000` without starting `cloudflared`. |
| `--offline` | Enforce `DISABLE_EXTERNAL_AI=true` (blocks all external APIs and disables public tunnels). |
| `--with-python-ocr` | Create `.ocr_sidecar/.venv` and install FastAPI + Uvicorn + **PaddleOCR**, **EasyOCR**, and **docTR** on `:8001`. |
| `--with-all-ocr` | Also install **Surya**, **Marker/olmOCR**, and **Kraken** handlers inside the `:8001` Python OCR sidecar. |
| `--verify` | Boot server, execute 50-form batch if empty, run `TEST-01`..`TEST-06`, print results, and exit cleanly. |
| `--port <PORT>` | Override HTTP listen port (default `3000`). |
| `--dev` | Run Vite dev middleware instead of production `dist/` static serving. |
| `--docker` | Launch `docker compose -f docker-compose.offline.yml up --build` using exported offline Docker bundle. |

---

## 2. 5-Minute End-to-End Voiced Demo

A complete 5+ minute end-to-end walkthrough video recorded directly against the live application with voice narration is bundled at **`public/demo/kryptocr-5min-demo.mp4`** (and playable inside the app under **Architecture & Deliverables → 5-Min Product Demo**):

| Chapter | Walkthrough Scope |
| :--- | :--- |
| **01 · Batch Operations & 50-Form Runner** | Executive KPI cards, multi-centre metrics, 50-form runner, and custom multi-doc uploads. |
| **02 · Multi-Engine OCR & Failure Drill-Down** | Switching live across 8 OCR engines, inspecting Centre Failure Root Causes, and selective failed-subset retry. |
| **03 · Batch History, Sorting, Trends & Exports** | Sorting columns (`Date`, `Total Forms`, `Success Rate`, `Latency`), deviation alerts, live benchmark, CSV summary, PDF summary, and `.xlsx` export. |
| **04 · Accuracy Lab & 26-Column Excel/Exceptions** | CER/WER/F1 evaluation against isolated `ground_truth`, field error heatmap, and standardized 26-column exports. |
| **05 · Human Review Queue & Side-by-Side Modal** | Instant trainee search by Form ID/Name/DL, confidence color bands, high-contrast reprocessing, BBox annotations, and verification modal. |
| **06 · Private AI 15-Q Benchmark & Gemini Studio** | Verified 15-question hybrid SQL+RAG benchmark plus consent-gated Gemini 4 Chat, PDF/Office Analysis, and `gemini-decision-1` Calibrated Triage. |
| **07 · Daily Digest Alerts & Audit Trail** | Per-centre scheduled summaries, `.eml` outbox downloads, and 180-day CERT-In immutable audit exports. |
| **08 · Multi-Industry ICPs, Moat & Cost Savings** | 6 target verticals, market competitor comparison, `76.4%` TCO reduction (`INR 6.73/packet`), and live `TEST-01..06` runner. |
| **09 · Responsive Mobile & Drawer Tour** | Full mobile (`390x844`) responsive drawer navigation and overflow-free operational cards. |

---

## 3. End-to-End Platform Workflows

KryptOCR connects every stage of document processing through direct cross-view CTAs so operators, reviewers, centre managers, and auditors never hit dead ends.

```text
+---------------------------------------------------------------------------------------------------+
| 01. INTAKE & PROVENANCE (Batch Operations / Custom Upload / 50-Form Synthetic Packet Generator)      |
|     - SHA-256 document hashing, source_doc_id tracking, idempotency_key deduplication             |
+---------------------------------------------------------------------------------------------------+
                                                 |
                                                 v
+---------------------------------------------------------------------------------------------------+
| 02. PREPROCESSING & MULTI-ENGINE OCR ROUTER (Sharp / OpenCV + Tesseract.js + HTTP :8001 Sidecar)  |
|     - Switchable Engines: Tesseract 5 LSTM | PaddleOCR | EasyOCR | docTR | Surya | Marker | Kraken|
|     - Profiles: standard_deskew_v1 | high_contrast_threshold_v2                                   |
|     - Outputs: Field JSON, Per-Field Confidences, BBox Coordinates, Markdown Tables, Reading Order|
+---------------------------------------------------------------------------------------------------+
                                                 |
                                                 v
+---------------------------------------------------------------------------------------------------+
| 03. DETERMINISTIC VALIDATION & CONFIDENCE GATE (Never Lets Probabilistic AI Override Hard Rules)  |
|     - Verhoeff 12-digit Aadhaar Checksum (immediately masked to XXXX-XXXX-1234)                   |
|     - Cross-Document Name & DOB Parity (Refresher Form vs Aadhaar vs Driving Licence)             |
|     - Indian DL Regex & Commercial Age Eligibility + Expiry Window (>90d / <=90d / Expired)       |
|     - Duplicate HMAC Fingerprint Detection across batches                                         |
|     -> Gate: Verified (>=95% & 0 fails) | Pending review (80-94.99% or warning) | Failed (<80%/err)|
+---------------------------------------------------------------------------------------------------+
         |                                       |                                        |
         v                                       v                                        v
+-----------------------+       +---------------------------------+       +-------------------------+
| 04a. BATCH ANALYTICS  |       | 04b. HUMAN REVIEW QUEUE (HITL)  |       | 04c. REPORTING & AI     |
| - Batch History &     |       | - Search by Form ID/Sr No/Name  |       | - 26-Col Auto-Filtered  |
|   Latency Deviation   |       | - Confidence Color Coding (G->R)|       |   Excel + Exceptions    |
|   Alerts (+XX.X% Avg) |       | - Interactive BBox Annotation   |       | - Hybrid SQL + RAG Chat |
| - Selective Retry of  |       | - Side-by-Side Image vs Fields  |       |   (15-Q Verified Bench) |
|   Failed Forms Only   |       | - High-Contrast / Engine Switch |       | - Daily Digest Emails   |
| - Centre Failure      |       | - Immutable Audit Trail Logs    |       |   (.eml + Cron + Hook)  |
|   Root-Cause Drilldown|       +---------------------------------+       +-------------------------+
+-----------------------+
```

### Detailed User Workflows by Module

1. **Batch Operations (`BatchOpsView`)**
   - Trigger a 50-form multi-centre OCR batch (`POST /api/batches/run-50`) using **any selectable OCR engine** (`tesseract_local`, `auto_router`, `paddleocr_local`, `easyocr_local`, `doctr_local`, `surya_local`, `marker_olmocr_local`, `kraken_local`).
   - Upload real PNG/JPG/JPEG Form + optional Aadhaar + Driving Licence packets via `POST /api/batches/upload` (`multer` local storage).
   - **Selective Retry**: Re-run only `Failed` (or `Failed + Pending`) records (`POST /api/batches/retry-failed`) using a stronger engine (e.g., switching from Tesseract to PaddleOCR/Kraken) without touching already-verified records.
   - **Centre Failure Root-Cause Drilldown**: Click any failed training centre row to inspect exact failure causes (`GET /api/centres/:centre/failures`), apply inline field fixes, trigger targeted retries, or jump straight to the Human Review Queue.
   - **Live Multi-Engine Matrix & Switch Inspector**: Compare engines side-by-side on any trainee scan (`POST /api/ocr/compare` / `POST /api/ocr/switch`), view raw text vs Marker Markdown tables vs Surya reading order, and apply results directly to SQLite.

2. **Batch History & Latency Anomaly Alerts (`BatchHistoryView`)**
   - Displays every batch run with **sortable columns** (`Batch ID`, `Status`, `Total / Processed Forms`, `Success Rate`, `Latency & Duration`, and `Date & Time`) plus per-batch **CSV Summary Export** (`GET /api/batches/:batchId/summary-csv`), **PDF Executive Summary** (`GET /api/batches/:batchId/summary-pdf`), and **26-column Excel** (`GET /api/batches/:batchId/export`).
   - Renders a **Batch Processing Time Trend** chart & **Per-Document-Type Latency Breakdown** (`Refresher Form`, `Aadhaar Card`, `Driving Licence`).
   - Calculates a **Historical Average Processing Time Baseline** across batches and flags outliers with red bar alerts, `+XX.X% vs Avg` badges, and hover tooltips displaying measured duration, baseline, and exact percentage deviation.

3. **Ground-Truth Accuracy Lab (`AccuracyLabView`)**
   - Benchmarks OCR output against an isolated `ground_truth` table (`CER%`, `WER%`, Exact Match%, Precision/Recall/F1, False Acceptance Rate, False Rejection Rate).
   - Overlays a **Field Error & Pending-Review Heatmap** across all 26 columns to spotlight problematic form fields/templates.
   - Click any showcase outlier or per-record table row (`Review`) to jump straight into the Human Review Queue on that exact Form ID.

4. **Human Review Queue & Interactive BBox Workbench (`HumanReviewView`)**
   - **Queue Search Bar & Multi-Hit Jump**: Filter & jump instantly by Form ID (`DBS-2026-0001`), Serial Number, Trainee Name, Driving Licence, or Training Centre.
   - **Reviewer Assignment & Priority Routing**: Persistent assignment of trainee reviews to specific regional officers or operations pools, with dynamic priority classification (High P0, Medium P1, Standard P2).
   - **SLA Aging Indicators & Supervisor Escalation**: Real-time SLA indicators (<24h / 48h / Overdue breach) and one-click escalation to Centre Managers for anomalous documents.
   - **Case-Level Document Package Completeness Checklist**: Visual integrity checks across the 3-document package (Application Form, Aadhaar Card with Verhoeff Mod-10 check, and Driving Licence with validity dates).
   - **Keyboard-Driven Rapid Review**: Accelerate verification with `Ctrl+Enter` (Approve), `[` and `]` (Cycle document scans), and `?` (Shortcuts cheat sheet modal).
   - **Interactive Bounding-Box Annotations**: Click and drag directly on scanned document images to draw/save persistent coordinate regions (`review_annotations`) tied to corrected fields.
   - **Side-by-Side Verification Modal**: Zoomable full-screen split view comparing raw/preprocessed scan vs structured edits, inline **Live OCR Engine Switcher**, high-contrast preprocessing retry (`high_contrast_threshold_v2`), **Mark N/A**, and **Approve / Reject / Needs Info** actions logged immutably in `audit_history`.

5. **26-Column Standardized Excel & Exceptions (`ExcelExceptionsView`)**
   - Exports exact 26-column Excel workbooks (`ExcelJS`) with frozen headers, auto-filters, column widths, Aadhaar/ABHA masking, `Job Role`/`Job Code = NA` normalization, and summary formulas—plus standalone Exception & Accuracy `.xlsx` reports.

6. **Private AI Assistant: Hybrid SQL + RAG (`RagChatView`)**
   - Combines **allowlisted parameterized SQL templates** (exact counts/filters—never letting an LLM guess arithmetic) with **local KB semantic search** (`kb_documents`) and **prompt-injection sanitization**.
   - Includes a **15-Question Live Benchmark Suite** verifying actual row counts against independent expected SQL answers, plus clickable record badges linking straight to Human Review.

7. **Automated Daily Digest Alerts (`DailyDigestView`)**
   - Manages per-centre manager recipient schedules (`daily_digest_configs`), executes an automated 60-second background cron check (`digestService.ts`), previews live HTML & Plain-Text summaries of yesterday's verification rates & critical exceptions, archives RFC-5322 `.eml` messages locally, and supports optional HTTPS Webhook / SMTP relay (`DIGEST_WEBHOOK_URL`).

8. **Audit Trail & Architecture Deliverables (`AuditTrailView`, `ArchitectureDeliverablesView`)**
   - Searchable 180-day CERT-In-aligned immutable audit timeline (`audit_history`).
   - Live exportable **Cloudflare Workers + D1 Starter App (`.zip`)**, **FastAPI + Docker Offline Bundle (`.zip`)**, **OpenAPI JSON & Swagger UI (`/api/docs`)**, CSO Approach Note (`.md`), `OFFLINE_TEST.md`, and live `TEST-01`..`TEST-06` verification runner.

9. **100% Configurable Settings & Session Security (`SettingsView`)**
   - **SQLite Persistence (`app_settings`)**: Default OCR engines, worker concurrency (2–8 threads), validation confidence thresholds (80–99%), SLA target hours (24h, 48h, 72h), and 180-day retention policies persist across server restarts.
   - **Server-Validated Session Identity (`auth_sessions`)**: PBKDF2/SHA-256 authenticated sessions with 60-second IP rate limiting, replacing client-side header spoofing with server-authoritative role and centre scoping.
   - **Air-Gapped AI Isolation Control**: Global runtime enforcement of `DISABLE_EXTERNAL_AI=true`.

---

## 4. Full-Stack Technical Architecture & Selection Rationale

| Layer | Technology Stack | Purpose |
| :--- | :--- | :--- |
| **Frontend UI** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons | 9 responsive desktop + mobile workspaces with tabular-numeric metrics, SVG BBox overlay, and role/centre scoped controls. |
| **Backend Runtime** | Node.js 20+, Express 4, `tsx`, Multer, Dotenv | REST API, RBAC middleware, background batch queue, local HTTP OCR `:8001` bridge, and 60s Daily Digest scheduler. |
| **Database** | `better-sqlite3` v13 (WAL mode, foreign keys ON) | ACID transactional storage for 15 tables with parameterized SQL and non-destructive schema migrations. |
| **Image & Local OCR** | `sharp` v0.35.6 + `tesseract.js` v7 (4-worker pool) | Image deskewing, greyscale/contrast normalization, thresholding, bbox provenance, and local LSTM OCR. |
| **Python OCR Sidecar** | FastAPI + Uvicorn (`.ocr_sidecar/.venv` on `:8001`) | Optional real PyTorch / PaddlePaddle inference for PaddleOCR, EasyOCR, docTR, Surya, Marker/olmOCR, and Kraken. |
| **Exports & Docs** | `exceljs` v4.4, `pdfkit`, `jszip` v3.10, Swagger / OpenAPI 3.0 | 26-column Excel workbooks, CSV & PDF batch summaries, RFC-5322 `.eml` outbox, Cloudflare Workers+D1 zip, and Docker Compose offline zip. |
| **Deployment & Tunnel** | `run.py`, `start.bat`, `start.ps1`, `start.sh`, `run.sh`, `cloudflared` | One-click installation, local/air-gapped runtime, and instant Cloudflare Quick Tunnel HTTPS exposure. |

### Why Each Architecture Component Was Selected

| Component Chosen | Alternatives Rejected | Engineering Rationale |
| :--- | :--- | :--- |
| **Node.js + Express + TSX Core + FastAPI `:8001` Sidecar** | Monolithic Python backend or pure Node-only OCR | Node.js handles non-blocking APIs, Multer uploads, ExcelJS/PDFKit streaming, and Vite SPA delivery with sub-25ms overhead, while isolating heavy PyTorch/PaddlePaddle OCR models inside a modular `:8001` FastAPI microservice that degrades cleanly when GPU libraries are absent. |
| **SQLite WAL (15 Tables) → PostgreSQL + `pgvector` Export** | Cloud-only RDS or separate Qdrant/Milvus vector cluster | Zero-config single-file ACID persistence lets centres boot in <3 seconds (`start.bat` / `start.sh`) without external infrastructure, while the Docker bundle provides 1:1 `pgvector` migrations for multi-node enterprise scale — eliminating standalone vector DB costs (~INR 3.6L/yr). |
| **8-Engine Local OCR Router + Sharp Preprocessing** | Hardcoded single Tesseract CLI or cloud-only AWS Textract | Real paper scans fail in different ways (photocopy fade, table layouts, skew, regional fonts). Live hot-switching across Tesseract, PaddleOCR, EasyOCR, docTR, Surya, Marker, and Kraken with `high_contrast_threshold_v2` raises recall without sending PII outside the LAN. |
| **Deterministic Rules Firewall Alongside Confidence Gate** | LLM-based KYC validation ("ask GPT if Aadhaar/DL is valid") | Probabilistic LLMs hallucinate checksum math and license expiry differences. Hard Verhoeff checksums, Indian DL regex/age eligibility, HMAC duplicate detection, and cross-document diffing guarantee that a 99% confident OCR misread still fails deterministically. |
| **Hybrid Allowlisted SQL + Local Semantic KB RAG** | Text-to-SQL open generation or dumping full DB tables into LLM prompts | Open Text-to-SQL risks SQL injection and wrong aggregations. Allowlisted parameterized SQL templates compute exact counts in <10 ms with zero token spend and strict HTTP 403 centre isolation. |
| **Cloudflare Quick Tunnel + Workers/D1 Starter Export** | Manual ngrok auth setup or mandatory cloud VM provisioning | Gives teams instant TLS demo URLs from any workstation (`start.bat` / `start.sh`) and an exportable serverless edge starter without vendor lock-in. |

---

## 5. Database Schema (15 SQLite Tables)

Stored locally in `data/dbskills.db` (`WAL` mode enabled, `foreign_keys = ON`):

| Table | Role |
| :--- | :--- |
| `batch_jobs` | Tracks `batch_id`, unique `idempotency_key`, `source_type`, `ocr_engine`, `retry_parent_batch_id`, concurrency, duration, and completion state. |
| `trainees` | Canonical 26-column trainee record, masked Aadhaar (`XXXX-XXXX-1234`), HMAC `aadhaar_hash`, Verhoeff flag, DL & expiry checks, `ekyc_status`, and HITL state. |
| `ocr_extractions` | Per-document (`Refresher Form`, `Aadhaar Card`, `Driving Licence`) SHA-256 hash, preprocessing profile, raw OCR text, field JSON, per-field confidences, bbox JSON, skew/blur telemetry, and engine label. |
| `ocr_benchmark_runs` | Persists cross-engine switch/comparison trials (`engine_id`, confidence, latency, Markdown layout, masked preview text). |
| `validation_exceptions` | Every rule warning or failure (`validation_rule`, severity, reason, masked excerpt, `review_status`). |
| `audit_history` | Immutable field corrections, N/A marks, approvals, and `ocr_engine_switch` events preserving original OCR values and confidence. |
| `review_annotations` | Interactive reviewer bounding-box regions (`x_pct`, `y_pct`, `w_pct`, `h_pct`, `field_key`, `label`). |
| `fixture_manifest` | Provenance manifest for 50 deterministic test packets (SHA-256 hashes, quality class, injected defects). |
| `ground_truth` | Isolated gold-standard values used strictly by `accuracyEvaluator.ts` (never exposed to OCR/validation pipelines). |
| `batch_doc_metrics` | Per-batch, per-document-type (`avg_ms`, `min_ms`, `max_ms`, `total_ms`) telemetry for latency charts. |
| `kb_documents` | Local SOPs, DPDP/UIDAI/CERT-In circulars, and Motor Vehicles Act guidelines for offline RAG search. |
| `rag_query_logs` | Query audit log recording role, centre scope, intent, parameterized SQL executed, citations, and latency. |
| `experiment_logs` | Logs optional consent-gated synthetic external AI trials (`fixture_id`, model, cost in INR). |
| `daily_digest_configs` | Per-centre manager recipient emails, 24h `schedule_time`, `enabled` state, and critical-only filter. |
| `daily_digest_logs` | Archived HTML/Text digest bodies, verification stats, and delivery status (`dispatched_smtp` / `blocked_offline_policy` / `.eml` local archive). |

---

## 6. Complete REST API & OpenAPI Surface

Interactive Swagger UI is served live at **`GET /api/docs`** (spec at **`GET /api/openapi.json`**).

- **Health & Masters**: `GET /api/health`, `GET /api/masters`, `GET /api/manifest`
- **Batches & Centres**: `GET /api/overview`, `GET /api/batches/progress`, `GET /api/batches`, `GET /api/batches/:batchId/export`, `GET /api/batches/:batchId/summary-pdf`, `GET /api/batches/:batchId/summary-csv`, `GET /api/bench/run`, `POST /api/batches/run-50`, `POST /api/batches/retry-failed`, `POST /api/batches/upload`, `GET /api/centres/:centre/failures`
- **Multi-Engine OCR & Sidecar**: `GET /api/ocr/engines`, `GET /api/ocr/sidecar/status`, `POST /api/ocr/sidecar/start`, `POST /api/ocr/sidecar/stop`, `GET /api/ocr/benchmarks`, `POST /api/ocr/compare`, `POST /api/ocr/switch`
- **Trainees & HITL Review**: `GET /api/trainees`, `GET /api/trainees/:formId`, `POST /api/trainees/:formId/review`, `GET /api/documents/image/:filename`
- **Accuracy, Exceptions & Audit**: `GET /api/accuracy`, `GET /api/exceptions`, `GET /api/audit-history`
- **Hybrid SQL + RAG & Gemini Studio**: `POST /api/rag/query`, `POST /api/rag/benchmark`, `GET /api/rag/logs`, `GET /api/gemini/capabilities`, `POST /api/gemini/chat`, `POST /api/gemini/decide`, `POST /api/gemini/analyze-document`
- **Daily Digest Automation**: `GET /api/digests`, `POST /api/digests/configs`, `PATCH /api/digests/configs/:id`, `DELETE /api/digests/configs/:id`, `POST /api/digests/send`, `GET /api/digests/logs/:id/eml`
- **Deliverables, Exports & Self-Tests**: `GET /api/deliverables`, `GET /api/tests/run-all`, `GET /api/export/excel`, `GET /api/export/exceptions`, `GET /api/export/accuracy`, `GET /api/export/rag-report`, `GET /api/export/approach-note`, `GET /api/export/offline-test`, `GET /api/export/docker-bundle`, `GET /api/export/cloudflare-bundle`

---

## 7. 3rd-Party APIs, Open-Source Engines & Integrations

### A. Local & Self-Hosted Open-Source OCR Stack (`server/services/ocrAdapters.ts`)

| Engine ID | Software / Framework | License | Capability & Integration Path |
| :--- | :--- | :--- | :--- |
| `tesseract_local` | **Tesseract 5 LSTM** (`tesseract.js` v7) | Apache-2.0 | Embedded 4-worker local WASM/LSTM pool; zero network traffic. |
| `paddleocr_local` | **PaddleOCR PP-OCRv4** | Apache-2.0 | HTTP `:8001` Python FastAPI sidecar / local bridge (`PADDLEOCR_ENDPOINT`); high accuracy on noisy Indic/English scans. |
| `easyocr_local` | **EasyOCR (PyTorch)** | Apache-2.0 | HTTP `:8001` (`EASYOCR_ENDPOINT`); strong multilingual detection across 80+ scripts. |
| `doctr_local` | **docTR (Mindee)** | Apache-2.0 | HTTP `:8001` (`DOCTR_ENDPOINT`); dense bounding-box extraction & structured layout scoring. |
| `surya_local` | **Surya** | GPL-3.0 / Model Weights | HTTP `:8001` (`SURYA_ENDPOINT`); numbered reading-order line segmentation. |
| `marker_olmocr_local` | **Marker / olmOCR** | GPL-3.0 / Apache-2.0 | HTTP `:8001` (`OLMOCR_ENDPOINT`); outputs clean Markdown tables for multi-column forms. |
| `kraken_local` | **Kraken OCR** | Apache-2.0 | HTTP `:8001` (`KRAKEN_ENDPOINT`); heavy Otsu-style binarization for degraded/photocopied scans. |
| `auto_router` | **KryptOCR Confidence Router** | Internal | Selects offline-first local engine automatically based on scan quality & local sidecar availability. |

### B. Optional External 3rd-Party Cloud APIs (Strictly Consent-Gated)

All external API calls are **disabled by default in offline production (`DISABLE_EXTERNAL_AI=true`)** and are restricted to **masked synthetic data only**:

1. **Google Gemini API (`@google/genai`)**
   - **Env Var**: `GEMINI_API_KEY`
   - **Use Cases**: Optional conversational RAG phrasing experiment (`POST /api/rag/query`) and multimodal handwriting benchmark (`POST /api/ocr/compare` with `gemini_vision_ocr`).
   - **Guardrail**: Never computes SQL counts; requires `DISABLE_EXTERNAL_AI=false` AND explicit `userAuthorizedExternalAi: true` consent in request/UI.

2. **Unstract LLMWhisperer API v2**
   - **Env Vars**: `LLMWHISPERER_API_KEY`, `LLMWHISPERER_BASE_URL` (default `https://llmwhisperer-api.us-central.unstract.com/api/v2`)
   - **Use Cases**: Layout-preserving cloud OCR benchmark for complex handwritten/table scans.
   - **Guardrail**: Refuses execution unless `DISABLE_EXTERNAL_AI=false` and explicit user authorization is supplied.

### C. Delivery, Tunneling & Deployment Integrations

| Integration | Env / Mechanism | Description |
| :--- | :--- | :--- |
| **Cloudflare Quick Tunnel (`cloudflared`)** | Automatic via `run.py` / `start.bat` / `start.sh` | Downloads official `cloudflared` binary into `.cache/` and creates an ephemeral TLS HTTPS URL (`https://*.trycloudflare.com`) pointing to `127.0.0.1:3000`. |
| **Cloudflare Workers + D1 Export Bundle** | `GET /api/export/cloudflare-bundle` | Generates a ready-to-deploy Cloudflare Workers + D1 SQLite edge application `.zip` (`wrangler.toml`, D1 schema, Hono/Worker routes). |
| **Daily Digest Webhook / SMTP Relay** | `DIGEST_WEBHOOK_URL` | Optional HTTPS webhook endpoint to forward daily centre-manager email digests to Slack, Microsoft Teams, SendGrid, Postmark, or SES; falls back to RFC-5322 `.eml` local archival. |
| **Docker Offline Bundle** | `GET /api/export/docker-bundle` | Generates air-gapped `docker-compose.offline.yml` (FastAPI/Node + Nginx + PostgreSQL/pgvector topology). |
| **Google Agent Skills** | `.agent/skills/google-skills` | Installed `google/skills` repository for Google Cloud, Gemini, SecOps, and Firebase/Android workflow reference. |

### Environment Variables (`.env`)

```dotenv
PORT=3000
DISABLE_EXTERNAL_AI=false
GEMINI_API_KEY=""
LLMWHISPERER_API_KEY=""
LLMWHISPERER_BASE_URL="https://llmwhisperer-api.us-central.unstract.com/api/v2"
DIGEST_WEBHOOK_URL=""
PADDLEOCR_ENDPOINT=""
EASYOCR_ENDPOINT=""
DOCTR_ENDPOINT=""
SURYA_ENDPOINT=""
OLMOCR_ENDPOINT=""
KRAKEN_ENDPOINT=""
```

---

## 8. Security, RBAC & Indian Regulatory Compliance

- **Zero Raw Aadhaar Exposure**: Full 12-digit Aadhaar numbers are masked immediately during OCR parsing to `XXXX-XXXX-1234` across UI tables, OCR switch previews, Excel exports, Daily Digest emails, and RAG responses. Duplicate identity detection uses deterministic cryptographic hashes (`aadhaar_hash`), while Verhoeff checksums validate digit integrity offline.
- **Role-Based Access Control (Backend HTTP 403 Enforcement)**:
  - Roles: `Central Administrator`, `Centre Manager` (centre-scoped), `Reviewer` (centre-scoped), `Centre Operator` (centre-scoped), and `Auditor` (read-only).
  - Cross-centre queries/edits by scoped roles and any mutating action by `Auditor` (`POST /api/batches/run-50`, `/review`, `/ocr/switch` with `applyToRecord`, `/digests/send`) return **HTTP 403**.
- **Path Traversal & SQL Injection Prevention**: All uploaded filenames and document lookups normalize through `path.basename` / `path.resolve`; all SQLite queries and RAG assistant templates are 100% allowlisted and parameterized.
- **Regulatory Alignment**:
  - **DPDP Act 2023 (India)**: Data minimization, purpose-bound centre scoping, and irreversible PII masking in exports.
  - **Aadhaar Act / UIDAI Posture**: Explicit notice & validation boundary (`eKYC Verified != statutory UIDAI/ABHA biometric/OTP authentication`).
  - **CERT-In Directions (2022)**: Synchronized ISO-8601 timestamps and immutable 180-day `audit_history` retention.

---

## 9. Competitive Moat, Cost Optimization & Multi-Industry ICPs

### A. Competitive Moat & Uniqueness vs Market Solutions

| Capability | **KryptOCR Private AI** | Cloud OCR (Textract / Doc AI / Azure DI) | Cloud LLM Wrappers (GPT-4o PDF Tools) | Legacy Enterprise IDP (ABBYY / Kofax) | DIY Python / Tesseract Scripts |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Air-Gapped / Zero Cloud PII Egress** | **Native 100% Offline** (`DISABLE_EXTERNAL_AI=true`) | No (Cloud upload required) | No (Sends PII to public APIs) | Partial (High on-prem cost) | Local only, brittle |
| **Live 8-Engine Local OCR Switching** | **Built-in + SQLite Benchmarks** | Locked to 1 cloud engine | Single VLM only | Locked to proprietary engine | Manual CLI scripts |
| **Indian Statutory Rules Firewall** | **Verhoeff + Parivahan DL + HMAC + ABHA** | None built-in | Hallucinates math & dates | Expensive custom scripting | Incomplete regexes |
| **Selective Failed-Subset Retry & Drilldown** | **Native per-centre & per-batch retry** | Re-submit whole job | Not supported | Complex workflow config | Not supported |
| **Side-by-Side HITL BBox + 180-Day Audit** | **Built-in Modal + CERT-In CSV** | Separate paid AWS A2I service | None | Heavy Windows client | None |
| **Hybrid SQL + RAG + Daily Digest** | **15/15 Verified + RFC-5322 `.eml`** | Not included | Hallucinates counts | Separate BI license | None |
| **Software Licensing (10 Centres)** | **INR 0 Open-Core (INR 6.73/packet TCO)** | INR 4.5L–14L+ API spend | INR 3L–9L token spend | INR 18L–45L+ licenses | High dev maintenance |

### B. Cost Optimization Engineering Levers & Annualized Savings

| Cost Component | Manual Entry Baseline | 50 Forms/Day Pilot | **500 Forms/Day Production (10 Centres)** |
| :--- | :---: | :---: | :---: |
| Hardware Amortisation (36-month) | — | INR 4.20 | **INR 1.85** |
| Electricity & Cooling | — | INR 0.45 | **INR 0.38** |
| NAS / MinIO Storage & Backup | — | INR 0.35 | **INR 0.25** |
| Software Licensing (Apache/MIT Stack) | — | INR 0.00 | **INR 0.00** |
| Infra Maintenance & Offline Ops | — | INR 2.10 | **INR 1.15** |
| Human Exception Review Time (~12–20% HITL) | — | INR 5.50 | **INR 3.10** |
| **Total TCO Per Processed Packet** | **INR 28.50** | **INR 12.60 (-55.8%)** | **INR 6.73 (-76.4% vs Manual)** |

- **Annualized Net Savings (10 Centres @ 130,000 packets/year)**: **INR 28,30,100 / year (~INR 2.18L / month)** with a **< 3-month (2.98 mo)** hardware payback on an on-premise INR 6.5L production server.
- **Zero Per-Page OCR API Spend**: Avoids **INR 1.56L–7.02L/yr** in recurring Hyperscaler/LLMWhisperer API bills by executing Tesseract, PaddleOCR, EasyOCR, docTR, Surya, Marker, and Kraken locally on `:8001`.
- **Selective Retry Efficiency**: Re-running only failed/pending forms instead of full 50-form batches eliminates **~78–82%** of redundant compute and reviewer effort.
- **Unified Database Topology**: Keeping relational records, batch metrics, audit history, and RAG retrieval inside SQLite WAL (prototype) / PostgreSQL + `pgvector` (production) avoids ~INR 3.6L/yr of separate vector database cluster spend.

### C. Multi-Industry ICPs, End-User Pain Points & Solutions

| Industry ICP | Buyer Persona & Volume | End-User Pain Point | KryptOCR Workflow Solution & Market Advantage |
| :--- | :--- | :--- | :--- |
| **1. Driver Refresher & NSDC Skill Academies** | COO / Training Director (`5–50 centres`, `500/day peak`) | Manual Excel typos, photocopied Aadhaar/DL failures, centre-level bottlenecks, audit fines. | 50-form batch runner + Centre Failure Drilldown + selective retry + exact **26-column Excel** (`INR 6.73/packet`, zero PII egress). |
| **2. Commercial Fleet & Freight Logistics** | Fleet Safety Head (`1k–15k drivers/qtr`) | Expired HMV/TRANS licences, underage commercial drivers, duplicate signups across depots. | Deterministic DL regex + age eligibility + 90-day expiry tracking + HMAC duplicate guard + **Exception Report exports**. |
| **3. BFSI, NBFC & Microfinance KYC** | Chief Risk Officer / CISO (`500–5k packets/day`) | DPDP/RBI ban uploading raw Aadhaar to cloud SaaS; legacy IDP (ABBYY/Kofax) costs INR 20L–45L+. | `DISABLE_EXTERNAL_AI=true` + immediate `XXXX-XXXX-1234` masking + Verhoeff syntax check + **BBox HITL Modal & HTTP 403 RBAC** at <20% legacy TCO. |
| **4. Healthcare, Diagnostics & ABHA Desks** | Health Info Mgmt Lead (`200–2k slips/day`) | Faint thermal/fax scans, multilingual handwriting, ABHA digit exposure in billing exports. | High-contrast thresholding + **PaddleOCR/Surya/Marker switching** + ABHA redaction + opt-in Gemini 4 complex document analysis. |
| **5. State Skill Missions, PSUs & Govt Tenders** | Nodal Officer / NIC Integrator (`50k–500k dossiers/yr`) | Air-gapped India residency, zero LLM hallucination in counts, strict auditability. | Offline Docker `internal:true` bundle + **15/15 verified allowlisted SQL+RAG** + built-in DPDP/CERT-In/Aadhaar Act evidence matrix. |
| **6. Blue-Collar Staffing & Industrial Safety** | Workforce Compliance Manager (`300–3k packs/site`) | Site supervisors need quick mobile lookups & morning exception digests without chasing Excel sheets. | Mobile-responsive **Queue Search (ID/Name/DL)** + automated **Daily Digest `.eml` / webhook emails** + per-batch CSV/PDF summaries. |

### D. Monetization Strategies

1. **Tier 1 — Per-Centre B2B SaaS Subscription (Cloudflare / Hybrid Cloud)**: `INR 12,000 – 25,000 / centre / month` (`$199 – $399`) up to 1,500 multi-doc packets/month with 26-column exports & Daily Digests.
2. **Tier 2 — Air-Gapped Enterprise On-Premise License ("Zero-Egress Appliance")**: `INR 4.5L – 12L / year` unlimited-volume firewall license + optional preloaded GPU/OCR appliance.
3. **Tier 3 — Usage-Based Document & Engine API Metering**: `INR 2.50 – 5.00 / 3-doc verification packet` via `/api/ocr/switch` & `/api/batches/upload`.
4. **Tier 4 — Onboarding, Custom Templates & ERP Connectors**: `INR 1.5L – 5L` setup + 20% AMC for custom regional forms & **Skill India Digital / SAP / Tally / Zoho** sync.
5. **Tier 5 — White-Label Compliance & Alert Add-Ons**: Daily Digest SMS/WhatsApp/Webhook packs, 90-day DL renewal reminders, and CERT-In/DPDP audit packs.

---

## 10. Automated Verification Suite

Run anytime via `./start.sh --verify`, `./run.sh --verify`, `python3 run.py --verify`, or `GET /api/tests/run-all`:

| Test ID | Verification Scope |
| :--- | :--- |
| **TEST-01** | Validates exact 26-column Excel workbook headers, row completeness, `Job Role`/`Code = NA`, AutoFilter, and **zero unmasked Aadhaar or ABHA digits**. |
| **TEST-02** | Verifies 50-packet SHA-256 provenance manifest integrity and strict isolation between OCR pipeline and `ground_truth`. |
| **TEST-03** | Confirms Verhoeff checksum accuracy and proves **99.4% OCR confidence cannot override deterministic rule failure**. |
| **TEST-04** | Enforces backend RBAC centre isolation (**HTTP 403** on cross-centre GET/review and `All Centres` bypass attempts). |
| **TEST-05** | Verifies `DISABLE_EXTERNAL_AI=true` blocks external Gemini/LLMWhisperer calls and prompt-injection payloads are neutralized. |
| **TEST-06** | Runs all 15 benchmark RAG+SQL questions and asserts exact parity with independently computed SQL expected counts. |
