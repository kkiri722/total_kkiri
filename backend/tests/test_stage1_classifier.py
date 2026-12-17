from __future__ import annotations

import base64
import time
from pathlib import Path

import pytest

from fastapi.testclient import TestClient

from app.compiler.char_ngram_matcher import match_header_char_ngram
from app.compiler.layout_mapper import analyze_workbook
from app.compiler.ooxml_reader import read_template_bytes
from app.compiler.template_classifier import classify_template_bytes
from app.main import app

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
ASSETS_DIR = ROOT_DIR / "assets"
_314_DIR = ASSETS_DIR / "[3.14] 음원 유통 정보 포맷 & 앨범소개 서식 (1)" / "1. [필수]발매자료"
_CANDID_DIR = ASSETS_DIR / "캔디드뮤직_필수서류 양식"
_SONY_FORMS_DIR = (
    ASSETS_DIR
    / "1. 디지털릴리즈양식 (엑셀 국내,해외)-20261203T041510Z-1-001"
    / "1. 디지털릴리즈양식 (엑셀 국내,해외)"
)
_REAL_ASSETS_READY = _314_DIR.exists() and _CANDID_DIR.exists() and _SONY_FORMS_DIR.exists()
_MESSY_FOLDERS_READY = (
    (ROOT_DIR / "test" / "01_민수_새벽산책_최종최종").exists()
    and (ROOT_DIR / "test" / "캔디드제출_새벽밴드_EP").exists()
    and (ROOT_DIR / "test" / "낯선유통사_테스트_루나(LUNA)").exists()
)


def test_char_ngram_matcher_zero_llm_speed_and_accuracy():
    t0 = time.perf_counter()
    assert match_header_char_ngram("곡 제목(국문)", {"album", "track"}, "track")[0] == "tracks[].title_kr"
    assert match_header_char_ngram("영문앨범제목", {"album", "track"}, "album")[0] == "album.title_en"
    assert match_header_char_ngram("피쳐링참여자", {"album", "track"}, "track")[0] == "tracks[].featured_artists"
    assert match_header_char_ngram("트랙재생길이", {"album", "track"}, "track")[0] == "tracks[].duration"
    assert match_header_char_ngram("작사가명", {"album", "track"}, "track")[0] == "tracks[].lyricist"
    assert match_header_char_ngram("작곡가명", {"album", "track"}, "track")[0] == "tracks[].composer"
    assert match_header_char_ngram("음원코드(ISRC)", {"album", "track"}, "track")[0] == "tracks[].isrc"

    # PII & unrelated guard checks
    assert match_header_char_ngram("주민등록번호", {"album", "track"}, "album") is None
    assert match_header_char_ngram("계좌번호", {"album", "track"}, "album") is None
    assert match_header_char_ngram("임의메모란", {"album", "track"}, "track") is None
    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert elapsed_ms < 100.0


def test_unseen_variant_csv_maps_100pct_without_llm():
    csv_bytes = (
        "트랙넘버,곡 제목(국문),트랙아티스트(가창),피쳐링참여자,작사가명,작곡가명,트랙재생길이\n"
        "1,,,,,,\n"
    ).encode("utf-8")
    wb = read_template_bytes(csv_bytes, "unseen_variant.csv")
    plans = analyze_workbook(wb, allow_llm=False)
    p = plans[0]
    assert p.table_col_mappings[1] == "tracks[].track_no"
    assert p.table_col_mappings[2] == "tracks[].title_kr"
    assert p.table_col_mappings[3] == "tracks[].primary_artists"
    assert p.table_col_mappings[4] == "tracks[].featured_artists"
    assert p.table_col_mappings[5] == "tracks[].lyricist"
    assert p.table_col_mappings[6] == "tracks[].composer"
    assert p.table_col_mappings[7] == "tracks[].duration"


