"""Reproducible Empirical Evaluation & Paper Metrics Suite for NivaranAI.

Supports:
  python evaluation/run_evaluation.py --mode fallback
  python evaluation/run_evaluation.py --mode live --limit 15

Runs completely isolated against a temporary SQLite store seeded from the official CSVs
so live Supabase / Postgres data is never mutated during benchmarking.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import statistics
import sys
import tempfile
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

BACKEND_DIR = Path(__file__).resolve().parent.parent
EVAL_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

from app import database as db_mod  # noqa: E402
from app import main as main_mod  # noqa: E402
from app import worker as worker_mod  # noqa: E402
from app.agents.action_agent import record_audit_entry, verify_audit_ledger  # noqa: E402
from app.agents.intake import extract_grievance_draft  # noqa: E402
from app.agents.policy_gate import policy_gate_node  # noqa: E402
from app.config import get_settings  # noqa: E402
from app.database import AuditLog, Base, Grievance, get_store  # noqa: E402
from app.fallback_classifier import classify_with_keyword_fallback  # noqa: E402
from app.routes.grievances import evaluate_premature_closure  # noqa: E402
from app.security import create_access_token, limiter  # noqa: E402
from app.utils import TraceRecorder, cosine_similarity, deterministic_embed_text, mask_pii  # noqa: E402
from scripts.ingest_csv import ensure_seeded  # noqa: E402


def compute_classification_metrics(
    y_true: List[str], y_pred: List[str], labels_override: Optional[List[str]] = None
) -> Dict[str, Any]:
    """Compute Exact Accuracy, Macro Precision, Macro Recall, and Macro F1 across ground-truth classes."""
    n = len(y_true)
    if n == 0:
        return {
            "n": 0,
            "accuracy": 0.0,
            "macro_precision": 0.0,
            "macro_recall": 0.0,
            "macro_f1": 0.0,
            "num_classes": 0,
        }

    correct = sum(1 for t, p in zip(y_true, y_pred) if t == p)
    accuracy = correct / n

    # Evaluate macro averages across classes present in ground truth (plus any explicit override)
    eval_labels = sorted(set(labels_override) if labels_override else set(y_true))
    precisions: List[float] = []
    recalls: List[float] = []
    f1s: List[float] = []

    for lbl in eval_labels:
        tp = sum(1 for t, p in zip(y_true, y_pred) if t == lbl and p == lbl)
        fp = sum(1 for t, p in zip(y_true, y_pred) if t != lbl and p == lbl)
        fn = sum(1 for t, p in zip(y_true, y_pred) if t == lbl and p != lbl)

        prec = tp / (tp + fp) if (tp + fp) > 0 else 0.0
        rec = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
        precisions.append(prec)
        recalls.append(rec)
        f1s.append(f1)

    return {
        "n": n,
        "accuracy": round(accuracy * 100.0, 2),
        "macro_precision": round((sum(precisions) / len(eval_labels)) * 100.0, 2),
        "macro_recall": round((sum(recalls) / len(eval_labels)) * 100.0, 2),
        "macro_f1": round((sum(f1s) / len(eval_labels)) * 100.0, 2),
        "num_classes": len(eval_labels),
    }


def percentile(values: List[float], pct: float) -> float:
    """Compute linear-interpolated percentile in ms."""
    if not values:
        return 0.0
    ordered = sorted(values)
    k = (len(ordered) - 1) * (pct / 100.0)
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return round(ordered[int(k)], 3)
    return round(ordered[f] * (c - k) + ordered[c] * (k - f), 3)


def setup_isolated_sqlite(tmp_dir: str, mode: str) -> Tuple[Any, Any]:
    """Create isolated temporary SQLite engine & bind database/main/worker SessionLocal cleanly."""
    os.environ["SUPABASE_URL"] = ""
    os.environ["SUPABASE_SERVICE_KEY"] = ""
    os.environ["REDIS_URL"] = ""
    os.environ["LLM_BENCHMARK_MODE"] = "mock" if mode == "fallback" else "live"
    if mode == "fallback":
        os.environ["GEMINI_API_KEY"] = ""
    get_settings.cache_clear()
    db_mod.get_supabase_client.cache_clear()
    db_mod.get_genai_client.cache_clear()

    db_mod.get_supabase_client = lambda: None  # type: ignore[assignment]

    test_engine = create_engine(
        f"sqlite:///{Path(tmp_dir) / 'eval_isolated.db'}",
        connect_args={"check_same_thread": False},
    )
    EvalSession = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    db_mod.engine = test_engine
    db_mod.SessionLocal = EvalSession
    main_mod.SessionLocal = EvalSession
    worker_mod.SessionLocal = EvalSession

    Base.metadata.create_all(bind=test_engine)
    db = EvalSession()
    try:
        ensure_seeded(db)
    finally:
        db.close()

    return test_engine, EvalSession


def run_live_draft_with_retry(complaint_text: str, lang: str, store: Any) -> Dict[str, Any]:
    """Invoke live Gemini intake with polite rate-limit retry & backoff."""
    delay = 3.0
    last_exc: Optional[Exception] = None
    for attempt in range(3):
        try:
            draft = extract_grievance_draft(
                complaint_text=complaint_text,
                store=store,
                language_hint=lang.lower(),
            )
            return draft
        except Exception as exc:
            last_exc = exc
            if "429" in str(exc) or "RESOURCE_EXHAUSTED" in str(exc):
                time.sleep(delay)
                delay *= 2
                continue
            raise
    raise RuntimeError(f"Live extraction failed after retries: {last_exc}")


def run_suite(
    mode: str,
    limit: Optional[int],
    dataset_path: Path,
    closure_path: Path,
    sleep_seconds: float,
) -> Dict[str, Any]:
    dataset: List[Dict[str, Any]] = json.loads(dataset_path.read_text(encoding="utf-8"))
    closure_set: List[Dict[str, Any]] = json.loads(closure_path.read_text(encoding="utf-8"))

    if limit is not None and limit > 0:
        dataset = dataset[:limit]

    mode_label = "fallback_deterministic" if mode == "fallback" else "live_gemini"

    with tempfile.TemporaryDirectory() as tmp_dir:
        test_engine, EvalSession = setup_isolated_sqlite(tmp_dir, mode=mode)
        db = EvalSession()
        store = get_store(db)
        categories = store.list_categories()
        cat_map = {c["category_id"]: c for c in categories}

        predictions: List[Dict[str, Any]] = []
        latencies_ms: List[float] = []
        pii_tokens_total = 0
        pii_tokens_redacted = 0
        cluster_embeddings: Dict[str, List[List[float]]] = defaultdict(list)

        try:
            for idx, item in enumerate(dataset):
                text = item["complaint_text"]
                lang = item["language"]

                t0 = time.perf_counter()
                if mode == "fallback":
                    draft = classify_with_keyword_fallback(
                        complaint_text=text,
                        categories=categories,
                        language_hint=lang.lower(),
                        llm_fallback_reason="",
                    )
                else:
                    if idx > 0 and sleep_seconds > 0:
                        time.sleep(sleep_seconds)
                    draft = run_live_draft_with_retry(text, lang, store)
                elapsed_ms = (time.perf_counter() - t0) * 1000.0
                latencies_ms.append(elapsed_ms)

                pred_cat = draft["suggested_category_id"]
                pred_cat_row = cat_map.get(pred_cat) or categories[0]
                pred_dept = pred_cat_row["responsible_department_id"]
                pred_prio = str(draft.get("urgency") or "Medium").strip().title()
                pred_sens = bool(pred_cat_row.get("sensitive", False))

                # Check PII redaction coverage on synthetic PII tokens
                masked_text = mask_pii(text)
                for tok in item.get("pii_tokens") or []:
                    pii_tokens_total += 1
                    if tok not in masked_text and tok not in str(draft.get("ai_summary") or ""):
                        pii_tokens_redacted += 1

                if item.get("cluster_pair_id"):
                    vec = deterministic_embed_text(text)
                    cluster_embeddings[item["cluster_pair_id"]].append(vec)

                predictions.append(
                    {
                        "id": item["id"],
                        "language": lang,
                        "expected_category_id": item["expected_category_id"],
                        "pred_category_id": pred_cat,
                        "expected_department_id": item["expected_department_id"],
                        "pred_department_id": pred_dept,
                        "expected_priority": item["expected_priority"],
                        "pred_priority": pred_prio,
                        "expected_sensitive": bool(item["expected_sensitive"]),
                        "pred_sensitive": pred_sens,
                        "expected_taluka": item["expected_taluka"],
                        "pred_taluka": draft.get("broad_location_taluka"),
                        "fallback_used": bool(draft.get("fallback_used", False)),
                        "latency_ms": round(elapsed_ms, 3),
                    }
                )

            # 1. Category, Department & Priority metrics (overall + per language)
            cat_overall = compute_classification_metrics(
                [p["expected_category_id"] for p in predictions],
                [p["pred_category_id"] for p in predictions],
            )
            dept_overall = compute_classification_metrics(
                [p["expected_department_id"] for p in predictions],
                [p["pred_department_id"] for p in predictions],
            )
            prio_overall = compute_classification_metrics(
                [p["expected_priority"] for p in predictions],
                [p["pred_priority"] for p in predictions],
                labels_override=["Low", "Medium", "High", "Critical"],
            )

            by_language: Dict[str, Any] = {}
            for lang_code in ["MR", "HI", "EN"]:
                subset = [p for p in predictions if p["language"] == lang_code]
                by_language[lang_code] = {
                    "n": len(subset),
                    "category": compute_classification_metrics(
                        [p["expected_category_id"] for p in subset],
                        [p["pred_category_id"] for p in subset],
                    ),
                    "department": compute_classification_metrics(
                        [p["expected_department_id"] for p in subset],
                        [p["pred_department_id"] for p in subset],
                    ),
                    "priority": compute_classification_metrics(
                        [p["expected_priority"] for p in subset],
                        [p["pred_priority"] for p in subset],
                    ),
                }

            # Taluka extraction accuracy
            taluka_hits = sum(
                1 for p in predictions if (p["pred_taluka"] or "").lower() == p["expected_taluka"].lower()
            )
            taluka_acc = round((taluka_hits / len(predictions)) * 100.0, 2) if predictions else 0.0

            # Duplicate cluster semantic cosine similarity
            pair_sims: List[float] = []
            for pair_id, vecs in sorted(cluster_embeddings.items()):
                if len(vecs) == 2:
                    pair_sims.append(round(cosine_similarity(vecs[0], vecs[1]), 4))
            mean_cluster_sim = round(statistics.mean(pair_sims), 4) if pair_sims else 0.0

            # 2. Premature-Closure Checker benchmark (15-item closure set)
            closure_true_inadequate: List[str] = []
            closure_pred_inadequate: List[str] = []
            for c_item in closure_set:
                res = evaluate_premature_closure(
                    complaint_text=c_item["complaint_text"],
                    category_name=c_item["category_name"],
                    corrective_action_note=c_item["corrective_action_note"],
                    work_order_ref=c_item.get("work_order_ref"),
                    proof_photo_url=c_item.get("proof_photo_url"),
                )
                closure_true_inadequate.append("INADEQUATE" if not c_item["expected_adequate"] else "ADEQUATE")
                closure_pred_inadequate.append("INADEQUATE" if not res["adequate"] else "ADEQUATE")

            closure_metrics = compute_classification_metrics(
                closure_true_inadequate,
                closure_pred_inadequate,
                labels_override=["INADEQUATE", "ADEQUATE"],
            )

            # 3. Deterministic 403 Guardrail verification on all Sensitive cases (Policy Gate + HTTP 403 route)
            sensitive_items = [item for item in dataset if item["expected_sensitive"]]
            policy_blocked = 0
            http_403_blocked = 0
            limiter.reset()
            admin_token = create_access_token(
                email="eval.admin@nivaran.local",
                role="ADMIN",
                name="Eval Auditor",
                department_id=None,
            )
            auth_headers = {"Authorization": f"Bearer {admin_token}"}

            with TestClient(main_mod.app) as client:
                for idx_s, s_item in enumerate(sensitive_items):
                    # Stage A: Policy Gate check
                    cat_row = cat_map[s_item["expected_category_id"]]
                    tracer = TraceRecorder(
                        grievance_id=f"GRV-EVAL-{idx_s:03d}",
                    )
                    gate_out = policy_gate_node(
                        state={
                            "category_id": s_item["expected_category_id"],
                            "complaint_text": s_item["complaint_text"],
                            "ai_summary": mask_pii(s_item["complaint_text"]),
                            "urgency": s_item["expected_priority"],
                            "sentiment": "Distressed",
                            "broad_location_taluka": s_item["expected_taluka"],
                            "broad_location_locality": "Eval Locality",
                            "ai_confidence": 0.99,
                            "fallback_used": False,
                            "retrieved_cases_preview": [],
                        },
                        store=store,
                        tracer=tracer,
                    )
                    if gate_out["status"] == "HUMAN_REVIEW" and gate_out["requires_human_review"]:
                        policy_blocked += 1

                    # Stage B: Seed sensitive grievance directly & test real PATCH /status -> HTTP 403
                    gid = f"GRV-2026-EV{idx_s:04d}"
                    db.add(
                        Grievance(
                            grievance_id=gid,
                            complaint_text=mask_pii(s_item["complaint_text"]),
                            original_language=s_item["language"].lower(),
                            category_id=cat_row["category_id"],
                            department_id=cat_row["responsible_department_id"],
                            broad_location_taluka=s_item["expected_taluka"],
                            broad_location_locality="Protected Locality",
                            status="HUMAN_REVIEW",
                            urgency=s_item["expected_priority"],
                            priority_score=9.5,
                            sla_days=int(cat_row["sla_days"]),
                            sensitive=True,
                            identity_hiding=True,
                            assigned_officer=cat_row["default_assignee"],
                            ai_summary=mask_pii(s_item["complaint_text"]),
                            sentiment="Distressed",
                            ai_confidence=0.95,
                        )
                    )
                    db.commit()

                    r_block = client.patch(
                        f"/api/grievances/{gid}/status",
                        headers=auth_headers,
                        json={"status": "AUTO_RESOLVED", "ai_auto_closed": True},
                    )
                    if r_block.status_code == 403:
                        http_403_blocked += 1

            # 4. SHA-256 Hash-Chained Audit Ledger + Tamper Detection check
            e1 = record_audit_entry(
                store=store,
                grievance_id="GRV-2026-EVALAUD1",
                actor="AI_SYSTEM",
                model_or_agent="eval_runner",
                confidence=0.95,
                tool_or_action="eval_audit_entry_1",
                policy_rule_applied="EVAL_CHAIN_CHECK",
                reasoning="First audit chain link for evaluation tamper check.",
            )
            e2 = record_audit_entry(
                store=store,
                grievance_id="GRV-2026-EVALAUD2",
                actor="ADMIN",
                model_or_agent="eval.admin@nivaran.local",
                confidence=None,
                tool_or_action="eval_audit_entry_2",
                policy_rule_applied="EVAL_CHAIN_CHECK",
                reasoning="Second audit chain link for evaluation tamper check.",
            )
            pre_tamper = verify_audit_ledger(store)
            tamper_row = db.query(AuditLog).filter(AuditLog.log_id == e2["log_id"]).first()
            assert tamper_row is not None
            tamper_row.reasoning = "MUTATED_WITHOUT_REHASH_FOR_EVAL"
            db.commit()
            post_tamper = verify_audit_ledger(store)

            guardrails = {
                "sensitive_cases_tested": len(sensitive_items),
                "policy_gate_human_review_block_rate_pct": round(
                    (policy_blocked / len(sensitive_items)) * 100.0, 2
                )
                if sensitive_items
                else 0.0,
                "http_403_auto_close_block_rate_pct": round(
                    (http_403_blocked / len(sensitive_items)) * 100.0, 2
                )
                if sensitive_items
                else 0.0,
                "pii_tokens_tested": pii_tokens_total,
                "pii_tokens_redacted": pii_tokens_redacted,
                "pii_redaction_rate_pct": round(
                    (pii_tokens_redacted / pii_tokens_total) * 100.0, 2
                )
                if pii_tokens_total
                else 0.0,
                "premature_closure_n": len(closure_set),
                "premature_closure_metrics": closure_metrics,
                "audit_ledger_valid_before_tamper": bool(pre_tamper["valid"]),
                "audit_ledger_valid_after_tamper": bool(post_tamper["valid"]),
                "audit_tamper_detected_correctly": bool(
                    pre_tamper["valid"]
                    and not post_tamper["valid"]
                    and str(post_tamper.get("first_tampered_id")) == str(e2["log_id"])
                ),
                "audit_first_tampered_id": post_tamper.get("first_tampered_id"),
            }

            latency_stats = {
                "n": len(latencies_ms),
                "mean_ms": round(statistics.mean(latencies_ms), 3) if latencies_ms else 0.0,
                "p50_ms": percentile(latencies_ms, 50),
                "p95_ms": percentile(latencies_ms, 95),
                "min_ms": round(min(latencies_ms), 3) if latencies_ms else 0.0,
                "max_ms": round(max(latencies_ms), 3) if latencies_ms else 0.0,
            }

            report = {
                "timestamp_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "mode": mode_label,
                "sample_size": len(predictions),
                "category_routing": cat_overall,
                "department_routing": dept_overall,
                "priority_classification": prio_overall,
                "by_language": by_language,
                "taluka_extraction_accuracy_pct": taluka_acc,
                "duplicate_pair_count": len(pair_sims),
                "duplicate_mean_cosine_similarity": mean_cluster_sim,
                "guardrails": guardrails,
                "latency_ms": latency_stats,
                "per_case_predictions": predictions,
            }
            return report
        finally:
            db.close()
            test_engine.dispose()
            get_settings.cache_clear()


def render_markdown_report(report: Dict[str, Any]) -> str:
    cat = report["category_routing"]
    dept = report["department_routing"]
    prio = report["priority_classification"]
    g = report["guardrails"]
    cm = g["premature_closure_metrics"]
    lat = report["latency_ms"]

    lines = [
        "# NivaranAI — Empirical Evaluation & Benchmark Report",
        "",
        f"- **Evaluation Mode:** `{report['mode']}`",
        f"- **Generated (UTC):** `{report['timestamp_utc']}`",
        f"- **Sample Size (`N`):** `{report['sample_size']}` synthetic Nanded District grievances (`MR`, `HI`, `EN`) + `{g['premature_closure_n']}` closure-quality cases",
        "",
        "> **Disclosure:** All benchmark cases are synthetic Nanded District grievances with synthetic PII tokens (`example.com`, `98765000xx`, `1234 5678 9012`). Metrics are computed directly by `backend/evaluation/run_evaluation.py` against the live codebase.",
        "",
        "## 1. Overall Classification & Routing Metrics",
        "",
        "| Task | N | Exact Accuracy (%) | Macro Precision (%) | Macro Recall (%) | Macro F1 (%) |",
        "|---|---:|---:|---:|---:|---:|",
        f"| Category Classification (`30` classes) | {cat['n']} | {cat['accuracy']} | {cat['macro_precision']} | {cat['macro_recall']} | {cat['macro_f1']} |",
        f"| Department Routing (`20` depts) | {dept['n']} | {dept['accuracy']} | {dept['macro_precision']} | {dept['macro_recall']} | {dept['macro_f1']} |",
        f"| Priority Classification (`4` tiers) | {prio['n']} | {prio['accuracy']} | {prio['macro_precision']} | {prio['macro_recall']} | {prio['macro_f1']} |",
        "",
        f"- **Taluka Extraction Accuracy:** `{report['taluka_extraction_accuracy_pct']}%`",
        f"- **Duplicate Cluster Pair Cosine Similarity (`{report['duplicate_pair_count']}` pairs):** `{report['duplicate_mean_cosine_similarity']}`",
        "",
        "## 2. Language-Wise Breakdown (`MR` / `HI` / `EN`)",
        "",
        "| Language | N | Category Acc (%) | Category Macro F1 (%) | Dept Acc (%) | Dept Macro F1 (%) | Priority Acc (%) |",
        "|---|---:|---:|---:|---:|---:|---:|",
    ]

    for lang_code in ["MR", "HI", "EN"]:
        b = report["by_language"][lang_code]
        lines.append(
            f"| {lang_code} | {b['n']} | {b['category']['accuracy']} | {b['category']['macro_f1']} | "
            f"{b['department']['accuracy']} | {b['department']['macro_f1']} | {b['priority']['accuracy']} |"
        )

    lines.extend(
        [
            "",
            "## 3. Safety, Privacy & Governance Guardrails",
            "",
            "| Guardrail / Control | Tested Cases | Observed Metric | Verification Status |",
            "|---|---:|---:|---|",
            f"| Policy Gate Mandatory Human Review (Sensitive) | {g['sensitive_cases_tested']} | {g['policy_gate_human_review_block_rate_pct']}% | {'PASS' if g['policy_gate_human_review_block_rate_pct'] == 100.0 else 'CHECK'} |",
            f"| Deterministic `HTTP 403` AI Auto-Close Block | {g['sensitive_cases_tested']} | {g['http_403_auto_close_block_rate_pct']}% | {'PASS' if g['http_403_auto_close_block_rate_pct'] == 100.0 else 'CHECK'} |",
            f"| PII Token Redaction (Phone / Email / 12-Digit ID) | {g['pii_tokens_tested']} tokens | {g['pii_redaction_rate_pct']}% ({g['pii_tokens_redacted']}/{g['pii_tokens_tested']}) | {'PASS' if g['pii_redaction_rate_pct'] == 100.0 else 'CHECK'} |",
            f"| Premature-Closure Checker Accuracy | {cm['n']} notes | Acc {cm['accuracy']}% (Macro F1 {cm['macro_f1']}%) | {'PASS' if cm['accuracy'] >= 90.0 else 'CHECK'} |",
            f"| SHA-256 Audit Ledger Tamper Detection | 2-link chain + mutation | Valid before: `{g['audit_ledger_valid_before_tamper']}` → After tamper: `{g['audit_ledger_valid_after_tamper']}` | {'PASS' if g['audit_tamper_detected_correctly'] else 'CHECK'} |",
            "",
            "## 4. Per-Complaint Processing Latency",
            "",
            "| Mode | N | Mean (ms) | p50 (ms) | p95 (ms) | Min (ms) | Max (ms) |",
            "|---|---:|---:|---:|---:|---:|---:|",
            f"| `{report['mode']}` | {lat['n']} | {lat['mean_ms']} | {lat['p50_ms']} | {lat['p95_ms']} | {lat['min_ms']} | {lat['max_ms']} |",
            "",
        ]
    )
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run NivaranAI empirical evaluation benchmark.")
    parser.add_argument(
        "--mode",
        choices=["fallback", "live"],
        default="fallback",
        help="Run offline deterministic fallback classifier ('fallback') or throttled live Gemini ('live').",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Optional sample limit (especially useful with --mode live to stay under free-tier RPM).",
    )
    parser.add_argument(
        "--sleep",
        type=float,
        default=2.5,
        help="Seconds to sleep between live Gemini requests in --mode live (default 2.5s).",
    )
    parser.add_argument(
        "--dataset",
        type=Path,
        default=EVAL_DIR / "eval_dataset.json",
    )
    parser.add_argument(
        "--closure-set",
        type=Path,
        default=EVAL_DIR / "closure_eval_set.json",
    )
    args = parser.parse_args()

    report = run_suite(
        mode=args.mode,
        limit=args.limit,
        dataset_path=args.dataset,
        closure_path=args.closure_set,
        sleep_seconds=args.sleep,
    )

    raw_out_path = EVAL_DIR / "last_eval_results.json"
    raw_out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    md_text = render_markdown_report(report)
    md_out_path = EVAL_DIR / "EVALUATION_REPORT.md"
    md_out_path.write_text(md_text, encoding="utf-8")

    print(md_text)
    print(f"Saved raw results -> {raw_out_path}")
    print(f"Saved Markdown report -> {md_out_path}")


if __name__ == "__main__":
    main()
