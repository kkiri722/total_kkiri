from __future__ import annotations

import pytest

from app.parser.rule_parser import RuleMemoParser
from tests.test_rule_parser_20 import _assert_provenance_integrity


EXTRA_CASES: list[tuple[str, str, object]] = [
    # Round 2 (10 cases)
    (
        "r2_01_emoji_typo_featuring",
        """🎵 앨범명 :  밤공기 🌙
아티스트 : 민지
발매 일 : 27년 3월 5일 오후 6시
1. 밤공기 (피쳐링 릴보이)
작사·작곡 민지 / 편곡 준혁""",
        lambda r: (
            "밤공기" in (r.album.title_kr.value or "")
            and "🌙" not in (r.album.title_kr.value or "")
            and r.album.primary_artists.value == ["민지"]
            and "3월 5일" in (r.album.release_date.value or "")
            and r.album.release_time.value == "18:00"
            and len(r.tracks) == 1
            and r.tracks[0].featured_artists.value == ["릴보이"]
        ),
    ),
    (
        "r2_02_numeric_titles_and_duration_noise",
        """앨범명: Numbers
아티스트: 제이
1. 2027 (타이틀)
작사 제이 / 작곡 제이 / 편곡 김훈
2. 100% (feat. 365)
작사 제이, 365 / 작곡 김훈 / 편곡 김훈
참고: 1번은 3분 20초짜리이고 2번은 2분 50초입니다.""",
        lambda r: (
            len(r.tracks) == 2
            and r.tracks[0].title_kr.value == "2027"
            and r.tracks[0].is_title_track is True
            and r.tracks[1].title_kr.value == "100%"
            and r.tracks[1].featured_artists.value == ["365"]
        ),
    ),
    (
        "r2_03_email_noise_noon_title",
        """안녕하세요 담당자님, 김철수입니다!
연락처: 010-1234-5678 / 정산계좌: 국민 123456-01-123456
이번 싱글 제목은 '네온'이고요 5월 1일 정오에 발매하고 싶습니다.
아티스트명은 카이로, 작사작곡 카이로 편곡은 한결입니다.""",
        lambda r: (
            r.album.title_kr.value == "네온"
            and r.album.primary_artists.value == ["카이로"]
            and "5월 1일" in (r.album.release_date.value or "")
            and r.album.release_time.value == "12:00"
            and len(r.tracks) == 1
            and r.tracks[0].lyricist.value == ["카이로"]
            and r.tracks[0].arranger.value == ["한결"]
        ),
    ),
    (
        "r2_04_reverse_order_markdown_divider",
        """1. Sunset Boulevard
작사 소라 / 작곡 도윤 / 편곡 도윤
---
앨범명: Horizon
아티스트: 소라
장르: R&B/Soul""",
        lambda r: (
            r.album.title_kr.value == "Horizon"
            and r.album.primary_artists.value == ["소라"]
            and r.album.genre_primary.value == "R&B/Soul"
            and len(r.tracks) == 1
            and r.tracks[0].title_kr.value == "Sunset Boulevard"
        ),
    ),
    (
        "r2_05_equals_sep_and_inline_english_dash",
        """Artist = KIDO
Album = Night Ride
1) Intro - Prod by KIDO
2) Run - Lyrics & Composed by KIDO, JIN / Arranged by KIDO""",
        lambda r: (
            r.album.primary_artists.value == ["KIDO"]
            and r.album.title_kr.value == "Night Ride"
            and len(r.tracks) == 2
            and r.tracks[0].title_kr.value == "Intro"
            and r.tracks[0].producer.value == ["KIDO"]
            and "JIN" in (r.tracks[1].lyricist.value or [])
            and "JIN" in (r.tracks[1].composer.value or [])
        ),
    ),
    (
        "r2_06_verse_numbered_lyrics_trap",
        """앨범명: 첫눈
아티스트: 하윤
1. 첫눈
작사 하윤 / 작곡 하윤 / 편곡 준혁

[1절]
1. 처음 그날부터 난 알았어
2. 두 번째 계절이 와도 난 그대로야""",
        lambda r: len(r.tracks) == 1 and r.tracks[0].title_kr.value == "첫눈",
    ),
    (
        "r2_07_recording_mixing_mastering_inline",
        """앨범명: Fog
아티스트: 하린
1. Fog
작사·작곡·편곡 하린 / 레코딩 스튜디오A / 믹싱 김훈 마스터링 박준""",
        lambda r: (
            r.tracks[0].lyricist.value == ["하린"]
            and r.tracks[0].composer.value == ["하린"]
            and r.tracks[0].arranger.value == ["하린"]
            and r.tracks[0].mixer.value == ["김훈"]
            and r.tracks[0].masterer.value == ["박준"]
        ),
    ),
    (
        "r2_08_two_dates_hope_release",
        """앨범명: Two Dates
아티스트: 테오
마스터 전달일: 2027-04-01
희망 발매일: 2027-04-22 18:00
1. Two Dates
작사 테오 / 작곡 테오 / 편곡 테오""",
        lambda r: (
            r.album.release_date.value == "2027-04-22"
            and r.album.release_time.value == "18:00"
        ),
    ),
    (
        "r2_09_ep_bracket_and_f_dot_feat",
        """EP [새벽 세시]
아티스트: 릴로
1. 3AM (Feat. A, B & C)
작사 릴로 / 작곡 릴로 / 편곡 민재
2. 4AM (f. D)
작사 릴로, D / 작곡 민재 / 편곡 민재""",
        lambda r: (
            r.album.title_kr.value == "새벽 세시"
            and r.album.album_type.value == "EP"
            and len(r.tracks) == 2
            and r.tracks[0].featured_artists.value == ["A", "B", "C"]
            and r.tracks[1].featured_artists.value == ["D"]
        ),
    ),
    (
        "r2_10_melon_url_cover_designer_remixer",
        """아티스트: 루시
앨범명: Replay
멜론주소: https://www.melon.com/artist/timeline.htm?artistId=123456
커버아트: 김그림
1. Replay (Remix by DJ K)
작사 루시 / 작곡 루시 / 편곡 DJ K""",
        lambda r: (
            r.album.primary_artists.value == ["루시"]
            and "123456" in (r.album.melon_artist_url.value or "")
            and r.album.cover_designer.value == "김그림"
            and "DJ K" in (r.tracks[0].remixer.value or [])
        ),
    ),
    # Round 3 (10 cases)
    (
        "r3_01_tab_separated_notion",
        "앨범명\t달빛고속도로\n아티스트\t시우\n발매일\t2027-06-01\n1. 달빛고속도로\n작사\t시우\n작곡\t시우, 도현",
        lambda r: (
            r.album.title_kr.value == "달빛고속도로"
            and r.album.primary_artists.value == ["시우"]
            and r.album.release_date.value == "2027-06-01"
            and r.tracks[0].lyricist.value == ["시우"]
            and r.tracks[0].composer.value == ["시우", "도현"]
        ),
    ),
    (
        "r3_02_deceptive_title_words",
        """앨범명: 함정집
아티스트: 모노
1. 타이틀 없는 노래
작사 모노 / 작곡 모노 / 편곡 모노
2. 19금 아닌 19살 (타이틀)
작사 모노 / 작곡 준 / 편곡 준""",
        lambda r: (
            len(r.tracks) == 2
            and r.tracks[0].title_kr.value == "타이틀 없는 노래"
            and r.tracks[0].is_title_track is False
            and r.tracks[1].title_kr.value == "19금 아닌 19살"
            and r.tracks[1].is_title_track is True
            and r.tracks[1].explicit == "NOT_EXPLICIT"
        ),
    ),
    (
        "r3_03_circled_track_numbers",
        """앨범명: Circle
아티스트: 나리
① 새벽 1시 (타이틀)
작사 나리 / 작곡 나리 / 편곡 한결
② 새벽 2시 (Inst.)
작곡 한결 / 편곡 한결""",
        lambda r: (
            len(r.tracks) == 2
            and r.tracks[0].track_no == 1
            and r.tracks[0].title_kr.value == "새벽 1시"
            and r.tracks[0].is_title_track is True
            and r.tracks[1].track_no == 2
            and r.tracks[1].is_instrumental is True
        ),
    ),
    (
        "r3_04_newline_between_key_and_value",
        """앨범명:
밤편지2
아티스트:
지우
1. 밤편지2
작사 본인
작곡
지우, 한결
편곡 한결""",
        lambda r: (
            r.album.title_kr.value == "밤편지2"
            and r.album.primary_artists.value == ["지우"]
            and r.tracks[0].lyricist.value == ["지우"]
            and r.tracks[0].composer.value == ["지우", "한결"]
            and r.tracks[0].arranger.value == ["한결"]
        ),
    ),
    (
        "r3_05_global_all_track_korean_credits",
        """앨범명: All In One
아티스트: 루카
전곡 작사·작곡·편곡: 루카
1. Intro Wind
2. Deep Blue
3. Last Call""",
        lambda r: (
            len(r.tracks) == 3
            and r.tracks[0].lyricist.value == ["루카"]
            and r.tracks[1].composer.value == ["루카"]
            and r.tracks[2].arranger.value == ["루카"]
        ),
    ),
    (
        "r3_06_p_c_lines_and_decimal_title",
        """Album: Echo 2.0
Artist: Mia
P-Line: 2027 Midnight Sound
C-Line: 2027 Midnight Sound
1. Love 2.0 (Acoustic Ver.)
Lyrics by Mia
Composed by Mia""",
        lambda r: (
            "Midnight Sound" in (r.album.p_line.value or "")
            and "Midnight Sound" in (r.album.c_line.value or "")
            and r.tracks[0].title_kr.value == "Love 2.0 (Acoustic Ver.)"
        ),
    ),
    (
        "r3_07_mr_and_korean_banju_inst",
        """앨범명: Sky
아티스트: 태호
1. 하늘
작사 태호 / 작곡 태호 / 편곡 태호
2. 하늘 (MR)
작곡 태호 / 편곡 태호
3. 바람 (반주)
작곡 태호 / 편곡 태호""",
        lambda r: (
            len(r.tracks) == 3
            and r.tracks[0].is_instrumental is False
            and r.tracks[1].is_instrumental is True
            and r.tracks[2].is_instrumental is True
        ),
    ),
    (
        "r3_08_bilingual_artist_slash_album_punct_track",
        """아티스트: 비 (Rain)
앨범명: 99's Kid / Vol.1
1. Go-Home!
작사 비 / 작곡 비 / 편곡 도윤""",
        lambda r: (
            r.album.primary_artists.value == ["비"]
            and r.album.primary_artists_en.value == ["Rain"]
            and r.album.title_kr.value == "99's Kid / Vol.1"
            and r.tracks[0].title_kr.value == "Go-Home!"
        ),
    ),
    (
        "r3_09_kakao_date_divider_and_hashtags",
        """--------------- 2026년 12월 9일 수요일 ---------------
[현수] [오후 9:10] 앨범: 유리창2 #인디 #발라드
[현수] [오후 9:10] 아티스트: 현수
[현수] [오후 9:11] 1. 유리창2
[현수] [오후 9:11] 작사 현수 / 작곡 현수 / 편곡 민재""",
        lambda r: (
            r.album.title_kr.value == "유리창2"
            and r.album.primary_artists.value == ["현수"]
            and r.tracks[0].title_kr.value == "유리창2"
        ),
    ),
    (
        "r3_10_credit_percentage_shares_stripped",
        """앨범명: Split Test
아티스트: 제이
1. Split Song
작사: 제이(50%), 민수(50%)
작곡: 제이 70%, 민수 30%
편곡: 민수(100%)""",
        lambda r: (
            r.tracks[0].lyricist.value == ["제이", "민수"]
            and r.tracks[0].composer.value == ["제이", "민수"]
            and r.tracks[0].arranger.value == ["민수"]
        ),
    ),
    # Round 4 (10 cases)
    (
        "r4_01_english_colon_shorthand",
        """앨범명: Midnight Call
아티스트: 연우
1. Midnight Call
Lyrics: 연우
Music: 도훈
Arrange: 도훈
Mix: 스튜디오K""",
        lambda r: (
            r.tracks[0].lyricist.value == ["연우"]
            and r.tracks[0].composer.value == ["도훈"]
            and r.tracks[0].arranger.value == ["도훈"]
            and r.tracks[0].mixer.value == ["스튜디오K"]
        ),
    ),
    (
        "r4_02_zero_padded_no_space_after_dot",
        """앨범명: 012
아티스트: 해솔
01.밤비 (타이틀)
작사 해솔 / 작곡 해솔 / 편곡 해솔
02.새벽 (Inst.)
작곡 해솔 / 편곡 해솔""",
        lambda r: (
            len(r.tracks) == 2
            and r.tracks[0].title_kr.value == "밤비"
            and r.tracks[0].is_title_track is True
            and r.tracks[1].is_instrumental is True
        ),
    ),
    (
        "r4_03_fake_date_genre_in_description",
        """앨범 소개:
이번 곡은 힙합 장르의 틀을 깨고 5월 5일 어린이날 추억을 담았다.

크레딧:
1. 어린이날
작사 테오 / 작곡 테오 / 편곡 테오

발매일: 2027-06-15
장르: 인디/포크""",
        lambda r: (
            r.album.release_date.value == "2027-06-15"
            and r.album.genre_primary.value == "인디/포크"
            and r.tracks[0].title_kr.value == "어린이날"
        ),
    ),
    (
        "r4_04_version_plus_featuring_double_parens",
        """앨범명: Walk Remix
아티스트: 수아
1. 밤산책 (Acoustic Ver.) (feat. 민수)
작사 수아, 민수 / 작곡 수아 / 편곡 현준""",
        lambda r: (
            r.tracks[0].featured_artists.value == ["민수"]
            and "Acoustic Ver." in (r.tracks[0].title_kr.value or "")
            and "민수" not in (r.tracks[0].title_kr.value or "")
        ),
    ),
    (
        "r4_05_stage_real_name_parens_in_credits",
        """앨범명: Real Name
아티스트: 민혁
1. Intro
작사: 민혁 (김민혁), 제이
작곡: 박준
편곡: 박준""",
        lambda r: (
            len(r.tracks[0].lyricist.value or []) == 2
            and "제이" in (r.tracks[0].lyricist.value or [])
        ),
    ),
    (
        "r4_06_kakao_emoticon_text_good",
        """[서준] [오후 1:02] 사진
[서준] [오후 1:03] 앨범명: 구름 위
[서준] [오후 1:03] 아티스트: 서준
[서준] [오후 1:04] 1. 구름 위 (타이틀) (굿)
작사 서준 / 작곡 서준 / 편곡 서준""",
        lambda r: (
            r.album.title_kr.value == "구름 위"
            and r.tracks[0].is_title_track is True
            and "(굿)" not in (r.tracks[0].title_kr.value or "")
        ),
    ),
    (
        "r4_07_multi_disc_cd1_cd2",
        """앨범명: Double Disc
아티스트: 아린
[CD 1]
1. Day
작사 아린 / 작곡 아린 / 편곡 아린
[CD 2]
1. Night
작사 아린 / 작곡 도윤 / 편곡 도윤""",
        lambda r: (
            len(r.tracks) == 2
            and r.tracks[0].title_kr.value == "Day"
            and r.tracks[1].title_kr.value == "Night"
            and r.tracks[1].disc_no == 2
        ),
    ),
    (
        "r4_08_email_forward_headers",
        """-----Original Message-----
From: artist@gmail.com
Date: 2026-12-08
Subject: 음원 유통 접수 요청

앨범명: 편지
아티스트: 지민
발매일: 2027-05-01
1. 편지
작사 지민 / 작곡 지민 / 편곡 지민""",
        lambda r: (
            r.album.title_kr.value == "편지"
            and r.album.primary_artists.value == ["지민"]
            and r.album.release_date.value == "2027-05-01"
        ),
    ),
    (
        "r4_09_bulleted_tracklist_without_numbers",
        """앨범명: No Number
아티스트: 유라
트랙리스트:
- 새벽길 (타이틀) feat. 하린
작사 유라, 하린 / 작곡 유라 / 편곡 유라
- 별빛
작사 유라 / 작곡 민수 / 편곡 민수""",
        lambda r: (
            len(r.tracks) == 2
            and "새벽길" in (r.tracks[0].title_kr.value or "")
            and r.tracks[0].is_title_track is True
            and r.tracks[0].featured_artists.value == ["하린"]
            and r.tracks[1].title_kr.value == "별빛"
        ),
    ),
    (
        "r4_10_modu_quantifier_and_none_lyricist",
        """앨범명: Solo Work
아티스트: 도아
1. 혼자
작사·작곡·편곡 모두 도아
2. 혼자 (Inst.)
작사 없음 / 작곡 도아 / 편곡 도아""",
        lambda r: (
            r.tracks[0].lyricist.value == ["도아"]
            and r.tracks[0].composer.value == ["도아"]
            and r.tracks[0].arranger.value == ["도아"]
            and (r.tracks[1].lyricist.value or []) == []
            and r.tracks[1].is_instrumental is True
        ),
    ),
    # Round 5 (10 cases)
    (
        "r5_01_korean_loanword_credits",
        """앨범명: Foreign Loan
아티스트: 로아
1. Sunset
리릭 로아 / 컴포즈 한결 / 어레인지 한결""",
        lambda r: (
            r.tracks[0].lyricist.value == ["로아"]
            and r.tracks[0].composer.value == ["한결"]
            and r.tracks[0].arranger.value == ["한결"]
        ),
    ),
    (
        "r5_02_session_instruments_ignored_by_arranger",
        """앨범명: Band Live
아티스트: 웨이브
1. 파도
작사 웨이브 / 작곡 웨이브 / 편곡 웨이브 / 기타 홍길동 / 드럼 이철수""",
        lambda r: (
            r.tracks[0].arranger.value == ["웨이브"]
            and "홍길동" not in (r.tracks[0].arranger.value or [])
        ),
    ),
    (
        "r5_03_barcode_and_weekday_bare_hour",
        """앨범명: Saturday
아티스트: 지한
바코드: 8809876543210
발매일: 2027년 7월 10일 (토) 18시
1. Saturday
작사 지한 / 작곡 지한 / 편곡 지한""",
        lambda r: (
            r.album.upc.value == "8809876543210"
            and "7월 10일" in (r.album.release_date.value or "")
            and r.album.release_time.value == "18:00"
        ),
    ),
    (
        "r5_04_kakao_wav_attachment_line_ignored",
        """[예린] [오전 9:15] 01_마스터_최종.wav
[예린] [오전 9:15] 앨범명: 아침
[예린] [오전 9:16] 아티스트: 예린
[예린] [오전 9:16] 1. 아침
작사 예린 / 작곡 예린 / 편곡 예린""",
        lambda r: len(r.tracks) == 1 and r.tracks[0].title_kr.value == "아침",
    ),
    (
        "r5_05_colon_inside_track_title",
        """앨범명: Movie
아티스트: 시네마
1. Scene 1: Midnight (타이틀)
작사 시네마 / 작곡 시네마 / 편곡 시네마""",
        lambda r: (
            len(r.tracks) == 1
            and r.tracks[0].title_kr.value == "Scene 1: Midnight"
            and r.tracks[0].is_title_track is True
        ),
    ),
    (
        "r5_06_multi_artist_bilingual_parens",
        """아티스트: 민수, 하린 (Minsu, Harin)
앨범명: Together
1. Together
작사 민수, 하린 / 작곡 민수 / 편곡 민수""",
        lambda r: (
            r.album.primary_artists.value == ["민수", "하린"]
            and r.album.primary_artists_en.value == ["Minsu", "Harin"]
        ),
    ),
    (
        "r5_07_domestic_only_country_hint",
        """앨범명: Korea Only
아티스트: 백호
국내만 발매
1. 백호
작사 백호 / 작곡 백호 / 편곡 백호""",
        lambda r: r.album.release_country.value in ("KR", "한국", "국내") and len(r.tracks) == 1,
    ),
    (
        "r5_08_parenthesized_inline_korean_credits",
        """앨범명: Tight
아티스트: 세빈
1. Tight
작사(세빈) 작곡(세빈, 도훈) 편곡(도훈)""",
        lambda r: (
            r.tracks[0].lyricist.value == ["세빈"]
            and r.tracks[0].composer.value == ["세빈", "도훈"]
            and r.tracks[0].arranger.value == ["도훈"]
        ),
    ),
    (
        "r5_09_track1_inst_track2_title",
        """앨범명: Reverse Order
아티스트: 노아
1. Intro (Inst.)
작곡 노아 / 편곡 노아
2. Main (타이틀)
작사 노아 / 작곡 노아 / 편곡 노아""",
        lambda r: (
            len(r.tracks) == 2
            and r.tracks[0].is_instrumental is True
            and r.tracks[0].is_title_track is False
            and r.tracks[1].is_title_track is True
            and r.tracks[1].is_instrumental is False
        ),
    ),
    (
        "r5_10_explicit_19_age_and_clean_ver",
        """앨범명: Street
아티스트: 렉스
1. Bad Guy (19세 미만 청취불가)
작사 렉스 / 작곡 렉스 / 편곡 렉스
2. Bad Guy (Clean Ver.)
작사 렉스 / 작곡 렉스 / 편곡 렉스""",
        lambda r: (
            len(r.tracks) == 2
            and r.tracks[0].explicit == "EXPLICIT"
            and r.tracks[1].explicit == "NOT_EXPLICIT"
            and r.tracks[0].title_kr.value == "Bad Guy"
        ),
    ),
    # Round 6 (10 cases)
    (
        "r6_01_filename_underscore_track_prefix",
        """앨범명: File Style
아티스트: 태민
01_달빛산책 (타이틀)
작사 태민 / 작곡 태민 / 편곡 태민
02_별빛 (feat. 소미)
작사 태민, 소미 / 작곡 도윤 / 편곡 도윤""",
        lambda r: (
            len(r.tracks) == 2
            and r.tracks[0].track_no == 1
            and r.tracks[0].title_kr.value == "달빛산책"
            and r.tracks[0].is_title_track is True
            and r.tracks[1].track_no == 2
            and r.tracks[1].featured_artists.value == ["소미"]
        ),
    ),
    (
        "r6_02_middots_and_semicolon_separators",
        """앨범명: Dot Sep
아티스트: 민수 · 하린
1. Dot Sep
작사: 민수 · 하린
작곡: 도윤; 한결
편곡: 한결""",
        lambda r: (
            r.album.primary_artists.value == ["민수", "하린"]
            and r.tracks[0].lyricist.value == ["민수", "하린"]
            and r.tracks[0].composer.value == ["도윤", "한결"]
        ),
    ),
    (
        "r6_03_multiline_youtube_ai_block",
        """앨범명: Hybrid AI
아티스트: 제노
유튜브 AI:
1번 트랙 작사 보컬 AI 일부, 편곡 인간
2번 트랙 100% AI
1. Human Plus
작사 제노 / 작곡 제노 / 편곡 제노
2. Full Synth
작사 제노 / 작곡 제노 / 편곡 제노""",
        lambda r: (
            len(r.tracks) == 2
            and r.tracks[0].ai_disclosure is not None
            and r.tracks[0].ai_disclosure.classify(False) == "PARTIAL"
            and r.tracks[1].ai_disclosure is not None
            and r.tracks[1].ai_disclosure.classify(False) == "FULL"
        ),
    ),
    (
        "r6_04_service_date_separate_field",
        """앨범명: Dual Time
아티스트: 라온
서비스일: 2027-08-01
발매일: 2027-08-01 18:00
1. Dual Time
작사 라온 / 작곡 라온 / 편곡 라온""",
        lambda r: (
            r.album.service_date.value == "2027-08-01"
            and r.album.release_date.value == "2027-08-01"
            and r.album.release_time.value == "18:00"
        ),
    ),
    (
        "r6_05_memoir_intro_with_caution_bullet",
        """앨범명: Memoir
아티스트: 서아
앨범 소개:
싱어송라이터 서아의 신곡 '겨울나무'는 담담한 피아노 선율을 담았다.
※ 주의: 커버 수정본은 내일 전달 예정
크레딧:
1. 겨울나무
작사 서아 / 작곡 서아 / 편곡 서아""",
        lambda r: (
            bool(r.album.description.value and "겨울나무" in r.album.description.value)
            and len(r.tracks) == 1
            and r.tracks[0].title_kr.value == "겨울나무"
        ),
    ),
    (
        "r6_06_triple_parens_title_en_inst_title",
        """앨범명: Triple Parens
아티스트: 하온
1. 밤편지 (Night Letter) (Inst.) (타이틀)
작곡 하온 / 편곡 하온""",
        lambda r: (
            r.tracks[0].is_title_track is True
            and r.tracks[0].is_instrumental is True
            and bool(r.tracks[0].title_kr.value and "밤편지" in r.tracks[0].title_kr.value)
            and r.tracks[0].title_en.value == "Night Letter"
        ),
    ),
    (
        "r6_07_english_shorthand_release_prod_dot",
        """Artist: ZICO2
Album: Street Code
Album Type: Single
Release: 2027.09.10
Genre: Hip-Hop/Rap
1. Street Code
Written by ZICO2
Prod. ZICO2""",
        lambda r: (
            r.album.album_type.value == "Single"
            and r.album.release_date.value == "2027.09.10"
            and r.album.genre_primary.value == "Hip-Hop/Rap"
            and r.tracks[0].producer.value == ["ZICO2"]
        ),
    ),
    (
        "r6_08_korean_producer_infers_composer_arranger",
        """앨범명: Beat Tape
아티스트: 릴비트
1. Beat 01
프로듀싱: 릴비트
2. Beat 02
프로듀싱: 릴비트, 케이""",
        lambda r: (
            r.tracks[0].producer.value == ["릴비트"]
            and r.tracks[0].composer.value == ["릴비트"]
            and r.tracks[1].producer.value == ["릴비트", "케이"]
            and r.tracks[1].arranger.value == ["릴비트", "케이"]
        ),
    ),
    (
        "r6_09_outer_quoted_kakao_and_colon_feat",
        '''"앨범명: Quoted Kakao
아티스트: 주노
1. Spark [FEAT. JAY]
작사 주노, JAY / 작곡 주노 / 편곡 주노
2. Glow (Feat: Mina)
작사 주노, Mina / 작곡 주노 / 편곡 주노"''',
        lambda r: (
            r.album.title_kr.value == "Quoted Kakao"
            and len(r.tracks) == 2
            and r.tracks[0].featured_artists.value == ["JAY"]
            and r.tracks[1].title_kr.value == "Glow"
            and r.tracks[1].featured_artists.value == ["Mina"]
        ),
    ),
    (
        "r6_10_cover_remake_badge_detected",
        """앨범명: Remake EP
아티스트: 수현
1. 사랑하기 때문에 (Cover)
작사 유재하 / 작곡 유재하 / 편곡 수현""",
        lambda r: (
            len(r.tracks) == 1
            and r.tracks[0].is_cover is True
            and r.tracks[0].lyricist.value == ["유재하"]
            and r.tracks[0].arranger.value == ["수현"]
        ),
    ),
]


@pytest.mark.parametrize("case_id,memo,predicate", EXTRA_CASES, ids=[c[0] for c in EXTRA_CASES])
def test_zero_llm_rule_parser_rounds_2_to_5(case_id: str, memo: str, predicate) -> None:
    rel = RuleMemoParser().parse(memo)
    assert predicate(rel), f"Failed case {case_id}: {rel}"
    _assert_provenance_integrity(rel, memo)
