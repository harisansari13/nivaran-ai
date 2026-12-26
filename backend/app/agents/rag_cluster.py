"""Node 2 — Vector RAG (text-embedding-004 / RPC) & Geo-Temporal Incident Clustering."""

import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from app.config import get_settings
from app.database import DataStore, MockGrievanceHistory
from app.utils import TraceRecorder, cosine_similarity, embed_text, mask_pii

settings = get_settings()

CLOSED_STATUSES = {"RESOLVED", "AUTO_RESOLVED", "VERIFIED_RESOLVED", "CLOSED"}


def retrieve_similar_history(
    store: DataStore, query_embedding: List[float], top_k: int = 5
) -> List[Dict[str, Any]]:
    """Retrieve top-5 similar historical cases via Supabase RPC or local cosine fallback."""
    if store.using_supabase:
        try:
            rpc_rows = store.match_historical_rpc(query_embedding, match_count=top_k)
            if rpc_rows:
                return [
                    {
                        "grievance_id": r["grievance_id"],
                        "category": r.get("category", ""),
                        "subcategory": r.get("subcategory", ""),
                        "broad_location_taluka": r.get("broad_location_taluka", ""),
                        "status": r.get("status", ""),
                        "resolution_text": r.get("resolution_text") or "",
                        "resolution_actor": r.get("resolution_actor") or "",
                        "complaint_snippet": mask_pii(r.get("complaint_text") or "")[:180],
                        "similarity": round(float(r.get("similarity", 0.0)), 4),
                        "note": "Supporting precedent only (never overrides policy gate)",
                    }
                    for r in rpc_rows
                ]
        except Exception:
            pass

    # Local SQLAlchemy vector similarity scan
    rows = store.db.query(MockGrievanceHistory).all() if store.db else []
    scored = []
    for row in rows:
        vec = row.embedding if isinstance(row.embedding, list) else embed_text(row.complaint_text)
        sim = cosine_similarity(query_embedding, vec)
        scored.append((sim, row))
    scored.sort(key=lambda item: item[0], reverse=True)

    return [
        {
            "grievance_id": r.grievance_id,
            "category": r.category,
            "subcategory": r.subcategory,
            "broad_location_taluka": r.broad_location_taluka,
            "status": r.status,
            "resolution_text": r.resolution_text or "",
            "resolution_actor": r.resolution_actor or "",
            "complaint_snippet": mask_pii(r.complaint_text)[:180],
            "similarity": round(max(0.0, sim), 4),
            "note": "Supporting precedent only (never overrides policy gate)",
        }
        for sim, r in scored[:top_k]
    ]


def _parse_iso_dt(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def cluster_geo_temporal_incident(
    store: DataStore,
    current_grievance_id: str,
    query_embedding: List[float],
    category_id: str,
    taluka: str,
    ai_summary: str,
) -> tuple[str, List[Dict[str, Any]], bool]:
    """
    Check open grievances with same category_id & broad_location_taluka within last 7 days
    with cosine similarity >= 0.82. Links to existing incident_clusters or creates a new one.
    Never drops or silently merges individual grievance_id records.
    """
    cutoff = datetime.now(timezone.utc) - timedelta(days=settings.cluster_window_days)
    open_rows = store.list_grievances(category_id=category_id, taluka=taluka)

    best_match: Optional[Dict[str, Any]] = None
    best_sim = 0.0
    duplicate_candidates: List[Dict[str, Any]] = []

    for row in open_rows:
        if row["grievance_id"] == current_grievance_id:
            continue
        if (row.get("status") or "").upper() in CLOSED_STATUSES:
            continue

        sub_dt = _parse_iso_dt(row.get("submission_date"))
        if sub_dt and sub_dt < cutoff:
            continue

        row_vec = row.get("embedding")
        if not isinstance(row_vec, list):
            row_vec = embed_text(row.get("complaint_text") or row.get("ai_summary") or "")
        sim = cosine_similarity(query_embedding, row_vec)

        if sim >= settings.cluster_similarity_threshold:
            duplicate_candidates.append(
                {
                    "grievance_id": row["grievance_id"],
                    "incident_id": row.get("incident_id"),
                    "similarity": round(sim, 4),
                    "broad_location_taluka": row.get("broad_location_taluka"),
                    "status": row.get("status"),
                }
            )
            if sim > best_sim:
                best_sim = sim
                best_match = row

    if best_match and best_match.get("incident_id"):
        incident_id = best_match["incident_id"]
        existing_cluster = store.get_incident(incident_id)
        if existing_cluster:
            new_count = int(existing_cluster.get("ticket_count") or 1) + 1
            store.update_incident(
                incident_id,
                {"ticket_count": new_count, "status": existing_cluster.get("status") or "SUGGESTED"},
            )
            return incident_id, duplicate_candidates, True

    # Create a new incident_clusters entry (ticket_count = 1)
    incident_id = f"INC-{uuid.uuid4().hex[:8].upper()}"
    store.insert_incident(
        {
            "incident_id": incident_id,
            "root_summary": mask_pii(ai_summary)[:240],
            "category_id": category_id,
            "broad_location_taluka": taluka,
            "status": "SUGGESTED",
            "ticket_count": 1,
        }
    )
    return incident_id, duplicate_candidates, False


def rag_cluster_node(
    state: Dict[str, Any], store: DataStore, tracer: TraceRecorder
) -> Dict[str, Any]:
    """LangGraph Node 2 — Vector RAG & Geo-Temporal Clustering."""
    started = time.perf_counter()

    embed_input = (
        f"{state.get('category', '')} - {state.get('subcategory', '')} "
        f"({state.get('broad_location_taluka', '')}): {state.get('complaint_text', '')}"
    )
    query_embedding = embed_text(embed_input)

    similar_cases = retrieve_similar_history(store, query_embedding, top_k=5)
    retrieved_case_ids = [c["grievance_id"] for c in similar_cases]

    incident_id, duplicate_candidates, matched_existing = cluster_geo_temporal_incident(
        store=store,
        current_grievance_id=state["grievance_id"],
        query_embedding=query_embedding,
        category_id=state["category_id"],
        taluka=state["broad_location_taluka"],
        ai_summary=state["ai_summary"],
    )

    tracer.add_span(
        agent_name="rag_cluster_node",
        tool_action="match_historical_grievances_and_cluster",
        status="DUPLICATE_CLUSTER_LINKED" if matched_existing else "NEW_INCIDENT_CLUSTER",
        confidence=similar_cases[0]["similarity"] if similar_cases else 0.0,
        policy_rule="WORKFLOW_STEP_4_5_EVIDENCE_ONLY_ZERO_SILENT_DROPS",
        input_summary={
            "category_id": state["category_id"],
            "broad_location_taluka": state["broad_location_taluka"],
            "window_days": settings.cluster_window_days,
            "similarity_threshold": settings.cluster_similarity_threshold,
        },
        output_summary={
            "retrieved_case_ids": retrieved_case_ids,
            "incident_id": incident_id,
            "matched_existing_cluster": matched_existing,
            "duplicate_candidates_count": len(duplicate_candidates),
        },
        started_at=started,
    )

    return {
        **state,
        "embedding": query_embedding,
        "retrieved_case_ids": retrieved_case_ids,
        "retrieved_cases_preview": similar_cases,
        "incident_id": incident_id,
        "duplicate_candidates": duplicate_candidates,
        "matched_existing_cluster": matched_existing,
    }
