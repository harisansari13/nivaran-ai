"""FastAPI routes for Extension 04: Field Verification & Anti-Spoofing."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db, get_store
from app.field_verification import (
    get_ticket_evidence,
    save_uploaded_photo,
    verify_field_evidence,
)

router = APIRouter(tags=["Extension 04 Field Verification"])


class VerifyEvidenceRequest(BaseModel):
    after_photo_id: str
    before_photo_id: Optional[str] = None
    expected_lat: Optional[float] = None
    expected_lon: Optional[float] = None


@router.post("/api/media/upload")
async def api_upload_media(
    file: UploadFile = File(...),
    grievance_id: Optional[str] = Form(default=None),
    role: str = Form(default="evidence"),
):
    """Upload a `.jpg/.jpeg/.png/.webp` photo (max 5 MB) for before/after verification."""
    content = await file.read()
    try:
        result = save_uploaded_photo(
            filename=file.filename or "upload.jpg",
            content=content,
            grievance_id=grievance_id,
            role=role,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return result


@router.get("/api/grievances/{ticket_id}/evidence")
def api_get_evidence(ticket_id: str):
    """Return uploaded before/after photos and latest verification report for a grievance."""
    return get_ticket_evidence(ticket_id)


@router.post("/api/grievances/{ticket_id}/verify-evidence")
def api_verify_evidence(
    ticket_id: str,
    req: VerifyEvidenceRequest,
    db: Session = Depends(get_db),
):
    """Verify field repair evidence (EXIF, SHA-256 reuse, cropped copy, before/after diff)."""
    store = get_store(db)
    grv = store.get_grievance(ticket_id)
    created_at = str((grv or {}).get("created_at") or (grv or {}).get("submission_date") or "") or None
    try:
        report = verify_field_evidence(
            grievance_id=ticket_id,
            after_photo_id=req.after_photo_id,
            before_photo_id=req.before_photo_id,
            complaint_created_at=created_at,
            expected_lat=req.expected_lat,
            expected_lon=req.expected_lon,
            store=store,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return report
