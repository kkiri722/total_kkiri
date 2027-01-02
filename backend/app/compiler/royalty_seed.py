from __future__ import annotations

import csv
import io

from app.compiler.ooxml_patcher import sanitize_csv_cell
from app.qa.helpers import to_apple_title_case
from app.schemas.release import CanonicalRelease, TrackMetadata


def _roles_for_payee(payee: str, tr: TrackMetadata) -> str:
    key = payee.strip().casefold()
    roles: list[str] = []
    buckets: list[tuple[str, list[str]]] = [
        ("작사", tr.lyricist.value or []),
        ("작곡", tr.composer.value or []),
        ("편곡", tr.arranger.value or []),
        ("프로듀서", tr.producer.value or []),
        ("메인아티스트", tr.primary_artists.value or []),
        ("피처링", tr.featured_artists.value or []),
    ]
    for label, members in buckets:
        if any((m or "").strip().casefold() == key for m in members):
            roles.append(label)
    return "/".join(roles) if roles else "권리자"


def export_royalty_seed_csv_bytes(release: CanonicalRelease) -> bytes:
    """Export verified track & rightsholder split seed rows as UTF-8 BOM CSV."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "UPC",
            "Album_Title_KR",
            "Album_Title_EN",
            "Release_Date",
            "Label",
            "Track_No",
            "ISRC",
            "UCI",
            "Track_Title_KR",
            "Track_Title_EN",
            "Payee_Name",
            "Roles",
            "Share_Percent",
            "AI_Classification",
        ]
    )

    a = release.album
    upc = (a.upc.value or "").strip()
    alb_kr = (a.title_kr.value or a.title_en.value or "").strip()
    alb_en = to_apple_title_case((a.title_en.value or a.title_kr.value or "").strip())
    rel_date = (a.release_date.value or "").strip()
    label = (a.label_name.value or "").strip()
    album_artists = [x.strip() for x in (a.primary_artists.value or []) if x and x.strip()]

    for tr in release.tracks:
        tr_kr = (tr.title_kr.value or tr.title_en.value or "").strip()
        tr_en = to_apple_title_case((tr.title_en.value or tr.title_kr.value or "").strip())
        isrc = (tr.isrc.value or "").strip()
        uci = (tr.uci.value or "").strip()
        ai_cls = (
            tr.ai_disclosure.classify(tr.is_instrumental)
            if tr.ai_disclosure is not None
            else "NONE"
        )

        if tr.rights_shares:
            for payee, share in tr.rights_shares.items():
                payee_name = (payee or "").strip()
                if not payee_name:
                    continue
                writer.writerow(
                    [
                        sanitize_csv_cell(v)
                        for v in (
                            upc,
                            alb_kr,
                            alb_en,
                            rel_date,
                            label,
                            tr.track_no,
                            isrc,
                            uci,
                            tr_kr,
                            tr_en,
                            payee_name,
                            _roles_for_payee(payee_name, tr),
                            f"{share:g}",
                            ai_cls,
                        )
                    ]
                )
        else:
            tr_artists = [
                x.strip() for x in (tr.primary_artists.value or []) if x and x.strip()
            ] or album_artists or ["메인아티스트"]
            even_share = 100.0 / len(tr_artists)
            for artist in tr_artists:
                writer.writerow(
                    [
                        sanitize_csv_cell(v)
                        for v in (
                            upc,
                            alb_kr,
                            alb_en,
                            rel_date,
                            label,
                            tr.track_no,
                            isrc,
                            uci,
                            tr_kr,
                            tr_en,
                            artist,
                            _roles_for_payee(artist, tr),
                            f"{even_share:g}",
                            ai_cls,
                        )
                    ]
                )

    return ("\ufeff" + buf.getvalue()).encode("utf-8")
