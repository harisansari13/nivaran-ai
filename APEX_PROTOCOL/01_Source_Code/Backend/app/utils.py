"""Shared utilities: Gemini/fallback embeddings, PII redaction, GIS coords, and Langfuse tracer."""

import hashlib
import re
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

from app.config import get_settings
from app.database import get_genai_client

settings = get_settings()

# Broad Taluka centroids in Nanded District, Maharashtra (no personal/street coords)
NANDED_TALUKA_COORDS: Dict[str, Tuple[float, float]] = {
    "Nanded": (19.1383, 77.3210),
    "Ardhapur": (19.2869, 77.3728),
    "Mudkhed": (19.1670, 77.5150),
    "Bhokar": (19.2178, 77.6725),
    "Umri": (19.0480, 77.6690),
    "Loha": (18.9522, 77.1058),
    "Kandhar": (18.8878, 77.1972),
    "Mukhed": (18.7042, 77.3672),
    "Degloor": (18.5494, 77.5750),
    "Biloli": (18.7717, 77.7278),
    "Dharmabad": (18.8981, 77.8492),
    "Naigaon": (18.8831, 77.5072),
    "Hadgaon": (19.4936, 77.6611),
    "Himayatnagar": (19.3733, 77.9056),
    "Kinwat": (19.6225, 78.2036),
    "Mahoor": (19.8325, 77.9153),
}


def get_broad_taluka_coords(taluka: str, seed_text: str = "") -> Tuple[float, float]:
    """Return broad taluka centroid with tiny deterministic jitter so markers don't stack."""
    base = NANDED_TALUKA_COORDS.get((taluka or "").strip(), NANDED_TALUKA_COORDS["Nanded"])
    if not seed_text:
        return base
    digest = hashlib.md5(seed_text.encode("utf-8")).digest()
    lat_offset = ((digest[0] / 255.0) - 0.5) * 0.022
    lng_offset = ((digest[1] / 255.0) - 0.5) * 0.022
    return (round(base[0] + lat_offset, 5), round(base[1] + lng_offset, 5))


def mask_pii(text: str) -> str:
    """Redact Indian mobile numbers, Aadhaar-like 12-digit numbers, and emails from text."""
    if not text:
        return ""
    masked = re.sub(
        r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b", "[EMAIL_REDACTED]", text
    )
    # 12-digit Aadhaar-like numbers (ASCII or Devanagari, with optional spaces/hyphens)
    masked = re.sub(
        r"(?<![\d०-९])[\d०-९]{4}[-\s]?[\d०-९]{4}[-\s]?[\d०-९]{4}(?![\d०-९])",
        "[ID_REDACTED]",
        masked,
    )
    # Indian mobile numbers (+91 / 91 / 0 optional, 10 digits with optional spaces/hyphens)
    masked = re.sub(
        r"(?<![\d०-९])(?:\+?91[-\s]?|0)?[6-9६-९][\d०-९]{4}[-\s]?[\d०-९]{5}(?![\d०-९])",
        "[PHONE_REDACTED]",
        masked,
    )
    masked = re.sub(
        r"(?<![\d०-९])(?:\+?91[-\s]?|0)?[6-9६-९][\d०-९]{2}[-\s][\d०-९]{3}[-\s][\d०-९]{4}(?![\d०-९])",
        "[PHONE_REDACTED]",
        masked,
    )
    return masked


def sanitize_for_trace(obj: Any) -> Any:
    """Recursively mask PII strings and drop raw embeddings before logging to Langfuse."""
    if isinstance(obj, str):
        return mask_pii(obj)
    if isinstance(obj, list):
        if len(obj) > 32 and all(isinstance(x, (int, float)) for x in obj[:5]):
            return f"<vector dim={len(obj)}>"
        return [sanitize_for_trace(x) for x in obj]
    if isinstance(obj, dict):
        cleaned: Dict[str, Any] = {}
        for k, v in obj.items():
            if k in {"embedding", "audio_bytes", "raw_cot", "private_reasoning"}:
                continue
            cleaned[k] = sanitize_for_trace(v)
        return cleaned
    return obj


def _deterministic_hash_embedding(text: str, dim: int = 768) -> List[float]:
    """Deterministic multilingual character-trigram + word-hash dense embedding."""
    vec = np.zeros(dim, dtype=np.float32)
    normalized = re.sub(r"\s+", " ", (text or "").lower().strip())
    if not normalized:
        return vec.tolist()

    words = re.findall(r"[\w\u0900-\u097F]+", normalized)
    features: List[Tuple[str, float]] = [(f"w:{w}", 2.0) for w in words]
    padded = f" {normalized} "
    for i in range(max(0, len(padded) - 2)):
        features.append((f"c:{padded[i:i+3]}", 1.0))

    for feat, weight in features:
        h = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(h[:4], "little") % dim
        sign = 1.0 if (h[4] & 1) == 0 else -1.0
        vec[idx] += sign * weight

    norm = float(np.linalg.norm(vec))
    if norm > 0:
        vec = vec / norm
    return [round(float(x), 6) for x in vec]


_RESOLVED_EMBED_MODEL: Optional[str] = None


def deterministic_embed_text(text: str) -> List[float]:
    """Local 768-dim multilingual trigram+token vector (0ms, zero API calls)."""
    return _deterministic_hash_embedding(text, dim=settings.embedding_dim)


