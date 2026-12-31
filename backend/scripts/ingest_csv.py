"""CSV validation, Supabase / DB batch ingestion, and Gemini 768-dim embedding pipeline."""

import argparse
import io
import logging
import os
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

import pandas as pd
from dotenv import load_dotenv

# Ensure backend/ is on sys.path when executed as `python scripts/ingest_csv.py`
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy.orm import Session

from app.database import (
    CategoryMaster,
    DepartmentDirectory,
    MockGrievanceHistory,
    SessionLocal,
    init_db,
)
from app.utils import deterministic_embed_text as fallback_embed_text

load_dotenv(BACKEND_DIR / ".env")

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("nivaran.ingest")

BATCH_SIZE = 50
EMBEDDING_MODEL = os.getenv("GEMINI_EMBEDDING_MODEL", "text-embedding-004")
EMBEDDING_FALLBACK_MODEL = "gemini-embedding-001"
EMBEDDING_DIM = 768

REQUIRED_COLUMNS: Dict[str, List[str]] = {
    "department_directory": [
        "department_id",
        "department_name",
        "service_scope",
        "jurisdiction_type",
        "jurisdiction_mapping",
        "contact_email_demo",
        "contact_channel",
        "mock_webhook_id",
    ],
    "grievance_category_master": [
        "category_id",
        "category",
        "subcategory",
        "responsible_department_id",
        "default_assignee",
        "sla_days",
        "sensitive",
        "identity_hiding",
        "default_priority",
        "auto_resolution_allowed",
    ],
    "mock_grievance_history": [
        "grievance_id",
        "complaint_text",
        "category_id",
        "category",
        "subcategory",
        "department_id",
        "broad_location_taluka",
        "broad_location_locality",
        "submission_date",
        "resolution_date",
        "status",
        "resolution_text",
        "citizen_feedback",
        "priority",
        "sla_days",
        "sensitive",
        "identity_hiding",
        "resolution_actor",
        "ai_auto_closed",
    ],
}

PK_COLUMNS: Dict[str, str] = {
    "department_directory": "department_id",
    "grievance_category_master": "category_id",
    "mock_grievance_history": "grievance_id",
}


def normalize_bool(value: Any, field_name: str, row_num: int) -> bool:
    """Normalize diverse CSV boolean representations into strict Python bool."""
    if pd.isna(value):
        return False
    if isinstance(value, bool):
        return value
    s = str(value).strip().lower()
    if s in {"true", "1", "yes", "y", "t"}:
        return True
    if s in {"false", "0", "no", "n", "f", ""}:
        return False
    raise ValueError(f"Row {row_num}: invalid boolean value {value!r} for '{field_name}'.")


def normalize_int(value: Any, field_name: str, row_num: int) -> int:
    """Cast numeric CSV field to positive integer."""
    if pd.isna(value) or str(value).strip() == "":
        raise ValueError(f"Row {row_num}: missing integer value for '{field_name}'.")
    try:
        parsed = int(float(str(value).strip()))
    except (TypeError, ValueError) as exc:
        raise ValueError(
            f"Row {row_num}: invalid integer {value!r} for '{field_name}'."
        ) from exc
    if parsed <= 0:
        raise ValueError(f"Row {row_num}: '{field_name}' must be > 0 (got {parsed}).")
    return parsed


def normalize_optional_text(value: Any) -> Optional[str]:
    """Convert NaN or blank strings to None, otherwise stripped text."""
    if pd.isna(value):
        return None
    text = str(value).strip()
    return text if text and text.lower() != "nan" else None


def normalize_timestamp(value: Any, field_name: str, row_num: int) -> Optional[str]:
    """Convert NaN/blank timestamps (e.g. open resolution_date) to None, else ISO-8601 UTC."""
    if pd.isna(value):
        return None
    raw = str(value).strip()
    if not raw or raw.lower() in {"nan", "nat", "null", "none"}:
        return None
    try:
        ts = pd.to_datetime(raw, utc=True)
    except Exception as exc:
        raise ValueError(
            f"Row {row_num}: invalid timestamp {raw!r} for '{field_name}'."
        ) from exc
    if pd.isna(ts):
        return None
    return ts.isoformat()


