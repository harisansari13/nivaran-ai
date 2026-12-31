"""Extension 04: Field Verification & Anti-Spoofing Engine.

Features:
- Safe local image storage (`backend/uploads/`) for `.jpg/.jpeg/.png/.webp` up to 5 MB.
- EXIF extraction (`DateTimeOriginal` and GPS lat/lon) via Pillow.
- Exact SHA-256 hash + perceptual difference hash (dHash) + cropped sub-region matching
  against all previously uploaded photos (including the same ticket's before-photo).
- Critical nuance: missing EXIF metadata or unclear/blurry images go strictly to
  `uncertain` ("request additional evidence; does NOT prove tampering or cheating").
- Structured 3-bucket output: `matched`, `suspicious`, `uncertain` with
  `ai_cannot_prove_alone: True`.
"""

from __future__ import annotations

import hashlib
import io
import json
import math
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from PIL import ExifTags, Image, ImageChops, ImageStat

BASE_DIR = Path(__file__).resolve().parent.parent
UPLOADS_DIR = BASE_DIR / "uploads"
DATA_DIR = BASE_DIR / "data"
STORE_FILE = DATA_DIR / "ext4_media_store.json"

ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
MAX_PHOTO_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_IMAGE_DIMENSION = 10000
Image.MAX_IMAGE_PIXELS = 25_000_000

_LOCK = threading.RLock()
_MEDIA_INDEX: Dict[str, Dict[str, Any]] = {}
_REPORTS_BY_TICKET: Dict[str, Dict[str, Any]] = {}
_PERSISTENCE_ENABLED = True


def _load_from_disk() -> None:
    if not _PERSISTENCE_ENABLED or not STORE_FILE.exists():
        return
    try:
        raw = json.loads(STORE_FILE.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            _MEDIA_INDEX.clear()
            _MEDIA_INDEX.update(raw.get("media", {}))
            _REPORTS_BY_TICKET.clear()
            _REPORTS_BY_TICKET.update(raw.get("reports", {}))
    except Exception:
        pass


def _save_to_disk() -> None:
    if not _PERSISTENCE_ENABLED:
        return
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        STORE_FILE.write_text(
            json.dumps({"media": _MEDIA_INDEX, "reports": _REPORTS_BY_TICKET}, indent=2),
            encoding="utf-8",
        )
    except Exception:
        pass


def reset_ext4_store(*, persist: bool = True, uploads_dir: Optional[Path] = None) -> None:
    """Reset media & report store (for isolated pytest runs)."""
    global _PERSISTENCE_ENABLED, UPLOADS_DIR
    with _LOCK:
        _PERSISTENCE_ENABLED = persist
        _MEDIA_INDEX.clear()
        _REPORTS_BY_TICKET.clear()
        if uploads_dir is not None:
            UPLOADS_DIR = uploads_dir
        if persist and STORE_FILE.exists():
            _save_to_disk()


_load_from_disk()


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.asin(math.sqrt(min(1.0, a))), 3)


def _dms_to_deg(dms: Any, ref: str) -> Optional[float]:
    try:
        vals = [float(x) for x in dms]
        if len(vals) != 3:
            return None
        deg = vals[0] + vals[1] / 60.0 + vals[2] / 3600.0
        if str(ref).upper() in {"S", "W"}:
            deg = -deg
        return round(deg, 6)
    except Exception:
        return None


def extract_exif_summary(img: Image.Image) -> Dict[str, Any]:
    """Extract capture timestamp and GPS coordinates if present."""
    summary: Dict[str, Any] = {
        "has_exif": False,
        "datetime_original": None,
        "lat": None,
        "lon": None,
    }
    try:
        exif = img.getexif()
        if not exif:
            return summary
        tag_map = {ExifTags.TAGS.get(k, str(k)): v for k, v in exif.items()}
        summary["has_exif"] = bool(tag_map)

        raw_dt = tag_map.get("DateTimeOriginal") or tag_map.get("DateTime")
        if raw_dt:
            dt_str = str(raw_dt).strip()
            try:
                parsed = datetime.strptime(dt_str, "%Y:%m:%d %H:%M:%S").replace(tzinfo=timezone.utc)
                summary["datetime_original"] = parsed.isoformat()
            except ValueError:
                summary["datetime_original"] = dt_str

        gps_info = tag_map.get("GPSInfo")
        if isinstance(gps_info, dict):
            gps_named = {ExifTags.GPSTAGS.get(k, str(k)): v for k, v in gps_info.items()}
            lat = _dms_to_deg(gps_named.get("GPSLatitude"), gps_named.get("GPSLatitudeRef", "N"))
            lon = _dms_to_deg(gps_named.get("GPSLongitude"), gps_named.get("GPSLongitudeRef", "E"))
            if lat is not None and lon is not None:
                summary["lat"] = lat
                summary["lon"] = lon
    except Exception:
        pass
    return summary


