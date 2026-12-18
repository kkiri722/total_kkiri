from __future__ import annotations

from app.qa.helpers import clean_lyrics, to_apple_title_case
from app.schemas.release import CanonicalRelease, TargetMarket
from app.schemas.sheet import WebPortalCopyCard, WebPortalCopyCardsResponse


def format_melon_credit_block(release: CanonicalRelease) -> str:
    """Generate Melon-style [Credit] block."""
    lines: list[str] = ["[Credit]"]
    for tr in release.tracks:
        title = tr.title_kr.value or tr.title_en.value or f"Track {tr.track_no}"
        feats = tr.featured_artists.value or []
        if feats and "feat." not in title.lower():
            title = f"{title} (feat. {', '.join(feats)})"
        lines.append(f"{tr.track_no}. {title}")
        if tr.producer.value:
            lines.append(f"Produced by {', '.join(tr.producer.value)}")
        if not tr.is_instrumental and tr.lyricist.value:
            lines.append(f"Lyrics by {', '.join(tr.lyricist.value)}")
        if tr.composer.value:
            lines.append(f"Composed by {', '.join(tr.composer.value)}")
        if tr.arranger.value:
            lines.append(f"Arranged by {', '.join(tr.arranger.value)}")
        lines.append("")

    # Common engineering/visual credits
    mixers = sorted({m for tr in release.tracks for m in (tr.mixer.value or [])})
    masterers = sorted({m for tr in release.tracks for m in (tr.masterer.value or [])})
    if mixers:
        lines.append(f"Mixed by {', '.join(mixers)}")
    if masterers:
        lines.append(f"Mastered by {', '.join(masterers)}")
    if release.album.cover_designer.value:
        lines.append(f"Artwork by {release.album.cover_designer.value}")
    return "\n".join(lines).strip()


