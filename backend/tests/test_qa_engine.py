from __future__ import annotations

import datetime as dt
from pathlib import Path

import pytest

from app.compiler.ooxml_reader import read_template_bytes
from app.qa.engine import QARuleEngine
from app.schemas.qa import AudioFileQAReport, CoverArtQAReport, LocalMediaQAReport
from app.schemas.release import (
    AlbumMetadata,
    CanonicalRelease,
    ExtractedField,
    RiskGates,
    TrackMetadata,
)

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
_SONY_FORMS_DIR = (
    ROOT_DIR
    / "assets"
    / "1. 디지털릴리즈양식 (엑셀 국내,해외)-20261203T041510Z-1-001"
    / "1. 디지털릴리즈양식 (엑셀 국내,해외)"
)


def _ef(val):
    return ExtractedField(value=val, mode="EXPLICIT", confidence=1.0)


def _clean_release() -> CanonicalRelease:
    return CanonicalRelease(
        album=AlbumMetadata(
            title_kr=_ef("Midnight Walk"),
            title_en=_ef("Midnight Walk"),
            primary_artists=_ef(["Kim Minsoo"]),
            album_type=_ef("Single"),
            release_date=_ef((dt.date.today() + dt.timedelta(days=30)).isoformat()),
            label_name=_ef("Passport Seoul"),
            genre_primary=_ef("Hip-Hop"),
        ),
        tracks=[
            TrackMetadata(
                disc_no=1,
                track_no=1,
                is_title_track=True,
                title_kr=_ef("Midnight Walk"),
                title_en=_ef("Midnight Walk"),
                primary_artists=_ef(["Kim Minsoo"]),
                lyricist=_ef(["Kim Minsoo"]),
                composer=_ef(["Park Jiwon"]),
                arranger=_ef(["Park Jiwon"]),
                producer=_ef(["Park Jiwon"]),
                lyrics=_ef("Walking down the street\nLights are shining bright"),
                language_audio=_ef("en"),
            )
        ],
        risk_gates=RiskGates(
            ai_usage_audio="NONE",
            ai_usage_composition="NONE",
            ai_usage_artwork="NONE",
            komca_alias_registered=True,
        ),
    )


def test_clean_release_passes_with_zero_issues():
    engine = QARuleEngine()
    rel = _clean_release()
    media = LocalMediaQAReport(
        audio_files=[
            AudioFileQAReport(
                filename="01_Midnight_Walk.wav",
                sample_rate=44100,
                bit_depth=24,
                channels=2,
                format_tag=1,
                duration_sec=195.0,
                true_peak_dbtp=-1.5,
                integrated_lufs=-14.2,
            )
        ],
        cover_art=CoverArtQAReport(
            filename="cover.jpg",
            width=3000,
            height=3000,
            color_mode="RGB",
            file_size_mb=3.2,
        ),
    )
    issues, summary = engine.run(rel, target_market="BOTH", media_report=media)
    assert issues == []
    assert summary.error_count == 0
    assert summary.warn_count == 0
    assert summary.can_export_clean is True


