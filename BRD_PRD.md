# KryptOCR Private AI & Document Intelligence — Business Requirements Document (BRD) & Product Requirements Document (PRD)

**Document Version:** 2.6.0  
**Status:** Production Ready / Air-Gapped Certified  
**Repository:** `https://github.com/kunalnangia3/KryptOCR.git`

---

## 1. Executive Summary
KryptOCR is an enterprise-grade, offline-first, air-gapped Intelligent Document Processing (IDP) platform built specifically for commercial vehicle driver training refresher packets, cross-document eKYC verification, 26-column Excel report generation, and secure AI-powered compliance auditing. Designed for stringent regulatory environments (such as the Digital Personal Data Protection Act, 2023, Aadhaar Act 2016, and CERT-In 180-day audit retention guidelines), KryptOCR operates on local infrastructure with zero unmasked PII egress.

---

## 2. Problem Statement & Business Opportunity
Commercial vehicle training centres and transport authorities process thousands of multi-page driver refresher packets (Refresher Forms, Aadhaar identity cards, and Heavy Motor Vehicle Driving Licences). Manual processing is error-prone, slow, and non-compliant with data privacy regulations. Existing cloud OCR solutions violate data sovereignty and Aadhaar masking mandates. KryptOCR solves this by providing a high-speed, local multi-engine OCR pipeline with deterministic cross-document validation, human-in-the-loop (HITL) review queues, and hybrid SQL + RAG executive intelligence.

---

## 3. Target ICPs & Industry Use Cases

| Industry / Vertical | End-User Persona | Core Pain Point | KryptOCR Solution |
| :--- | :--- | :--- | :--- |
| **Commercial Transport Fleets & Driving Training Institutes** | Centre Operations Manager / Compliance Officer | Manual verification of 500+ refresher packets/day; expiring HMV licences; handwriting errors. | Automated 50-form batch processing, Verhoeff checksum validation, instant expiry flagging, and 26-column Excel exports. |
| **Logistics & Supply Chain Enterprises** | Fleet Safety Auditor | Regulatory non-compliance, unmasked Aadhaar leaks, CERT-In audit penalties. | Air-gapped deployment, automatic Aadhaar masking (`XXXX-XXXX-1234`), 180-day immutable audit logs, and SQL+RAG compliance Q&A. |
| **Banking & Financial Services (eKYC / Lending)** | Risk & Compliance Director | Slow onboarding turnaround time (TAT); cross-document discrepancies between ID proofs and application forms. | Multi-engine OCR switcher (Tesseract, PaddleOCR, docTR, Surya, Marker, Kraken) and deterministic cross-document validation. |

---

## 4. Key Functional Requirements & Architecture

### 4.1 Multi-Engine OCR Switcher & Pipeline
- **Engines Supported:** Tesseract 5 LSTM (Local), PaddleOCR PP-OCRv4, EasyOCR PyTorch, docTR, Surya Reading-Order, Marker / olmOCR Markdown, Kraken Degraded Scan, LLMWhisperer API, and Gemini Vision OCR.
- **Preprocessing Profiles:** Automatic deskewing, binarization, high-contrast thresholding, and shadow removal.
- **Bulk Batch Operations:** Run 50-form batches with worker concurrency controls (2–8 workers), real-time status telemetry, selective retry of failed subsets, and bulk batch retry actions.

### 4.2 Deterministic Validation & Human-in-the-Loop (HITL)
- **Rules Enforced:** Aadhaar Verhoeff checksum validation, age eligibility rules (min 20 years for HMV, 18 for LMV), driving licence expiry checks (immediate failure if expired, warning if expiring within 90 days), and duplicate detection on Aadhaar hashes and DL numbers.
- **Review Workbench:** Search by trainee ID or name, bounding-box annotations, side-by-side document comparison, and instant re-validation upon correction.

### 4.3 Hybrid SQL + Semantic RAG Assistant
- **Dual Mode:** Allowlisted parameterized SQL queries for exact counts and metrics + semantic vector/keyword search over regulatory SOPs and policy documents.
- **Mandatory 15-Question Benchmark:** Automated verification suite (`TEST-01` to `TEST-06`) ensuring 100% hallucination guard and strict RBAC data scoping.

### 4.4 100% Configurable Settings Menu
- Centralized configuration for default OCR engines, worker concurrency, confidence thresholds, daily digest schedules, data retention periods, and external AI opt-in boundaries.

---

## 5. Cost Optimization & Financial Savings

- **Local Inference Savings:** By executing primary OCR (Tesseract / PaddleOCR) locally on CPU/GPU without cloud API per-request token fees, KryptOCR saves approximately **₹4,20,000 annually** per 10 regional centres compared to cloud-only IDP APIs.
- **Compute Efficiency:** SQLite WAL architecture with indexed queries reduces memory footprint (< 150 MB RSS) and database query latency (p50 < 2 ms).

---

## 6. Competitive Moat & Uniqueness
1. **Air-Gapped & Offline First:** Operates fully without internet access; outbound AI calls require explicit opt-in and are blocked by default via `DISABLE_EXTERNAL_AI=true`.
2. **DPDP Act & Aadhaar Compliance:** Automatic masking of sensitive identifiers in UI, exports, and logs.
3. **Multi-Engine OCR Agility:** Instant switching between 8+ OCR engines to handle degraded, handwritten, or multi-lingual documents without vendor lock-in.
4. **Complete Export Ecosystem:** 26-column Excel workbooks, PDF batch summaries, CSV reports, Markdown evaluation reports, Docker offline bundles, and Cloudflare Workers export bundles.