def compute_dhash(img: Image.Image, hash_size: int = 8) -> str:
    """Compute a 64-bit perceptual difference hash (hex string)."""
    gray = img.convert("L").resize((hash_size + 1, hash_size), Image.Resampling.LANCZOS)
    pixels = list(gray.getdata())
    bits = []
    width = hash_size + 1
    for row in range(hash_size):
        row_start = row * width
        for col in range(hash_size):
            bits.append("1" if pixels[row_start + col] < pixels[row_start + col + 1] else "0")
    return f"{int(''.join(bits), 2):016x}"


def _hamming_distance(h1: str, h2: str) -> int:
    try:
        return bin(int(h1, 16) ^ int(h2, 16)).count("1")
    except Exception:
        return 64


def _crop_signature_hashes(img: Image.Image) -> List[str]:
    """Compute dHashes on center & overlapping sub-regions to catch cropped copies."""
    w, h = img.size
    boxes = [
        (int(w * 0.10), int(h * 0.10), int(w * 0.90), int(h * 0.90)),
        (int(w * 0.15), int(h * 0.15), int(w * 0.85), int(h * 0.85)),
        (0, 0, int(w * 0.80), int(h * 0.80)),
        (int(w * 0.20), int(h * 0.20), w, h),
    ]
    hashes: List[str] = []
    for box in boxes:
        if box[2] - box[0] >= 16 and box[3] - box[1] >= 16:
            hashes.append(compute_dhash(img.crop(box)))
    return hashes


def _clarity_stats(img: Image.Image) -> Tuple[float, float]:
    """Return (mean_brightness, contrast_stddev) for image clarity checks."""
    gray = img.convert("L").resize((128, 128), Image.Resampling.BILINEAR)
    stat = ImageStat.Stat(gray)
    return float(stat.mean[0]), float(stat.stddev[0])


def save_uploaded_photo(
    *,
    filename: str,
    content: bytes,
    grievance_id: Optional[str] = None,
    role: str = "evidence",
) -> Dict[str, Any]:
    """Validate and store an uploaded photo, indexing SHA-256, dHash, crop hashes, and EXIF."""
    ext = Path(filename or "").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(f"Unsupported file type '{ext}'. Allowed: {sorted(ALLOWED_EXTENSIONS)}")
    if not content:
        raise ValueError("Uploaded photo file is empty.")
    if len(content) > MAX_PHOTO_BYTES:
        raise ValueError("Uploaded photo exceeds 5 MB limit.")

    try:
        img = Image.open(io.BytesIO(content))
        img.verify()
        img = Image.open(io.BytesIO(content))
        img.load()
    except Exception as exc:
        raise ValueError(f"Invalid image file: {exc}") from exc
    if img.format.lower() not in {"jpeg", "png", "webp"}:
        raise ValueError("Image MIME/magic bytes do not match an allowed JPEG, PNG, or WEBP file.")
    if img.width > MAX_IMAGE_DIMENSION or img.height > MAX_IMAGE_DIMENSION:
        raise ValueError("Image dimensions exceed the 10000x10000 safety limit.")

    sha256 = hashlib.sha256(content).hexdigest()
    dhash = compute_dhash(img)
    crop_hashes = _crop_signature_hashes(img)
    exif_summary = extract_exif_summary(img)
    brightness, contrast = _clarity_stats(img)

    photo_id = f"PHO-{uuid.uuid4().hex[:8].upper()}"
    stored_name = f"{photo_id}{ext}"
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    target_path = UPLOADS_DIR / stored_name
    target_path.write_bytes(content)

    record = {
        "photo_id": photo_id,
        "filename": stored_name,
        "url": f"/uploads/{stored_name}",
        "sha256": sha256,
        "dhash": dhash,
        "crop_hashes": crop_hashes,
        "width": img.size[0],
        "height": img.size[1],
        "brightness": round(brightness, 2),
        "contrast": round(contrast, 2),
        "exif_summary": exif_summary,
        "grievance_id": (grievance_id or "").strip() or None,
        "role": (role or "evidence").strip().lower(),
        "uploaded_at": datetime.now(timezone.utc).isoformat(),
    }

    with _LOCK:
        _MEDIA_INDEX[photo_id] = record
        _save_to_disk()

    return {
        "photo_id": photo_id,
        "url": record["url"],
        "sha256": sha256,
        "dhash": dhash,
        "exif_summary": exif_summary,
        "width": record["width"],
        "height": record["height"],
        "grievance_id": record["grievance_id"],
        "role": record["role"],
    }