def read_and_validate_dataframe(source: Path | str, table_name: str) -> pd.DataFrame:
    """Read CSV via pandas, check required columns, and enforce unique non-null PKs."""
    if isinstance(source, Path):
        if not source.exists():
            raise FileNotFoundError(f"Required CSV file not found: {source}")
        df = pd.read_csv(source, dtype=str, keep_default_na=True)
    else:
        df = pd.read_csv(io.StringIO(source.lstrip("\ufeff")), dtype=str, keep_default_na=True)

    df.columns = [str(c).strip() for c in df.columns]
    missing = [col for col in REQUIRED_COLUMNS[table_name] if col not in df.columns]
    if missing:
        raise ValueError(
            f"Dataset '{table_name}' is missing required column(s): {missing}"
        )

    pk_col = PK_COLUMNS[table_name]
    if df[pk_col].isna().any() or (df[pk_col].astype(str).str.strip() == "").any():
        raise ValueError(f"Dataset '{table_name}' contains empty '{pk_col}' values.")

    df[pk_col] = df[pk_col].astype(str).str.strip()
    dups = df[df.duplicated(subset=[pk_col], keep=False)][pk_col].unique().tolist()
    if dups:
        raise ValueError(
            f"Dataset '{table_name}' contains duplicate primary keys in '{pk_col}': {dups[:10]}"
        )
    return df


def prepare_department_records(df: pd.DataFrame) -> List[Dict[str, Any]]:
    """Transform validated department_directory DataFrame into clean DB records."""
    records: List[Dict[str, Any]] = []
    for idx, row in enumerate(df.to_dict(orient="records"), start=2):
        dept_name = normalize_optional_text(row.get("department_name"))
        if not dept_name:
            raise ValueError(f"department_directory row {idx}: 'department_name' cannot be empty.")
        records.append(
            {
                "department_id": str(row["department_id"]).strip(),
                "department_name": dept_name,
                "service_scope": normalize_optional_text(row.get("service_scope")) or "",
                "jurisdiction_type": normalize_optional_text(row.get("jurisdiction_type")) or "",
                "jurisdiction_mapping": normalize_optional_text(row.get("jurisdiction_mapping")) or "",
                "contact_email_demo": normalize_optional_text(row.get("contact_email_demo")) or "",
                "contact_channel": normalize_optional_text(row.get("contact_channel")) or "",
                "mock_webhook_id": normalize_optional_text(row.get("mock_webhook_id")) or "",
            }
        )
    return records


def prepare_category_records(
    df: pd.DataFrame, valid_dept_ids: Optional[set[str]] = None
) -> List[Dict[str, Any]]:
    """Transform validated grievance_category_master DataFrame into clean DB records."""
    records: List[Dict[str, Any]] = []
    for idx, row in enumerate(df.to_dict(orient="records"), start=2):
        cat_name = normalize_optional_text(row.get("category"))
        if not cat_name:
            raise ValueError(f"grievance_category_master row {idx}: 'category' cannot be empty.")
        dept_id = normalize_optional_text(row.get("responsible_department_id"))
        if not dept_id:
            raise ValueError(
                f"grievance_category_master row {idx}: 'responsible_department_id' cannot be empty."
            )
        if valid_dept_ids is not None and dept_id not in valid_dept_ids:
            raise ValueError(
                f"grievance_category_master row {idx}: responsible_department_id '{dept_id}' "
                "does not exist in department_directory."
            )
        records.append(
            {
                "category_id": str(row["category_id"]).strip(),
                "category": cat_name,
                "subcategory": normalize_optional_text(row.get("subcategory")) or "",
                "responsible_department_id": dept_id,
                "default_assignee": normalize_optional_text(row.get("default_assignee")) or "",
                "sla_days": normalize_int(row.get("sla_days"), "sla_days", idx),
                "sensitive": normalize_bool(row.get("sensitive"), "sensitive", idx),
                "identity_hiding": normalize_bool(row.get("identity_hiding"), "identity_hiding", idx),
                "default_priority": normalize_optional_text(row.get("default_priority")) or "Medium",
                "auto_resolution_allowed": normalize_bool(
                    row.get("auto_resolution_allowed"), "auto_resolution_allowed", idx
                ),
            }
        )
    return records