@pytest.mark.skipif(not _REAL_ASSETS_READY, reason="private local assets fixture not present in repo")
def test_structural_template_classifier_on_real_assets():
    p_314_ex = (
        ASSETS_DIR
        / "[3.14] 음원 유통 정보 포맷 & 앨범소개 서식 (1)"
        / "1. [필수]발매자료"
        / "1. 발매정보"
        / "1. [발매정보]아티스트명_앨범명 (예시).xlsx"
    )
    p_314_blank = (
        ASSETS_DIR
        / "[3.14] 음원 유통 정보 포맷 & 앨범소개 서식 (1)"
        / "1. [필수]발매자료"
        / "1. 발매정보"
        / "2. [발매정보]아티스트명_앨범명.xlsx"
    )
    p_314_contract = (
        ASSETS_DIR
        / "[3.14] 음원 유통 정보 포맷 & 앨범소개 서식 (1)"
        / "1. [필수]발매자료"
        / "7. 계약서"
        / "발매년도_발매월_발매일_표준_아티스트명_앨범명.docx"
    )
    p_candid_xls = ASSETS_DIR / "캔디드뮤직_필수서류 양식" / "캔디드뮤직_트랙리스트.xlsx"
    p_candid_ess = ASSETS_DIR / "캔디드뮤직_필수서류 양식" / "캔디드뮤직_음원발매 필수서류.docx"
    p_candid_new = ASSETS_DIR / "캔디드뮤직_필수서류 양식" / "캔디드뮤직_아티스트 신규등록.docx"
    p_bakkiri_filled = (
        ASSETS_DIR
        / "1. 디지털릴리즈양식 (엑셀 국내,해외)-20261203T041510Z-1-001"
        / "1. 디지털릴리즈양식 (엑셀 국내,해외)"
        / "1. 바끼리 - HELL of the scream (국내).xlsx"
    )

    assert classify_template_bytes(p_314_ex.read_bytes(), p_314_ex.name).role == "EXAMPLE_TEMPLATE"
    r_314_blank = classify_template_bytes(p_314_blank.read_bytes(), p_314_blank.name)
    assert r_314_blank.role == "TARGET_TEMPLATE"
    assert r_314_blank.empty_ratio >= 0.8

    assert classify_template_bytes(p_314_contract.read_bytes(), p_314_contract.name).role == "TARGET_TEMPLATE"
    assert classify_template_bytes(p_candid_xls.read_bytes(), p_candid_xls.name).role == "TARGET_TEMPLATE"
    assert classify_template_bytes(p_candid_ess.read_bytes(), p_candid_ess.name).role == "TARGET_TEMPLATE"
    assert classify_template_bytes(p_candid_new.read_bytes(), p_candid_new.name).role == "TARGET_TEMPLATE"

    r_filled = classify_template_bytes(p_bakkiri_filled.read_bytes(), p_bakkiri_filled.name)
    assert r_filled.role == "SOURCE_SHEET"
    assert r_filled.empty_ratio < 0.4


@pytest.mark.skipif(not _REAL_ASSETS_READY, reason="private local assets fixture not present in repo")
def test_api_classify_templates_batch():
    p_314_ex = (
        ASSETS_DIR
        / "[3.14] 음원 유통 정보 포맷 & 앨범소개 서식 (1)"
        / "1. [필수]발매자료"
        / "1. 발매정보"
        / "1. [발매정보]아티스트명_앨범명 (예시).xlsx"
    )
    p_candid_ess = ASSETS_DIR / "캔디드뮤직_필수서류 양식" / "캔디드뮤직_음원발매 필수서류.docx"
    p_bakkiri_filled = (
        ASSETS_DIR
        / "1. 디지털릴리즈양식 (엑셀 국내,해외)-20261203T041510Z-1-001"
        / "1. 디지털릴리즈양식 (엑셀 국내,해외)"
        / "1. 바끼리 - HELL of the scream (국내).xlsx"
    )
    payload = {
        "templates": [
            {"filename": p_314_ex.name, "base64": base64.b64encode(p_314_ex.read_bytes()).decode("ascii")},
            {"filename": p_candid_ess.name, "base64": base64.b64encode(p_candid_ess.read_bytes()).decode("ascii")},
            {"filename": p_bakkiri_filled.name, "base64": base64.b64encode(p_bakkiri_filled.read_bytes()).decode("ascii")},
        ]
    }
    res = TestClient(app).post("/api/classify-templates", json=payload)
    assert res.status_code == 200
    roles = [r["role"] for r in res.json()["results"]]
    assert roles == ["EXAMPLE_TEMPLATE", "TARGET_TEMPLATE", "SOURCE_SHEET"]


