from __future__ import annotations

import math
import re
from collections import Counter
from functools import lru_cache
from typing import Optional

from app.dictionaries.synonyms import COLUMN_SYNONYMS, normalize_header

try:
    from rapidfuzz import fuzz as _rf_fuzz
    _HAS_RAPIDFUZZ = True
except ImportError:
    _rf_fuzz = None
    _HAS_RAPIDFUZZ = False

_SENSITIVE_PII_KEYWORDS = (
    "주민등록번호",
    "계좌번호",
    "통장",
    "예금주",
    "은행",
    "주소",
    "휴대폰",
    "핸드폰",
    "생년월일",
    "사업자등록번호",
    "이메일",
)

_EN_MARKER_RE = re.compile(r"(영문|영어|\benglish\b|\(en\)|_en\b)", re.I)
_KR_CHAR_RE = re.compile(r"[가-힣]")
_COMPACT_STRIP_RE = re.compile(r"[^0-9a-z가-힣]+")


def _compact(text: str) -> str:
    norm = normalize_header(text)
    norm = norm.replace("피쳐", "피처").replace("타이틀곡", "타이틀").replace("넘버", "번호")
    return _COMPACT_STRIP_RE.sub("", norm)


def _char_ngrams(compact_text: str) -> Counter[str]:
    if not compact_text:
        return Counter()
    padded = f"^{compact_text}$"
    counts: Counter[str] = Counter()
    n = len(padded)
    for size in (2, 3):
        if n >= size:
            for i in range(n - size + 1):
                counts[f"{size}:{padded[i : i + size]}"] += 1.0
    return counts


@lru_cache(maxsize=1)
def _build_ngram_index() -> tuple[
    dict[str, float],
    list[tuple[str, str, str, dict[str, float], float]],
    dict[str, tuple[str, dict[str, float], float]],
]:
    """
    Build IDF weights, per-synonym normalized TF-IDF vectors, and per-canonical-key centroid vectors.
    """
    syn_docs: list[tuple[str, str, str, Counter[str]]] = []
    key_grams: dict[str, Counter[str]] = {}
    key_level: dict[str, str] = {}
    df: Counter[str] = Counter()

    for canonical_key, info in COLUMN_SYNONYMS.items():
        level = str(info["level"])
        key_level[canonical_key] = level
        agg = key_grams.setdefault(canonical_key, Counter())
        for label in list(info["kr"]) + list(info["en"]):
            comp = _compact(label)
            if len(comp) < 2:
                continue
            grams = _char_ngrams(comp)
            syn_docs.append((canonical_key, level, comp, grams))
            agg.update(grams)
            for g in grams:
                df[g] += 1

    total_docs = max(1, len(syn_docs))
    idf: dict[str, float] = {
        g: math.log((total_docs + 1.0) / (cnt + 1.0)) + 1.0
        for g, cnt in df.items()
    }

    def to_unit_vec(counts: Counter[str]) -> tuple[dict[str, float], float]:
        vec = {g: float(c) * idf.get(g, 1.0) for g, c in counts.items()}
        norm_sq = sum(v * v for v in vec.values())
        return vec, math.sqrt(norm_sq) if norm_sq > 0 else 1.0

    syn_vectors: list[tuple[str, str, str, dict[str, float], float]] = []
    for canonical_key, level, comp, grams in syn_docs:
        vec, mag = to_unit_vec(grams)
        syn_vectors.append((canonical_key, level, comp, vec, mag))

    key_centroids: dict[str, tuple[str, dict[str, float], float]] = {}
    for canonical_key, counts in key_grams.items():
        vec, mag = to_unit_vec(counts)
        key_centroids[canonical_key] = (key_level[canonical_key], vec, mag)

    return idf, syn_vectors, key_centroids


def _cosine_sim(
    q_vec: dict[str, float],
    q_mag: float,
    t_vec: dict[str, float],
    t_mag: float,
) -> float:
    if q_mag <= 0 or t_mag <= 0:
        return 0.0
    dot = 0.0
    for g, qv in q_vec.items():
        tv = t_vec.get(g)
        if tv is not None:
            dot += qv * tv
    return dot / (q_mag * t_mag)


def match_header_char_ngram(
    text: str,
    allow_levels: Optional[set[str]] = None,
    prefer_level: Optional[str] = None,
    threshold: float = 0.54,
) -> Optional[tuple[str, str, float]]:
    """
    Zero-LLM offline header matcher using character 2/3-gram TF-IDF cosine similarity.
    Returns (canonical_key, level, confidence) or None.
    """
    allowed = allow_levels if allow_levels is not None else {"album", "track"}
    norm = normalize_header(text)
    if not norm or len(norm) > 30 or norm.isdigit():
        return None
    if any(pii in norm for pii in _SENSITIVE_PII_KEYWORDS):
        return None

    comp = _compact(text)
    if len(comp) < 2:
        return None

    has_en_marker = bool(_EN_MARKER_RE.search(norm))
    has_kr_chars = bool(_KR_CHAR_RE.search(comp))

    idf, syn_vectors, key_centroids = _build_ngram_index()
    q_grams = _char_ngrams(comp)
    q_vec = {g: float(c) * idf.get(g, 1.0) for g, c in q_grams.items()}
    q_mag = math.sqrt(sum(v * v for v in q_vec.values()))
    if q_mag <= 0:
        return None

    best_per_key: dict[str, tuple[str, float, str]] = {}
    for canonical_key, level, syn_comp, t_vec, t_mag in syn_vectors:
        if level not in allowed:
            continue
        # Reject weak 2-char synonyms against much longer unrelated words (e.g., "메모" vs "임의메모란")
        if len(syn_comp) <= 2 and len(comp) >= 4:
            continue
        # Language polarity guard
        if has_en_marker and canonical_key.endswith("_kr"):
            continue
        if has_kr_chars and not has_en_marker and canonical_key.endswith("_en"):
            continue

        sim = _cosine_sim(q_vec, q_mag, t_vec, t_mag)
        if (
            _HAS_RAPIDFUZZ
            and _rf_fuzz is not None
            and sim >= 0.25
            and len(comp) >= 2
            and len(syn_comp) >= 2
            and min(len(comp), len(syn_comp)) / max(len(comp), len(syn_comp)) >= 0.45
        ):
            rf_sim = _rf_fuzz.WRatio(comp, syn_comp) / 100.0
            sim = max(sim, 0.55 * sim + 0.45 * rf_sim)
        prev = best_per_key.get(canonical_key)
        if prev is None or sim > prev[1]:
            best_per_key[canonical_key] = (level, sim, syn_comp)

    best_key: Optional[str] = None
    best_lvl: Optional[str] = None
    best_score = 0.0
    for canonical_key, (level, max_syn_sim, _) in best_per_key.items():
        _, c_vec, c_mag = key_centroids[canonical_key]
        cent_sim = _cosine_sim(q_vec, q_mag, c_vec, c_mag)
        score = 0.88 * max_syn_sim + 0.12 * cent_sim
        if prefer_level and level == prefer_level:
            score += 0.03
        if score > best_score:
            best_score = score
            best_key = canonical_key
            best_lvl = level

    if best_key and best_lvl and best_score >= threshold:
        return best_key, best_lvl, round(min(0.84, best_score), 3)
    return None