def build_embedding_input(rec: Dict[str, Any]) -> str:
    """Format canonical RAG embedding prompt string."""
    return (
        f"{rec.get('category', '')} - {rec.get('subcategory', '')} "
        f"({rec.get('broad_location_taluka', '')}): {rec.get('complaint_text', '')}"
    )


_ACTIVE_EMBEDDING_MODEL: Optional[str] = None
_GEMINI_QUOTA_EXHAUSTED: bool = False


def generate_embeddings_batch(
    texts: List[str],
    genai_client: Any = None,
    max_retries: int = 2,
) -> List[List[float]]:
    """Generate 768-dim vectors via google-genai in batch; immediately switch to local fallback on 429."""
    global _ACTIVE_EMBEDDING_MODEL, _GEMINI_QUOTA_EXHAUSTED
    if not texts:
        return []
    if genai_client is None or _GEMINI_QUOTA_EXHAUSTED:
        return [fallback_embed_text(t) for t in texts]

    from google.genai import types

    models_to_try = list(dict.fromkeys([EMBEDDING_MODEL, EMBEDDING_FALLBACK_MODEL]))
    last_exc: Optional[Exception] = None
    for model_name in models_to_try:
        for attempt in range(1, max_retries + 1):
            try:
                response = genai_client.models.embed_content(
                    model=model_name,
                    contents=texts,
                    config=types.EmbedContentConfig(output_dimensionality=EMBEDDING_DIM),
                )
                vectors = [[float(x) for x in emb.values] for emb in response.embeddings]
                if len(vectors) != len(texts) or any(len(v) != EMBEDDING_DIM for v in vectors):
                    raise ValueError(f"Expected {len(texts)} x {EMBEDDING_DIM}-dim embeddings.")
                return vectors
            except Exception as exc:
                err_str = str(exc)
                if "429" in err_str or "RESOURCE_EXHAUSTED" in err_str:
                    _GEMINI_QUOTA_EXHAUSTED = True
                    logger.warning(
                        "Gemini embedding returned 429 RESOURCE_EXHAUSTED; switching immediately to local deterministic 768-dim fallback for all remaining batches."
                    )
                    return [fallback_embed_text(t) for t in texts]
                if "404" in err_str or "NOT_FOUND" in err_str:
                    logger.warning(
                        "Embedding model '%s' returned 404/NOT_FOUND; switching to fallback model.",
                        model_name,
                    )
                    break
                wait_s = min(4.0, float(attempt))
                logger.warning(
                    "Gemini batch embedding (%s) attempt %d/%d failed (%s). Retrying in %.1fs...",
                    model_name,
                    attempt,
                    max_retries,
                    exc,
                    wait_s,
                )
                time.sleep(wait_s)

    _GEMINI_QUOTA_EXHAUSTED = True
    logger.warning(
        "Gemini embedding failed after retries; switching to local 768-dim deterministic vectors for remaining batches."
    )
    return [fallback_embed_text(t) for t in texts]


