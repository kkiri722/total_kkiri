from __future__ import annotations

import pytest

from app.parser.rule_parser import RuleMemoParser


def _assert_provenance_integrity(rel, raw_text: str) -> None:
    album_fields = [
        rel.album.title_kr,
        rel.album.title_en,
        rel.album.primary_artists,
        rel.album.primary_artists_en,
        rel.album.release_date,
        rel.album.release_time,
        rel.album.label_name,
        rel.album.genre_primary,
        rel.album.genre_sub,
        rel.album.upc,
        rel.album.description,
    ]
    for f in album_fields:
        if f.char_start is not None and f.char_end is not None:
            assert raw_text[f.char_start : f.char_end] == f.source_quote
    for tr in rel.tracks:
        for f in [
            tr.title_kr,
            tr.title_en,
            tr.featured_artists,
            tr.lyricist,
            tr.composer,
            tr.arranger,
            tr.producer,
            tr.mixer,
            tr.masterer,
            tr.isrc,
        ]:
            if f.char_start is not None and f.char_end is not None:
                assert raw_text[f.char_start : f.char_end] == f.source_quote


CASES: list[tuple[str, str, object]] = [
    (
        "01_kakao_timestamp_copy",
        """[하윤] [오전 11:20] 형 이거 정리본 보냅니다
[하윤] [오전 11:20] 앨범명: 밤의 온도
[하윤] [오전 11:21] 아티스트: 하윤
[하윤] [오전 11:21] 발매일: 2027-04-01 오후 6시
[하윤] [오전 11:22] 1. 밤의 온도 (타이틀)
작사 김하윤 / 작곡 김하윤, 박준혁 / 편곡 박준혁""",
        lambda r: (
            r.album.title_kr.value == "밤의 온도"
            and r.album.primary_artists.value == ["하윤"]
            and "2027-04-01" in (r.album.release_date.value or "")
            and r.album.release_time.value == "18:00"
            and len(r.tracks) == 1
            and r.tracks[0].title_kr.value == "밤의 온도"
            and r.tracks[0].is_title_track is True
        ),
    ),
    (
        "02_inline_slash_kv",
        """아티스트: 키드웨이브 / 앨범명: 네온 서울 / 발매일: 2027-04-10 / 발매시각: 18:00 / 장르: 힙합
1. 네온 서울 (타이틀)
작사 키드웨이브 / 작곡 키드웨이브 / 편곡 민재""",
        lambda r: (
            r.album.primary_artists.value == ["키드웨이브"]
            and r.album.title_kr.value == "네온 서울"
            and r.album.release_date.value == "2027-04-10"
            and r.album.release_time.value == "18:00"
            and r.album.genre_primary.value == "힙합"
        ),
    ),
    (
        "03_bullet_symbols_and_hyphen_sep",
        """• 앨범명 - 새벽 공원
- 아티스트 : 소연 (SOYEON)
▶ 발매일 : 2027.05.20
★ 장르 : 인디음악
1. 새벽 공원
작사 소연 / 작곡 소연 / 편곡 한결""",
        lambda r: (
            r.album.title_kr.value == "새벽 공원"
            and r.album.primary_artists.value == ["소연"]
            and r.album.primary_artists_en.value == ["SOYEON"]
            and r.album.release_date.value == "2027.05.20"
            and r.album.genre_primary.value == "인디음악"
        ),
    ),
    (
        "04_korean_natural_date_time",
        """앨범명: 겨울 끝
아티스트: 루나
12월 24일 오후 6시 발매 예정
1. 겨울 끝
작사 루나 / 작곡 루나 / 편곡 지훈""",
        lambda r: (
            "12월 24일" in (r.album.release_date.value or "")
            and r.album.release_time.value == "18:00"
        ),
    ),
    (
        "05_explicit_and_clean_badges",
        """앨범명: RAW TAPE
아티스트: 제로
1. Intro (19금)
작사 제로 / 작곡 민수 / 편곡 민수
2. Night Drive (Explicit)
작사 제로 / 작곡 제로 / 편곡 민수
3. Outro (클린)
작사 제로 / 작곡 민수 / 편곡 민수""",
        lambda r: (
            len(r.tracks) == 3
            and r.tracks[0].explicit == "EXPLICIT"
            and r.tracks[1].explicit == "EXPLICIT"
            and r.tracks[2].explicit == "NOT_EXPLICIT"
            and "19금" not in (r.tracks[0].title_kr.value or "")
        ),
    ),
    (
        "06_standalone_title_hint_and_star",
        """앨범명: 유리병
아티스트: 하린
타이틀곡: 2번 새벽버스
1. Intro
작곡 하린 / 편곡 하린
2. 새벽버스 ★타이틀
작사 하린 / 작곡 하린 / 편곡 준혁""",
        lambda r: (
            len(r.tracks) == 2
            and r.tracks[0].is_title_track is False
            and r.tracks[1].is_title_track is True
            and r.tracks[1].title_kr.value == "새벽버스"
        ),
    ),
    (
        "07_featuring_variants",
        """앨범명: Midnight
아티스트: 테오
1. City (with 소라)
작사 테오, 소라 / 작곡 테오 / 편곡 도윤
2. Rain feat 민수
작사 테오, 민수 / 작곡 테오 / 편곡 도윤
3. Alone
피처링: 하린
작사 테오, 하린 / 작곡 도윤 / 편곡 도윤""",
        lambda r: (
            len(r.tracks) == 3
            and r.tracks[0].title_kr.value == "City"
            and r.tracks[0].featured_artists.value == ["소라"]
            and r.tracks[1].title_kr.value == "Rain"
            and r.tracks[1].featured_artists.value == ["민수"]
            and r.tracks[2].featured_artists.value == ["하린"]
        ),
    ),
    (
        "08_compound_korean_credits",
        """앨범명: 3AM
아티스트: 도현
1. 3AM (타이틀)
작사·작곡: 도현
작/편곡: 태훈
믹스/마스터: 스튜디오놀""",
        lambda r: (
            r.tracks[0].lyricist.value == ["도현"]
            and "도현" in (r.tracks[0].composer.value or [])
            and "태훈" in (r.tracks[0].composer.value or [])
            and r.tracks[0].arranger.value == ["태훈"]
            and r.tracks[0].mixer.value == ["스튜디오놀"]
            and r.tracks[0].masterer.value == ["스튜디오놀"]
        ),
    ),
    (
        "09_track_numbering_formats",
        """앨범명: Wave
아티스트: 서연
1) 첫눈
작사 서연 / 작곡 서연 / 편곡 지호
트랙2. 파도
작사 서연 / 작곡 지호 / 편곡 지호
Track 3 - Sunset (Inst.)
작곡 지호 / 편곡 지호""",
        lambda r: (
            len(r.tracks) == 3
            and r.tracks[0].title_kr.value == "첫눈"
            and r.tracks[1].title_kr.value == "파도"
            and "Sunset" in (r.tracks[2].title_kr.value or "")
            and r.tracks[2].is_instrumental is True
        ),
    ),
    (
        "10_ai_disclosure_and_leased_beat",
        """앨범명: Type Beat Test
아티스트: 지성
유튜브 생성형 AI: 2번 트랙 반주 일부 AI 사용
비트: 유튜브 리스비트 (Content ID 등록 제외 요청)
1. Real Beat
작사 지성 / 작곡 지성 / 편곡 지성
2. AI Sketch
작사 지성 / 작곡 지성 / 편곡 지성""",
        lambda r: (
            r.risk_gates.uses_leased_beat_or_nonexclusive_sample is True
            and r.risk_gates.youtube_content_id is False
            and (r.tracks[0].ai_disclosure is None or r.tracks[0].ai_disclosure.classify(False) == "NONE")
            and r.tracks[1].ai_disclosure is not None
            and r.tracks[1].ai_disclosure.classify(False) == "PARTIAL"
        ),
    ),
    (
        "11_bilingual_artist_parens",
        """앨범명: 별빛 (Starlight)
아티스트: 유진 (YUJIN)
레이블: 스타라인
1. 별빛
작사 유진 / 작곡 유진 / 편곡 민혁""",
        lambda r: (
            r.album.title_kr.value == "별빛"
            and r.album.title_en.value == "Starlight"
            and r.album.primary_artists.value == ["유진"]
            and r.album.primary_artists_en.value == ["YUJIN"]
        ),
    ),
    (
        "12_genre_with_slash_and_subgenre",
        """앨범명: Slow Motion
아티스트: 카이
장르: R&B / Soul
세부장르: Neo Soul
1. Slow Motion
작사 카이 / 작곡 카이 / 편곡 카이""",
        lambda r: (
            "R&B" in (r.album.genre_primary.value or "")
            and "Soul" in (r.album.genre_primary.value or "")
            and r.album.genre_sub.value == "Neo Soul"
        ),
    ),
    (
        "13_track_bilingual_title_parens",
        """앨범명: 새벽산책
아티스트: 민수
1. 새벽산책 (Dawn Walk) (타이틀)
작사 민수 / 작곡 민수 / 편곡 한결
2. 네온사인 (Neon Sign) (feat. 하린)
작사 민수, 하린 / 작곡 민수 / 편곡 도윤""",
        lambda r: (
            r.tracks[0].title_kr.value == "새벽산책"
            and r.tracks[0].title_en.value == "Dawn Walk"
            and r.tracks[1].title_kr.value == "네온사인"
            and r.tracks[1].title_en.value == "Neon Sign"
            and r.tracks[1].featured_artists.value == ["하린"]
        ),
    ),
    (
        "14_english_credits_mixed_mastered",
        """Album: Echoes
Artist: Liam
Label: Nightfall Records
1. Echoes (Title)
Lyrics by Liam
Composed by Liam, Noah
Arranged by Noah
Mixed & Mastered by Studio K""",
        lambda r: (
            r.album.title_kr.value == "Echoes"
            and r.album.primary_artists.value == ["Liam"]
            and r.tracks[0].is_title_track is True
            and r.tracks[0].mixer.value == ["Studio K"]
            and r.tracks[0].masterer.value == ["Studio K"]
        ),
    ),
    (
        "15_prose_single_without_headers",
        """이번에 내는 싱글 '새벽거리' 4월 20일 오후 6시 발매 예정입니다.
아티스트명은 로운이고 작사작곡 로운, 편곡은 민재가 했어요.""",
        lambda r: (
            r.album.primary_artists.value == ["로운"]
            and "4월 20일" in (r.album.release_date.value or "")
            and r.album.release_time.value == "18:00"
            and len(r.tracks) == 1
            and r.tracks[0].composer.value == ["로운"]
            and r.tracks[0].arranger.value == ["민재"]
        ),
    ),
    (
        "16_inline_lyrics_section_in_memo",
        """앨범명: 파란 밤
아티스트: 소라
1. 파란 밤 (타이틀)
작사 소라 / 작곡 소라 / 편곡 준혁

--- 가사 ---
1. 파란 밤
파란 밤하늘 아래 서 있어
바람이 불어와""",
        lambda r: (
            len(r.tracks) == 1
            and "파란 밤하늘 아래" in (r.tracks[0].lyrics.value or "")
        ),
    ),
    (
        "17_per_track_mix_master_korean",
        """앨범명: Dual
아티스트: 제이
1. Track One
작사 제이 / 작곡 제이 / 편곡 김훈 / 믹싱: 엔지니어A / 마스터링: 엔지니어B
2. Track Two
작사 제이 / 작곡 박수 / 편곡 박수 / 믹마: 스튜디오C""",
        lambda r: (
            r.tracks[0].mixer.value == ["엔지니어A"]
            and r.tracks[0].masterer.value == ["엔지니어B"]
            and r.tracks[1].mixer.value == ["스튜디오C"]
            and r.tracks[1].masterer.value == ["스튜디오C"]
        ),
    ),
    (
        "18_catalog_transfer_isrc_upc",
        """앨범명: Old Days
아티스트: 현우
UPC: 8801234567890
1. Old Days
ISRC: KRA012600001
작사 현우 / 작곡 현우 / 편곡 현우""",
        lambda r: (
            r.album.upc.value == "8801234567890"
            and r.tracks[0].isrc.value == "KRA012600001"
        ),
    ),
    (
        "19_all_produced_by_and_ampersand_artists",
        """앨범명: Duo Tape
아티스트: 민수 & 하린
All produced by 한결
1. First Step
작사 민수, 하린
2. Second Step
작사 민수""",
        lambda r: (
            r.album.primary_artists.value == ["민수", "하린"]
            and r.tracks[0].producer.value == ["한결"]
            and r.tracks[1].producer.value == ["한결"]
            and r.tracks[0].composer.value == ["한결"]
        ),
    ),
    (
        "20_chaotic_kakao_chat_prose_leased_explicit",
        """형 이거 다음달에 낼 건데 ㅋㅋㅋ 정리해봄
[민수] [오후 6:01] 앨범이름은 밤의 끝
[민수] [오후 6:01] 아티스트명은 백야
[민수] [오후 6:01] 1번은 그냥 인트로(Inst.)고 2번이 타이틀 불면증임 (feat. 릴보이)
[민수] [오후 6:02] 작사는 나랑 릴보이, 비트는 유튜브 타입비트 리스함
[민수] [오후 6:02] 2번 트랙 19금 붙여야됨 욕좀있음""",
        lambda r: (
            r.album.title_kr.value == "밤의 끝"
            and r.album.primary_artists.value == ["백야"]
            and len(r.tracks) == 2
            and r.tracks[0].is_instrumental is True
            and r.tracks[1].is_title_track is True
            and r.tracks[1].explicit == "EXPLICIT"
            and r.tracks[1].featured_artists.value == ["릴보이"]
            and r.risk_gates.uses_leased_beat_or_nonexclusive_sample is True
        ),
    ),
]


@pytest.mark.parametrize("case_id,memo,predicate", CASES, ids=[c[0] for c in CASES])
def test_zero_llm_rule_parser_20_real_world_cases(case_id: str, memo: str, predicate) -> None:
    rel = RuleMemoParser().parse(memo)
    assert predicate(rel), f"Failed case {case_id}: {rel}"
    _assert_provenance_integrity(rel, memo)
