"""Tier 3 Precision Gate & Selective Prediction (TrustTier) for Zero-LLM high-precision workflows."""
from __future__ import annotations

import re
from typing import Any, Optional

from app.schemas.qa import LocalMediaQAReport
from app.schemas.release import CanonicalRelease, ExtractedField, TrustTier

ISRC_RE = re.compile(r"^[A-Z]{2}[A-Z0-9]{3}\d{7}$")
CREDIT_FIELDS = {"lyricist", "composer", "arranger", "producer", "mixer", "masterer", "remixer"}
TITLE_FIELDS = {"title_kr", "title_en"}
_URL_IN_TITLE_RE = re.compile(r"https?://|youtu\.be|soundcloud\.com", re.I)
_AUDIO_EXT_RE = re.compile(r"\.(wav|flac|mp3|m4a|aac)$", re.I)


def _flatten_value(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, list):
        return ", ".join(str(x).strip() for x in value if str(x).strip())
    return str(value).strip()


def run_field_sanity_checks(field_name: str, value: Any, context: dict[str, Any]) -> list[str]:
    """Domain invariants that block GREEN_AUTO when triggered."""
    warnings: list[str] = []
    text = _flatten_value(value)
    if not text:
        return ["empty_value"]

    if field_name in CREDIT_FIELDS:
        if len(text) > 80:
            warnings.append("credit_too_long_maybe_intro_or_lyrics")
        if "\n" in text and len(text.splitlines()) > 3:
            warnings.append("multiline_in_single_credit_field")

    elif field_name == "lyrics":
        lines = [ln for ln in text.splitlines() if ln.strip()]
        is_inst = bool(context.get("is_instrumental"))
        if not is_inst and text not in ("가사 없음", "가사없음"):
            if len(lines) < 4:
                warnings.append("lyrics_too_short")
            if lines and (sum(1 for ln in lines if ":" in ln or "：" in ln) / len(lines)) > 0.4:
                warnings.append("looks_like_credits_not_lyrics")

    elif field_name == "isrc":
        cleaned = re.sub(r"[\s-]", "", text).upper()
        if not ISRC_RE.match(cleaned):
            warnings.append("invalid_isrc_format")

    elif field_name in TITLE_FIELDS:
        if len(text) > 100:
            warnings.append("title_too_long")
        if _URL_IN_TITLE_RE.search(text):
            warnings.append("url_detected_in_title")
        if _AUDIO_EXT_RE.search(text):
            warnings.append("audio_extension_left_in_title")

    return warnings


def evaluate_field_trust(
    ef: ExtractedField[Any],
    field_name: str,
    context: dict[str, Any],
) -> tuple[TrustTier, list[str]]:
    """Classify an ExtractedField into GREEN_AUTO / YELLOW_CHECK / RED_MANUAL."""
    text = _flatten_value(ef.value)
    if ef.mode == "MISSING" or not text:
        return "red_manual", ["empty_or_missing"]

    warnings = run_field_sanity_checks(field_name, ef.value, context)
    if warnings:
        return "yellow_check", warnings

    if ef.mode == "EXPLICIT" and ef.confidence >= 0.90:
        return "green_auto", []

    if ef.confidence >= 0.98:
        return "green_auto", []

    if ef.confidence >= 0.60 or ef.mode == "INFERRED":
        return "yellow_check", ["inferred_or_medium_confidence"]

    return "red_manual", ["low_confidence"]


def resolve_column_trust_tier(source: str, confidence: float) -> TrustTier:
    """Assign TrustTier for a header-to-canonical mapping."""
    if source in ("FINGERPRINT", "USER_OVERRIDE"):
        return "green_auto"
    if source == "SYNONYM" and confidence >= 0.95:
        return "green_auto"
    if confidence >= 0.60:
        return "yellow_check"
    return "red_manual"


def apply_precision_gate(
    release: CanonicalRelease,
    media_report: Optional[LocalMediaQAReport] = None,
) -> CanonicalRelease:
    """Annotate all ExtractedFields on a CanonicalRelease with trust_tier & trust_warnings."""
    audio_count = len(media_report.audio_files) if media_report and media_report.audio_files else None
    track_count_mismatch = (
        audio_count is not None
        and audio_count > 0
        and len(release.tracks) > 0
        and len(release.tracks) != audio_count
    )

    album_fields = [
        "title_kr", "title_en", "primary_artists", "primary_artists_en",
        "album_type", "release_date", "release_time", "label_name", "label_name_en",
        "genre_primary", "genre_sub", "upc", "uci", "description", "artist_bio",
    ]
    for attr in album_fields:
        ef = getattr(release.album, attr, None)
        if isinstance(ef, ExtractedField):
            tier, warns = evaluate_field_trust(ef, attr, {})
            ef.trust_tier = tier
            ef.trust_warnings = warns

    track_fields = [
        "title_kr", "title_en", "version", "primary_artists",
        "featured_artists", "with_artists", "remixer",
        "lyricist", "composer", "arranger", "producer", "mixer", "masterer",
        "isrc", "uci", "lyrics", "audio_filename", "duration",
    ]
    for tr in release.tracks:
        ctx = {"is_instrumental": tr.is_instrumental}
        for attr in track_fields:
            ef = getattr(tr, attr, None)
            if isinstance(ef, ExtractedField):
                tier, warns = evaluate_field_trust(ef, attr, ctx)
                if attr == "title_kr" and track_count_mismatch:
                    warns = [*warns, f"track_count_mismatch(parsed={len(release.tracks)}, audio={audio_count})"]
                    if tier == "green_auto":
                        tier = "yellow_check"
                ef.trust_tier = tier
                ef.trust_warnings = warns

    return release
