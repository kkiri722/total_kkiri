"""Fetch Apple Music KR & Global Top 30 songs and save to frontend/public/data/live-charts.json."""

from __future__ import annotations

import json
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

KST = timezone(timedelta(hours=9))
ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_PATH = ROOT_DIR / "frontend" / "public" / "data" / "live-charts.json"

FEEDS = {
    "kr": "https://rss.marketingtools.apple.com/api/v2/kr/music/most-played/50/songs.json",
    "global": "https://rss.marketingtools.apple.com/api/v2/us/music/most-played/50/songs.json",
}


def _fetch_json(url: str, retries: int = 3) -> dict[str, Any]:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "KKIRI-Chart-Updater/1.0 (+https://kkiri-plug.pages.dev)"},
    )
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=35) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            last_err = exc
            if attempt + 1 < retries:
                import time
                time.sleep(2)
    raise RuntimeError(f"Failed to fetch {url}: {last_err}")


def _upscale_artwork(url: str) -> str:
    if not url:
        return ""
    return url.replace("100x100bb", "300x300bb")


def _extract_genre(item: dict[str, Any]) -> str:
    genres = item.get("genres")
    if isinstance(genres, list):
        for g in genres:
            if isinstance(g, dict):
                name = str(g.get("name", "")).strip()
                if name and name.lower() != "music":
                    return name
        for g in genres:
            if isinstance(g, dict):
                name = str(g.get("name", "")).strip()
                if name:
                    return name
    return "Music"


def _fetch_preview_urls(track_ids: list[str], country: str) -> dict[str, str]:
    """Batch-fetch 30s preview audio URLs from iTunes Lookup API for a market."""
    if not track_ids:
        return {}
    ids_param = ",".join(track_ids)
    url = f"https://itunes.apple.com/lookup?id={ids_param}&country={country}&entity=song"
    try:
        raw = _fetch_json(url, retries=2)
    except Exception:
        return {}
    previews: dict[str, str] = {}
    for entry in raw.get("results", []):
        if not isinstance(entry, dict):
            continue
        tid = str(entry.get("trackId", "")).strip()
        preview = str(entry.get("previewUrl", "")).strip()
        if tid and preview:
            previews[tid] = preview
    return previews


def _parse_feed(raw: dict[str, Any], country: str) -> list[dict[str, Any]]:
    results = raw.get("feed", {}).get("results", [])
    items: list[dict[str, Any]] = []
    track_ids: list[str] = []
    for idx, entry in enumerate(results[:30], start=1):
        if not isinstance(entry, dict):
            continue
        tid = str(entry.get("id", f"track-{idx}")).strip()
        track_ids.append(tid)
        items.append(
            {
                "rank": idx,
                "id": tid,
                "title": str(entry.get("name", "")).strip(),
                "artist": str(entry.get("artistName", "")).strip(),
                "genre": _extract_genre(entry),
                "artwork": _upscale_artwork(str(entry.get("artworkUrl100", "")).strip()),
                "url": str(entry.get("url", "")).strip(),
                "release_date": str(entry.get("releaseDate", "")).strip(),
            }
        )
    previews = _fetch_preview_urls(track_ids, country=country)
    for item in items:
        item["preview_url"] = previews.get(item["id"], "")
    return items


def main() -> None:
    kr_tracks = _parse_feed(_fetch_json(FEEDS["kr"]), country="kr")
    global_tracks = _parse_feed(_fetch_json(FEEDS["global"]), country="us")

    if not kr_tracks or not global_tracks:
        raise RuntimeError("Fetched empty chart list from Apple Music RSS")

    kr_previews = sum(1 for t in kr_tracks if t.get("preview_url"))
    global_previews = sum(1 for t in global_tracks if t.get("preview_url"))

    now_kst = datetime.now(KST)
    payload = {
        "updated_at": now_kst.isoformat(timespec="seconds"),
        "updated_label": now_kst.strftime("%Y.%m.%d %H:%M KST"),
        "source": "Apple Music Top 30",
        "kr": kr_tracks,
        "global": global_tracks,
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"Wrote {len(kr_tracks)} KR ({kr_previews} previews) + "
        f"{len(global_tracks)} Global ({global_previews} previews) tracks to {OUT_PATH}"
    )


if __name__ == "__main__":
    main()
