"""Dataset routes: /api/categories, /api/departments, and live /api/datasets/upload."""

import os
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.agents.action_agent import record_audit_entry
from app.database import get_db, get_store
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


@router.get("/categories")
def list_categories(db: Session = Depends(get_db)):
    """List all grievance_category_master rows with department metadata."""
    store = get_store(db)
    cats = store.list_categories()
    depts = {d["department_id"]: d["department_name"] for d in store.list_departments()}
    enriched = [
        {
            **c,
            "responsible_department_name": depts.get(
                c["responsible_department_id"], c["responsible_department_id"]
            ),
        }
        for c in cats
    ]
    return {
        "count": len(enriched),
        "note": "sla_days are demonstration SLA values for HackFusion 4.0.",
        "categories": enriched,
    }


@router.get("/departments")
def list_departments(db: Session = Depends(get_db)):
    """List all department_directory rows."""
    store = get_store(db)
    depts = store.list_departments()
    return {
        "count": len(depts),
        "note": "Demo routing channels & mock_webhook_ids only.",
        "departments": depts,
    }


@router.post("/datasets/upload")
async def upload_dataset_csv(
    dataset_type: Literal["departments", "categories", "history"] = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Accept dynamic CSV uploads to refresh departments, categories, or history live."""
    raw_bytes = await file.read()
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
        actor="HUMAN_OFFICER",
        model_or_agent="csv_upload_endpoint",
        confidence=1.0,
        tool_or_action=f"upload_csv:{dataset_type}",
        policy_rule_applied="WORKFLOW_STEP_1_DYNAMIC_DATASET_REFRESH",
        reasoning=f"Validated and ingested {count} rows into {dataset_type} from {file.filename}.",
    )

    return {
        "status": "ok",
        "dataset_type": dataset_type,
        "filename": file.filename,
        "rows_ingested": count,
    }