def test_all_39_rules_trigger_appropriately():
    engine = QARuleEngine()
    triggered_rules: set[str] = set()

    # Case 1: Artist, Title, Featuring, Credits, Lyrics, Explicit, Code, Risk, Template rules
    rel = _clean_release()
    rel.album.primary_artists = _ef(["DJ Prod. Kim (2025) & Lee"])
    rel.album.title_kr = _ef("different album name 🔥")
    rel.album.title_en = _ef("the worst dist")
    rel.album.album_type = _ef("Single")
    rel.album.upc = _ef("123456789012")  # bad check digit
    rel.album.album_code = _ef("기입 금지")
    rel.album.release_date = _ef((dt.date.today() + dt.timedelta(days=3)).isoformat())

    t1 = rel.tracks[0]
    t1.title_kr = _ef("01. Original Mix Song (feat. Lee) (Explicit) (Korean Ver.) (Bonus Track)")
    t1.title_en = _ef("hello world")
    t1.primary_artists = _ef(["Lee", "DJ Prod. Kim (2025) & Lee"])
    t1.featured_artists = _ef(["Lee"])
    t1.with_artists = _ef(["Lee"])
    t1.remixer = _ef(["DJ Rex"])
    t1.composer = _ef(["DJ X"])
    t1.producer = _ef([])
    t1.arranger = _ef([])
    t1.rights_shares = {"A": 50.0, "B": 30.0}
    t1.isrc = _ef("기발행한 ISRC코드가 있는 경우 필수 기입")
    t1.track_code = _ef("TRK001")
    t1.explicit = "CLEAN"
    t1.is_cover = True
    t1.lyrics = _ef("[Verse 1]\n안녕.\nHello world,\n(Repeat x2)\n개새끼\n안녕\nHello\n안녕\nHello")

    t2 = TrackMetadata(
        disc_no=1,
        track_no=2,
        title_kr=_ef("Cover of Legend (Inst.)"),
        title_en=_ef("Cover of Legend (Inst.)"),
        primary_artists=_ef(["Various Artists"]),
        lyricist=_ef(["Ghostwriter"]),
        composer=_ef(["Park Jiwon"]),
        producer=_ef(["Park Jiwon"]),
        is_instrumental=True,
        is_cover=True,
        isrc=_ef("BADISRC"),
        explicit="EXPLICIT",
        lyrics=_ef("이 **놈아 ㅈ같은 세상"),
    )
    rel.tracks.append(t2)
    rel.risk_gates = RiskGates(
        uses_leased_beat_or_nonexclusive_sample=True,
        youtube_content_id=True,
        ai_usage_audio="FULL",
        ai_usage_composition=None,
        ai_usage_artwork=None,
        has_prev_melon_release=True,
        melon_artist_url="https://www.melon.com/album/detail.htm?albumId=123",
        komca_alias_registered=False,
        komca_planned=True,
    )

    media = LocalMediaQAReport(
        audio_files=[
            AudioFileQAReport(
                filename="01.wav",
                sample_rate=22050,
                bit_depth=32,
                channels=1,
                format_tag=3,
                duration_sec=15.0,
                true_peak_dbtp=0.2,
                integrated_lufs=-10.0,
                has_hard_clipping=True,
                leading_silence_sec=3.0,
            ),
            AudioFileQAReport(
                filename="02.wav",
                sample_rate=44100,
                bit_depth=16,
                channels=2,
                format_tag=1,
                duration_sec=120.0,
            ),
            AudioFileQAReport(
                filename="03_extra.wav",
                sample_rate=48000,
                bit_depth=24,
                channels=2,
                format_tag=1,
                duration_sec=120.0,
            ),
        ],
        cover_art=CoverArtQAReport(
            filename="cover.png",
            width=1500,
            height=1200,
            color_mode="CMYK",
            file_size_mb=12.0,
            has_transparency=True,
            has_exif_orientation=True,
            has_embedded_icc=True,
            ocr_detected_text=["https://example.com", "Out Now"],
            is_blurry=True,
        ),
    )

    issues, _ = engine.run(
        rel,
        target_market="BOTH",
        media_report=media,
        template_meta={"data_validation_violations": [("E2", "WrongType", ["싱글", "미니"])]},
    )
    triggered_rules.update(i.rule_id for i in issues)

    # Trigger remaining specific branches: ART-05 (4 unique primary artists), ART-07 (missing common artist),
    # EXP-03 (profanity on NOT_EXPLICIT), TTL-05 (1-track single title mismatch), COD-01 duplicate ISRC
    rel2 = _clean_release()
    rel2.album.primary_artists = _ef(["ArtistOne"])
    rel2.album.title_kr = _ef("Different Album Title")
    rel2.tracks = [
        TrackMetadata(track_no=1, title_kr=_ef("Track A"), primary_artists=_ef(["ArtistA", "CommonX"]), composer=_ef(["C"]), lyricist=_ef(["L"]), producer=_ef(["P"]), isrc=_ef("KRABC2600001"), explicit="NOT_EXPLICIT", lyrics=_ef("개새끼")),
        TrackMetadata(track_no=2, title_kr=_ef("Track B"), primary_artists=_ef(["ArtistB", "CommonX"]), composer=_ef(["C"]), lyricist=_ef(["L"]), producer=_ef(["P"]), isrc=_ef("KRABC2600001")),
        TrackMetadata(track_no=3, title_kr=_ef("Track C"), primary_artists=_ef(["ArtistC", "CommonX"]), composer=_ef(["C"]), lyricist=_ef(["L"]), producer=_ef(["P"])),
        TrackMetadata(track_no=4, title_kr=_ef("Track D"), primary_artists=_ef(["CommonX"]), composer=_ef(["C"]), lyricist=_ef(["L"]), producer=_ef(["P"])),
    ]
    issues2, _ = engine.run(rel2, target_market="BOTH")
    triggered_rules.update(i.rule_id for i in issues2)

    # Also test TTL-05 & EXP-02 specifically (1-track single, CLEAN without EXPLICIT)
    rel3 = _clean_release()
    rel3.album.album_type = _ef("Single")
    rel3.album.title_kr = _ef("Album Title")
    rel3.tracks[0].title_kr = _ef("Different Track Title")
    rel3.tracks[0].explicit = "CLEAN"
    issues3, _ = engine.run(rel3, target_market="KR")
    triggered_rules.update(i.rule_id for i in issues3)

    expected_all_39 = {
        "ART-01", "ART-02", "ART-03", "ART-04", "ART-05", "ART-06", "ART-07",
        "TTL-01", "TTL-02", "TTL-03", "TTL-04", "TTL-05", "TTL-06",
        "FEA-01", "FEA-02", "FEA-03",
        "CRD-01", "CRD-02", "CRD-03", "CRD-04",
        "LYR-01", "LYR-02", "LYR-03",
        "EXP-01", "EXP-02", "EXP-03",
        "AUD-01", "AUD-02", "AUD-03", "AUD-04",
        "COV-01", "COV-02",
        "COD-01",
        "RGT-01", "RGT-02", "RGT-03",
        "TPL-01",
    }
    missing = expected_all_39 - triggered_rules
    assert not missing, f"Rules not triggered: {missing}"