def build_web_portal_copy_cards(
    release: CanonicalRelease,
    target_market: TargetMarket = "BOTH",
) -> WebPortalCopyCardsResponse:
    cards: list[WebPortalCopyCard] = []
    a = release.album

    # 1. Album Info card
    alb_title_kr = a.title_kr.value or a.title_en.value or "-"
    alb_title_en = to_apple_title_case(a.title_en.value or a.title_kr.value or "-")
    artists = ", ".join(a.primary_artists.value or []) or "-"
    info_lines = [
        f"앨범명(국문): {alb_title_kr}",
        f"앨범명(영문): {alb_title_en}",
        f"아티스트명: {artists}",
        f"앨범타입: {a.album_type.value or '-'}",
        f"발매일: {a.release_date.value or '-'} {a.release_time.value or ''}".strip(),
        f"레이블/기획사: {a.label_name.value or '-'}",
        f"대표장르: {a.genre_primary.value or '-'}",
        f"세부장르: {a.genre_sub.value or '-'}",
    ]
    info_txt = "\n".join(info_lines)
    cards.append(
        WebPortalCopyCard(
            id="album_info",
            title="앨범 기본 정보",
            category="album",
            content=info_txt,
            char_count=len(info_txt),
            platform_hint="웹 유통사 기본 정보 입력용",
        )
    )

    # 2. Album Description / Pitch Intro card
    desc = (a.description.value or "").strip()
    cards.append(
        WebPortalCopyCard(
            id="album_description",
            title="앨범 소개글",
            category="description",
            content=desc,
            char_count=len(desc),
            recommended_max_chars=1000,
            platform_hint="일반 1,000자 권장",
        )
    )

    # 3. [Credit] Block
    credit_txt = format_melon_credit_block(release)
    cards.append(
        WebPortalCopyCard(
            id="credit_block",
            title="[Credit] 블록",
            category="credits",
            content=credit_txt,
            char_count=len(credit_txt),
            platform_hint="앨범 소개 하단 첨부용",
        )
    )

    # 4. Track summary table text
    track_lines: list[str] = []
    for tr in release.tracks:
        tname = tr.title_kr.value or tr.title_en.value or f"Track {tr.track_no}"
        feats_val = tr.featured_artists.value or []
        has_feat_already = "feat." in tname.lower() or "ft." in tname.lower()
        feats = f" (feat. {', '.join(feats_val)})" if feats_val and not has_feat_already else ""
        exp = " [19금]" if tr.explicit == "EXPLICIT" else ""
        title_flag = " ★타이틀" if tr.is_title_track else ""
        lyr_str = "없음(Inst.)" if tr.is_instrumental else ", ".join(tr.lyricist.value or ["-"])
        cmp_str = ", ".join(tr.composer.value or ["-"])
        arr_str = ", ".join(tr.arranger.value or ["-"])
        track_lines.append(
            f"{tr.track_no}. {tname}{feats}{title_flag}{exp}\n"
            f"   작사: {lyr_str} · 작곡: {cmp_str} · 편곡: {arr_str}"
        )
    track_summary = "\n".join(track_lines)
    cards.append(
        WebPortalCopyCard(
            id="track_credits_summary",
            title="트랙별 크레딧",
            category="tracks",
            content=track_summary,
            char_count=len(track_summary),
            platform_hint="트랙별 작사·작곡·편곡 입력용",
        )
    )

    # 5. YouTube per-track Generative AI disclosure card
    part_labels = {
        "HUMAN": "사람",
        "HUMAN_AND_AI": "사람+AI",
        "AI": "AI",
        "NA": "해당 없음",
    }
    ai_level_labels = {
        "NONE": "생성형 AI 미사용",
        "PARTIAL": "일부 생성형 AI",
        "FULL": "전체 생성형 AI",
    }
    ai_lines: list[str] = []
    for tr in release.tracks:
        tname = tr.title_kr.value or tr.title_en.value or f"Track {tr.track_no}"
        disc = tr.ai_disclosure
        lvl = disc.classify(tr.is_instrumental) if disc is not None else "NONE"
        if lvl == "NONE" or disc is None:
            ai_lines.append(f"{tr.track_no}. {tname} → 아니요 (생성형 AI 미사용)")
        else:
            comp_txt = part_labels.get(disc.composition, "사람")
            lyr_key = "NA" if tr.is_instrumental else disc.lyrics
            voc_key = "NA" if tr.is_instrumental else disc.vocal
            lyr_txt = part_labels.get(lyr_key, "사람")
            voc_txt = part_labels.get(voc_key, "사람")
            arr_txt = part_labels.get(disc.arrangement, "사람")
            ai_lines.append(
                f"{tr.track_no}. {tname} → 예 ({ai_level_labels[lvl]}) | "
                f"작곡·멜로디: {comp_txt} · 작사: {lyr_txt} · 보컬: {voc_txt} · 편곡·연주: {arr_txt}"
            )
    art_lvl = release.risk_gates.ai_usage_artwork or "NONE"
    if art_lvl in ("PARTIAL", "FULL"):
        ai_lines.append(f"앨범 커버 아트워크 → 예 ({ai_level_labels[art_lvl]})")
    else:
        ai_lines.append("앨범 커버 아트워크 → 아니요 (생성형 AI 미사용)")
    ai_content = "\n".join(ai_lines)
    cards.append(
        WebPortalCopyCard(
            id="youtube_ai_disclosure",
            title="YouTube 생성형 AI 사용 신고",
            category="ai_disclosure",
            content=ai_content,
            char_count=len(ai_content),
            platform_hint="YouTube 정책 · 전 트랙 필수 입력",
        )
    )

    # 6. Spotify for Artists Editorial Pitching Card
    focus_tr = next(
        (tr for tr in release.tracks if tr.is_title_track),
        release.tracks[0] if release.tracks else None,
    )
    if focus_tr is not None:
        raw_focus = focus_tr.title_en.value or focus_tr.title_kr.value or f"Track {focus_tr.track_no}"
        focus_title = to_apple_title_case(raw_focus)
        focus_vocal_mode = "Instrumental" if focus_tr.is_instrumental else "Vocal"
    else:
        focus_title = alb_title_en
        focus_vocal_mode = "-"
    mood_txt = release.editorial_pitch.primary_mood or "-"
    inst_txt = ", ".join(release.editorial_pitch.key_instruments) if release.editorial_pitch.key_instruments else "-"
    genre_pair = f"{a.genre_primary.value or '-'} / {a.genre_sub.value or '-'}"
    pitch_intro = desc[:500] if desc else "(앨범 소개글 미입력 — 영문 500자 이내 요약 권장)"
    pitch_lines = [
        f"포커스 트랙(Focus Track): {focus_title}",
        f"보컬/연주 구분: {focus_vocal_mode}",
        f"대표/세부 장르: {genre_pair}",
        f"무드 / 주요 악기: {mood_txt} / {inst_txt}",
        f"발매 예정일: {a.release_date.value or '-'}",
        "체크: 최소 발매 7일 전 제출 시 팔로워 Release Radar 자동 편입",
        "",
        "[피칭 초안]",
        pitch_intro,
    ]
    pitch_txt = "\n".join(pitch_lines)
    cards.append(
        WebPortalCopyCard(
            id="spotify_editorial_pitch",
            title="Spotify for Artists 피칭 카드",
            category="pitching",
            content=pitch_txt,
            char_count=len(pitch_intro),
            recommended_max_chars=500,
            platform_hint="Spotify for Artists 피칭 · 발매 최소 7일 전 권장",
        )
    )

    # 7. KOMCA · FKMP Post-Release Rights Registration Kit
    komca_lines: list[str] = [
        "※ KOMCA 작품 신고는 음원 정식 발매 후 국내 음원사이트(멜론/지니 등) '곡 정보(작사·작곡·편곡 노출)' 화면 캡처 첨부가 필수입니다.",
        "",
    ]
    for tr in release.tracks:
        tname = tr.title_kr.value or tr.title_en.value or f"Track {tr.track_no}"
        disc = tr.ai_disclosure
        lvl = disc.classify(tr.is_instrumental) if disc is not None else "NONE"
        if lvl == "FULL":
            komca_lines.append(
                f"{tr.track_no}. {tname} → ⚠️ 전체 AI 생성곡 — KOMCA 신탁 등록 및 저작권료 정산 제외 대상"
            )
            continue
        ai_note = " (일부 AI 활용)" if lvl == "PARTIAL" else ""
        lyr_str = "없음(Inst.)" if tr.is_instrumental else (", ".join(tr.lyricist.value or []) or "-")
        cmp_str = ", ".join(tr.composer.value or []) or "-"
        arr_str = ", ".join(tr.arranger.value or []) or "-"
        perf_parts = list(tr.primary_artists.value or a.primary_artists.value or [])
        for f_art in tr.featured_artists.value or []:
            if f_art not in perf_parts:
                perf_parts.append(f_art)
        perf_str = ", ".join(perf_parts) or "-"
        share_str = ""
        if tr.rights_shares:
            formatted_shares = ", ".join(f"{k}({v:g}%)" for k, v in tr.rights_shares.items())
            share_str = f" | 지분: {formatted_shares}"
        komca_lines.append(
            f"{tr.track_no}. {tname}{ai_note}\n"
            f"   작사: {lyr_str} · 작곡: {cmp_str} · 편곡: {arr_str}{share_str}\n"
            f"   실연(FKMP): {perf_str}"
        )
    komca_txt = "\n".join(komca_lines).strip()
    cards.append(
        WebPortalCopyCard(
            id="komca_fkmp_kit",
            title="KOMCA · 음실련 사후 권리 등록 키트",
            category="rights",
            content=komca_txt,
            char_count=len(komca_txt),
            platform_hint="발매 후 저작권·실연자 협회 등록용",
        )
    )

    # 8. RIAK MIMS (ISRC · Music.UCI) Application Summary
    artists_en = ", ".join(a.primary_artists_en.value or []) or "-"
    mims_lines: list[str] = [
        f"앨범명(국문 / 영문): {alb_title_kr} / {alb_title_en}",
        f"아티스트명(국문 / 영문): {artists} / {artists_en}",
        f"기획사/제작사: {a.label_name.value or '-'}",
        f"발매일: {a.release_date.value or '-'}",
        "",
        "[트랙별 ISRC · UCI 신청 내역]",
    ]
    for tr in release.tracks:
        tname = tr.title_kr.value or tr.title_en.value or f"Track {tr.track_no}"
        dur = tr.duration.value or "-"
        isrc_val = tr.isrc.value or "신규 발급 필요"
        uci_val = tr.uci.value or "신규 발급 필요"
        mims_lines.append(
            f"{tr.track_no}. {tname} | 재생시간: {dur} | ISRC: {isrc_val} | UCI: {uci_val}"
        )
    mims_txt = "\n".join(mims_lines)
    cards.append(
        WebPortalCopyCard(
            id="riak_mims_summary",
            title="음산협(RIAK MIMS) ISRC · UCI 신청 요약",
            category="codes",
            content=mims_txt,
            char_count=len(mims_txt),
            platform_hint="mims.or.kr 웹 신청 참고용",
        )
    )

    # 9. Per-track cleaned lyrics cards
    for tr in release.tracks:
        tname = tr.title_kr.value or tr.title_en.value or f"Track {tr.track_no}"
        if tr.is_instrumental or not (tr.lyrics.value or "").strip():
            cleaned = "(가사 없음 — Instrumental)"
        else:
            cleaned, _ = clean_lyrics(tr.lyrics.value or "")
        cards.append(
            WebPortalCopyCard(
                id=f"lyrics_track_{tr.track_no}",
                title=f"트랙 {tr.track_no} 가사 — {tname}",
                category="lyrics",
                content=cleaned,
                char_count=len(cleaned),
                platform_hint="",
            )
        )

    return WebPortalCopyCardsResponse(cards=cards)
