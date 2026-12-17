from __future__ import annotations

from pathlib import Path

import pytest

from app.parser.rule_parser import RuleMemoParser

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
_BAKKIRI_ASSETS_READY = (
    (ROOT_DIR / "assets" / "4. 곡 소개및 크레딧.txt").exists()
    and (ROOT_DIR / "assets" / "5. 곡 가사 폴더-20261203T041512Z-1-001" / "5. 곡 가사 폴더").exists()
)


@pytest.mark.skipif(not _BAKKIRI_ASSETS_READY, reason="private local assets fixture not present in repo")
def test_parse_real_bakkiri_credits_and_lyrics():
    credit_path = ROOT_DIR / "assets" / "4. 곡 소개및 크레딧.txt"
    raw_text = credit_path.read_text(encoding="utf-8")

    lyrics_dir = ROOT_DIR / "assets" / "5. 곡 가사 폴더-20261203T041512Z-1-001" / "5. 곡 가사 폴더"
    lyrics_files = {
        p.name: p.read_text(encoding="utf-8")
        for p in sorted(lyrics_dir.glob("*.txt"))
    }

    rel = RuleMemoParser().parse(raw_text, lyrics_files=lyrics_files)

    assert rel.album.title_kr.value == "HELL of the scream"
    assert rel.album.description.value and "삶은 지옥 같다" in rel.album.description.value
    assert rel.album.cover_designer.value == "melend"
    assert len(rel.tracks) == 8

    # Track 6 featuring parsed
    t6 = rel.tracks[5]
    assert t6.track_no == 6
    assert t6.featured_artists.value == ["CNBA trapboy"]
    assert "BAKKIRI" in (t6.lyricist.value or [])
    assert "CNBA trapboy" in (t6.lyricist.value or [])

    # Track 8 instrumental detected from lyrics file
    t8 = rel.tracks[7]
    assert t8.track_no == 8
    assert t8.is_instrumental is True
    assert "가사 없음" in (t8.lyrics.value or "")

    # Global mixed/mastered propagated
    assert rel.tracks[0].mixer.value == ["BAKKIRI"]
    assert rel.tracks[0].masterer.value == ["BAKKIRI"]

    # Provenance offsets match raw_text verbatim
    for field in [rel.album.title_kr, rel.album.description, rel.album.cover_designer]:
        if field.char_start is not None and field.char_end is not None:
            assert raw_text[field.char_start : field.char_end] == field.source_quote

    for tr in rel.tracks:
        for f in [tr.title_kr, tr.lyricist, tr.producer]:
            if f.char_start is not None and f.char_end is not None:
                assert raw_text[f.char_start : f.char_end] == f.source_quote


def test_parse_kakaotalk_informal_memo_with_inferred_and_unmapped():
    memo = (
        "아티스트: 바끼리\n"
        "1번 트랙 밤산책 (피처링 지민)\n"
        "작사 나, 작곡 김철수\n"
        "3월 15일 낮 12시 발매 예정\n"
        "참고: 멜론 프로필 확인 필요"
    )
    rel = RuleMemoParser().parse(memo)

    assert rel.album.primary_artists.value == ["바끼리"]
    assert rel.album.release_date.value == "3월 15일 낮 12시"
    assert len(rel.tracks) == 1
    tr = rel.tracks[0]
    assert tr.title_kr.value == "밤산책"
    assert tr.featured_artists.value == ["지민"]
    assert tr.lyricist.mode == "INFERRED"
    assert tr.lyricist.value == ["바끼리"]
    assert tr.composer.value == ["김철수"]
    assert tr.composer.mode == "EXPLICIT"

    # Unmapped spans should capture the extra note line
    assert any("멜론 프로필" in u.text for u in rel.unmapped_spans)
    # Exact provenance check
    assert memo[tr.title_kr.char_start : tr.title_kr.char_end] == tr.title_kr.source_quote
