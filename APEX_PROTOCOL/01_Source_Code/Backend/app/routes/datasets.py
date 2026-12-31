"""Dataset routes: /api/categories, /api/departments, and live ADMIN-only /api/datasets/upload."""

import asyncio
import os
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from sqlalchemy.orm import Session

from app.agents.action_agent import record_audit_entry
from app.cache import (
    CACHE_KEY_CATEGORIES,
    CACHE_KEY_DEPARTMENTS,
    cache_get_json,
    cache_set_json,
    invalidate_grievance_caches,
)
from app.database import get_db, get_store
from app.security import AuthenticatedUser, limiter, require_roles, settings
from scripts.ingest_csv import (
    ingest_categories_csv,
    ingest_departments_csv,
    ingest_history_csv,
    prepare_category_records,
    prepare_department_records,
    prepare_history_records,
    read_and_validate_dataframe,
    upsert_supabase_batches,
)

router = APIRouter(prefix="/api", tags=["Datasets"])

MAX_CSV_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB


@router.get("/categories")
@limiter.limit(settings.rate_limit_default)
async def list_categories(request: Request, db: Session = Depends(get_db)):
    """List all grievance_category_master rows with department metadata (cached 300s)."""
    cached = await cache_get_json(CACHE_KEY_CATEGORIES)
    if cached is not None:
        return cached

    store = get_store(db)
    cats, departments = await asyncio.gather(
        asyncio.to_thread(store.list_categories),
        asyncio.to_thread(store.list_departments),
    )
    depts = {d["department_id"]: d["department_name"] for d in departments}
    enriched = [
        {
            **c,
            "responsible_department_name": depts.get(
                c["responsible_department_id"], c["responsible_department_id"]
            ),
        }
        for c in cats
    ]
    payload = {
        "count": len(enriched),
        "note": "sla_days are demonstration SLA values for HackFusion 4.0.",
        "categories": enriched,
    }
    await cache_set_json(CACHE_KEY_CATEGORIES, payload, ttl_seconds=settings.redis_cache_ttl_metadata)
    return payload


@router.get("/departments")
@limiter.limit(settings.rate_limit_default)
async def list_departments(request: Request, db: Session = Depends(get_db)):
    """List all department_directory rows (cached 300s)."""
    cached = await cache_get_json(CACHE_KEY_DEPARTMENTS)
    if cached is not None:
        return cached

    store = get_store(db)
    depts = await asyncio.to_thread(store.list_departments)
    payload = {
        "count": len(depts),
        "note": "Demo routing channels & mock_webhook_ids only.",
        "departments": depts,
    }
    await cache_set_json(CACHE_KEY_DEPARTMENTS, payload, ttl_seconds=settings.redis_cache_ttl_metadata)
    return payload


@router.post("/datasets/upload")
@limiter.limit(settings.rate_limit_upload)
async def upload_dataset_csv(
    request: Request,
    dataset_type: Literal["departments", "categories", "history"] = Form(...),
    file: UploadFile = File(...),
    current_user: AuthenticatedUser = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    """Admin-only CSV upload endpoint with extension, 5 MB size, and schema validation."""
    filename = (file.filename or "").strip()
    if not filename.lower().endswith(".csv"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only .csv dataset files are allowed.",
        )

    raw_bytes = await file.read(MAX_CSV_UPLOAD_BYTES + 1)
    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded CSV file is empty.",
        )
    if len(raw_bytes) > MAX_CSV_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="CSV file exceeds maximum allowed size of 5 MB.",
        )

    try:
        csv_text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        csv_text = raw_bytes.decode("latin-1")

    store = get_store(db)
    try:
        if store.using_supabase:
            if dataset_type == "departments":
                df = read_and_validate_dataframe(csv_text, "department_directory")
                recs = prepare_department_records(df)
                count = upsert_supabase_batches(store.sb, "department_directory", recs, "department_id")
            elif dataset_type == "categories":
                df = read_and_validate_dataframe(csv_text, "grievance_category_master")
                valid_depts = {d["department_id"] for d in store.list_departments()}
                recs = prepare_category_records(df, valid_dept_ids=valid_depts)
                count = upsert_supabase_batches(store.sb, "grievance_category_master", recs, "category_id")
            else:
                df = read_and_validate_dataframe(csv_text, "mock_grievance_history")
                valid_depts = {d["department_id"] for d in store.list_departments()}
                valid_cats = {c["category_id"] for c in store.list_categories()}
                recs = prepare_history_records(
                    df,
                    valid_cat_ids=valid_cats,
                    valid_dept_ids=valid_depts,
                    compute_embeddings=True,
                    gemini_api_key=os.getenv("GEMINI_API_KEY", ""),
                )
                count = upsert_supabase_batches(store.sb, "mock_grievance_history", recs, "grievance_id")
        else:
            if dataset_type == "departments":
                count = ingest_departments_csv(csv_text, db)
            elif dataset_type == "categories":
                count = ingest_categories_csv(csv_text, db)
            else:
                count = ingest_history_csv(csv_text, db, compute_embeddings=True)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    record_audit_entry(
        store=store,
        grievance_id=None,
        actor="ADMIN",
        model_or_agent=f"{current_user.name} <{current_user.email}>",
        confidence=1.0,
        tool_or_action=f"upload_csv:{dataset_type}",
        policy_rule_applied="RBAC_ADMIN_DYNAMIC_DATASET_REFRESH",
        reasoning=f"Admin {current_user.email} validated and ingested {count} rows into {dataset_type} from {filename}.",
    )

    await invalidate_grievance_caches(include_metadata=True)

    return {
        "status": "ok",
        "dataset_type": dataset_type,
        "filename": filename,
        "rows_ingested": count,
    }
