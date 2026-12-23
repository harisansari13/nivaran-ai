"""Summarize a Grafana k6 `--summary-export` JSON file into a Markdown table."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any, Dict, Optional


def _metric_values(metrics: Dict[str, Any], name: str) -> Dict[str, Any]:
    entry = metrics.get(name) or {}
    return entry.get("values") or entry


def _fmt_ms(val: Optional[float]) -> str:
    if val is None:
        return "N/A (pass --summary-trend-stats)"
    return f"{float(val):.2f} ms"


def summarize_k6_json(data: Dict[str, Any]) -> str:
    metrics = data.get("metrics") or {}

    http_reqs = _metric_values(metrics, "http_reqs")
    total_reqs = int(http_reqs.get("count", 0) or 0)
    rps = float(http_reqs.get("rate", 0.0) or 0.0)

    duration = _metric_values(metrics, "http_req_duration")
    p50 = duration.get("med")
    p95 = duration.get("p(95)")
    p99 = duration.get("p(99)")

    failed = _metric_values(metrics, "http_req_failed")
    err_rate_pct = float(failed.get("rate", failed.get("value", 0.0)) or 0.0) * 100.0

    sub_202 = _metric_values(metrics, "submit_202_accepted")
    accepted_count = int(sub_202.get("passes", 0) or 0)
    accepted_rate_pct = float(sub_202.get("rate", sub_202.get("value", 0.0)) or 0.0) * 100.0

    sub_dur = _metric_values(metrics, "submit_202_duration_ms")
    sub_p95 = sub_dur.get("p(95)")

    lines = [
        "| Metric | Observed Value |",
        "|---|---|",
        f"| Total Requests | {total_reqs:,} |",
        f"| Throughput (RPS) | {rps:.2f} req/s |",
        f"| p50 Latency (`med`) | {_fmt_ms(p50)} |",
        f"| p95 Latency (`p(95)`) | {_fmt_ms(p95)} |",
        f"| p99 Latency (`p(99)`) | {_fmt_ms(p99)} |",
        f"| HTTP Error Rate | {err_rate_pct:.3f}% |",
        f"| `202 Accepted` Count | {accepted_count:,} ({accepted_rate_pct:.2f}%) |",
        f"| `202` Submit p95 Latency | {_fmt_ms(sub_p95)} |",
    ]
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Format Grafana k6 --summary-export JSON as a Markdown table."
    )
    parser.add_argument(
        "--input",
        default=str(Path(__file__).resolve().parent / "last_summary.json"),
        help="Path to k6 summary JSON (default: load_tests/last_summary.json)",
    )
    args = parser.parse_args()

    summary_path = Path(args.input)
    if not summary_path.exists():
        print(
            f"Summary file not found: {summary_path}\n"
            "Run k6 first with:\n"
            '  k6 run --summary-trend-stats="avg,min,med,max,p(90),p(95),p(99)" '
            "--summary-export load_tests/last_summary.json load_tests/burst_10k.js"
        )
        return 1

    with summary_path.open("r", encoding="utf-8") as f:
        data = json.load(f)

    print(summarize_k6_json(data))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