def prepare_history_records(
    df: pd.DataFrame,
    valid_cat_ids: Optional[set[str]] = None,
    valid_dept_ids: Optional[set[str]] = None,
    compute_embeddings: bool = True,
    gemini_api_key: str = "",
) -> List[Dict[str, Any]]:
    """Validate mock_grievance_history, normalize fields, and generate 768-dim embeddings."""
    genai_client = None
    if compute_embeddings and gemini_api_key.strip():
        from google import genai

        genai_client = genai.Client(api_key=gemini_api_key.strip())
        logger.info("Generating %d-dim embeddings via Google GenAI...", EMBEDDING_DIM)
    elif compute_embeddings:
        logger.info(
            "GEMINI_API_KEY not set — using deterministic local %d-dim embedding fallback.",
            EMBEDDING_DIM,
        )

    total = len(df)
    records: List[Dict[str, Any]] = []
    for idx, row in enumerate(df.to_dict(orient="records"), start=2):
        complaint_text = normalize_optional_text(row.get("complaint_text"))
        if not complaint_text:
            raise ValueError(f"mock_grievance_history row {idx}: 'complaint_text' cannot be empty.")

        cat_id = normalize_optional_text(row.get("category_id"))
        dept_id = normalize_optional_text(row.get("department_id"))
        if not cat_id or (valid_cat_ids is not None and cat_id not in valid_cat_ids):
            raise ValueError(
                f"mock_grievance_history row {idx}: unknown category_id '{cat_id}'."
            )
        if not dept_id or (valid_dept_ids is not None and dept_id not in valid_dept_ids):
            raise ValueError(
                f"mock_grievance_history row {idx}: unknown department_id '{dept_id}'."
            )

        records.append(
            {
                "grievance_id": str(row["grievance_id"]).strip(),
                "complaint_text": complaint_text,
                "category_id": cat_id,
                "category": normalize_optional_text(row.get("category")) or "",
                "subcategory": normalize_optional_text(row.get("subcategory")) or "",
                "department_id": dept_id,
                "broad_location_taluka": normalize_optional_text(row.get("broad_location_taluka")) or "",
                "broad_location_locality": normalize_optional_text(row.get("broad_location_locality")) or "",
                "submission_date": normalize_timestamp(row.get("submission_date"), "submission_date", idx),
                "resolution_date": normalize_timestamp(row.get("resolution_date"), "resolution_date", idx),
                "status": normalize_optional_text(row.get("status")) or "Open",
                "resolution_text": normalize_optional_text(row.get("resolution_text")),
                "citizen_feedback": normalize_optional_text(row.get("citizen_feedback")),
                "priority": normalize_optional_text(row.get("priority")) or "Medium",
                "sla_days": normalize_int(row.get("sla_days"), "sla_days", idx),
                "sensitive": normalize_bool(row.get("sensitive"), "sensitive", idx),
                "identity_hiding": normalize_bool(row.get("identity_hiding"), "identity_hiding", idx),
                "resolution_actor": normalize_optional_text(row.get("resolution_actor")),
                "ai_auto_closed": normalize_bool(row.get("ai_auto_closed"), "ai_auto_closed", idx),
                "embedding": None,
            }
        )

    if compute_embeddings:
        done = 0
        for batch in chunk_records(records, BATCH_SIZE):
            prompts = [build_embedding_input(r) for r in batch]
            vectors = generate_embeddings_batch(prompts, genai_client=genai_client)
            for r, vec in zip(batch, vectors):
                r["embedding"] = vec
            done += len(batch)
            logger.info("Embedded %d / %d historical grievance records", done, total)

    return records


def chunk_records(items: Sequence[Dict[str, Any]], size: int = BATCH_SIZE) -> List[List[Dict[str, Any]]]:
    return [list(items[i : i + size]) for i in range(0, len(items), size)]


def upsert_supabase_batches(
    supabase_client: Any,
    table_name: str,
    records: List[Dict[str, Any]],
    on_conflict: str,
) -> int:
    """Upsert records into Supabase table in batches of 50."""
    batches = chunk_records(records, BATCH_SIZE)
    for b_idx, batch in enumerate(batches, start=1):
        supabase_client.table(table_name).upsert(batch, on_conflict=on_conflict).execute()
        logger.info(
            "Upserted %s batch %d/%d (%d rows)",
            table_name,
            b_idx,
            len(batches),
            len(batch),
        )
    return len(records)


