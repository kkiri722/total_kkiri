from __future__ import annotations

import re

# Standard Column Synonym Dictionary (Research Section 5.2 + Sony Music real templates)
COLUMN_SYNONYMS: dict[str, dict[str, list[str] | str]] = {
    "album.title_kr": {
        "level": "album",
        "kr": [
            "앨범명",
            "음반명",
            "앨범제목",
            "앨범명(국문)",
            "앨범 타이틀",
            "Release명",
            "음반제목",
        ],
        "en": [
            "Album Title",
            "Release Title",
            "Product Title",
            "Title (KO)",
            "Album Name",
        ],
    },
    "album.title_en": {
        "level": "album",
        "kr": [
            "앨범명(영문)",
            "앨범명 (영문)",
            "영문 앨범명",
            "영문음반명",
            "앨범 영문명",
            "앨범명 (영어로 작성)",
        ],
        "en": [
            "Album Title (EN)",
            "English Title",
            "Release Title (EN)",
            "Localized Title",
        ],
    },
    "album.primary_artists": {
        "level": "album",
        "kr": [
            "아티스트명",
            "앨범 아티스트명",
            "대표아티스트",
            "대표아티스트명",
            "대표가수명",
            "앨범 아티스트",
            "가수명",
            "아티스트(국문)",
            "아티스트명 (영어로 작성)",
        ],
        "en": [
            "Album Artist",
            "Primary Artist",
            "Release Artist",
            "Main Artist",
            "Display Artist",
            "Artist Name",
            "Artists",
        ],
    },
    "album.primary_artists_en": {
        "level": "album",
        "kr": [
            "아티스트명(영문)",
            "아티스트명 (영문)",
            "영문 아티스트명",
            "대표가수명 (영문)",
            "대표가수명(영문)",
            "가수명 (영문)",
            "영문가수명",
        ],
        "en": [
            "Artist Name (EN)",
            "Phonetic Artist Name",
            "Localized Artist",
        ],
    },
    "album.melon_artist_url": {
        "level": "album",
        "kr": [
            "멜론 아티스트 URL",
            "아티스트 페이지 링크",
            "기존 아티스트 URL",
            "아티스트 ID",
            "멜론 URL",
        ],
        "en": [
            "Melon Artist URL",
            "Spotify Artist URI",
            "Apple Artist ID",
            "Profile Link",
        ],
    },
    "album.type": {
        "level": "album",
        "kr": [
            "앨범타입",
            "앨범타입(싱글/미니/정규)",
            "앨범유형",
            "음반구분",
            "앨범구분",
            "발매형태",
            "형태",
        ],
        "en": [
            "Release Type",
            "Format",
            "Product Type",
            "Album Format",
            "Album Type",
        ],
    },
    "album.release_date": {
        "level": "album",
        "kr": [
            "발매일",
            "발매일 / 서비스 가능일",
            "발매일자",
            "음원발매일",
            "출시일",
            "공표일",
            "희망발매일",
            "발매 예정일",
        ],
        "en": [
            "Release Date",
            "Street Date",
            "Original Release Date",
            "Sales Start Date",
        ],
    },
    "album.release_time": {
        "level": "album",
        "kr": ["발매시각", "발매시간", "오픈시간"],
        "en": ["Release Time", "Go-Live Time"],
    },
    "album.service_date": {
        "level": "album",
        "kr": ["서비스일", "서비스 시작일", "유통개시일", "서비스 가능일"],
        "en": ["Service Date", "Live Date", "Distribution Date"],
    },
    "album.release_country": {
        "level": "album",
        "kr": ["발매국가", "발매국가 (영어로 작성)", "제작국가", "국가"],
        "en": ["Release Country", "Country of Origin", "Territory", "Country"],
    },
    "album.label_name": {
        "level": "album",
        "kr": [
            "기획사명",
            "레이블명",
            "레이블명 (영어로 작성)",
            "레이블",
            "제작사",
            "기획사",
            "앨범기획사",
            "음반제작사",
        ],
        "en": ["Label", "Record Label", "Imprint", "Agency", "Producer Company", "Label Name"],
    },
    "album.label_name_en": {
        "level": "album",
        "kr": [
            "제작사 (영문)",
            "제작사(영문)",
            "영문 기획사명",
            "기획사 (영문)",
            "앨범기획사(영문)",
            "레이블명 (영문)",
        ],
        "en": ["Label (EN)", "English Label"],
    },
    "album.title_track": {
        "level": "album",
        "kr": ["타이틀곡", "대표곡"],
        "en": ["Title Track", "Focus Track"],
    },
    "album.p_line": {
        "level": "album",
        "kr": ["℗ 라인", "음반저작권표기", "저작권표기(P)", "P라인"],
        "en": ["P-Line", "Phonographic Copyright", "P Line"],
    },
    "album.c_line": {
        "level": "album",
        "kr": ["© 라인", "저작권표기", "권리표기", "C라인"],
        "en": ["C-Line", "Copyright Line", "C Line"],
    },
    "album.genre_primary": {
        "level": "album",
        "kr": ["장르", "앨범장르", "대표장르", "대분류", "중분류", "음악장르"],
        "en": ["Genre", "Primary Genre", "Main Genre"],
    },
    "album.genre_sub": {
        "level": "album",
        "kr": ["세부장르", "소분류", "서브장르", "스타일"],
        "en": ["Subgenre", "Secondary Genre", "Style"],
    },
    "album.upc": {
        "level": "album",
        "kr": ["UPC", "EAN", "바코드", "음반바코드", "앨범바코드"],
        "en": ["UPC", "EAN", "Barcode", "GTIN", "ICPN"],
    },
    "album.album_code": {
        "level": "album",
        "kr": [
            "UCI 앨범코드",
            "앨범UCI",
            "앨범코드",
            "앨범코드 / G코드 / 프로젝트코드",
            "음반코드",
            "카탈로그번호",
            "G코드",
            "프로젝트코드",
        ],
        "en": ["Album UCI", "Album Code", "Catalog Number", "Vendor ID"],
    },
    "album.release_category": {
        "level": "album",
        "kr": ["구분", "발매구분", "등록구분"],
        "en": ["Release Category", "Action Type", "New/Transfer"],
    },
    "album.description": {
        "level": "album",
        "kr": [
            "앨범소개",
            "앨범소개글",
            "앨범 소개글",
            "앨범 소개 글",
            "앨범해설",
            "음반소개",
            "보도자료",
            "곡소개",
            "앨범설명",
            "앨범 소개",
        ],
        "en": ["Album Description", "Release Notes", "Editorial Notes", "Bio", "Description"],
    },
    "album.artist_bio": {
        "level": "album",
        "kr": ["아티스트 소개 글", "아티스트 소개글", "아티스트 프로필", "아티스트 소개"],
        "en": ["Artist Bio", "Artist Profile"],
    },
    "album.instagram_url": {
        "level": "album",
        "kr": ["인스타그램", "인스타그램 id", "인스타", "인스타그램 계정"],
        "en": ["Instagram", "Instagram ID", "Instagram URL"],
    },
    "album.youtube_url": {
        "level": "album",
        "kr": ["유튜브", "유튜브 채널", "유튜브 링크"],
        "en": ["YouTube", "YouTube Channel", "YouTube URL"],
    },
    # Track-level keys
    "tracks[].disc_no": {
        "level": "track",
        "kr": ["CD번호", "디스크번호", "CD", "Disc", "Disk#", "Disc#"],
        "en": ["Disc Number", "CD No", "Volume Number", "Disk#", "Disc#"],
    },
    "tracks[].track_no": {
        "level": "track",
        "kr": ["트랙번호", "트랙", "순번", "번호", "곡번호", "No.", "Track#"],
        "en": ["Track Number", "Track No", "Sequence", "Track #", "Track#"],
    },
    "tracks[].is_title_track": {
        "level": "track",
        "kr": ["타이틀", "타이틀곡", "타이틀여부", "타이틀 여부", "대표곡", "Title 여부", "Title여부"],
        "en": ["Title Track", "Focus Track", "Lead Single", "Is Title"],
    },
    "tracks[].title_kr": {
        "level": "track",
        "kr": [
            "트랙명",
            "곡명",
            "곡명 (피처링 포함)",
            "곡명(피처링 포함)",
            "곡명 (피쳐링 포함)",
            "노래제목",
            "곡제목",
            "Track List",
            "트랙제목",
            "곡명(국문)",
            "국문곡명",
            "국문 곡명",
            "한글곡명",
            "곡명(한글)",
        ],
        "en": ["Track Title", "Song Title", "Title", "Track Name", "Track List"],
    },
    "tracks[].title_en": {
        "level": "track",
        "kr": ["트랙명(영문)", "트랙명 (영문)", "영문곡명", "영문 곡명", "곡명(영문)", "영문트랙명"],
        "en": ["Track Title (EN)", "English Track Title"],
    },
    "tracks[].version": {
        "level": "track",
        "kr": ["버전", "트랙버전", "버전정보", "믹스버전"],
        "en": ["Track Version", "Version Title", "Mix Version", "Sub-title", "Version"],
    },
    "tracks[].primary_artists": {
        "level": "track",
        "kr": [
            "트랙아티스트",
            "트랙아티스트명",
            "트랙 아티스트명",
            "곡 아티스트",
            "가창자",
            "실연자",
            "참여아티스트",
            "가수명",
            "아티스트",
        ],
        "en": ["Track Artist", "Primary Artist", "Main Artist", "Performer", "Artist"],
    },
    "tracks[].featured_artists": {
        "level": "track",
        "kr": ["피처링", "피처링 아티스트", "Feat.", "참여가수(피처링)"],
        "en": ["Featured Artist", "Featuring", "Guest Artist"],
    },
    "tracks[].remixer": {
        "level": "track",
        "kr": ["리믹서", "리믹스 아티스트"],
        "en": ["Remixer", "Remixed By"],
    },
    "tracks[].lyricist": {
        "level": "track",
        "kr": ["작사", "작사가", "작사자", "노랫말", "작사(퍼블리싱업체)", "작사(저작권관리사)"],
        "en": ["Lyricist", "Lyrics By", "Author", "Writer (Lyrics)"],
    },
    "tracks[].composer": {
        "level": "track",
        "kr": ["작곡", "작곡가", "작곡자", "작곡(퍼블리싱업체)", "작곡(저작권관리사)"],
        "en": ["Composer", "Music By", "Composed By", "Writer (Music)"],
    },
    "tracks[].arranger": {
        "level": "track",
        "kr": ["편곡", "편곡가", "편곡자", "편곡(퍼블리싱업체)", "편곡(저작권관리사)"],
        "en": ["Arranger", "Arranged By"],
    },
    "tracks[].producer": {
        "level": "track",
        "kr": ["프로듀서", "제작자", "프로듀싱", "편곡/프로듀싱"],
        "en": ["Producer", "Track Producer", "Music Producer"],
    },
    "tracks[].mixer": {
        "level": "track",
        "kr": ["믹싱", "믹스", "믹스/마스터", "믹싱/마스터링"],
        "en": ["Mixer", "Mixed By", "Mixing", "mixing_mastering"],
    },
    "tracks[].is_instrumental": {
        "level": "track",
        "kr": ["연주곡 여부", "Inst여부", "Inst(Y/N)", "MR여부"],
        "en": ["Instrumental", "is_instrumental", "Inst"],
    },
    "tracks[].rights_shares": {
        "level": "track",
        "kr": ["지분", "지분율", "권리지분", "정산비율", "저작권지분", "유통수수료율"],
        "en": ["Royalty Split", "Share %", "Ownership Share", "Publisher Share"],
    },
    "tracks[].isrc": {
        "level": "track",
        "kr": ["ISRC", "ISRC코드", "국제표준녹음코드"],
        "en": ["ISRC", "ISRC Code", "Recording Code"],
    },
    "tracks[].track_code": {
        "level": "track",
        "kr": ["UCI 트랙코드", "트랙UCI", "트랙코드", "곡코드"],
        "en": ["Track UCI", "Track Code", "Asset ID"],
    },
    "tracks[].explicit": {
        "level": "track",
        "kr": ["19금", "19금 여부", "19금(Y/N)", "청소년유해", "유해여부", "성인여부", "성인인증", "심의등급", "Explicit"],
        "en": ["Explicit", "Parental Advisory", "Advisory", "Explicit Content"],
    },
    "tracks[].language_audio": {
        "level": "track",
        "kr": ["가사언어", "노래언어", "오디오언어", "언어"],
        "en": ["Audio Language", "Lyrics Language", "Language of Performance"],
    },
    "tracks[].lyrics": {
        "level": "track",
        "kr": ["가사", "노랫말", "가사전문", "트랙가사"],
        "en": ["Lyrics", "Song Lyrics", "Unsynced Lyrics"],
    },
    "tracks[].audio_filename": {
        "level": "track",
        "kr": ["음원파일명", "파일명", "마스터파일명", "WAV파일"],
        "en": ["Audio File", "File Name", "Asset Filename", "Master File"],
    },
    "tracks[].duration": {
        "level": "track",
        "kr": ["재생시간", "재생시간 (분:초)", "재생시간(분:초)", "재생 시간", "재생길이", "곡길이", "러닝타임", "연주시간"],
        "en": ["Duration", "Length", "Track Length", "Playtime"],
    },
    "tracks[].genre": {
        "level": "track",
        "kr": ["곡 장르", "곡장르", "트랙 장르", "트랙장르"],
        "en": ["Track Genre"],
    },
    "tracks[].beat_purchased": {
        "level": "track",
        "kr": ["비트 구매 여부", "비트구매여부", "비트 구매", "리스 비트"],
        "en": ["Beat License", "Leased Beat"],
    },
    "tracks[].remarks": {
        "level": "track",
        "kr": ["비고", "메모", "특이사항", "타이틀여부/비고", "1분미리듣기(MM:SS)", "릴스/틱톡 시작초"],
        "en": ["Remarks", "Notes", "Comments", "TikTok Clip Start", "highlight_start"],
    },
    # Participant-level keys (secondary tables / Word participant lists)
    "participants[].is_new": {
        "level": "participant",
        "kr": ["신규 아티스트 여부", "신규여부", "기존/신규"],
        "en": ["New Artist"],
    },
    "participants[].role": {
        "level": "participant",
        "kr": ["역할", "참여역할", "담당"],
        "en": ["Role"],
    },
    "participants[].name": {
        "level": "participant",
        "kr": ["아티스트명", "참여자명", "이름"],
        "en": ["Participant Name"],
    },
    "participants[].real_name": {
        "level": "participant",
        "kr": ["본명", "본명 (선택)", "실명"],
        "en": ["Legal Name", "Real Name"],
    },
    "participants[].melon_url": {
        "level": "participant",
        "kr": [
            "멜론 아티스트 채널링크",
            "아티스트 멜론 채널 URL (링크)",
            "멜론 채널링크",
            "멜론 URL",
            "멜론 링크",
        ],
        "en": ["Melon Channel URL"],
    },
    "participants[].spotify_url": {
        "level": "participant",
        "kr": ["스포티파이 아티스트 채널링크", "스포티파이 채널링크"],
        "en": ["Spotify URL", "Spotify URI", "Spotify Channel URL"],
    },
    "participants[].apple_music_url": {
        "level": "participant",
        "kr": ["애플뮤직 아티스트 채널링크", "애플뮤직 채널링크"],
        "en": ["Apple Music URL", "Apple Channel URL"],
    },
    "participants[].youtube_music_url": {
        "level": "participant",
        "kr": ["유튜브뮤직 아티스트 채널링크", "유튜브뮤직 채널링크"],
        "en": ["YouTube Music URL", "YouTube Channel URL"],
    },
    "tracks[].ai_disclosure": {
        "level": "track",
        "kr": ["생성형 AI", "생성형AI", "AI 사용여부", "AI사용여부", "AI 활용", "AI 여부"],
        "en": ["Generative AI", "AI Disclosure", "AI Usage"],
    },
}


