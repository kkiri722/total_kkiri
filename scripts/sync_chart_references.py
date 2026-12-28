"""Rate-limit-safe Apple Music chart reference collector & monthly aggregator.

Stores per-track 30s-preview relative balance metrics and 512-dim CLAP embeddings
in Supabase `public.chart_reference_tracks` (service_role only), then writes a
compact ~50KB monthly snapshot to `ai_backend/monthly_chart_benchmark.json`.

STRICT 30s-PREVIEW DISCIPLINE:
- NEVER overwrites full-track mastering `loudness` target, True Peak (-1.0 dBTP),
  or 16kHz+ absolute air floor with AAC chorus preview measurements.
- Uses ONLY relative pink-noise tonal balance (250Hz~14kHz), vocal-to-mud ratio,
  BPM/energy/danceability/valence medians, and 512-dim CLAP centroid vectors.

RATE-LIMIT SAFETY:
- Apple RSS spacing: >= 1.0s
- iTunes Lookup/Search spacing: >= 3.5s (~17 req/min, safely below ~20 req/min)
- Lookup batching: 40 track IDs per single HTTP request
- Exponential backoff on HTTP 403/429/5xx (10s -> 30s -> 60s), respects Retry-After
- Consecutive rate-limit circuit stop: preserves all already-collected tracks
- Resumable per-track Supabase upsert + temp audio unlink in `finally:`

Usage examples:
  python scripts/sync_chart_references.py --dry-run --mode seed
  python scripts/sync_chart_references.py --mode seed --target-per-genre 35
  python scripts/sync_chart_references.py --mode monthly
  python scripts/sync_chart_references.py --aggregate-only
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import math
import os
import re
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

KST = timezone(timedelta(hours=9))
ROOT_DIR = Path(__file__).resolve().parent.parent
AI_BACKEND_DIR = ROOT_DIR / "ai_backend"
BACKEND_DIR = ROOT_DIR / "backend"
SNAPSHOT_PATH = AI_BACKEND_DIR / "monthly_chart_benchmark.json"

USER_AGENT = "KKIRI-Chart-Reference-Sync/1.0 (+https://www.kkiriplug.com)"

CANONICAL_GENRES = (
    "k-pop",
    "pop",
    "hip-hop",
    "r-n-b",
    "rock",
    "edm",
    "indie",
    "acoustic",
    "jazz",
)

# Working Apple Music RSS v2 feeds (genre-filtered /songs/{id}.json endpoints return 404).
APPLE_GENRE_RSS_FEEDS: list[tuple[str, str, str]] = [
    ("kr", "all", "https://rss.marketingtools.apple.com/api/v2/kr/music/most-played/50/songs.json"),
    ("us", "all", "https://rss.marketingtools.apple.com/api/v2/us/music/most-played/50/songs.json"),
]

# Classic iTunes Genre Top Songs RSS feeds (embed 30s .m4a enclosure preview URLs directly).
CLASSIC_ITUNES_GENRE_RSS_FEEDS: list[tuple[str, str, str]] = [
    ("kr", "all", "https://itunes.apple.com/kr/rss/topsongs/limit=100/json"),
    ("us", "pop", "https://itunes.apple.com/us/rss/topsongs/limit=100/genre=14/json"),
    ("us", "hip-hop", "https://itunes.apple.com/us/rss/topsongs/limit=200/genre=18/json"),
    ("gb", "hip-hop", "https://itunes.apple.com/gb/rss/topsongs/limit=200/genre=18/json"),
    ("us", "r-n-b", "https://itunes.apple.com/us/rss/topsongs/limit=200/genre=15/json"),
    ("gb", "r-n-b", "https://itunes.apple.com/gb/rss/topsongs/limit=200/genre=15/json"),
    ("us", "rock", "https://itunes.apple.com/us/rss/topsongs/limit=200/genre=21/json"),
    ("jp", "rock", "https://itunes.apple.com/jp/rss/topsongs/limit=100/genre=21/json"),
    ("gb", "rock", "https://itunes.apple.com/gb/rss/topsongs/limit=200/genre=21/json"),
    ("us", "edm", "https://itunes.apple.com/us/rss/topsongs/limit=100/genre=17/json"),
    ("us", "indie", "https://itunes.apple.com/us/rss/topsongs/limit=100/genre=20/json"),
    ("gb", "indie", "https://itunes.apple.com/gb/rss/topsongs/limit=100/genre=20/json"),
    ("us", "acoustic", "https://itunes.apple.com/us/rss/topsongs/limit=100/genre=10/json"),
    ("gb", "acoustic", "https://itunes.apple.com/gb/rss/topsongs/limit=100/genre=10/json"),
    ("us", "jazz", "https://itunes.apple.com/us/rss/topsongs/limit=200/genre=11/json"),
    ("jp", "jazz", "https://itunes.apple.com/jp/rss/topsongs/limit=100/genre=11/json"),
    ("gb", "jazz", "https://itunes.apple.com/gb/rss/topsongs/limit=200/genre=11/json"),
]

# Clean genre search terms (no hardcoded year in query — filtered strictly by release_date >= 24m).
ITUNES_SEED_QUERIES: dict[str, list[tuple[str, str]]] = {
    "k-pop": [("kr", "k-pop"), ("kr", "케이팝"), ("kr", "아이돌")],
    "pop": [("us", "pop"), ("us", "pop hits")],
    "hip-hop": [("kr", "hip hop"), ("us", "rap"), ("us", "hip-hop rap")],
    "r-n-b": [("kr", "r&b"), ("us", "r&b"), ("us", "soul"), ("us", "contemporary r&b")],
    "rock": [("kr", "rock band"), ("kr", "밴드"), ("us", "rock"), ("us", "alternative rock")],
    "edm": [("us", "dance electronic"), ("us", "house music")],
    "indie": [("kr", "indie"), ("us", "indie"), ("us", "indie pop")],
    "acoustic": [("kr", "acoustic"), ("us", "acoustic"), ("us", "singer songwriter")],
    "jazz": [("us", "jazz"), ("us", "modern jazz"), ("us", "smooth jazz")],
}

DEFAULT_CHART_DNA: dict[str, dict[str, float]] = {
    "k-pop": {"bpm": 122.0, "loudness": -6.8, "energy": 0.78, "danceability": 0.74, "valence": 0.62},
    "pop": {"bpm": 118.0, "loudness": -7.2, "energy": 0.74, "danceability": 0.72, "valence": 0.58},
    "hip-hop": {"bpm": 96.0, "loudness": -7.5, "energy": 0.71, "danceability": 0.81, "valence": 0.48},
    "r-n-b": {"bpm": 92.0, "loudness": -8.4, "energy": 0.58, "danceability": 0.68, "valence": 0.45},
    "rock": {"bpm": 132.0, "loudness": -6.5, "energy": 0.84, "danceability": 0.54, "valence": 0.52},
    "edm": {"bpm": 128.0, "loudness": -6.0, "energy": 0.88, "danceability": 0.82, "valence": 0.60},
    "indie": {"bpm": 110.0, "loudness": -9.2, "energy": 0.60, "danceability": 0.62, "valence": 0.50},
    "acoustic": {"bpm": 98.0, "loudness": -11.5, "energy": 0.42, "danceability": 0.52, "valence": 0.48},
    "jazz": {"bpm": 105.0, "loudness": -13.0, "energy": 0.40, "danceability": 0.56, "valence": 0.55},
}

_RELATIVE_TONAL_KEYS = (
    "sub_20_80_db",
    "low_mid_250_500_db",
    "hi_mid_2000_6000_db",
    "air_6000_14000_db",
)

_SEASONAL_NOISE_RE = re.compile(
    r"(christmas|xmas|carol|jingle\s*bells?|santa\s+claus|silent\s+night|"
    r"캐럴|캐롤|크리스마스|산타|lullaby|white\s*noise|brown\s*noise|pink\s*noise|"
    r"rain\s*sounds?|sleep\s*music|빗소리|백색소음|수면음악|\basmr\b|\bkaraoke\b|반주\s*전용)",
    re.IGNORECASE,
)

_STRIP_SUFFIX_RE = re.compile(
    r"[\(\[\{]\s*(?:feat\.?|ft\.?|featuring|with|remaster(?:ed)?(?:\s*\d{4})?|"
    r"acoustic|live|inst\.?|instrumental|radio\s*edit|clean|explicit|deluxe|"
    r"single\s*version|album\s*version|bonus\s*track|ver\.?|version|mix|edit)[^)\]\}]*[\)\]\}]",
    re.IGNORECASE,
)
_INLINE_FEAT_RE = re.compile(r"\s+(?:feat\.?|ft\.?|featuring)\s+.*$", re.IGNORECASE)
_NON_WORD_RE = re.compile(r"[^0-9a-z가-힣]+")

_MAX_PREVIEW_BYTES = 5 * 1024 * 1024
_BACKOFF_SCHEDULE_SEC = (10.0, 30.0, 60.0)


class RateLimitCircuitOpen(RuntimeError):
    """Raised when consecutive HTTP 403/429 responses trigger graceful stop."""


class PoliteRateLimiter:
    """Thread-single monotonic spacer ensuring safe per-host request pacing."""

    def __init__(self, min_intervals: dict[str, float]) -> None:
        self._min_intervals = dict(min_intervals)
        self._last_hit: dict[str, float] = {}

    def wait(self, bucket: str) -> None:
        gap = self._min_intervals.get(bucket, 0.0)
        if gap <= 0:
            return
        now = time.monotonic()
        last = self._last_hit.get(bucket)
        if last is not None:
            wait_sec = gap - (now - last)
            if wait_sec > 0:
                time.sleep(wait_sec)
        self._last_hit[bucket] = time.monotonic()


def _normalize_text_piece(raw: str) -> str:
    txt = (raw or "").strip().lower()
    txt = _STRIP_SUFFIX_RE.sub("", txt)
    txt = _INLINE_FEAT_RE.sub("", txt)
    txt = _NON_WORD_RE.sub("", txt)
    return txt


def build_canonical_key(artist: str, title: str) -> str:
    """Build stable 2nd dedup key collapsing single/album & KR/US duplicates."""
    # For multi-artist credits like "Artist A & Artist B", keep normalized full string
    norm_artist = _normalize_text_piece(artist)
    norm_title = _normalize_text_piece(title)
    if not norm_artist and not norm_title:
        return "unknown::unknown"
    return f"{norm_artist or 'unknown'}::{norm_title or 'unknown'}"


def _months_ago(base: date, months: int) -> date:
    total = base.year * 12 + (base.month - 1) - months
    year = total // 12
    month = (total % 12) + 1
    day = min(base.day, 28)
    return date(year, month, day)


def _parse_release_date(raw: str | None) -> date | None:
    val = (raw or "").strip()
    if not val:
        return None
    # Handles "YYYY-MM-DD", ISO timestamps "YYYY-MM-DDTHH:MM:SSZ", or "YYYY"
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", val)
    if m:
        try:
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None
    if re.match(r"^\d{4}$", val):
        return date(int(val), 1, 1)
    return None


def is_recent_valid_track(
    release_date: str | None,
    title: str,
    artist: str,
    *,
    now_date: date | None = None,
    max_age_months: int = 24,
) -> tuple[bool, str]:
    """Filter out throwback hits (e.g. 2013 tracks), carols, and non-music noise."""
    today = now_date or datetime.now(KST).date()
    combined = f"{title or ''} {artist or ''}"
    if _SEASONAL_NOISE_RE.search(combined):
        return False, "seasonal_or_non_music"
    rdate = _parse_release_date(release_date)
    if rdate is None:
        return False, "missing_release_date"
    cutoff = _months_ago(today, max_age_months)
    if rdate < cutoff:
        return False, f"older_than_{max_age_months}m"
    if rdate > today + timedelta(days=7):
        return False, "future_release"
    return True, "ok"


def map_apple_genre(raw_genre: str, market: str = "kr", fallback_genre: str = "") -> str:
    """Map Apple Music genre names to one of the 9 canonical KKIRI genres."""
    if fallback_genre in CANONICAL_GENRES:
        return fallback_genre
    g = (raw_genre or "").strip().lower()
    if any(k in g for k in ("k-pop", "kpop", "케이팝")):
        return "k-pop"
    if any(k in g for k in ("hip-hop", "hip hop", "rap", "힙합", "랩")):
        return "hip-hop"
    if any(k in g for k in ("r&b", "rnb", "soul", "알앤비", "소울")):
        return "r-n-b"
    if any(k in g for k in ("electronic", "dance", "edm", "house", "techno", "일렉트로닉", "댄스")):
        return "edm"
    if any(k in g for k in ("rock", "metal", "punk", "록", "락")):
        return "rock"
    if any(k in g for k in ("indie", "alternative", "인디", "얼터너티브")):
        return "indie"
    if any(k in g for k in ("acoustic", "folk", "singer/songwriter", "어쿠스틱", "포크")):
        return "acoustic"
    if any(k in g for k in ("jazz", "재즈")):
        return "jazz"
    if any(k in g for k in ("발라드", "ballad")):
        return "acoustic" if market == "kr" else "pop"
    if "pop" in g or "팝" in g:
        return "k-pop" if market == "kr" and "k-" in g else "pop"
    return "k-pop" if market == "kr" else "pop"


def _load_env_file(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, v = s.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k and k not in os.environ:
            os.environ[k] = v


def _load_supabase_creds() -> tuple[str, str]:
    _load_env_file(BACKEND_DIR / ".env")
    _load_env_file(AI_BACKEND_DIR / ".env")
    url = (os.getenv("SUPABASE_URL") or "https://jinythhqgbrklnbabklx.supabase.co").strip().rstrip("/")
    key = (os.getenv("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    return url, key


def fetch_json_with_backoff(
    url: str,
    *,
    limiter: PoliteRateLimiter | None = None,
    bucket: str = "rss",
    timeout: float = 25.0,
    max_retries: int = 3,
    backoff_schedule: tuple[float, ...] = _BACKOFF_SCHEDULE_SEC,
    sleep_fn=time.sleep,
    opener=urllib.request.urlopen,
) -> dict[str, Any]:
    """Fetch JSON politely with Retry-After and exponential backoff on 403/429/5xx."""
    last_err: Exception | None = None
    for attempt in range(max_retries + 1):
        if limiter is not None:
            limiter.wait(bucket)
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with opener(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            last_err = exc
            if exc.code in (403, 429, 500, 502, 503, 504) and attempt < max_retries:
                retry_after = exc.headers.get("Retry-After") if exc.headers else None
                delay = backoff_schedule[min(attempt, len(backoff_schedule) - 1)]
                if retry_after:
                    try:
                        delay = max(delay, min(120.0, float(retry_after)))
                    except ValueError:
                        pass
                print(f"  [backoff] HTTP {exc.code} -> {delay:.0f}s 대기 후 재시도 ({attempt + 1}/{max_retries})")
                sleep_fn(delay)
                continue
            raise
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            if attempt < max_retries:
                delay = backoff_schedule[min(attempt, len(backoff_schedule) - 1)]
                sleep_fn(delay)
                continue
            raise
    raise RuntimeError(f"Failed fetching {url}: {last_err}")


def _extract_raw_genre(entry: dict[str, Any]) -> str:
    genres = entry.get("genres")
    if isinstance(genres, list):
        for g in genres:
            if isinstance(g, dict):
                name = str(g.get("name", "")).strip()
                if name and name.lower() not in ("music", "음악"):
                    return name
    return str(entry.get("primaryGenreName") or "").strip()


def parse_classic_itunes_rss_entries(
    raw: dict[str, Any],
    *,
    market: str,
    feed_genre: str,
    now_date: date,
    max_age_months: int = 24,
) -> list[dict[str, Any]]:
    """Parse classic iTunes Top Songs RSS JSON entries including embedded preview URLs."""
    raw_entries = raw.get("feed", {}).get("entry", [])
    if isinstance(raw_entries, dict):
        entries = [raw_entries]
    elif isinstance(raw_entries, list):
        entries = raw_entries
    else:
        return []

    parsed: list[dict[str, Any]] = []
    hint = "" if feed_genre == "all" else feed_genre
    for rank, entry in enumerate(entries, start=1):
        if not isinstance(entry, dict):
            continue
        id_attrs = entry.get("id", {}).get("attributes", {}) if isinstance(entry.get("id"), dict) else {}
        tid = str(id_attrs.get("im:id") or "").strip()
        title = str((entry.get("im:name") or {}).get("label") or "").strip()
        artist = str((entry.get("im:artist") or {}).get("label") or "").strip()
        rel_date = str((entry.get("im:releaseDate") or {}).get("label") or "").strip()
        if not tid or not title or not artist:
            continue
        ok, _reason = is_recent_valid_track(
            rel_date, title, artist, now_date=now_date, max_age_months=max_age_months
        )
        if not ok:
            continue
        cat_attrs = entry.get("category", {}).get("attributes", {}) if isinstance(entry.get("category"), dict) else {}
        raw_genre = str(cat_attrs.get("label") or cat_attrs.get("term") or "").strip()
        canon_genre = map_apple_genre(raw_genre, market=market, fallback_genre=hint)

        preview_url = ""
        links = entry.get("link")
        link_list = links if isinstance(links, list) else ([links] if isinstance(links, dict) else [])
        for lnk in link_list:
            if not isinstance(lnk, dict):
                continue
            attrs = lnk.get("attributes") if isinstance(lnk.get("attributes"), dict) else {}
            href = str(attrs.get("href") or "").strip()
            if attrs.get("rel") == "enclosure" and href.startswith("http"):
                preview_url = href
                break

        parsed_rel = _parse_release_date(rel_date)
        if parsed_rel is None:
            continue
        parsed.append(
            {
                "apple_track_id": tid,
                "canonical_key": build_canonical_key(artist, title),
                "title": title,
                "artist": artist,
                "genre": canon_genre,
                "raw_genre": raw_genre or feed_genre,
                "market": market,
                "release_date": parsed_rel.isoformat(),
                "peak_rank": rank,
                "preview_url": preview_url,
            }
        )
    return parsed


def fetch_rss_candidates(
    limiter: PoliteRateLimiter,
    *,
    now_date: date,
    max_age_months: int = 24,
) -> list[dict[str, Any]]:
    """Collect recent tracks from Apple Music RSS v2 + classic iTunes genre RSS feeds."""
    by_id: dict[str, dict[str, Any]] = {}
    by_canon: dict[str, str] = {}

    def _merge_item(item: dict[str, Any]) -> None:
        tid = item["apple_track_id"]
        canon = item["canonical_key"]
        rank = item.get("peak_rank")
        if tid in by_id:
            existing = by_id[tid]
            prev_rank = existing.get("peak_rank")
            if rank is not None and (prev_rank is None or rank < prev_rank):
                existing["peak_rank"] = rank
            if not existing.get("preview_url") and item.get("preview_url"):
                existing["preview_url"] = item["preview_url"]
            return
        if canon in by_canon:
            existing = by_id[by_canon[canon]]
            prev_rank = existing.get("peak_rank")
            if rank is not None and (prev_rank is None or rank < prev_rank):
                existing["peak_rank"] = rank
            if not existing.get("preview_url") and item.get("preview_url"):
                existing["preview_url"] = item["preview_url"]
            return
        by_id[tid] = item
        by_canon[canon] = tid

    for market, feed_genre, url in APPLE_GENRE_RSS_FEEDS:
        try:
            raw = fetch_json_with_backoff(url, limiter=limiter, bucket="rss", max_retries=2)
        except Exception as exc:  # noqa: BLE001
            print(f"  [warn] RSS v2 건너뜀 ({market}/{feed_genre}): {exc}")
            continue
        results = raw.get("feed", {}).get("results", [])
        for rank, entry in enumerate(results, start=1):
            if not isinstance(entry, dict):
                continue
            tid = str(entry.get("id") or "").strip()
            title = str(entry.get("name") or "").strip()
            artist = str(entry.get("artistName") or "").strip()
            rel_date = str(entry.get("releaseDate") or "").strip()
            if not tid or not title or not artist:
                continue
            ok, _reason = is_recent_valid_track(
                rel_date, title, artist, now_date=now_date, max_age_months=max_age_months
            )
            if not ok:
                continue
            parsed_rel = _parse_release_date(rel_date)
            if parsed_rel is None:
                continue
            raw_genre = _extract_raw_genre(entry)
            hint = "" if feed_genre == "all" else feed_genre
            canon_genre = map_apple_genre(raw_genre, market=market, fallback_genre=hint)
            _merge_item(
                {
                    "apple_track_id": tid,
                    "canonical_key": build_canonical_key(artist, title),
                    "title": title,
                    "artist": artist,
                    "genre": canon_genre,
                    "raw_genre": raw_genre or feed_genre,
                    "market": market,
                    "release_date": parsed_rel.isoformat(),
                    "peak_rank": rank,
                    "preview_url": "",
                }
            )

    for market, feed_genre, url in CLASSIC_ITUNES_GENRE_RSS_FEEDS:
        try:
            raw = fetch_json_with_backoff(url, limiter=limiter, bucket="rss", max_retries=2)
        except Exception as exc:  # noqa: BLE001
            print(f"  [warn] iTunes 장르 RSS 건너뜀 ({market}/{feed_genre}): {exc}")
            continue
        items = parse_classic_itunes_rss_entries(
            raw,
            market=market,
            feed_genre=feed_genre,
            now_date=now_date,
            max_age_months=max_age_months,
        )
        for item in items:
            _merge_item(item)

    return list(by_id.values())


def enrich_preview_urls_batched(
    candidates: list[dict[str, Any]],
    limiter: PoliteRateLimiter,
    *,
    batch_size: int = 40,
) -> int:
    """Populate 30s preview URLs via batched iTunes Lookup (40 IDs per request)."""
    filled = 0
    consecutive_rl = 0
    for market in ("kr", "us"):
        market_items = [c for c in candidates if c["market"] == market and not c.get("preview_url")]
        for i in range(0, len(market_items), batch_size):
            chunk = market_items[i : i + batch_size]
            ids = ",".join(c["apple_track_id"] for c in chunk)
            url = f"https://itunes.apple.com/lookup?id={ids}&country={market}&entity=song"
            try:
                raw = fetch_json_with_backoff(url, limiter=limiter, bucket="itunes", max_retries=2)
                consecutive_rl = 0
            except urllib.error.HTTPError as exc:
                if exc.code in (403, 429):
                    consecutive_rl += 1
                    print(f"  [circuit] Lookup HTTP {exc.code} 연속 {consecutive_rl}회")
                    if consecutive_rl >= 2:
                        return filled
                continue
            except Exception as exc:  # noqa: BLE001
                print(f"  [warn] Lookup 배치 건너뜀 ({market}): {exc}")
                continue
            url_map = {
                str(r.get("trackId", "")).strip(): str(r.get("previewUrl", "")).strip()
                for r in raw.get("results", [])
                if isinstance(r, dict)
            }
            for item in chunk:
                purl = url_map.get(item["apple_track_id"], "")
                if purl:
                    item["preview_url"] = purl
                    filled += 1
    return filled


def fetch_itunes_seed_supplements(
    genre_counts: dict[str, int],
    seen_ids: set[str],
    seen_canon: set[str],
    limiter: PoliteRateLimiter,
    *,
    target_per_genre: int,
    now_date: date,
    max_age_months: int = 24,
) -> list[dict[str, Any]]:
    """Politely supplement underfilled genres using iTunes Search API (seed mode only)."""
    added: list[dict[str, Any]] = []
    consecutive_rl = 0

    for genre in CANONICAL_GENRES:
        need = target_per_genre - genre_counts.get(genre, 0)
        if need <= 0:
            continue
        queries = ITUNES_SEED_QUERIES.get(genre, [])
        for market, term in queries:
            if need <= 0:
                break
            params = urllib.parse.urlencode(
                {"term": term, "country": market, "media": "music", "entity": "song", "limit": 100}
            )
            url = f"https://itunes.apple.com/search?{params}"
            try:
                raw = fetch_json_with_backoff(url, limiter=limiter, bucket="itunes", max_retries=2)
                consecutive_rl = 0
            except urllib.error.HTTPError as exc:
                if exc.code in (403, 429):
                    consecutive_rl += 1
                    print(f"  [circuit] iTunes Search HTTP {exc.code} 연속 {consecutive_rl}회")
                    if consecutive_rl >= 2:
                        print("  [circuit] 요청 한도 보호: 보충 수집을 안전 중단하고 확보된 곡으로 계속 진행합니다.")
                        return added
                continue
            except Exception as exc:  # noqa: BLE001
                print(f"  [warn] Search 건너뜀 ({genre}/{term}): {exc}")
                continue

            for entry in raw.get("results", []):
                if need <= 0:
                    break
                if not isinstance(entry, dict):
                    continue
                tid = str(entry.get("trackId") or "").strip()
                title = str(entry.get("trackName") or "").strip()
                artist = str(entry.get("artistName") or "").strip()
                rel_date = str(entry.get("releaseDate") or "").strip()
                purl = str(entry.get("previewUrl") or "").strip()
                if not tid or not title or not artist or not purl:
                    continue
                if tid in seen_ids:
                    continue
                ok, _ = is_recent_valid_track(
                    rel_date, title, artist, now_date=now_date, max_age_months=max_age_months
                )
                if not ok:
                    continue
                canon = build_canonical_key(artist, title)
                if canon in seen_canon:
                    continue
                seen_ids.add(tid)
                seen_canon.add(canon)
                added.append(
                    {
                        "apple_track_id": tid,
                        "canonical_key": canon,
                        "title": title,
                        "artist": artist,
                        "genre": genre,
                        "raw_genre": str(entry.get("primaryGenreName") or genre),
                        "market": market,
                        "release_date": _parse_release_date(rel_date).isoformat(),  # type: ignore[union-attr]
                        "peak_rank": None,
                        "preview_url": purl,
                    }
                )
                genre_counts[genre] = genre_counts.get(genre, 0) + 1
                need -= 1
    return added


def _compute_normalized_centroid(vectors: list[list[float]], dim: int = 512) -> list[float] | None:
    valid = [v for v in vectors if isinstance(v, list) and len(v) == dim]
    if len(valid) < 10:
        return None
    acc = [0.0] * dim
    for vec in valid:
        norm = math.sqrt(sum(float(x) * float(x) for x in vec))
        if norm <= 1e-8:
            continue
        inv = 1.0 / norm
        for i in range(dim):
            acc[i] += float(vec[i]) * inv
    cnorm = math.sqrt(sum(x * x for x in acc))
    if cnorm <= 1e-8:
        return None
    return [round(x / cnorm, 5) for x in acc]


def _ema(prev: float, cur: float, prev_weight: float) -> float:
    return prev_weight * prev + (1.0 - prev_weight) * cur


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def aggregate_genre_references(
    rows: list[dict[str, Any]],
    existing_snapshot: dict[str, Any] | None = None,
    *,
    now_date: date | None = None,
    max_age_months: int = 24,
    max_stale_months: int = 12,
    min_samples: int = 15,
    ema_prev_weight: float = 0.70,
) -> dict[str, Any]:
    """Aggregate Supabase ledger rows into a ~50KB v2 snapshot (relative metrics only)."""
    today = now_date or datetime.now(KST).date()
    release_cutoff = _months_ago(today, max_age_months)
    seen_cutoff = _months_ago(today, max_stale_months)

    prev_dna = (existing_snapshot or {}).get("chart_dna_targets") or {}
    prev_refs = (existing_snapshot or {}).get("genre_references") or {}
    prev_charts = (existing_snapshot or {}).get("charts") or {}

    grouped: dict[str, list[dict[str, Any]]] = {g: [] for g in CANONICAL_GENRES}
    for row in rows:
        if row.get("is_active") is False:
            continue
        genre = str(row.get("genre") or "").lower()
        if genre not in grouped:
            continue
        rdate = _parse_release_date(str(row.get("release_date") or ""))
        if rdate is None or rdate < release_cutoff:
            continue
        last_seen = _parse_release_date(str(row.get("last_seen_at") or ""))
        if last_seen is not None and last_seen < seen_cutoff:
            continue
        grouped[genre].append(row)

    new_dna: dict[str, dict[str, float]] = {}
    new_refs: dict[str, dict[str, Any]] = {}

    for genre in CANONICAL_GENRES:
        base = dict(DEFAULT_CHART_DNA[genre])
        if isinstance(prev_dna.get(genre), dict):
            for k in ("bpm", "loudness", "energy", "danceability", "valence"):
                if prev_dna[genre].get(k) is not None:
                    base[k] = float(prev_dna[genre][k])

        grows = grouped[genre]
        n = len(grows)
        if n < min_samples:
            new_dna[genre] = base
            prev_ref = prev_refs.get(genre)
            if isinstance(prev_ref, dict) and int(prev_ref.get("sample_count") or 0) >= min_samples:
                new_refs[genre] = {**prev_ref, "fallback_used": True}
            else:
                new_refs[genre] = {
                    "sample_count": n,
                    "fallback_used": True,
                    "window_months": max_age_months,
                    "bpm_median": base["bpm"],
                    "relative_tonal_medians": {},
                    "vocal_to_mud_median_db": None,
                    "clap_centroid": None,
                }
            continue

        bpms = [float(r["bpm"]) for r in grows if r.get("bpm") is not None and 50 <= float(r["bpm"]) <= 200]
        energies = [float(r["energy"]) for r in grows if r.get("energy") is not None]
        dances = [float(r["danceability"]) for r in grows if r.get("danceability") is not None]
        valences = [float(r["valence"]) for r in grows if r.get("valence") is not None]
        v_muds = [float(r["vocal_to_mud_db"]) for r in grows if r.get("vocal_to_mud_db") is not None]

        # EMA smoothing keeps month-to-month scores steady.
        # STRICT RULE: NEVER overwrite `loudness` (full-track mastering target) from 30s previews!
        updated_target = dict(base)
        if bpms:
            updated_target["bpm"] = round(_clamp(_ema(base["bpm"], statistics.median(bpms), ema_prev_weight), 60.0, 175.0), 1)
        if energies:
            updated_target["energy"] = round(_clamp(_ema(base["energy"], statistics.median(energies), ema_prev_weight), 0.15, 0.96), 3)
        if dances:
            updated_target["danceability"] = round(_clamp(_ema(base["danceability"], statistics.median(dances), ema_prev_weight), 0.20, 0.95), 3)
        if valences:
            updated_target["valence"] = round(_clamp(_ema(base["valence"], statistics.median(valences), ema_prev_weight), 0.10, 0.92), 3)
        new_dna[genre] = updated_target

        tonal_medians: dict[str, float] = {}
        for tk in _RELATIVE_TONAL_KEYS:
            vals = []
            for r in grows:
                tb = r.get("tonal_balance_pink")
                if isinstance(tb, dict) and tb.get(tk) is not None:
                    vals.append(float(tb[tk]))
            if vals:
                tonal_medians[tk] = round(statistics.median(vals), 2)

        clap_vecs = [r["clap_embedding"] for r in grows if r.get("clap_embedding")]
        centroid = _compute_normalized_centroid(clap_vecs, dim=512)

        new_refs[genre] = {
            "sample_count": n,
            "fallback_used": False,
            "window_months": max_age_months,
            "bpm_median": updated_target["bpm"],
            "relative_tonal_medians": tonal_medians,
            "vocal_to_mud_median_db": round(statistics.median(v_muds), 2) if v_muds else None,
            "clap_sample_count": len([v for v in clap_vecs if isinstance(v, list) and len(v) == 512]),
            "clap_centroid": centroid,
        }

    return {
        "reference_version": 2,
        "updated_at": today.isoformat(),
        "window_months": max_age_months,
        "source": "apple_music_30s_relative",
        "chart_dna_targets": new_dna,
        "genre_references": new_refs,
        "charts": prev_charts,
    }


class SupabaseLedgerClient:
    """Minimal zero-dependency PostgREST client for public.chart_reference_tracks."""

    def __init__(self, url: str, service_role_key: str) -> None:
        key = service_role_key.strip()
        self.base = f"{url}/rest/v1/chart_reference_tracks"
        self.headers: dict[str, str] = {
            "apikey": key,
            "Content-Type": "application/json",
        }
        # Attach Bearer only for 3-part JWTs (legacy service_role); new `sb_secret_...` keys must omit Bearer
        if key.count(".") == 2 and not key.startswith("sb_"):
            self.headers["Authorization"] = f"Bearer {key}"

    def _req(self, method: str, url: str, *, payload: Any = None, extra_headers: dict[str, str] | None = None) -> Any:
        headers = {**self.headers, **(extra_headers or {})}
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        with urllib.request.urlopen(req, timeout=25) as resp:
            raw = resp.read().decode("utf-8").strip()
            return json.loads(raw) if raw else None

    def fetch_index(self) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        offset = 0
        page = 500
        while True:
            url = (
                f"{self.base}?select=apple_track_id,canonical_key,genre,peak_rank,seen_months,analyzed_at"
                f"&limit={page}&offset={offset}"
            )
            batch = self._req("GET", url) or []
            rows.extend(batch)
            if len(batch) < page:
                break
            offset += page
        return rows

    def fetch_all_for_aggregation(self) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        offset = 0
        page = 200
        cols = (
            "apple_track_id,canonical_key,genre,release_date,last_seen_at,is_active,"
            "bpm,energy,danceability,valence,vocal_to_mud_db,tonal_balance_pink,clap_embedding"
        )
        while True:
            url = f"{self.base}?select={cols}&is_active=eq.true&limit={page}&offset={offset}"
            batch = self._req("GET", url) or []
            rows.extend(batch)
            if len(batch) < page:
                break
            offset += page
        return rows

    def touch_existing(self, apple_track_id: str, peak_rank: int | None, seen_months: int) -> None:
        encoded = urllib.parse.quote(apple_track_id, safe="")
        payload: dict[str, Any] = {
            "last_seen_at": datetime.now(timezone.utc).isoformat(),
            "seen_months": seen_months,
            "is_active": True,
        }
        if peak_rank is not None:
            payload["peak_rank"] = peak_rank
        self._req("PATCH", f"{self.base}?apple_track_id=eq.{encoded}", payload=payload)

    def upsert_track(self, record: dict[str, Any]) -> None:
        self._req(
            "POST",
            f"{self.base}?on_conflict=apple_track_id",
            payload=record,
            extra_headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
        )

    def deactivate_stale(self, stale_days: int = 365) -> None:
        cutoff_iso = (datetime.now(timezone.utc) - timedelta(days=stale_days)).isoformat()
        encoded = urllib.parse.quote(cutoff_iso, safe="")
        self._req(
            "PATCH",
            f"{self.base}?is_active=eq.true&last_seen_at=lt.{encoded}",
            payload={"is_active": False},
        )


def _download_preview(url: str, dest: Path, limiter: PoliteRateLimiter) -> None:
    limiter.wait("cdn")
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=20) as resp:
        data = resp.read(_MAX_PREVIEW_BYTES + 1)
    if len(data) > _MAX_PREVIEW_BYTES or len(data) < 4096:
        raise ValueError(f"Unexpected preview byte length: {len(data)}")
    dest.write_bytes(data)


_CLAP_MISSING_WARNED = False
_CLAP_BUNDLE: tuple[Any, Any, Any] | None = None
_CLAP_MODEL_ID = "laion/clap-htsat-unfused"


def _extract_clap_embedding_48k(y_mono_48k: Any) -> list[float] | None:
    """Lazily load LAION-CLAP directly and return a 512-dim L2-normalized embedding."""
    global _CLAP_BUNDLE
    import torch  # noqa: PLC0415
    from transformers import ClapModel, ClapProcessor  # noqa: PLC0415

    if _CLAP_BUNDLE is None:
        device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        processor: Any = ClapProcessor.from_pretrained(_CLAP_MODEL_ID)
        model: Any = ClapModel.from_pretrained(_CLAP_MODEL_ID).to(device)  # type: ignore[arg-type]
        model.eval()
        _CLAP_BUNDLE = (processor, model, device)

    processor, model, device = _CLAP_BUNDLE
    y_clip = y_mono_48k[: min(len(y_mono_48k), int(30.0 * 48000))]
    audio_inputs = processor(
        audio=y_clip,
        sampling_rate=48000,
        return_tensors="pt",
    ).to(device)
    with torch.no_grad():
        raw_feats = model.get_audio_features(**audio_inputs)
        if isinstance(raw_feats, torch.Tensor):
            a_feats = raw_feats
        else:
            extracted = getattr(raw_feats, "audio_embeds", None)
            if extracted is None:
                extracted = getattr(raw_feats, "pooler_output", None)
            a_feats = extracted if extracted is not None else raw_feats
        a_feats = a_feats / a_feats.norm(p=2, dim=-1, keepdim=True)
        vec = a_feats[0].detach().cpu().numpy().astype(float).tolist()
    if isinstance(vec, list) and len(vec) == 512:
        return [round(float(x), 6) for x in vec]
    return None


def _resolve_ffmpeg() -> str:
    if str(AI_BACKEND_DIR) not in sys.path:
        sys.path.insert(0, str(AI_BACKEND_DIR))
    try:
        from deep_coach_support import _resolve_ffmpeg_binary  # noqa: PLC0415

        found = _resolve_ffmpeg_binary()
        if found:
            return found
    except Exception:  # noqa: BLE001
        pass
    which = shutil.which("ffmpeg")
    if which:
        return which
    raise RuntimeError("ffmpeg binary not found for decoding 30s .m4a previews")


def _analyze_preview_file(audio_path: Path, *, use_clap: bool) -> dict[str, Any]:
    """Extract safe 30s relative DSP metrics (+ optional 512-dim CLAP embedding).

    Works cleanly without PyTorch/CatBoost by decoding `.m4a` via ffmpeg and calling
    `pro_dsp.extract_studio_pro_metering` + lightweight librosa rhythm features.
    """
    global _CLAP_MISSING_WARNED
    if str(AI_BACKEND_DIR) not in sys.path:
        sys.path.insert(0, str(AI_BACKEND_DIR))

    import librosa  # noqa: PLC0415
    import numpy as np  # noqa: PLC0415
    import soundfile as sf  # noqa: PLC0415
    from pro_dsp import extract_studio_pro_metering  # noqa: PLC0415

    wav_path = audio_path.with_suffix(".tmp.wav")
    try:
        ffmpeg_bin = _resolve_ffmpeg()
        subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-nostdin",
                "-loglevel",
                "error",
                "-i",
                str(audio_path),
                "-ar",
                "48000",
                "-ac",
                "2",
                str(wav_path),
            ],
            check=True,
            timeout=20,
        )
        y_raw, sr_full = sf.read(str(wav_path), dtype="float32", always_2d=True)
        y_2ch = y_raw.T  # (2, N)

        meter = extract_studio_pro_metering(
            y_2ch,
            highlight_offset=0.0,
            sr_full=int(sr_full),
            include_hpss_and_structure=False,
        )
        tonal_pink = meter.get("tonal_balance_pink") or {}
        sep_proxy = meter.get("mix_separation_proxy") or {}
        loud_std = meter.get("loudness_standard") or {}

        rel_tonal = {
            k: round(float(tonal_pink[k]), 2)
            for k in _RELATIVE_TONAL_KEYS
            if tonal_pink.get(k) is not None
        }

        # Lightweight mono rhythm/energy features at 22.05kHz matching ai_backend [0, 1] scale
        y_mono_48k = np.mean(y_2ch, axis=0)
        y_22k = librosa.resample(y_mono_48k, orig_sr=int(sr_full), target_sr=22050)
        tempo_val, _ = librosa.beat.beat_track(y=y_22k, sr=22050)
        bpm = float(np.atleast_1d(tempo_val)[0]) if np.size(tempo_val) else 120.0
        if bpm <= 0:
            bpm = 120.0
        rms_arr = librosa.feature.rms(y=y_22k)[0]
        mean_rms = float(np.mean(rms_arr)) if rms_arr.size else 0.1
        energy = float(np.clip(mean_rms * 3.8, 0.08, 0.96))
        onset_env = librosa.onset.onset_strength(y=y_22k, sr=22050)
        onset_mean = float(np.mean(onset_env)) if onset_env.size else 1.0
        danceability = float(np.clip(0.35 + onset_mean * 0.18, 0.18, 0.94))
        cent = float(np.mean(librosa.feature.spectral_centroid(y=y_22k, sr=22050)))
        valence = float(np.clip((cent - 900.0) / 3600.0, 0.12, 0.90))

        embed: list[float] | None = None
        if use_clap:
            if importlib.util.find_spec("torch") is None:
                if not _CLAP_MISSING_WARNED:
                    print("    [info] 로컬 환경에 torch가 없어 CLAP 벡터는 생략하고 상대 DSP 실측치만 수집합니다.")
                    _CLAP_MISSING_WARNED = True
            else:
                try:
                    embed = _extract_clap_embedding_48k(y_mono_48k)
                except Exception as exc:  # noqa: BLE001
                    print(f"    [warn] CLAP 임베딩 생략: {exc}")

        return {
            "bpm": round(bpm, 2),
            "energy": round(energy, 4),
            "danceability": round(danceability, 4),
            "valence": round(valence, 4),
            "vocal_to_mud_db": (
                round(float(sep_proxy["vocal_to_mud_db"]), 2)
                if sep_proxy.get("vocal_to_mud_db") is not None
                else None
            ),
            "preview_lufs": (
                round(float(loud_std["integrated_lufs"]), 2)
                if loud_std.get("integrated_lufs") is not None
                else None
            ),
            "tonal_balance_pink": rel_tonal,
            "clap_embedding": embed,
        }
    finally:
        if wav_path.exists():
            wav_path.unlink(missing_ok=True)


def _atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    tmp_path = path.with_suffix(".json.tmp")
    encoded = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    json.loads(encoded)  # validate round-trip before replacing live snapshot
    tmp_path.write_text(encoded, encoding="utf-8")
    os.replace(tmp_path, path)


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync Apple Music 30s relative chart references to Supabase.")
    parser.add_argument("--mode", choices=("monthly", "seed"), default="monthly")
    parser.add_argument("--target-per-genre", type=int, default=30)
    parser.add_argument("--monthly-new-per-genre", type=int, default=12)
    parser.add_argument("--max-age-months", type=int, default=24)
    parser.add_argument("--max-new", type=int, default=0, help="0 means unlimited")
    parser.add_argument("--aggregate-only", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--skip-clap", action="store_true")
    args = parser.parse_args()

    now_date = datetime.now(KST).date()
    existing_snapshot = (
        json.loads(SNAPSHOT_PATH.read_text(encoding="utf-8")) if SNAPSHOT_PATH.exists() else {}
    )
    limiter = PoliteRateLimiter({"rss": 1.0, "itunes": 3.5, "cdn": 0.4})

    sb_url, sb_key = _load_supabase_creds()
    ledger: SupabaseLedgerClient | None = None
    if not args.dry_run:
        if not sb_url or not sb_key:
            raise SystemExit("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in backend/.env or ai_backend/.env")
        ledger = SupabaseLedgerClient(sb_url, sb_key)

    if not args.aggregate_only:
        existing_by_id: dict[str, dict[str, Any]] = {}
        seen_ids: set[str] = set()
        seen_canon: set[str] = set()
        genre_counts: dict[str, int] = {g: 0 for g in CANONICAL_GENRES}

        if ledger is not None:
            for r in ledger.fetch_index():
                tid = str(r["apple_track_id"])
                existing_by_id[tid] = r
                seen_ids.add(tid)
                seen_canon.add(str(r["canonical_key"]))
                g = str(r.get("genre") or "").lower()
                if g in genre_counts:
                    genre_counts[g] += 1
            print(f"[ledger] 기존 저장 곡: {len(existing_by_id)}곡 | 장르별: {genre_counts}")

        print("[1/4] Apple Music KR/US + 장르별 RSS 수집 중...")
        rss_items = fetch_rss_candidates(limiter, now_date=now_date, max_age_months=args.max_age_months)
        print(f"  -> 최근 {args.max_age_months}개월 유효 후보 {len(rss_items)}곡 확보")

        # Separate already-known tracks (lightweight metadata touch only) vs truly new tracks
        new_candidates: list[dict[str, Any]] = []
        unseen_rss: list[dict[str, Any]] = []
        touched = 0
        for item in rss_items:
            tid = item["apple_track_id"]
            if tid in existing_by_id:
                if ledger is not None:
                    prev = existing_by_id[tid]
                    prev_rank = prev.get("peak_rank")
                    new_rank = item.get("peak_rank")
                    best_rank = min(prev_rank, new_rank) if (prev_rank and new_rank) else (prev_rank or new_rank)
                    ledger.touch_existing(tid, best_rank, int(prev.get("seen_months") or 1) + 1)
                    touched += 1
                continue
            if item["canonical_key"] in seen_canon:
                continue
            unseen_rss.append(item)

        # Rank unseen candidates by best chart rank and apply per-genre caps
        unseen_rss.sort(key=lambda c: (c.get("peak_rank") is None, c.get("peak_rank") or 9999))
        monthly_added_per_genre: dict[str, int] = {g: 0 for g in CANONICAL_GENRES}
        for item in unseen_rss:
            g = item["genre"]
            if args.mode == "seed":
                if genre_counts.get(g, 0) >= args.target_per_genre:
                    continue
            else:
                if monthly_added_per_genre.get(g, 0) >= args.monthly_new_per_genre:
                    continue
            tid = item["apple_track_id"]
            if tid in seen_ids or item["canonical_key"] in seen_canon:
                continue
            seen_ids.add(tid)
            seen_canon.add(item["canonical_key"])
            new_candidates.append(item)
            genre_counts[g] = genre_counts.get(g, 0) + 1
            monthly_added_per_genre[g] = monthly_added_per_genre.get(g, 0) + 1

        print(f"  -> 기존 곡 메타 갱신: {touched}곡 | RSS 신규 선별: {len(new_candidates)}곡 (미선별 포함 {len(unseen_rss)}곡)")

        if not args.dry_run and new_candidates:
            need_lookup = [c for c in new_candidates if not c.get("preview_url")]
            if need_lookup:
                print(f"[2/4] 프리뷰 누락 후보 배치 Lookup 중 ({len(need_lookup)}곡, 40곡/요청, 3.5초 간격)...")
                filled = enrich_preview_urls_batched(need_lookup, limiter, batch_size=40)
                print(f"  -> 프리뷰 URL 확보: {filled}/{len(need_lookup)}곡")
            else:
                print("[2/4] 모든 신규 후보에 RSS 프리뷰 URL이 포함되어 Lookup을 생략합니다.")

        if args.mode == "seed":
            print(f"[2.5/4] 장르별 최소 {args.target_per_genre}곡 보충 검색 (iTunes Search, 3.5초 간격)...")
            supps = fetch_itunes_seed_supplements(
                genre_counts,
                seen_ids,
                seen_canon,
                limiter,
                target_per_genre=args.target_per_genre,
                now_date=now_date,
                max_age_months=args.max_age_months,
            )
            new_candidates.extend(supps)
            print(f"  -> 보충 확보: {len(supps)}곡 | 예상 장르 분포: {genre_counts}")

        if args.dry_run:
            print(f"[dry-run] 종료: 신규 후보 총 {len(new_candidates)}곡 (다운로드/DB 저장 생략)")
            return

        to_analyze = [c for c in new_candidates if c.get("preview_url")]
        if args.max_new > 0:
            to_analyze = to_analyze[: args.max_new]

        print(f"[3/4] 신규 곡 30초 프리뷰 상대 밸런스 분석 시작: {len(to_analyze)}곡 (CLAP={'OFF' if args.skip_clap else 'ON'})")
        saved = 0
        failed = 0
        with tempfile.TemporaryDirectory(prefix="kkiri_chart_ref_") as tmp_dir:
            for idx, item in enumerate(to_analyze, start=1):
                tmp_path = Path(tmp_dir) / f"{item['apple_track_id']}.m4a"
                try:
                    _download_preview(item["preview_url"], tmp_path, limiter)
                    metrics = _analyze_preview_file(tmp_path, use_clap=not args.skip_clap)
                    record = {
                        **item,
                        **metrics,
                        "is_active": True,
                        "last_seen_at": datetime.now(timezone.utc).isoformat(),
                        "analyzed_at": datetime.now(timezone.utc).isoformat(),
                    }
                    assert ledger is not None
                    ledger.upsert_track(record)
                    saved += 1
                    print(f"  [{idx}/{len(to_analyze)}] OK [{item['genre']}] {item['artist']} - {item['title']}")
                except Exception as exc:  # noqa: BLE001
                    failed += 1
                    print(f"  [{idx}/{len(to_analyze)}] SKIP {item['artist']} - {item['title']}: {exc}")
                finally:
                    if tmp_path.exists():
                        tmp_path.unlink(missing_ok=True)
        print(f"  -> 분석 저장 완료: {saved}곡 / 실패(스킵): {failed}곡")

    if args.dry_run or ledger is None:
        return

    print("[4/4] 오래된 곡 정리 및 monthly_chart_benchmark.json 재집계 중...")
    ledger.deactivate_stale(stale_days=365)
    all_rows = ledger.fetch_all_for_aggregation()
    snapshot = aggregate_genre_references(
        all_rows,
        existing_snapshot,
        now_date=now_date,
        max_age_months=args.max_age_months,
    )
    _atomic_write_json(SNAPSHOT_PATH, snapshot)
    summary = {
        g: (ref["sample_count"], "fallback" if ref["fallback_used"] else "live")
        for g, ref in snapshot["genre_references"].items()
    }
    print(f"완료: {SNAPSHOT_PATH} 저장 ({SNAPSHOT_PATH.stat().st_size:,} bytes)")
    print(f"장르별 집계 상태: {summary}")


if __name__ == "__main__":
    main()
