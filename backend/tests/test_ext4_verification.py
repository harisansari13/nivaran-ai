"""Offline verification tests for HackFusion 4.0 Extension 04 (Field Verification & Anti-Spoofing)."""

from __future__ import annotations

import io
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

from app.field_verification import (
    reset_ext4_store,
    save_uploaded_photo,
    verify_field_evidence,
)


def _make_scene_bytes(kind: str = "before", fmt: str = "JPEG") -> bytes:
    """Create distinct synthetic scenes with strong gradients/shapes for dHash tests."""
    img = Image.new("RGB", (320, 240), (240, 240, 240))
    draw = ImageDraw.Draw(img)
    if kind == "before":
        # Dark diagonal pipe leak scene
        draw.rectangle([0, 120, 320, 240], fill=(70, 80, 95))
        draw.rectangle([40, 135, 220, 210], fill=(20, 110, 190))
        draw.line([(0, 0), (320, 240)], fill=(30, 30, 30), width=14)
        draw.ellipse([230, 30, 295, 95], fill=(180, 50, 40))
    else:
        # Distinct bright clean repaired road scene
        draw.rectangle([0, 0, 320, 100], fill=(160, 215, 250))
        draw.rectangle([0, 100, 320, 240], fill=(185, 190, 195))
        for x in range(20, 300, 60):
            draw.rectangle([x, 165, x + 32, 178], fill=(250, 250, 250))
        draw.rectangle([10, 20, 80, 90], fill=(20, 150, 100))

    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


def _make_cropped_bytes(raw: bytes) -> bytes:
    img = Image.open(io.BytesIO(raw))
    w, h = img.size
    cropped = img.crop((int(w * 0.10), int(h * 0.10), int(w * 0.90), int(h * 0.90)))
    buf = io.BytesIO()
    cropped.save(buf, format="JPEG", quality=92)
    return buf.getvalue()


@pytest.fixture(autouse=True)
def _isolated_ext4_store(tmp_path: Path):
    reset_ext4_store(persist=False, uploads_dir=tmp_path / "uploads")
    yield
    reset_ext4_store(persist=False, uploads_dir=tmp_path / "uploads")


def test_distinct_before_and_after_photos_no_spoofing_and_advisory():
    gid = "GRV-EXT4-CLEAN-001"
    before = save_uploaded_photo(
        filename="before.jpg",
        content=_make_scene_bytes("before"),
        grievance_id=gid,
        role="before",
    )
    after = save_uploaded_photo(
        filename="after.jpg",
        content=_make_scene_bytes("after"),
        grievance_id=gid,
        role="after",
    )

    report = verify_field_evidence(
        grievance_id=gid,
        before_photo_id=before["photo_id"],
        after_photo_id=after["photo_id"],
    )

    assert report["ai_cannot_prove_alone"] is True
    assert report["suspicious"] == []
    assert any("scene change" in m.lower() or "difference" in m.lower() for m in report["matched"])
    assert "difference" in report["change_summary"].lower()


def test_reused_identical_and_cropped_photo_flagged_suspicious():
    gid = "GRV-EXT4-SPOOF-001"
    before_bytes = _make_scene_bytes("before")
    before = save_uploaded_photo(
        filename="before.jpg",
        content=before_bytes,
        grievance_id=gid,
        role="before",
    )

    # 1. Exact reused photo (identical SHA-256)
    reused = save_uploaded_photo(
        filename="reused_after.jpg",
        content=before_bytes,
        grievance_id=gid,
        role="after",
    )
    rep1 = verify_field_evidence(
        grievance_id=gid,
        before_photo_id=before["photo_id"],
        after_photo_id=reused["photo_id"],
    )
    assert rep1["verdict"] == "FLAGGED_FOR_HUMAN_REVIEW"
    assert rep1["recommended_status"] == "EVIDENCE_HUMAN_REVIEW"
    assert len(rep1["suspicious"]) >= 1
    assert "reused" in rep1["suspicious"][0].lower()

    # 2. Cropped copy of existing photo
    cropped = save_uploaded_photo(
        filename="cropped_after.jpg",
        content=_make_cropped_bytes(before_bytes),
        grievance_id=gid,
        role="after",
    )
    rep2 = verify_field_evidence(
        grievance_id=gid,
        before_photo_id=before["photo_id"],
        after_photo_id=cropped["photo_id"],
    )
    assert rep2["verdict"] == "FLAGGED_FOR_HUMAN_REVIEW"
    assert rep2["recommended_status"] == "EVIDENCE_HUMAN_REVIEW"
    assert any("crop" in s.lower() or "reused" in s.lower() or "near-identical" in s.lower() for s in rep2["suspicious"])


def test_missing_exif_timestamp_goes_to_uncertain_not_cheating():
    gid = "GRV-EXT4-NOEXIF-001"
    after = save_uploaded_photo(
        filename="clean_no_exif.png",
        content=_make_scene_bytes("after", fmt="PNG"),
        grievance_id=gid,
        role="after",
    )
    report = verify_field_evidence(
        grievance_id=gid,
        after_photo_id=after["photo_id"],
    )
    assert report["verdict"] == "NEEDS_MORE_EVIDENCE"
    assert report["suspicious"] == []
    assert any("missing exif capture timestamp" in u.lower() for u in report["uncertain"])
    assert any("does not prove tampering or cheating" in u.lower() for u in report["uncertain"])