def embed_text(text: str) -> List[float]:
    """Embed text using Gemini Embeddings (768-dim) or deterministic fallback (also used in benchmark mock mode)."""
    global _RESOLVED_EMBED_MODEL
    live_settings = get_settings()
    dim = live_settings.embedding_dim
    client = None if live_settings.is_benchmark_mock else get_genai_client()
    if client is not None and text.strip():
        from google.genai import types

        if _RESOLVED_EMBED_MODEL:
            candidates = [_RESOLVED_EMBED_MODEL]
        else:
            candidates = list(dict.fromkeys([settings.gemini_embedding_model, "gemini-embedding-001"]))
        for model_name in candidates:
            try:
                resp = client.models.embed_content(
                    model=model_name,
                    contents=text,
                    config=types.EmbedContentConfig(output_dimensionality=dim),
                )
                values = [float(x) for x in resp.embeddings[0].values]
                if len(values) == dim:
                    _RESOLVED_EMBED_MODEL = model_name
                    arr = np.array(values, dtype=np.float32)
                    n = float(np.linalg.norm(arr))
                    if n > 0:
                        arr = arr / n
                    return [round(float(x), 6) for x in arr]
            except Exception:
                continue
    return _deterministic_hash_embedding(text, dim=dim)


def cosine_similarity(a: Optional[List[float]], b: Optional[List[float]]) -> float:
    """Compute cosine similarity between two embedding vectors."""
    if not a or not b or len(a) != len(b):
        return 0.0
    va = np.asarray(a, dtype=np.float32)
    vb = np.asarray(b, dtype=np.float32)
    denom = float(np.linalg.norm(va) * np.linalg.norm(vb))
    if denom <= 1e-12:
        return 0.0
    sim = float(np.dot(va, vb) / denom)
    return max(-1.0, min(1.0, round(sim, 4)))


class TraceRecorder:
    """Structured Langfuse v5 + local observability trace recorder (PII-safe, no CoT)."""

    def __init__(self, grievance_id: str, trace_name: str = "nivaran_grievance_pipeline"):
        self.grievance_id = grievance_id
        self.trace_name = trace_name
        self.spans: List[Dict[str, Any]] = []
        self._langfuse_client = None
        self._root_cm = None

        self.trace_id = uuid.uuid4().hex
        host = settings.langfuse_host.rstrip("/")
        if settings.langfuse_project_id.strip():
            self.langfuse_trace_url = (
                f"{host}/project/{settings.langfuse_project_id.strip()}/traces/{self.trace_id}"
            )
        else:
            self.langfuse_trace_url = f"{host}/traces/{self.trace_id}"

        live_settings = get_settings()
        if live_settings.langfuse_enabled and not live_settings.is_benchmark_mock:
            try:
                from langfuse import Langfuse

                self._langfuse_client = Langfuse(
                    public_key=settings.langfuse_public_key.strip(),
                    secret_key=settings.langfuse_secret_key.strip(),
                    host=host,
                )
                self.trace_id = self._langfuse_client.create_trace_id(seed=grievance_id)
                if settings.langfuse_project_id.strip():
                    self.langfuse_trace_url = (
                        f"{host}/project/{settings.langfuse_project_id.strip()}/traces/{self.trace_id}"
                    )
                else:
                    sdk_url = self._langfuse_client.get_trace_url(trace_id=self.trace_id)
                    self.langfuse_trace_url = sdk_url or f"{host}/traces/{self.trace_id}"
            except Exception:
                self._langfuse_client = None

    def get_langchain_callbacks(self) -> List[Any]:
        """Return Langfuse LangChain CallbackHandler when Langfuse is active."""
        live_settings = get_settings()
        if not live_settings.langfuse_enabled or live_settings.is_benchmark_mock:
            return []
        try:
            from langfuse.langchain import CallbackHandler

            handler = CallbackHandler()
            return [handler]
        except Exception:
            return []

    def add_span(
        self,
        agent_name: str,
        tool_action: str,
        status: str,
        confidence: Optional[float],
        policy_rule: str,
        input_summary: Dict[str, Any],
        output_summary: Dict[str, Any],
        started_at: float,
    ) -> None:
        duration_ms = round((time.perf_counter() - started_at) * 1000, 2)
        safe_in = sanitize_for_trace(input_summary)
        safe_out = sanitize_for_trace(output_summary)
        now_iso = datetime.now(timezone.utc).isoformat()

        span_record = {
            "span_id": f"sp-{len(self.spans) + 1:02d}",
            "agent": agent_name,
            "tool_action": tool_action,
            "status": status,
            "confidence": confidence,
            "policy_rule": policy_rule,
            "input_summary": safe_in,
            "output_summary": safe_out,
            "duration_ms": duration_ms,
            "timestamp": now_iso,
        }
        self.spans.append(span_record)

        if self._langfuse_client is not None:
            try:
                with self._langfuse_client.start_as_current_observation(
                    trace_context={"trace_id": self.trace_id},
                    name=agent_name,
                    as_type="agent",
                    input=safe_in,
                    output=safe_out,
                    metadata={
                        "grievance_id": self.grievance_id,
                        "tool_action": tool_action,
                        "status": status,
                        "confidence": confidence,
                        "policy_rule": policy_rule,
                        "duration_ms": duration_ms,
                        "timestamp": now_iso,
                    },
                ):
                    try:
                        self._langfuse_client.set_current_trace_as_public()
                    except Exception:
                        pass
            except Exception:
                pass

    def flush(self) -> Tuple[str, str, List[Dict[str, Any]]]:
        if self._langfuse_client is not None:
            try:
                self._langfuse_client.flush()
            except Exception:
                pass
        return self.trace_id, self.langfuse_trace_url, self.spans
