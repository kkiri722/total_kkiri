from __future__ import annotations

import datetime as dt
import re
from typing import Any, Optional

from app.compiler.romanizer import has_hangul, romanize_korean
from app.dictionaries.rules_data import (
    ARTIST_MULTI_SEPARATOR_REGEX,
    COVER_FORBIDDEN_OCR_REGEX,
    COVER_MARKER_REGEX,
    EXPLICIT_IN_TITLE_REGEX,
    PROFANITY_WORDS,
    PROHIBITED_ARTIST_REGEX,
    PROHIBITED_TITLE_REGEX,
    SELF_CENSORED_REGEX,
    VA_ABBR_REGEX,
)
from app.qa.helpers import (
    clean_lyrics,
    detect_placeholder,
    extract_feat_from_title,
    has_apple_title_case_violation,
    has_lyrics_repeat_abbr,
    has_lyrics_section_label,
    has_lyrics_trailing_punct,
    is_valid_gtin,
    is_valid_isrc,
    normalize_global_version,
    normalize_nfc_lower,
    strip_emoji_and_control_chars,
    to_apple_title_case,
)
from app.schemas.qa import LocalMediaQAReport, QAIssue, QASummary
from app.schemas.release import CanonicalRelease, TargetMarket, TrackMetadata


class QARuleEngine:
    """Deterministic 39-rule QA validation engine for KR & Global music distribution."""

    def run(
        self,
        release: CanonicalRelease,
        target_market: TargetMarket = "BOTH",
        media_report: Optional[LocalMediaQAReport] = None,
        template_meta: Optional[dict[str, Any]] = None,
    ) -> tuple[list[QAIssue], QASummary]:
        issues: list[QAIssue] = []
        template_meta = template_meta or {}

        # --- Album & Track Artist Rules (ART-01 .. ART-07) ---
        self._check_artist_rules(release, target_market, issues)

        # --- Title Rules (TTL-01 .. TTL-06) ---
        self._check_title_rules(release, target_market, issues)

        # --- Featuring & Remix Rules (FEA-01 .. FEA-03) ---
        self._check_featuring_rules(release, target_market, issues)

        # --- Credits & Rights Shares Rules (CRD-01 .. CRD-04) ---
        self._check_credit_rules(release, target_market, issues)

        # --- Lyrics Rules (LYR-01 .. LYR-04) ---
        self._check_lyrics_rules(release, issues)

        # --- Explicit / Clean Rules (EXP-01 .. EXP-03) ---
        self._check_explicit_rules(release, target_market, issues)

        # --- Local Media Rules: Audio (AUD-01 .. AUD-04) & Cover (COV-01 .. COV-02) ---
        self._check_media_rules(release, target_market, media_report, issues)

        # --- Identifier Codes Rule (COD-01) ---
        self._check_code_rules(release, issues)

        # --- Risk Gate Rules: Leased Beats & AI (RGT-01 .. RGT-03) ---
        self._check_risk_gate_rules(release, target_market, issues)

        # --- Template & Leadtime Rules (TPL-01 .. TPL-02) ---
        self._check_template_rules(release, template_meta, issues)

        error_count = sum(1 for i in issues if i.severity == "ERROR")
        warn_count = sum(1 for i in issues if i.severity == "WARN")
        summary = QASummary(
            error_count=error_count,
            warn_count=warn_count,
            auto_fixed_count=0,
            pass_count=max(0, 39 - len({i.rule_id for i in issues})),
            can_export_clean=(error_count == 0),
        )
        return issues, summary

    def _check_artist_rules(
        self,
        release: CanonicalRelease,
        target_market: TargetMarket,
        issues: list[QAIssue],
    ) -> None:
        album_artists = release.album.primary_artists.value or []
        all_artist_entries: list[tuple[str, str, bool]] = [
            ("album.primary_artists", name, release.album.is_permanent_group)
            for name in album_artists
        ]
        for idx, tr in enumerate(release.tracks):
            for name in tr.primary_artists.value or []:
                all_artist_entries.append(
                    (f"tracks[{idx}].primary_artists", name, tr.is_permanent_group)
                )

        # ART-01: Prohibited role/instrument/year/SEO words
        for fkey, name, _ in all_artist_entries:
            if PROHIBITED_ARTIST_REGEX.search(name):
                cleaned = PROHIBITED_ARTIST_REGEX.sub("", name)
                cleaned = re.sub(r"\(\s*\)", "", cleaned)
                cleaned = re.sub(r"\s+", " ", cleaned).strip(" -/")
                issues.append(
                    QAIssue(
                        rule_id="ART-01",
                        severity="ERROR",
                        field_key=fkey,
                        message=f"아티스트명 '{name}'에 역할·악기·연도·검색 유도 금지어가 포함되어 있습니다.",
                        suggestion_value=cleaned or None,
                    )
                )

        # ART-02: Compound artist separator when not a permanent group
        for fkey, name, is_group in all_artist_entries:
            if not is_group and ARTIST_MULTI_SEPARATOR_REGEX.search(name):
                split_names = [
                    p.strip()
                    for p in ARTIST_MULTI_SEPARATOR_REGEX.split(name)
                    if p.strip() and not re.match(r"^(?:&|and|with|x|feat\.?|ft\.?|vs\.?)$", p, re.I)
                ]
                issues.append(
                    QAIssue(
                        rule_id="ART-02",
                        severity="ERROR",
                        field_key=fkey,
                        message=f"단일 아티스트 칸에 복수 아티스트 구분자가 포함되어 있습니다: '{name}'. 정식 그룹이 아니면 개별 분리해야 합니다.",
                        suggestion_value=", ".join(split_names) if split_names else None,
                    )
                )

        # ART-03: Spelling / casing / KR-EN consistency across album & tracks
        # Case/accent inconsistency among track artists or album artist
        track_artist_names = [
            name for tr in release.tracks for name in (tr.primary_artists.value or [])
        ]
        combined_names = album_artists + track_artist_names
        by_lower: dict[str, set[str]] = {}
        for n in combined_names:
            by_lower.setdefault(normalize_nfc_lower(n), set()).add(n)
        for variants in by_lower.values():
            if len(variants) > 1:
                canonical = sorted(variants)[0]
                issues.append(
                    QAIssue(
                        rule_id="ART-03",
                        severity="ERROR",
                        field_key="album.primary_artists",
                        message=f"동일 아티스트명의 대소문자·철자 표기가 일관되지 않습니다: {', '.join(sorted(variants))}.",
                        suggestion_value=canonical,
                        can_apply_all=True,
                    )
                )
        # Also detect album KR name vs track EN name mismatch (e.g., 바끼리 vs BAKKIRI)
        if album_artists and track_artist_names:
            alb_set = {normalize_nfc_lower(a) for a in album_artists}
            trk_set = {normalize_nfc_lower(a) for a in track_artist_names}
            if not alb_set.intersection(trk_set):
                issues.append(
                    QAIssue(
                        rule_id="ART-03",
                        severity="ERROR",
                        field_key="album.primary_artists",
                        message=f"앨범 아티스트({', '.join(album_artists)})와 트랙 아티스트({', '.join(sorted(set(track_artist_names)))}) 표기가 서로 다릅니다.",
                        suggestion_value=track_artist_names[0],
                        can_apply_all=True,
                    )
                )

        # ART-04: Various Artists placement & abbreviations
        for idx, tr in enumerate(release.tracks):
            for name in tr.primary_artists.value or []:
                if normalize_nfc_lower(name) == "various artists" or VA_ABBR_REGEX.match(name.strip()):
                    issues.append(
                        QAIssue(
                            rule_id="ART-04",
                            severity="ERROR",
                            field_key=f"tracks[{idx}].primary_artists",
                            message=f"트랙 단위에는 Various Artists 또는 약어('{name}')를 사용할 수 없습니다.",
                        )
                    )
        for name in album_artists:
            if VA_ABBR_REGEX.match(name.strip()) and name.strip() != "Various Artists":
                issues.append(
                    QAIssue(
                        rule_id="ART-04",
                        severity="ERROR",
                        field_key="album.primary_artists",
                        message=f"Various Artists 약어/오타('{name}')는 반려 사유입니다. 정확히 'Various Artists'로 표기해야 합니다.",
                        suggestion_value="Various Artists",
                    )
                )

        # ART-05: 4 unique primary artists conflict (Melon 4+ vs Global 5+)
        unique_track_primaries = {
            normalize_nfc_lower(n)
            for tr in release.tracks
            for n in (tr.primary_artists.value or [])
        }
        if len(unique_track_primaries) == 4 and target_market == "BOTH":
            issues.append(
                QAIssue(
                    rule_id="ART-05",
                    severity="WARN",
                    field_key="album.primary_artists",
                    message="참여 메인 아티스트가 4명입니다. 멜론은 4인부터 Various Artists 가능하지만 Apple/Spotify는 5인부터 VA를 적용(4인은 개별 표기)하므로 타깃별 분기가 필요합니다.",
                )
            )

        # ART-06: Melon homonym prevention URL
        if target_market in ("KR", "BOTH") and release.risk_gates.has_prev_melon_release:
            url = (
                release.risk_gates.melon_artist_url
                or release.album.melon_artist_url.value
                or ""
            ).strip()
            if not url:
                issues.append(
                    QAIssue(
                        rule_id="ART-06",
                        severity="WARN",
                        field_key="album.melon_artist_url",
                        message="기존 멜론 발매 이력이 있으나 멜론 아티스트 페이지 URL이 비어 있습니다. 동명이인 혼입 방지를 위해 아티스트 URL을 입력하세요.",
                    )
                )
            elif "albumId" in url or "songId" in url or "album/detail" in url or "song/detail" in url:
                issues.append(
                    QAIssue(
                        rule_id="ART-06",
                        severity="WARN",
                        field_key="album.melon_artist_url",
                        message="멜론 URL에 앨범/곡 링크가 입력되었습니다. 반드시 아티스트 페이지 URL(artistId 포함)을 입력해야 합니다.",
                    )
                )
            elif any(
                dom in url.lower()
                for dom in (
                    "instagram.com",
                    "youtube.com",
                    "youtu.be",
                    "tiktok.com",
                    "soundcloud.com",
                    "spotify.com",
                    "music.apple.com",
                )
            ):
                issues.append(
                    QAIssue(
                        rule_id="ART-06",
                        severity="ERROR",
                        field_key="album.melon_artist_url",
                        message="국내 유통 양식에는 SNS나 해외 플랫폼 URL이 아닌 멜론 아티스트 URL(melon.com/artist/...)을 입력해야 합니다.",
                    )
                )

        # ART-07: Track primary artist appearing on all tracks missing from album primary artists
        if len(release.tracks) > 0 and album_artists:
            alb_norm = {normalize_nfc_lower(a) for a in album_artists}
            if "various artists" not in alb_norm:
                common_artists: Optional[set[str]] = None
                for tr in release.tracks:
                    t_set = {normalize_nfc_lower(a) for a in (tr.primary_artists.value or [])}
                    common_artists = t_set if common_artists is None else (common_artists & t_set)
                if common_artists:
                    for ca in sorted(common_artists):
                        if ca not in alb_norm:
                            # Find original casing
                            orig = next(
                                (
                                    a
                                    for a in (release.tracks[0].primary_artists.value or [])
                                    if normalize_nfc_lower(a) == ca
                                ),
                                ca,
                            )
                            issues.append(
                                QAIssue(
                                    rule_id="ART-07",
                                    severity="ERROR",
                                    field_key="album.primary_artists",
                                    message=f"전 트랙 공통 메인 아티스트 '{orig}'가 앨범 레벨 아티스트 목록에 누락되었습니다.",
                                    suggestion_value=", ".join(album_artists + [orig]),
                                )
                            )

    def _check_title_rules(
        self,
        release: CanonicalRelease,
        target_market: TargetMarket,
        issues: list[QAIssue],
    ) -> None:
        # Collect text fields to check TTL-01 (emoji & control chars)
        text_checks: list[tuple[str, Optional[str]]] = [
            ("album.title_kr", release.album.title_kr.value),
            ("album.title_en", release.album.title_en.value),
        ]
        for idx, tr in enumerate(release.tracks):
            text_checks.append((f"tracks[{idx}].title_kr", tr.title_kr.value))
            text_checks.append((f"tracks[{idx}].title_en", tr.title_en.value))
            text_checks.append((f"tracks[{idx}].lyrics", tr.lyrics.value))

        for fkey, val in text_checks:
            if not val:
                continue
            cleaned, changed = strip_emoji_and_control_chars(val)
            # For lyrics, preserve newlines/tabs check only on control chars/emoji
            if fkey.endswith(".lyrics"):
                from app.dictionaries.rules_data import CONTROL_CHAR_REGEX, EMOJI_REGEX

                if CONTROL_CHAR_REGEX.search(val) or EMOJI_REGEX.search(val):
                    c_lyr = CONTROL_CHAR_REGEX.sub("", EMOJI_REGEX.sub("", val))
                    issues.append(
                        QAIssue(
                            rule_id="TTL-01",
                            severity="ERROR",
                            field_key=fkey,
                            message="가사에 이모지 또는 비인쇄 제어문자가 포함되어 있습니다.",
                            suggestion_value=c_lyr,
                        )
                    )
            elif changed:
                issues.append(
                    QAIssue(
                        rule_id="TTL-01",
                        severity="ERROR",
                        field_key=fkey,
                        message=f"메타데이터에 이모지, 탭, 앞뒤 불필요 공백 또는 제어문자가 포함되어 있습니다: '{val}'.",
                        suggestion_value=cleaned,
                        can_apply_all=True,
                    )
                )

        # TTL-02: Apple Title Case check on English titles
        en_titles: list[tuple[str, Optional[str]]] = [
            ("album.title_en", release.album.title_en.value or release.album.title_kr.value),
        ]
        for idx, tr in enumerate(release.tracks):
            en_titles.append(
                (f"tracks[{idx}].title_en", tr.title_en.value or tr.title_kr.value)
            )
        for fkey, title in en_titles:
            if title and has_apple_title_case_violation(title):
                fixed = to_apple_title_case(title)
                issues.append(
                    QAIssue(
                        rule_id="TTL-02",
                        severity="WARN",
                        field_key=fkey,
                        message=f"영문 제목 '{title}'이 Apple Music Title Case 규칙과 다릅니다.",
                        suggestion_value=fixed,
                        can_apply_all=True,
                    )
                )

        # TTL-03: Prohibited suffixes/badges/filenames/track numbers in title
        title_fields: list[tuple[str, Optional[str]]] = [
            ("album.title_kr", release.album.title_kr.value),
            ("album.title_en", release.album.title_en.value),
        ]
        for idx, tr in enumerate(release.tracks):
            title_fields.append((f"tracks[{idx}].title_kr", tr.title_kr.value))
            title_fields.append((f"tracks[{idx}].title_en", tr.title_en.value))

        for fkey, title in title_fields:
            if title and PROHIBITED_TITLE_REGEX.search(title):
                cleaned = PROHIBITED_TITLE_REGEX.sub("", title)
                cleaned = re.sub(r"\(\s*\)|\[\s*\]", "", cleaned)
                cleaned = re.sub(r"\s+", " ", cleaned).strip()
                issues.append(
                    QAIssue(
                        rule_id="TTL-03",
                        severity="ERROR",
                        field_key=fkey,
                        message=f"제목 '{title}'에 금지된 부가정보(Original Mix, Official, 파일명, 트랙번호, Prod. by 등)가 포함되어 있습니다.",
                        suggestion_value=cleaned or None,
                    )
                )

        # TTL-04: Version abbreviations (Inst./Ver.) and nested consecutive parentheses in GLOBAL/BOTH
        if target_market in ("GLOBAL", "BOTH"):
            for idx, tr in enumerate(release.tracks):
                tval = tr.title_en.value or tr.title_kr.value or ""
                vval = tr.version.value or ""
                combined = f"{tval} {vval}".strip()
                if re.search(r"(?i)\b(inst|ver)\.", combined) or len(re.findall(r"\([^\)]+\)", tval)) >= 2:
                    tval_en = romanize_korean(tval) if has_hangul(tval) else tval
                    suggested = normalize_global_version(to_apple_title_case(tval_en))
                    issues.append(
                        QAIssue(
                            rule_id="TTL-04",
                            severity="WARN",
                            field_key=f"tracks[{idx}].title_en",
                            message=f"글로벌 타깃에서는 Inst./Ver. 약어 및 연속 소괄호 (...) (...) 대신 전체 철자(Instrumental/Version)와 대괄호 [] 중첩을 권장합니다.",
                            suggestion_value=suggested,
                        )
                    )

        # TTL-05: 1-track Single album_title == main_track.title
        alb_type = (release.album.album_type.value or "").lower()
        is_single = alb_type in ("싱글", "single", "디지털 싱글", "digital single")
        non_inst_remix_tracks = [
            tr
            for tr in release.tracks
            if not tr.is_instrumental
            and "inst" not in (tr.version.value or "").lower()
            and "remix" not in (tr.version.value or "").lower()
        ]
        if is_single and len(non_inst_remix_tracks) == 1:
            main_title = (
                non_inst_remix_tracks[0].title_kr.value
                or non_inst_remix_tracks[0].title_en.value
                or ""
            ).strip()
            alb_title = (
                release.album.title_kr.value or release.album.title_en.value or ""
            ).strip()
            if main_title and alb_title and normalize_nfc_lower(main_title) != normalize_nfc_lower(alb_title):
                issues.append(
                    QAIssue(
                        rule_id="TTL-05",
                        severity="ERROR",
                        field_key="album.title_kr",
                        message=f"1트랙 싱글에서는 앨범명('{alb_title}')과 대표 곡명('{main_title}')이 일치해야 합니다.",
                        suggestion_value=main_title,
                    )
                )

        # TTL-06: Cover song original artist marker in title
        for idx, tr in enumerate(release.tracks):
            tval = tr.title_kr.value or tr.title_en.value or ""
            if tr.is_cover and COVER_MARKER_REGEX.search(tval):
                cleaned = COVER_MARKER_REGEX.sub("", tval)
                cleaned = re.sub(r"\(\s*\)", "", cleaned).strip()
                issues.append(
                    QAIssue(
                        rule_id="TTL-06",
                        severity="ERROR",
                        field_key=f"tracks[{idx}].title_kr",
                        message=f"커버곡 제목('{tval}')에 원곡자/Cover of 표기를 넣을 수 없습니다. 국내 유통 시 원작자 개작·사용 동의서가 필요합니다.",
                        suggestion_value=cleaned or None,
                    )
                )

    def _check_featuring_rules(
        self,
        release: CanonicalRelease,
        target_market: TargetMarket,
        issues: list[QAIssue],
    ) -> None:
        for idx, tr in enumerate(release.tracks):
            t_kr = tr.title_kr.value or ""
            t_en = tr.title_en.value or ""
            t_ver = tr.version.value or ""

            # FEA-01: feat./ft./featuring inside title on GLOBAL/BOTH, or ft. abbreviation anywhere
            for fkey, txt in [
                (f"tracks[{idx}].title_kr", t_kr),
                (f"tracks[{idx}].title_en", t_en),
                (f"tracks[{idx}].version", t_ver),
            ]:
                if not txt:
                    continue
                base_title, feats = extract_feat_from_title(txt)
                has_ft_abbr = bool(re.search(r"(?i)\bft\.", txt))
                if feats and (target_market in ("GLOBAL", "BOTH") or has_ft_abbr):
                    msg = (
                        f"제목·버전란('{txt}')의 약어 'ft.' 대신 표준 'feat.' 표기 및 피처링 필드({', '.join(feats)}) 분리를 권장합니다."
                        if has_ft_abbr
                        else (
                            f"피처링 칸이 따로 있는 양식이나 글로벌(DDEX) 기준에서는 제목('{txt}')에서 "
                            f"'(feat. ...)'를 빼고 피처링 필드({', '.join(feats)})로 분리하는 것을 권장합니다. "
                            f"국내 전용 표기라면 [승인]할 수 있습니다."
                        )
                    )
                    issues.append(
                        QAIssue(
                            rule_id="FEA-01",
                            severity="WARN",
                            field_key=fkey,
                            message=msg,
                            suggestion_value=base_title,
                            can_apply_all=True,
                        )
                    )

            # FEA-02: Role overlap (Primary & Featuring, or Featuring & With)
            prim_set = {normalize_nfc_lower(a) for a in (tr.primary_artists.value or [])}
            feat_set = {normalize_nfc_lower(a) for a in (tr.featured_artists.value or [])}
            with_set = {normalize_nfc_lower(a) for a in (tr.with_artists.value or [])}
            if prim_set & feat_set:
                dup = ", ".join(sorted(prim_set & feat_set))
                issues.append(
                    QAIssue(
                        rule_id="FEA-02",
                        severity="ERROR",
                        field_key=f"tracks[{idx}].featured_artists",
                        message=f"트랙 {tr.track_no}에서 동일 아티스트({dup})가 Primary와 Featuring에 중복 배정되었습니다.",
                    )
                )
            if feat_set & with_set:
                dup = ", ".join(sorted(feat_set & with_set))
                issues.append(
                    QAIssue(
                        rule_id="FEA-02",
                        severity="ERROR",
                        field_key=f"tracks[{idx}].featured_artists",
                        message=f"트랙 {tr.track_no}에서 동일 아티스트({dup})가 Featuring과 With에 중복 배정되었습니다.",
                    )
                )

            # FEA-03: Remixer credit without track version
            remixers = tr.remixer.value or []
            if remixers and not (tr.version.value or "").strip():
                issues.append(
                    QAIssue(
                        rule_id="FEA-03",
                        severity="ERROR",
                        field_key=f"tracks[{idx}].version",
                        message=f"트랙 {tr.track_no}에 리믹서 크레딧({', '.join(remixers)})이 있으나 버전(Mix Version)이 비어 있습니다.",
                        suggestion_value=f"{remixers[0]} Remix",
                    )
                )

    def _check_credit_rules(
        self,
        release: CanonicalRelease,
        target_market: TargetMarket,
        issues: list[QAIssue],
    ) -> None:
        for idx, tr in enumerate(release.tracks):
            t_title = (tr.title_kr.value or tr.title_en.value or "").lower()
            t_ver = (tr.version.value or "").lower()
            lyrics_txt = (tr.lyrics.value or "").strip()
            is_inst = (
                tr.is_instrumental
                or "inst" in t_ver
                or "(inst" in t_title
                or "가사 없음" in lyrics_txt
            )

            # CRD-01: Apple 3 mandatory credit categories (Performer, Comp/Lyrics, Prod/Eng)
            has_performer = bool(tr.primary_artists.value or release.album.primary_artists.value)
            has_comp = bool(tr.composer.value)
            has_lyricist = bool(tr.lyricist.value)
            has_prod = bool(tr.producer.value or tr.arranger.value or tr.mixer.value or tr.masterer.value)

            missing_cats: list[str] = []
            if not has_performer:
                missing_cats.append("실연자(Performer)")
            if not has_comp or (not is_inst and not has_lyricist):
                missing_cats.append("작사/작곡(Composition & Lyrics)")
            if not has_prod:
                missing_cats.append("프로덕션/엔지니어링(Producer/Mix/Master)")

            if missing_cats:
                issues.append(
                    QAIssue(
                        rule_id="CRD-01",
                        severity="ERROR",
                        field_key=f"tracks[{idx}].composer",
                        message=f"트랙 {tr.track_no}에 Apple Music 필수 크레딧 카테고리({', '.join(missing_cats)})가 누락되었습니다.",
                    )
                )

            # CRD-02: Instrumental track must NOT have lyricist
            if is_inst and tr.lyricist.value:
                issues.append(
                    QAIssue(
                        rule_id="CRD-02",
                        severity="ERROR",
                        field_key=f"tracks[{idx}].lyricist",
                        message=f"트랙 {tr.track_no}은 연주곡(가사 없음/Instrumental)이므로 작사가({', '.join(tr.lyricist.value)})를 비워야 합니다.",
                        suggestion_value="",
                    )
                )

            # CRD-03: Composer/Lyricist/Arranger stage name / alias / KOMCA warning
            stage_names = {
                normalize_nfc_lower(n)
                for n in (
                    (release.album.primary_artists.value or [])
                    + (tr.primary_artists.value or [])
                    + (tr.featured_artists.value or [])
                )
            }
            credit_people = [
                ("composer", tr.composer.value or []),
                ("lyricist", tr.lyricist.value or []),
                ("arranger", tr.arranger.value or []),
            ]
            flagged_names: list[str] = []
            for _, names in credit_people:
                for n in names:
                    n_strip = n.strip()
                    n_low = normalize_nfc_lower(n_strip)
                    is_single_en_alias = (
                        bool(re.match(r"^[A-Za-z0-9_.\-]{2,}$", n_strip))
                        and " " not in n_strip
                        and not release.risk_gates.komca_alias_registered
                    )
                    is_placeholder_alias = n_low in ("tbd", "dj x", "unknown", "미정")
                    is_same_as_stage = n_low in stage_names and not release.risk_gates.komca_alias_registered
                    if is_placeholder_alias or is_single_en_alias or is_same_as_stage:
                        if n_strip not in flagged_names:
                            flagged_names.append(n_strip)
            if flagged_names:
                issues.append(
                    QAIssue(
                        rule_id="CRD-03",
                        severity="WARN",
                        field_key=f"tracks[{idx}].composer",
                        message=(
                            f"트랙 {tr.track_no} 저작자 크레딧({', '.join(flagged_names)})이 예명/활동명으로 보입니다. "
                            "글로벌은 법적 실명(성+이름)이 필수이며, 국내 KOMCA 정산은 실명 또는 협회 사전 등록 예명만 인정됩니다."
                        ),
                    )
                )

            # CRD-04: Royalty split shares must sum to 100.0%
            if tr.rights_shares:
                total = sum(tr.rights_shares.values())
                if abs(total - 100.0) > 1e-6:
                    issues.append(
                        QAIssue(
                            rule_id="CRD-04",
                            severity="ERROR",
                            field_key=f"tracks[{idx}].rights_shares",
                            message=f"트랙 {tr.track_no} 권리 지분 합계가 {total:.1f}%입니다. 정확히 100%가 되어야 합니다.",
                        )
                    )

    def _check_lyrics_rules(self, release: CanonicalRelease, issues: list[QAIssue]) -> None:
        for idx, tr in enumerate(release.tracks):
            lyrics = tr.lyrics.value or ""
            if not lyrics.strip() or "가사 없음" in lyrics:
                continue

            # LYR-01: Repeat abbreviations forbidden
            if has_lyrics_repeat_abbr(lyrics):
                issues.append(
                    QAIssue(
                        rule_id="LYR-01",
                        severity="ERROR",
                        field_key=f"tracks[{idx}].lyrics",
                        message=f"트랙 {tr.track_no} 가사에 반복 축약 표기((Repeat x2), x2, 후렴 반복 등)가 있습니다. 실제 가창 횟수만큼 모두 풀어 써야 합니다.",
                    )
                )

            # LYR-02: Section labels / headers forbidden
            if has_lyrics_section_label(lyrics):
                cleaned, _ = clean_lyrics(lyrics)
                issues.append(
                    QAIssue(
                        rule_id="LYR-02",
                        severity="ERROR",
                        field_key=f"tracks[{idx}].lyrics",
                        message=f"트랙 {tr.track_no} 가사에 섹션 라벨(Verse, [Chorus], 1절 등)이나 트랙 제목 헤더가 포함되어 있습니다.",
                        suggestion_value=cleaned,
                        can_apply_all=True,
                    )
                )

            # LYR-03: Trailing period or comma at line end
            if has_lyrics_trailing_punct(lyrics):
                cleaned, _ = clean_lyrics(lyrics)
                issues.append(
                    QAIssue(
                        rule_id="LYR-03",
                        severity="WARN",
                        field_key=f"tracks[{idx}].lyrics",
                        message=f"트랙 {tr.track_no} 가사 행 끝에 마침표(.) 또는 쉼표(,)가 있습니다. 규격상 제거를 권장합니다.",
                        suggestion_value=cleaned,
                        can_apply_all=True,
                    )
                )

    def _check_explicit_rules(
        self,
        release: CanonicalRelease,
        target_market: TargetMarket,
        issues: list[QAIssue],
    ) -> None:
        all_statuses = {tr.explicit for tr in release.tracks}
        for idx, tr in enumerate(release.tracks):
            t_kr = tr.title_kr.value or ""
            t_en = tr.title_en.value or ""

            # EXP-01: (Explicit) / (Dirty) in title on GLOBAL/BOTH
            if target_market in ("GLOBAL", "BOTH"):
                for fkey, txt in [
                    (f"tracks[{idx}].title_kr", t_kr),
                    (f"tracks[{idx}].title_en", t_en),
                ]:
                    if txt and EXPLICIT_IN_TITLE_REGEX.search(txt):
                        cleaned = EXPLICIT_IN_TITLE_REGEX.sub("", txt).strip()
                        issues.append(
                            QAIssue(
                                rule_id="EXP-01",
                                severity="ERROR",
                                field_key=fkey,
                                message=f"글로벌 플랫폼에서는 제목('{txt}')에 (Explicit) 문구를 쓰면 반려됩니다. 시스템 Explicit 플래그로 전환해야 합니다.",
                                suggestion_value=cleaned,
                            )
                        )

            # EXP-02: CLEAN without corresponding EXPLICIT
            if tr.explicit == "CLEAN" and "EXPLICIT" not in all_statuses:
                issues.append(
                    QAIssue(
                        rule_id="EXP-02",
                        severity="ERROR",
                        field_key=f"tracks[{idx}].explicit",
                        message=f"트랙 {tr.track_no}이 CLEAN으로 지정되었으나 앨범 내 대응하는 EXPLICIT 버전이 없습니다.",
                        suggestion_value="NOT_EXPLICIT",
                    )
                )

            # EXP-03: Profanity in lyrics vs explicit status mismatch
            lyrics = tr.lyrics.value or ""
            if lyrics:
                low_lyrics = lyrics.lower()
                found_profanity = [w for w in PROFANITY_WORDS if w in low_lyrics]
                if found_profanity and tr.explicit == "NOT_EXPLICIT":
                    issues.append(
                        QAIssue(
                            rule_id="EXP-03",
                            severity="WARN",
                            field_key=f"tracks[{idx}].explicit",
                            message=f"트랙 {tr.track_no} 가사에 비속어/성인 어휘({', '.join(found_profanity[:3])})가 검출되었으나 19금(Explicit)이 미지정 상태입니다.",
                            suggestion_value="EXPLICIT",
                        )
                    )
                elif tr.explicit == "EXPLICIT" and SELF_CENSORED_REGEX.search(lyrics):
                    issues.append(
                        QAIssue(
                            rule_id="EXP-03",
                            severity="WARN",
                            field_key=f"tracks[{idx}].lyrics",
                            message=f"트랙 {tr.track_no}이 Explicit 상태이나 가사에 자체 마스킹(*, xx, 초성)이 포함되어 있습니다. Explicit 가사는 들리는 원문 그대로 적어야 합니다.",
                        )
                    )

    def _check_media_rules(
        self,
        release: CanonicalRelease,
        target_market: TargetMarket,
        media_report: Optional[LocalMediaQAReport],
        issues: list[QAIssue],
    ) -> None:
        if not media_report:
            return

        audios = media_report.audio_files
        # AUD-01: Format/channel/sample_rate/bit_depth/float check
        for a in audios:
            bad_reasons: list[str] = []
            if a.channels != 2:
                bad_reasons.append(f"채널={a.channels}ch(스테레오 2ch 필수)")
            if a.sample_rate < 44100:
                bad_reasons.append(f"샘플레이트={a.sample_rate}Hz(44100Hz 이상 필수)")
            if a.bit_depth not in (16, 24):
                bad_reasons.append(f"비트뎁스={a.bit_depth}bit(16/24bit 필수)")
            if a.format_tag == 3:
                bad_reasons.append("32-bit IEEE Float WAV(유통사 반려 가능)")
            if bad_reasons:
                issues.append(
                    QAIssue(
                        rule_id="AUD-01",
                        severity="ERROR",
                        field_key="media.audio_files",
                        message=f"음원 '{a.filename}' 규격 미달: {', '.join(bad_reasons)}. 44.1kHz/16 또는 24bit 스테레오 PCM WAV로 재추출하세요.",
                    )
                )

        # AUD-02: Audio file count vs track count mismatch
        if len(audios) > 0 and len(release.tracks) > 0 and len(audios) != len(release.tracks):
            issues.append(
                QAIssue(
                    rule_id="AUD-02",
                    severity="ERROR",
                    field_key="media.audio_files",
                    message=f"첨부된 음원 파일 수({len(audios)}개)와 트랙리스트 곡 수({len(release.tracks)}곡)가 일치하지 않습니다.",
                )
            )

        # AUD-03: Inconsistent (sample_rate, bit_depth) across album tracks
        specs = {(a.sample_rate, a.bit_depth) for a in audios}
        if len(specs) > 1:
            spec_str = ", ".join(f"{sr}Hz/{bd}bit" for sr, bd in sorted(specs))
            issues.append(
                QAIssue(
                    rule_id="AUD-03",
                    severity="WARN",
                    field_key="media.audio_files",
                    message=f"앨범 내 트랙 간 음원 규격이 혼재되어 있습니다({spec_str}). RIAK 기준 전 트랙 통일을 권고합니다.",
                )
            )

        # AUD-04: True Peak / clipping / silence / < 30s
        for a in audios:
            warn_reasons: list[str] = []
            peak_limit = -2.0 if (a.integrated_lufs is not None and a.integrated_lufs > -14.0) else -1.0
            if a.true_peak_dbtp is not None and a.true_peak_dbtp > peak_limit:
                warn_reasons.append(f"True Peak {a.true_peak_dbtp:.1f} dBTP > {peak_limit:.1f} dBTP")
            if a.has_hard_clipping:
                warn_reasons.append("하드 클리핑 감지")
            if (a.leading_silence_sec or 0) > 2.0 or (a.trailing_silence_sec or 0) > 2.0:
                warn_reasons.append("앞/뒤 무음 2초 초과")
            if 0 < a.duration_sec < 30.0:
                warn_reasons.append(f"재생시간 {a.duration_sec:.1f}초(30초 미만 초단기 트랙)")
            if warn_reasons:
                issues.append(
                    QAIssue(
                        rule_id="AUD-04",
                        severity="WARN",
                        field_key="media.audio_files",
                        message=f"음원 '{a.filename}' 마스터링 점검 필요: {', '.join(warn_reasons)}.",
                    )
                )

        # COV-01 & COV-02: Cover artwork rules
        cov = media_report.cover_art
        if cov:
            cov_errors: list[str] = []
            if cov.width != cov.height:
                cov_errors.append(f"1:1 정사각형 아님({cov.width}x{cov.height})")
            if cov.width < 3000 or cov.height < 3000:
                cov_errors.append(f"해상도 3000px 미만({cov.width}x{cov.height})")
            if cov.color_mode in ("CMYK", "YCCK", "GRAYSCALE"):
                cov_errors.append(f"허용되지 않는 색공간({cov.color_mode}, sRGB 필수)")
            max_mb = 8.0 if target_market in ("KR", "BOTH") else 10.0
            if cov.file_size_mb > max_mb:
                cov_errors.append(f"용량 {cov.file_size_mb:.1f}MB 초과(상한 {max_mb:.0f}MB)")
            if cov.has_transparency:
                cov_errors.append("PNG 투명 픽셀 포함")
            if cov.has_exif_orientation or cov.has_embedded_icc:
                cov_errors.append("EXIF 회전 또는 내장 ICC 프로파일 존재")
            if cov_errors:
                issues.append(
                    QAIssue(
                        rule_id="COV-01",
                        severity="ERROR",
                        field_key="media.cover_art",
                        message=f"커버 이미지 '{cov.filename}' 규격 오류: {', '.join(cov_errors)}.",
                    )
                )

            cov_warns: list[str] = []
            if cov.ocr_detected_text:
                joined_ocr = " ".join(cov.ocr_detected_text)
                if COVER_FORBIDDEN_OCR_REGEX.search(joined_ocr):
                    cov_warns.append(f"금지 문구/URL/로고 의심 텍스트 검출({joined_ocr[:60]})")
            if cov.is_blurry:
                cov_warns.append("이미지 흐림/업스케일 의심")
            if cov_warns:
                issues.append(
                    QAIssue(
                        rule_id="COV-02",
                        severity="WARN",
                        field_key="media.cover_art",
                        message=f"커버 이미지 '{cov.filename}' 시각 검수 확인: {', '.join(cov_warns)}.",
                    )
                )

    def _check_code_rules(self, release: CanonicalRelease, issues: list[QAIssue]) -> None:
        # UPC / EAN validation
        upc_val = (release.album.upc.value or "").strip()
        if upc_val:
            if detect_placeholder(upc_val):
                issues.append(
                    QAIssue(
                        rule_id="COD-01",
                        severity="ERROR",
                        field_key="album.upc",
                        message=f"UPC/바코드 칸에 안내 문구('{upc_val}')가 남아 있습니다. 신보는 공란으로 비워야 합니다.",
                        suggestion_value="",
                    )
                )
            elif not is_valid_gtin(upc_val):
                issues.append(
                    QAIssue(
                        rule_id="COD-01",
                        severity="ERROR",
                        field_key="album.upc",
                        message=f"UPC/EAN 코드('{upc_val}')의 자릿수(12~13자리) 또는 GS1 체크디지트가 올바르지 않습니다.",
                    )
                )

        # Album code placeholder
        alb_code = (release.album.album_code.value or "").strip()
        if alb_code and detect_placeholder(alb_code):
            issues.append(
                QAIssue(
                    rule_id="COD-01",
                    severity="ERROR",
                    field_key="album.album_code",
                    message=f"앨범코드 칸에 안내 문구('{alb_code}')가 남아 있습니다. 신보 자동 발급을 위해 비워두세요.",
                    suggestion_value="",
                )
            )

        # ISRC & partial track code check
        seen_isrcs: dict[str, int] = {}
        track_codes_present: list[bool] = []
        for idx, tr in enumerate(release.tracks):
            isrc_val = (tr.isrc.value or "").strip()
            if isrc_val:
                if detect_placeholder(isrc_val):
                    issues.append(
                        QAIssue(
                            rule_id="COD-01",
                            severity="ERROR",
                            field_key=f"tracks[{idx}].isrc",
                            message=f"트랙 {tr.track_no} ISRC 칸에 유통사 안내 문구가 남아 있습니다. 기존 ISRC가 없으면 반드시 비워야 합니다.",
                            suggestion_value="",
                            can_apply_all=True,
                        )
                    )
                elif not is_valid_isrc(isrc_val):
                    issues.append(
                        QAIssue(
                            rule_id="COD-01",
                            severity="ERROR",
                            field_key=f"tracks[{idx}].isrc",
                            message=f"트랙 {tr.track_no} ISRC 형식('{isrc_val}')이 12자리 규격(CC-XXX-YY-NNNNN)과 다릅니다.",
                        )
                    )
                else:
                    norm_isrc = isrc_val.replace("-", "").upper()
                    if norm_isrc in seen_isrcs:
                        issues.append(
                            QAIssue(
                                rule_id="COD-01",
                                severity="ERROR",
                                field_key=f"tracks[{idx}].isrc",
                                message=f"트랙 {tr.track_no} ISRC('{isrc_val}')가 트랙 {seen_isrcs[norm_isrc]}과 중복됩니다.",
                            )
                        )
                    else:
                        seen_isrcs[norm_isrc] = tr.track_no

            tc_val = (tr.track_code.value or "").strip()
            track_codes_present.append(bool(tc_val))

        if any(track_codes_present) and not all(track_codes_present):
            issues.append(
                QAIssue(
                    rule_id="COD-01",
                    severity="ERROR",
                    field_key="tracks[0].track_code",
                    message="동일 앨범 내 일부 트랙에만 트랙코드가 기입되고 나머지가 비어 있습니다. 신보 시 전체 공란 또는 전체 기입으로 통일해야 합니다.",
                    suggestion_value="",
                    can_apply_all=True,
                )
            )

    def _check_risk_gate_rules(
        self,
        release: CanonicalRelease,
        target_market: TargetMarket,
        issues: list[QAIssue],
    ) -> None:
        rg = release.risk_gates

        # RGT-01: Leased beat / non-exclusive sample cannot register Content ID / Meta RM
        if rg.uses_leased_beat_or_nonexclusive_sample and (
            rg.youtube_content_id or rg.meta_rights_manager
        ):
            issues.append(
                QAIssue(
                    rule_id="RGT-01",
                    severity="ERROR",
                    field_key="risk_gates.youtube_content_id",
                    message="리스 비트 또는 비독점 샘플 사용 곡은 배타적 권리 미충족으로 YouTube Content ID 및 Meta Rights Manager를 반드시 해제(N)해야 합니다. 라이선스 PDF 증빙을 보관하세요.",
                    suggestion_value="false",
                )
            )

        # RGT-02: Missing AI 3-axis disclosure
        missing_ai = []
        if rg.ai_usage_audio is None:
            missing_ai.append("오디오")
        if rg.ai_usage_composition is None:
            missing_ai.append("작곡/가사")
        if rg.ai_usage_artwork is None:
            missing_ai.append("아트워크")
        if missing_ai:
            issues.append(
                QAIssue(
                    rule_id="RGT-02",
                    severity="ERROR",
                    field_key="risk_gates.ai_usage_audio",
                    message=f"생성형 AI 활용 고지 항목({', '.join(missing_ai)})이 미응답입니다. DDEX·Apple·YouTube 의무 고지를 위해 3축 모두 선택하세요.",
                    suggestion_value="NONE",
                )
            )

        # RGT-03: Full AI warnings for KR DSPs, Tidal, and KOMCA
        has_full_track_ai = any(
            tr.ai_disclosure is not None and tr.ai_disclosure.classify(tr.is_instrumental) == "FULL"
            for tr in release.tracks
        )
        if rg.ai_usage_audio == "FULL" or rg.ai_usage_composition == "FULL" or has_full_track_ai:
            if target_market in ("KR", "BOTH") or rg.target_tidal or rg.komca_planned:
                issues.append(
                    QAIssue(
                        rule_id="RGT-03",
                        severity="WARN",
                        field_key="risk_gates.ai_usage_audio",
                        message="완전 AI 생성 음원은 국내 주요 플랫폼(멜론·지니·FLO) 심사 차단, Tidal 삭제, KOMCA 저작권료 정산 보류(0원) 위험이 있습니다. 유료 상업 플랜 영수증 및 작업 이력을 보관하세요.",
                    )
                )

    def _check_template_rules(
        self,
        release: CanonicalRelease,
        template_meta: dict[str, Any],
        issues: list[QAIssue],
    ) -> None:
        # TPL-01: DataValidation violation or residual placeholder text
        dv_violations: list[tuple[str, str, list[str]]] = template_meta.get("data_validation_violations", [])
        for cell_ref, bad_val, allowed in dv_violations:
            issues.append(
                QAIssue(
                    rule_id="TPL-01",
                    severity="ERROR",
                    cell_ref=cell_ref,
                    field_key=f"sheet.{cell_ref}",
                    message=f"셀 {cell_ref}의 값('{bad_val}')이 양식 드롭다운 허용 목록({', '.join(allowed[:5])})에 없습니다.",
                    suggestion_value=allowed[0] if allowed else None,
                )
            )

        # Check remaining placeholder strings across album metadata & track remarks
        check_vals = [
            ("album.release_date", release.album.release_date.value),
            ("album.label_name", release.album.label_name.value),
            ("album.genre_primary", release.album.genre_primary.value),
        ]
        for idx, tr in enumerate(release.tracks):
            check_vals.append((f"tracks[{idx}].remarks", tr.remarks.value))

        for fkey, val in check_vals:
            if val and detect_placeholder(val):
                issues.append(
                    QAIssue(
                        rule_id="TPL-01",
                        severity="ERROR",
                        field_key=fkey,
                        message=f"입력값 '{val}'에 양식 예시/플레이스홀더 문구가 남아 있습니다.",
                        suggestion_value="",
                    )
                )

        # TPL-02 (release lead-time warning) intentionally removed from QA issues:
        # the release date is decided by the artist, so the app only shows a passive notice in the UI
        # and never flags it as an action item or suggests a different date.

    @staticmethod
    def _parse_date(text: str) -> Optional[dt.date]:
        m = re.match(r"^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})", text)
        if m:
            try:
                return dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
            except ValueError:
                return None
        return None