def upsert_sqlalchemy_batches(
    db: Session,
    model_cls: Any,
    records: List[Dict[str, Any]],
) -> int:
    """Upsert records into local SQLAlchemy session in batches of 50."""
    for batch in chunk_records(records, BATCH_SIZE):
        for rec in batch:
            item = dict(rec)
            # Local SQLite model stores submission_date/resolution_date as YYYY-MM-DD strings
            if model_cls is MockGrievanceHistory:
                if item.get("submission_date"):
                    item["submission_date"] = item["submission_date"][:10]
                if item.get("resolution_date"):
                    item["resolution_date"] = item["resolution_date"][:10]
            db.merge(model_cls(**item))
        db.commit()
    return len(records)


# ---------------------------------------------------------------------------
# FastAPI Upload Route & Startup Seeder Helpers (SQLAlchemy + CSV text)
# ---------------------------------------------------------------------------

def ingest_departments_csv(csv_text: str, db: Session) -> int:
    df = read_and_validate_dataframe(csv_text, "department_directory")
    records = prepare_department_records(df)
    return upsert_sqlalchemy_batches(db, DepartmentDirectory, records)


def ingest_categories_csv(csv_text: str, db: Session) -> int:
    df = read_and_validate_dataframe(csv_text, "grievance_category_master")
    valid_depts = {d[0] for d in db.query(DepartmentDirectory.department_id).all()}
    records = prepare_category_records(df, valid_dept_ids=valid_depts)
    return upsert_sqlalchemy_batches(db, CategoryMaster, records)


def ingest_history_csv(csv_text: str, db: Session, compute_embeddings: bool = True) -> int:
    df = read_and_validate_dataframe(csv_text, "mock_grievance_history")
    valid_depts = {d[0] for d in db.query(DepartmentDirectory.department_id).all()}
    valid_cats = {c[0] for c in db.query(CategoryMaster.category_id).all()}
    gemini_key = os.getenv("GEMINI_API_KEY", "")
    records = prepare_history_records(
        df,
        valid_cat_ids=valid_cats,
        valid_dept_ids=valid_depts,
        compute_embeddings=compute_embeddings,
        gemini_api_key=gemini_key,
    )
    return upsert_sqlalchemy_batches(db, MockGrievanceHistory, records)


def ingest_all_from_dir(
    data_dir: Path,
    db: Optional[Session] = None,
    compute_embeddings: bool = True,
    supabase_only: bool = False,
) -> Dict[str, Any]:
    """Validate all 3 CSVs, generate embeddings, and upsert into Supabase or local DB."""
    dept_path = data_dir / "department_directory.csv"
    cat_path = data_dir / "grievance_category_master.csv"
    hist_path = data_dir / "mock_grievance_history.csv"

    logger.info("Reading and validating CSV datasets from %s", data_dir)
    dept_df = read_and_validate_dataframe(dept_path, "department_directory")
    dept_records = prepare_department_records(dept_df)
    valid_dept_ids = {r["department_id"] for r in dept_records}

    cat_df = read_and_validate_dataframe(cat_path, "grievance_category_master")
    cat_records = prepare_category_records(cat_df, valid_dept_ids=valid_dept_ids)
    valid_cat_ids = {r["category_id"] for r in cat_records}

    hist_df = read_and_validate_dataframe(hist_path, "mock_grievance_history")
    gemini_key = os.getenv("GEMINI_API_KEY", "")
    hist_records = prepare_history_records(
        hist_df,
        valid_cat_ids=valid_cat_ids,
        valid_dept_ids=valid_dept_ids,
        compute_embeddings=compute_embeddings,
        gemini_api_key=gemini_key,
    )

    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    supabase_key = (
        os.getenv("SUPABASE_SERVICE_KEY", "").strip()
        or os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    )

    if supabase_url and supabase_key:
        from supabase import create_client

        logger.info("Connecting to Supabase at %s for batch upsert...", supabase_url)
        client = create_client(supabase_url, supabase_key)
        d_cnt = upsert_supabase_batches(client, "department_directory", dept_records, "department_id")
        c_cnt = upsert_supabase_batches(client, "grievance_category_master", cat_records, "category_id")
        h_cnt = upsert_supabase_batches(client, "mock_grievance_history", hist_records, "grievance_id")
        target = "supabase"
    elif supabase_only:
        raise RuntimeError(
            "SUPABASE_URL and SUPABASE_SERVICE_KEY must be set in backend/.env for Supabase ingestion."
        )
    else:
        logger.info(
            "SUPABASE_URL / SUPABASE_SERVICE_KEY not set — upserting batches into local SQLAlchemy DB."
        )
        own_session = db is None
        if own_session:
            init_db()
            db = SessionLocal()
        try:
            d_cnt = upsert_sqlalchemy_batches(db, DepartmentDirectory, dept_records)
            c_cnt = upsert_sqlalchemy_batches(db, CategoryMaster, cat_records)
            h_cnt = upsert_sqlalchemy_batches(db, MockGrievanceHistory, hist_records)
        finally:
            if own_session:
                db.close()
        target = "local_sqlalchemy"

    return {
        "target": target,
        "departments_loaded": d_cnt,
        "categories_loaded": c_cnt,
        "history_loaded": h_cnt,
    }