@pytest.mark.skipif(not _SONY_FORMS_DIR.exists(), reason="private local Sony forms fixture not present in repo")
def test_real_bakkiri_sony_sheets_qa_findings():
    """Verify QA engine catches the real-world errors in BAKKIRI's actual Sony KR & Global sheets."""
    forms_dir = ROOT_DIR / "assets" / "1. 디지털릴리즈양식 (엑셀 국내,해외)-20261203T041510Z-1-001" / "1. 디지털릴리즈양식 (엑셀 국내,해외)"
    kr_wb = read_template_bytes((forms_dir / "1. 바끼리 - HELL of the scream (국내).xlsx").read_bytes())
    gl_wb = read_template_bytes((forms_dir / "2. 바끼리 - HELL of the scream (해외).xlsx").read_bytes())
    kr_sheet = kr_wb.sheets[0]
    gl_sheet = gl_wb.sheets[0]

    tracks: list[TrackMetadata] = []
    for idx, r in enumerate(range(24, 32), start=1):
        t_kr = kr_sheet.cells[f"D{r}"].value
        t_en = gl_sheet.cells[f"D{r}"].value
        tracks.append(
            TrackMetadata(
                disc_no=1,
                track_no=idx,
                title_kr=_ef(t_kr),
                title_en=_ef(t_en),
                primary_artists=_ef([kr_sheet.cells[f"E{r}"].value]),
                lyricist=_ef([x.strip() for x in kr_sheet.cells[f"F{r}"].value.split(",")]),
                composer=_ef([kr_sheet.cells[f"G{r}"].value]),
                arranger=_ef([kr_sheet.cells[f"H{r}"].value]),
                isrc=_ef(kr_sheet.cells[f"I{r}"].value if f"I{r}" in kr_sheet.cells else ""),
                is_instrumental=(idx == 8),
            )
        )

    rel = CanonicalRelease(
        album=AlbumMetadata(
            title_kr=_ef(kr_sheet.cells["D16"].value),
            title_en=_ef(gl_sheet.cells["D16"].value),
            primary_artists=_ef([kr_sheet.cells["D15"].value]),  # "바끼리" vs track "BAKKIRI"
            album_type=_ef(kr_sheet.cells["D17"].value),
            album_code=_ef(kr_sheet.cells["D21"].value),  # "기입 금지"
        ),
        tracks=tracks,
        risk_gates=RiskGates(ai_usage_audio="NONE", ai_usage_composition="NONE", ai_usage_artwork="NONE"),
    )

    issues, _ = QARuleEngine().run(rel, target_market="BOTH")
    rule_ids = {i.rule_id for i in issues}
    assert "ART-03" in rule_ids  # 바끼리 vs BAKKIRI
    assert "COD-01" in rule_ids  # ISRC placeholder text & album_code "기입 금지"
    assert "FEA-01" in rule_ids  # Bark (feat. CNBA trapboy) in global title
    assert "CRD-02" in rule_ids  # Track 8 instrumental has lyricist BAKKIRI
    assert "CRD-03" in rule_ids  # Stage names used as composer/lyricist
    assert "TTL-02" in rule_ids  # Lowercase English titles like "more scream"