@pytest.mark.skipif(not _MESSY_FOLDERS_READY, reason="private local test fixture folders not present in repo")
def test_parse_all_three_messy_test_folders_end_to_end():
    from app.parser.rule_parser import RuleMemoParser
    from app.qa.engine import QARuleEngine

    parser = RuleMemoParser()
    qa = QARuleEngine()

    # Folder 1: 01_민수_새벽산책_최종최종
    f1 = ROOT_DIR / "test" / "01_민수_새벽산책_최종최종"
    rel1 = parser.parse(
        (f1 / "최종정리_보도자료및크레딧.txt").read_text(encoding="utf-8"),
        lyrics_files={
            "트랙1_가사최종.txt": (f1 / "트랙1_가사최종.txt").read_text(encoding="utf-8"),
            "네온사인_노랫말.txt": (f1 / "네온사인_노랫말.txt").read_text(encoding="utf-8"),
            "3번트랙.txt": (f1 / "3번트랙.txt").read_text(encoding="utf-8"),
        },
    )
    assert rel1.album.primary_artists.value == ["민수"]
    assert rel1.album.primary_artists_en.value == ["Minsu"]
    assert rel1.album.title_kr.value == "새벽산책"
    assert rel1.album.title_en.value == "Dawn Walk"
    assert rel1.album.release_date.value == "2027-02-14"
    assert rel1.album.release_time.value == "18:00"
    assert rel1.album.label_name.value == "달빛레코드"
    assert rel1.album.genre_primary.value == "인디음악"
    assert rel1.album.description.value and "새벽 네 시" in rel1.album.description.value
    assert rel1.tracks[0].title_kr.value == "새벽산책"
    assert rel1.tracks[0].is_title_track is True
    assert "가로등 불빛 아래" in (rel1.tracks[0].lyrics.value or "")
    assert rel1.tracks[1].featured_artists.value == ["하린"]
    assert "붉게 번지는 네온사인" in (rel1.tracks[1].lyrics.value or "")
    assert rel1.tracks[2].is_instrumental is True
    assert "가사 없음" in (rel1.tracks[2].lyrics.value or "")

    # Folder 2: 캔디드제출_새벽밴드_EP
    f2 = ROOT_DIR / "test" / "캔디드제출_새벽밴드_EP"
    rel2 = parser.parse(
        (f2 / "카톡복붙_정리본.txt").read_text(encoding="utf-8"),
        lyrics_files={
            "진짜최종.txt": (f2 / "진짜최종.txt").read_text(encoding="utf-8"),
            "2번_불면증.txt": (f2 / "2번_불면증.txt").read_text(encoding="utf-8"),
            "Rainy Seoul_lyr.txt": (f2 / "Rainy Seoul_lyr.txt").read_text(encoding="utf-8"),
        },
    )
    assert rel2.album.primary_artists.value == ["새벽밴드"]
    assert rel2.album.title_kr.value == "Midnight EP"
    assert rel2.album.album_type.value == "EP"
    assert rel2.album.genre_primary.value == "R&B/Soul"
    assert rel2.album.release_date.value == "2027-03-01"
    assert rel2.album.release_time.value == "12:00"
    assert rel2.album.instagram_url.value == "@dawn_band_kr"
    assert rel2.album.description.value and "따뜻한 커피 한 잔" in rel2.album.description.value
    assert rel2.tracks[0].title_kr.value == "Midnight Coffee"
    assert rel2.tracks[0].is_title_track is True
    assert rel2.tracks[0].lyricist.value == ["새벽밴드"]
    assert rel2.tracks[0].composer.value == ["새벽밴드", "지훈"]
    assert rel2.tracks[0].arranger.value == ["지훈"]
    assert "Midnight coffee in my hand" in (rel2.tracks[0].lyrics.value or "")
    assert "fuck all the noise" in (rel2.tracks[1].lyrics.value or "")
    assert "창밖엔 비가 내려오고" in (rel2.tracks[2].lyrics.value or "")
    issues2, _ = qa.run(rel2, target_market="BOTH")
    assert any(i.rule_id == "EXP-03" for i in issues2)

    # Folder 3: 낯선유통사_테스트_루나(LUNA)
    f3 = ROOT_DIR / "test" / "낯선유통사_테스트_루나(LUNA)"
    rel3 = parser.parse(
        (f3 / "앨범정보_및_크레딧정리.txt").read_text(encoding="utf-8"),
        lyrics_files={
            "달빛아래서_텍스트.txt": (f3 / "달빛아래서_텍스트.txt").read_text(encoding="utf-8"),
            "Starlight_가사최종.txt": (f3 / "Starlight_가사최종.txt").read_text(encoding="utf-8"),
            "3_Outro.txt": (f3 / "3_Outro.txt").read_text(encoding="utf-8"),
        },
    )
    assert rel3.album.primary_artists.value == ["루나"]
    assert rel3.album.release_date.value == "2027-04-10"
    assert rel3.tracks[0].title_kr.value == "달빛 아래서"
    assert rel3.tracks[0].is_title_track is True
    assert "조용히 창문을 열어두고" in (rel3.tracks[0].lyrics.value or "")
    assert "Starlight shining over me" in (rel3.tracks[1].lyrics.value or "")
    assert rel3.tracks[2].is_instrumental is True