def _parse_dt(ts: Optional[str]) -> Optional[datetime]:
    if not ts:
        return None
    for fmt in (None, "%Y:%m:%d %H:%M:%S"):
        try:
            if fmt is None:
                dt = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
                return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
            return datetime.strptime(str(ts), fmt).replace(tzinfo=timezone.utc)
        except Exception:
            continue
    return None


def _visual_diff_summary(before_path: Path, after_path: Path) -> Tuple[str, float]:
    """Compute a deterministic offline Pillow structural/color difference summary."""
    try:
        b = Image.open(before_path).convert("RGB").resize((160, 160), Image.Resampling.BILINEAR)
        a = Image.open(after_path).convert("RGB").resize((160, 160), Image.Resampling.BILINEAR)
        diff = ImageChops.difference(b, a)
        stat = ImageStat.Stat(diff)
        avg_diff = sum(stat.mean) / 3.0
        pct = min(100.0, round((avg_diff / 255.0) * 100.0 * 2.2, 1))
        if pct < 5.0:
            summary = f"Minimal visual difference detected (~{pct}% scene change) between before and after images."
        elif pct < 25.0:
            summary = f"Moderate visual difference detected (~{pct}% scene change) suggesting localized surface or repair activity."
        else:
            summary = f"Substantial visual difference detected (~{pct}% scene change) between before and after images."
        return summary, pct
    except Exception:
        return "Unable to compute visual comparison between provided images.", 0.0


