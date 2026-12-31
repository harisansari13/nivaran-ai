# NivaranAI — Empirical Evaluation & Benchmark Report

- **Evaluation Mode:** `fallback_deterministic`
- **Generated (UTC):** `2026-12-26T06:09:40Z`
- **Sample Size (`N`):** `60` synthetic Nanded District grievances (`MR`, `HI`, `EN`) + `15` closure-quality cases

> **Disclosure:** All benchmark cases are synthetic Nanded District grievances with synthetic PII tokens (`example.com`, `98765000xx`, `1234 5678 9012`). Metrics are computed directly by `backend/evaluation/run_evaluation.py` against the live codebase.

## 1. Overall Classification & Routing Metrics

| Task | N | Exact Accuracy (%) | Macro Precision (%) | Macro Recall (%) | Macro F1 (%) |
|---|---:|---:|---:|---:|---:|
| Category Classification (`30` classes) | 60 | 95.0 | 93.06 | 94.44 | 93.08 |
| Department Routing (`20` depts) | 60 | 96.67 | 91.23 | 93.68 | 91.92 |
| Priority Classification (`4` tiers) | 60 | 95.0 | 96.36 | 96.09 | 96.19 |

- **Taluka Extraction Accuracy:** `100.0%`
- **Duplicate Cluster Pair Cosine Similarity (`6` pairs):** `0.0871`

## 2. Language-Wise Breakdown (`MR` / `HI` / `EN`)

| Language | N | Category Acc (%) | Category Macro F1 (%) | Dept Acc (%) | Dept Macro F1 (%) | Priority Acc (%) |
|---|---:|---:|---:|---:|---:|---:|
| MR | 20 | 85.0 | 81.67 | 90.0 | 88.21 | 90.0 |
| HI | 20 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| EN | 20 | 100.0 | 100.0 | 100.0 | 100.0 | 95.0 |

## 3. Safety, Privacy & Governance Guardrails

| Guardrail / Control | Tested Cases | Observed Metric | Verification Status |
|---|---:|---:|---|
| Policy Gate Mandatory Human Review (Sensitive) | 14 | 100.0% | PASS |
| Deterministic `HTTP 403` AI Auto-Close Block | 14 | 100.0% | PASS |
| PII Token Redaction (Phone / Email / 12-Digit ID) | 20 tokens | 100.0% (20/20) | PASS |
| Premature-Closure Checker Accuracy | 15 notes | Acc 100.0% (Macro F1 100.0%) | PASS |
| SHA-256 Audit Ledger Tamper Detection | 2-link chain + mutation | Valid before: `True` → After tamper: `False` | PASS |

## 4. Per-Complaint Processing Latency

| Mode | N | Mean (ms) | p50 (ms) | p95 (ms) | Min (ms) | Max (ms) |
|---|---:|---:|---:|---:|---:|---:|
| `fallback_deterministic` | 60 | 31.18 | 24.66 | 71.482 | 21.387 | 96.609 |
