from __future__ import annotations

import re

from app.qa.helpers import (
    clean_lyrics,
    detect_placeholder,
    strip_emoji_and_control_chars,
)
from app.schemas.release import CanonicalRelease, ExtractedField
from app.schemas.sheet import AutoFixItem


def _compact_preview(text: str, max_len: int = 120) -> str:
    compact = re.sub(r"\s+", " ", text).strip()
    if len(compact) <= max_len:
        return compact
    return compact[: max_len - 3] + "..."


def _sanitize_title_field(
    fld: ExtractedField[str],
    field_key: str,
    label: str,
    fixes: list[AutoFixItem],
) -> None:
    val = fld.value
    if not val or not isinstance(val, str):
        return
    cleaned, _ = strip_emoji_and_control_chars(val)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    if cleaned != val:
        if fld.original_value is None:
            fld.original_value = val
        fld.value = cleaned
        fixes.append(
            AutoFixItem(
                rule_id="TTL-01",
                field_key=field_key,
                label=label,
                before=_compact_preview(val),
                after=_compact_preview(cleaned),
            )
        )


def _clear_placeholder_field(
    fld: ExtractedField[str],
    field_key: str,
    label: str,
    fixes: list[AutoFixItem],
) -> None:
    val = fld.value
    if not val or not isinstance(val, str):
        return
    if detect_placeholder(val):
        if fld.original_value is None:
            fld.original_value = val
        fld.value = None
        fld.mode = "MISSING"
        fixes.append(
            AutoFixItem(
                rule_id="COD-01",
                field_key=field_key,
                label=label,
                before=_compact_preview(val),
                after="(안내 문구 제거 · 공란 처리)",
            )
        )


def auto_sanitize_release(release: CanonicalRelease) -> list[AutoFixItem]:
    """0-click mechanical normalization after memo parsing.

    Cleans lyrics section headers & trailing punctuation (LYR-02/LYR-03),
    title control chars / emojis / excess whitespace (TTL-01),
    and residual template placeholders (COD-01) before QA runs so the user
    only sees high-signal decisions in the issue queue.
    """
    fixes: list[AutoFixItem] = []

    # AI가 영문 제목을 title_en에만 넣은 경우 → 기본 표기(title_kr)에도 채워 빈 칸이 남지 않게 함
    def _fill_kr_from_en(kr: ExtractedField[str], en: ExtractedField[str], key: str, label: str) -> None:
        if (kr.value or "").strip() or not (en.value or "").strip():
            return
        kr.value = en.value
        kr.mode = "INFERRED"
        kr.confidence = min(en.confidence or 0.7, 0.8)
        kr.source_quote = en.source_quote
        kr.char_start, kr.char_end = en.char_start, en.char_end
        fixes.append(
            AutoFixItem(
                rule_id="TTL-AUTO",
                field_key=key,
                label=label,
                before="(공란)",
                after=_compact_preview(en.value or ""),
            )
        )

    _fill_kr_from_en(release.album.title_kr, release.album.title_en, "album.title_kr", "앨범명: 영문 제목을 기본 표기로 사용")
    for idx, tr in enumerate(release.tracks):
        _fill_kr_from_en(
            tr.title_kr, tr.title_en, f"tracks[{idx}].title_kr", f"트랙 {tr.track_no} 공란 곡명: 영문 제목을 기본 표기로 사용"
        )
    _sanitize_title_field(release.album.title_kr, "album.title_kr", "앨범명 표기 자동 정리", fixes)
    _sanitize_title_field(release.album.title_en, "album.title_en", "영문 앨범명 표기 자동 정리", fixes)
    _clear_placeholder_field(release.album.upc, "album.upc", "앨범 UPC 안내문구 제거", fixes)
    _clear_placeholder_field(release.album.album_code, "album.album_code", "앨범코드 안내문구 제거", fixes)

    for idx, tr in enumerate(release.tracks):
        _sanitize_title_field(
            tr.title_kr,
            f"tracks[{idx}].title_kr",
            f"트랙 {tr.track_no} 곡명 공백/특수문자 정리",
            fixes,
        )
        _sanitize_title_field(
            tr.title_en,
            f"tracks[{idx}].title_en",
            f"트랙 {tr.track_no} 영문 곡명 공백/특수문자 정리",
            fixes,
        )
        _sanitize_title_field(
            tr.version,
            f"tracks[{idx}].version",
            f"트랙 {tr.track_no} 버전 표기 정리",
            fixes,
        )
        _clear_placeholder_field(
            tr.isrc,
            f"tracks[{idx}].isrc",
            f"트랙 {tr.track_no} ISRC 안내문구 제거",
            fixes,
        )
        _clear_placeholder_field(
            tr.track_code,
            f"tracks[{idx}].track_code",
            f"트랙 {tr.track_no} 트랙코드 안내문구 제거",
            fixes,
        )
        _clear_placeholder_field(
            tr.remarks,
            f"tracks[{idx}].remarks",
            f"트랙 {tr.track_no} 비고 안내문구 제거",
            fixes,
        )

        # Prod by X만 적힌 트랙은 프로듀서를 작곡·편곡(INFERRED)으로 자동 연결해 CRD-01 오탐 방지
        if tr.producer.value:
            if not tr.composer.value:
                tr.composer.value = list(tr.producer.value)
                tr.composer.mode = "INFERRED"
                tr.composer.confidence = min(tr.producer.confidence or 0.8, 0.85)
                tr.composer.source_quote = tr.producer.source_quote
                tr.composer.char_start = tr.producer.char_start
                tr.composer.char_end = tr.producer.char_end
                fixes.append(
                    AutoFixItem(
                        rule_id="CRD-AUTO",
                        field_key=f"tracks[{idx}].composer",
                        label=f"트랙 {tr.track_no} 작곡가 자동 연결 (Prod by 기준)",
                        before="(공란)",
                        after=", ".join(tr.producer.value),
                    )
                )
            if not tr.arranger.value:
                tr.arranger.value = list(tr.producer.value)
                tr.arranger.mode = "INFERRED"
                tr.arranger.confidence = min(tr.producer.confidence or 0.8, 0.85)
                tr.arranger.source_quote = tr.producer.source_quote
                tr.arranger.char_start = tr.producer.char_start
                tr.arranger.char_end = tr.producer.char_end

        lyrics_val = tr.lyrics.value
        if lyrics_val and lyrics_val.strip() != "가사 없음":
            cleaned_lyrics, changes = clean_lyrics(lyrics_val)
            if cleaned_lyrics != lyrics_val:
                if tr.lyrics.original_value is None:
                    tr.lyrics.original_value = lyrics_val
                tr.lyrics.value = cleaned_lyrics
                change_desc = ", ".join(changes) if changes else "문장부호/줄바꿈 정리"
                fixes.append(
                    AutoFixItem(
                        rule_id="LYR-AUTO",
                        field_key=f"tracks[{idx}].lyrics",
                        label=f"트랙 {tr.track_no} 가사 자동 정리 ({change_desc})",
                        before=_compact_preview(lyrics_val),
                        after=_compact_preview(cleaned_lyrics),
                    )
                )

    return fixes