def test_youtube_per_track_ai_disclosure_classification_and_card() -> None:
    from app.compiler.web_portal_cards import build_web_portal_copy_cards
    from app.schemas.release import TrackAIDisclosure

    d_none = TrackAIDisclosure(used_ai=False)
    assert d_none.classify(False) == "NONE"

    d_partial = TrackAIDisclosure(
        used_ai=True,
        composition="HUMAN",
        lyrics="HUMAN_AND_AI",
        vocal="HUMAN",
        arrangement="AI",
    )
    assert d_partial.classify(False) == "PARTIAL"

    d_inst_full = TrackAIDisclosure(
        used_ai=True,
        composition="AI",
        lyrics="HUMAN",
        vocal="HUMAN",
        arrangement="AI",
    )
    # Instrumental ignores lyrics/vocal so composition=AI + arrangement=AI => FULL
    assert d_inst_full.classify(True) == "FULL"

    rel = CanonicalRelease(
        album=AlbumMetadata(title_kr=_ef("Midnight Plug"), primary_artists=_ef(["끼리"])),
        tracks=[
            TrackMetadata(track_no=1, title_kr=_ef("Signal"), ai_disclosure=d_none),
            TrackMetadata(
                track_no=2,
                title_kr=_ef("Frequency (feat. 하린)"),
                featured_artists=_ef(["하린"]),
                ai_disclosure=d_partial,
            ),
            TrackMetadata(track_no=3, title_kr=_ef("Signal (Inst.)"), is_instrumental=True, ai_disclosure=d_inst_full),
        ],
        risk_gates=RiskGates(ai_usage_audio="NONE", ai_usage_composition="NONE", ai_usage_artwork="NONE"),
    )

    cards_resp = build_web_portal_copy_cards(rel)
    ai_card = next(c for c in cards_resp.cards if c.id == "youtube_ai_disclosure")
    assert "1. Signal → 아니요 (생성형 AI 미사용)" in ai_card.content
    assert "2. Frequency (feat. 하린) → 예 (일부 생성형 AI)" in ai_card.content
    assert "작사: 사람+AI" in ai_card.content
    assert "편곡·연주: AI" in ai_card.content
    assert "3. Signal (Inst.) → 예 (전체 생성형 AI)" in ai_card.content
    assert "작사: 해당 없음 · 보컬: 해당 없음" in ai_card.content

    tr_card = next(c for c in cards_resp.cards if c.id == "track_credits_summary")
    assert "(feat. 하린) (feat. 하린)" not in tr_card.content

    issues, _ = QARuleEngine().run(rel, target_market="KR")
    assert any(i.rule_id == "RGT-03" for i in issues)