def normalize_header(text: str) -> str:
    """Normalize header/label strings for reliable synonym matching."""
    cleaned = text.replace("●", "").replace("★", "").replace("*", "")
    cleaned = re.sub(r"[\r\n\t]+", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip().lower()
    return cleaned


def build_synonym_lookup() -> dict[str, tuple[str, str]]:
    """Return normalized_label -> (canonical_key, level)."""
    lookup: dict[str, tuple[str, str]] = {}
    for canonical_key, info in COLUMN_SYNONYMS.items():
        level = str(info["level"])
        for label in list(info["kr"]) + list(info["en"]):
            norm = normalize_header(label)
            if norm and norm not in lookup:
                lookup[norm] = (canonical_key, level)
    return lookup


def build_synonym_lookup_by_level() -> dict[str, dict[str, str]]:
    """Return level -> {normalized_label: canonical_key} so callers can prefer album/track/participant level."""
    by_level: dict[str, dict[str, str]] = {}
    for canonical_key, info in COLUMN_SYNONYMS.items():
        level = str(info["level"])
        bucket = by_level.setdefault(level, {})
        for label in list(info["kr"]) + list(info["en"]):
            norm = normalize_header(label)
            if norm and norm not in bucket:
                bucket[norm] = canonical_key
    return by_level


SYNONYM_LOOKUP = build_synonym_lookup()
SYNONYM_LOOKUP_BY_LEVEL = build_synonym_lookup_by_level()