def ensure_seeded(db: Session, *, compute_embeddings: bool = False) -> Optional[Dict[str, Any]]:
    """Auto-seed local DB from backend/data if tables are empty on first startup."""
    # A previous interrupted seed can leave only a few rows behind. Treat that
    # as incomplete so every fresh/fallback boot restores the complete catalog.
    dept_ids = {row[0] for row in db.query(DepartmentDirectory.department_id).all()}
    cat_ids = {row[0] for row in db.query(CategoryMaster.category_id).all()}
    has_depts = len(dept_ids) == 20 and {"D001", "D020"}.issubset(dept_ids)
    has_cats = len(cat_ids) == 30 and {"C001", "C009", "C030"}.issubset(cat_ids)
    has_hist = db.query(MockGrievanceHistory).count() >= 100
    if has_depts and has_cats and has_hist:
        return None
    # Repair legacy local catalogs (older builds used CAT-* identifiers) without
    # touching citizen grievances or governance records.
    if not has_cats:
        db.query(CategoryMaster).filter(
            ~CategoryMaster.category_id.in_({f"C{i:03d}" for i in range(1, 31)})
        ).delete(synchronize_session=False)
    if not has_depts:
        db.query(DepartmentDirectory).filter(
            ~DepartmentDirectory.department_id.in_({f"D{i:03d}" for i in range(1, 21)})
        )\
            .delete(synchronize_session=False)
    db.commit()
    # Startup must not depend on a reachable LLM. Embeddings can be generated by
    # the explicit ingest command; runtime RAG already has a deterministic local fallback.
    return ingest_all_from_dir(BACKEND_DIR / "data", db=db, compute_embeddings=compute_embeddings)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Validate CSV datasets, generate 768-dim embeddings, and upsert into Supabase."
    )
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=BACKEND_DIR / "data",
        help="Directory containing the 3 official CSV files (default: backend/data/).",
    )
    parser.add_argument(
        "--skip-embeddings",
        action="store_true",
        help="Skip embedding generation (useful for quick schema validation).",
    )
    parser.add_argument(
        "--supabase-only",
        action="store_true",
        help="Fail instead of falling back to local DB if SUPABASE_URL/SUPABASE_SERVICE_KEY are missing.",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    summary = ingest_all_from_dir(
        data_dir=args.data_dir.resolve(),
        compute_embeddings=not args.skip_embeddings,
        supabase_only=args.supabase_only,
    )
    print("CSV Ingestion Complete:", summary)