def verify_field_evidence(
    *,
    grievance_id: str,
    after_photo_id: str,
    before_photo_id: Optional[str] = None,
    complaint_created_at: Optional[str] = None,
    expected_lat: Optional[float] = None,
    expected_lon: Optional[float] = None,
    store: Any = None,
) -> Dict[str, Any]:
    """Run EXIF, SHA-256 reuse, perceptual/cropped copy, and change verification."""
    with _LOCK:
        after = _MEDIA_INDEX.get(after_photo_id)
        if not after:
            raise FileNotFoundError(f"After photo '{after_photo_id}' not found.")
        before = _MEDIA_INDEX.get(before_photo_id) if before_photo_id else None
        other_photos = [
            dict(m) for mid, m in _MEDIA_INDEX.items() if mid != after_photo_id
        ]

    matched: List[str] = []
    suspicious: List[str] = []
    uncertain: List[str] = []
    gps_distance_km: Optional[float] = None
    matched_existing_photo_ref: Optional[str] = None

    # 1. Exact SHA-256 reuse & perceptual/cropped copy detection
    for other in other_photos:
        ref_label = other.get("grievance_id") or other.get("photo_id")
        if other.get("sha256") == after.get("sha256"):
            suspicious.append(f"Reused photograph detected — exact SHA-256 match with {ref_label} ({other['photo_id']}).")
            matched_existing_photo_ref = other["photo_id"]
            break
        dist = _hamming_distance(after.get("dhash", ""), other.get("dhash", ""))
        if dist <= 5:
            suspicious.append(
                f"Perceptually near-identical photo detected (dHash distance {dist}) — matches {ref_label} ({other['photo_id']})."
            )
            matched_existing_photo_ref = other["photo_id"]
            break
        # Check cropped sub-region signatures both ways
        crop_hit = any(
            _hamming_distance(after.get("dhash", ""), ch) <= 4
            for ch in (other.get("crop_hashes") or [])
        ) or any(
            _hamming_distance(ch, other.get("dhash", "")) <= 4
            for ch in (after.get("crop_hashes") or [])
        )
        if crop_hit:
            suspicious.append(
                f"Possible cropped or edited copy of an existing photo — overlaps {ref_label} ({other['photo_id']})."
            )
            matched_existing_photo_ref = other["photo_id"]
            break

    # 2. EXIF timestamp check (missing metadata -> uncertain, NEVER suspicious!)
    after_exif = after.get("exif_summary") or {}
    capture_dt = _parse_dt(after_exif.get("datetime_original"))
    filed_dt = _parse_dt(complaint_created_at)
    if capture_dt is None:
        uncertain.append(
            "Missing EXIF capture timestamp — request additional evidence; does NOT prove tampering or cheating."
        )
    elif filed_dt is not None and capture_dt < filed_dt:
        suspicious.append(
            f"EXIF timestamp ({capture_dt.isoformat()}) is earlier than complaint filing time ({filed_dt.isoformat()})."
        )
    else:
        matched.append(f"EXIF capture timestamp present ({capture_dt.isoformat()}).")

    # 3. GPS distance check (missing GPS -> uncertain, NEVER suspicious!)
    ref_lat = expected_lat
    ref_lon = expected_lon
    if (ref_lat is None or ref_lon is None) and before:
        b_exif = before.get("exif_summary") or {}
        ref_lat = b_exif.get("lat")
        ref_lon = b_exif.get("lon")

    if after_exif.get("lat") is not None and after_exif.get("lon") is not None:
        if ref_lat is not None and ref_lon is not None:
            gps_distance_km = _haversine_km(
                float(ref_lat),
                float(ref_lon),
                float(after_exif["lat"]),
                float(after_exif["lon"]),
            )
            if gps_distance_km > 2.0:
                suspicious.append(
                    f"GPS location mismatch: after-photo is {gps_distance_km} km away from expected site (> 2 km)."
                )
            else:
                matched.append(f"GPS location matches within {gps_distance_km} km of reported site.")
        else:
            matched.append("After-photo includes GPS coordinates (no reference GPS available to compare).")
    else:
        uncertain.append(
            "Missing GPS coordinates in photo metadata — request additional evidence; does NOT prove tampering or cheating."
        )

    # 4. Clarity / brightness check
    brightness = float(after.get("brightness", 128.0))
    contrast = float(after.get("contrast", 30.0))
    if brightness < 25.0 or brightness > 240.0 or contrast < 8.0:
        uncertain.append(
            "Image clarity or lighting is poor — request a clearer daylight photo; does NOT prove tampering or cheating."
        )
    else:
        matched.append("Image resolution and brightness appear clear for human review.")

    # 5. Before vs After structural/color comparison
    if before:
        before_path = UPLOADS_DIR / before["filename"]
        after_path = UPLOADS_DIR / after["filename"]
        change_summary, pct = _visual_diff_summary(before_path, after_path)
        if not suspicious and pct >= 5.0:
            matched.append(f"Distinct after-repair scene change detected (~{pct}% difference from before photo).")
    else:
        change_summary = (
            "No before-photo attached; after-photo checked for reuse, cropping, clarity, and EXIF metadata."
        )

    # 6. Verdict determination
    if suspicious:
        verdict = "FLAGGED_FOR_HUMAN_REVIEW"
        recommended_status = "EVIDENCE_HUMAN_REVIEW"
    elif uncertain:
        verdict = "NEEDS_MORE_EVIDENCE"
        recommended_status = "EVIDENCE_HUMAN_REVIEW"
    else:
        verdict = "PLAUSIBLE_NEEDS_CONFIRMATION"
        recommended_status = "HUMAN_REVIEW"

    report = {
        "grievance_id": grievance_id,
        "after_photo_id": after_photo_id,
        "before_photo_id": before_photo_id,
        "after_photo_url": after["url"],
        "before_photo_url": before["url"] if before else None,
        "verdict": verdict,
        "recommended_status": recommended_status,
        "ai_cannot_prove_alone": True,
        "advisory_note": "Advisory AI check only — an AI assessment alone cannot prove a repair happened. Human reviewer decision required.",
        "change_summary": change_summary,
        "matched": matched,
        "suspicious": suspicious,
        "uncertain": uncertain,
        "gps_distance_km": gps_distance_km,
        "matched_existing_photo_ref": matched_existing_photo_ref,
        "verified_at": datetime.now(timezone.utc).isoformat(),
    }

    with _LOCK:
        _REPORTS_BY_TICKET[grievance_id] = report
        _save_to_disk()

    if store is not None:
        try:
            from app.agents.action_agent import record_audit_entry

            record_audit_entry(
                store=store,
                grievance_id=grievance_id,
                actor="AI_SYSTEM",
                model_or_agent="ext4_field_verification",
                confidence=None,
                tool_or_action=f"evidence_verified_{verdict.lower()}",
                policy_rule_applied="EXT4_ANTI_SPOOFING_ADVISORY",
                reasoning=(
                    f"Verdict={verdict}; suspicious={len(suspicious)}; uncertain={len(uncertain)}; "
                    f"matched={len(matched)}. ai_cannot_prove_alone=True."
                ),
            )
        except Exception:
            pass

    return report


def get_ticket_evidence(grievance_id: str) -> Dict[str, Any]:
    """Return all uploaded media and the latest verification report for a grievance."""
    with _LOCK:
        photos = [
            {
                "photo_id": m["photo_id"],
                "url": m["url"],
                "role": m["role"],
                "exif_summary": m["exif_summary"],
                "uploaded_at": m["uploaded_at"],
            }
            for m in _MEDIA_INDEX.values()
            if m.get("grievance_id") == grievance_id
        ]
        report = _REPORTS_BY_TICKET.get(grievance_id)
    photos.sort(key=lambda x: x.get("uploaded_at", ""))
    return {"grievance_id": grievance_id, "photos": photos, "report": report}
