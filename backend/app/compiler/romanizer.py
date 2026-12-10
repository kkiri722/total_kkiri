from __future__ import annotations

import re
from typing import Optional

_HANGUL_RE = re.compile(r"[\uAC00-\uD7A3]")
_HANGUL_SYL_START = 0xAC00
_HANGUL_SYL_END = 0xD7A3

# Revised Romanization of Korean tables
_CHOSEONG = [
    "g", "kk", "n", "d", "tt", "r", "m", "b", "pp",
    "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h",
]
_JUNGSEONG = [
    "a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o",
    "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu",
    "eu", "ui", "i",
]
_JONGSEONG = [
    "", "k", "k", "ks", "n", "nj", "nh", "t", "l",
    "lk", "lm", "lb", "ls", "lt", "lp", "lh", "m", "p",
    "ps", "t", "t", "ng", "t", "t", "k", "t", "p", "t",
]

# Common Korean surnames -> standard English surname spellings
_SURNAME_MAP: dict[str, str] = {
    "김": "Kim", "이": "Lee", "박": "Park", "최": "Choi", "정": "Jung",
    "강": "Kang", "조": "Cho", "윤": "Yoon", "장": "Jang", "임": "Lim",
    "한": "Han", "오": "Oh", "서": "Seo", "신": "Shin", "권": "Kwon",
    "황": "Hwang", "안": "Ahn", "송": "Song", "전": "Jeon", "홍": "Hong",
    "유": "Yoo", "고": "Ko", "문": "Moon", "양": "Yang", "손": "Son",
    "배": "Bae", "백": "Baek", "허": "Heo", "남": "Nam", "심": "Sim",
    "노": "Noh", "하": "Ha", "곽": "Kwak", "성": "Sung", "차": "Cha",
    "주": "Joo", "우": "Woo", "구": "Koo", "민": "Min", "진": "Jin",
    "지": "Ji", "엄": "Eom", "채": "Chae", "원": "Won", "천": "Cheon",
    "방": "Bang", "공": "Kong", "현": "Hyun", "함": "Ham", "변": "Byun",
    "염": "Yeom", "여": "Yeo", "추": "Choo", "도": "Do", "소": "So",
    "석": "Seok", "선": "Sun", "설": "Seol", "마": "Ma", "길": "Gil",
    "연": "Yeon", "위": "Wi", "표": "Pyo", "명": "Myung", "기": "Ki",
    "반": "Ban", "라": "Ra", "왕": "Wang", "금": "Geum", "옥": "Ok",
    "육": "Yook", "인": "In", "맹": "Maeng", "제": "Je", "탁": "Tak",
    "류": "Ryu", "나": "Na",
}

_GENRE_KO_TO_EN: dict[str, str] = {
    "발라드": "Ballad",
    "댄스": "Dance",
    "댄스/팝": "Dance/Pop",
    "팝": "Pop",
    "가요": "K-Pop",
    "한국가요": "K-Pop",
    "k-pop": "K-Pop",
    "랩": "Hip-Hop/Rap",
    "힙합": "Hip-Hop/Rap",
    "랩/힙합": "Hip-Hop/Rap",
    "랩·힙합": "Hip-Hop/Rap",
    "r&b": "R&B/Soul",
    "알앤비": "R&B/Soul",
    "r&b/소울": "R&B/Soul",
    "r&b/soul": "R&B/Soul",
    "소울": "R&B/Soul",
    "인디": "Indie",
    "인디음악": "Indie",
    "록": "Rock",
    "락": "Rock",
    "록/메탈": "Rock/Metal",
    "메탈": "Metal",
    "포크": "Folk",
    "포크/블루스": "Folk/Blues",
    "블루스": "Blues",
    "일렉트로니카": "Electronic",
    "일렉트로닉": "Electronic",
    "edm": "Electronic",
    "하우스": "House",
    "재즈": "Jazz",
    "클래식": "Classical",
    "뉴에이지": "New Age",
    "ost": "OST / Soundtrack",
    "사운드트랙": "Soundtrack",
    "어쿠스틱": "Acoustic",
    "트로트": "Trot",
    "성인가요": "Trot",
    "ccm": "CCM",
    "종교음악": "Christian/Gospel",
    "국악": "Korean Traditional",
    "월드뮤직": "World",
    "연주곡": "Instrumental",
    "동요": "Children's",
    "컨트리": "Country",
    "레게": "Reggae",
    "라틴": "Latin",
    "펑크": "Funk",
    "디스코": "Disco",
    "로파이": "Lo-Fi",
    "lo-fi": "Lo-Fi",
}


def has_hangul(text: str) -> bool:
    return bool(text and _HANGUL_RE.search(text))


def translate_genre_to_en(genre: str) -> str:
    raw = (genre or "").strip()
    if not raw:
        return ""
    norm = re.sub(r"\s+", "", raw.lower())
    if norm in _GENRE_KO_TO_EN:
        return _GENRE_KO_TO_EN[norm]
    # Try splitting compound genre tokens like "R&B / 발라드"
    parts = [p.strip() for p in re.split(r"[,/·]+", raw) if p.strip()]
    if len(parts) > 1:
        mapped = [
            _GENRE_KO_TO_EN.get(re.sub(r"\s+", "", p.lower()), p)
            for p in parts
        ]
        if any(m != p for m, p in zip(mapped, parts)):
            return "/".join(dict.fromkeys(mapped))
    # Also strip English/Korean mix like "인디음악 (Indie)" -> "Indie"
    paren_en = re.search(r"\(([A-Za-z0-9\s&/\-]+)\)", raw)
    if paren_en:
        return paren_en.group(1).strip()
    if not has_hangul(raw):
        return raw
    # Substring fallback match against known genre keywords
    for ko_k, en_v in _GENRE_KO_TO_EN.items():
        if has_hangul(ko_k) and ko_k in norm:
            return en_v
    return romanize_korean(raw)


_LIAISON_ONSET_FOR_JONG: dict[int, str] = {
    1: "g",   # ㄱ
    4: "n",   # ㄴ
    7: "d",   # ㄷ
    8: "r",   # ㄹ
    16: "m",  # ㅁ
    17: "b",  # ㅂ
    19: "s",  # ㅅ
    22: "j",  # ㅈ
    23: "ch", # ㅊ
    24: "k",  # ㅋ
    25: "t",  # ㅌ
    26: "p",  # ㅍ
}


def _romanize_hangul_run(run: str) -> str:
    """Convert a contiguous string of Hangul syllables into lowercase Romanization."""
    out: list[str] = []
    carry_onset = ""
    n = len(run)
    for idx, ch in enumerate(run):
        code = ord(ch)
        if not (_HANGUL_SYL_START <= code <= _HANGUL_SYL_END):
            out.append(ch)
            carry_onset = ""
            continue
        offset = code - _HANGUL_SYL_START
        cho = offset // (21 * 28)
        jung = (offset % (21 * 28)) // 28
        jong = offset % 28

        onset = carry_onset if (cho == 11 and carry_onset) else _CHOSEONG[cho]
        carry_onset = ""
        if cho == 5 and idx == 0:
            onset = "r"

        vowel = _JUNGSEONG[jung]
        coda = _JONGSEONG[jong]

        # Liaison when next syllable starts with silent ㅇ (cho == 11)
        if idx + 1 < n and jong in _LIAISON_ONSET_FOR_JONG:
            next_code = ord(run[idx + 1])
            if _HANGUL_SYL_START <= next_code <= _HANGUL_SYL_END:
                next_cho = (next_code - _HANGUL_SYL_START) // (21 * 28)
                if next_cho == 11:
                    carry_onset = _LIAISON_ONSET_FOR_JONG[jong]
                    coda = ""

        out.append(onset + vowel + coda)
    return "".join(out)


def looks_like_sentence(text: str) -> bool:
    """제목·이름이 아니라 문장(안내 메시지)으로 보이는지 판별 — 영문 변환 대상에서 제외한다."""
    t = (text or "").strip()
    if len(t) < 14:
        return False
    words = t.split()
    if len(words) >= 4 and re.search(r"(요|다|니다|네요|죠|까|세요|습니다)[.!?~ㅠㅋㅁ]*$", t):
        return True
    if len(words) >= 5 and len(re.findall(r"[.!?]\s+\S", t)) >= 1:
        return True
    return len(t) > 60


_LABEL_SUFFIX_EN: dict[str, str] = {
    "엔터테인먼트": "Entertainment",
    "엔터": "Entertainment",
    "레코즈": "Records",
    "레코드": "Records",
    "스튜디오": "Studio",
    "컴퍼니": "Company",
    "사운드": "Sound",
    "미디어": "Media",
    "뮤직": "Music",
}


def romanize_korean(text: str) -> str:
    """
    Deterministic Revised Romanization of Korean preserving ASCII/English segments
    and applying clean word capitalization for Hangul-converted words.
    """
    raw = (text or "").strip()
    if not raw or not has_hangul(raw):
        return raw
    if looks_like_sentence(raw):
        return ""  # 문장을 로마자로 바꾸면 쓰레기가 되므로 비워둔다

    # 레이블/제작사 관용 외래어 접미사 우선 치환 (예: 도하레코드 -> Doha Records, 서율뮤직 -> Seoyul Music)
    for kr_suf, en_suf in _LABEL_SUFFIX_EN.items():
        if raw.endswith(kr_suf) and len(raw) > len(kr_suf):
            prefix = raw[: -len(kr_suf)].strip()
            prefix_en = romanize_korean(prefix) if has_hangul(prefix) else prefix
            return f"{prefix_en} {en_suf}".strip()

    # Split into Hangul runs vs non-Hangul runs
    tokens = re.split(r"([\uAC00-\uD7A3]+)", raw)
    out: list[str] = []
    for tok in tokens:
        if not tok:
            continue
        if has_hangul(tok):
            rom = _romanize_hangul_run(tok)
            if rom:
                out.append(rom[0].upper() + rom[1:])
        else:
            out.append(tok)
    return re.sub(r"\s+", " ", "".join(out)).strip()


def romanize_person_name(
    name: str, known_en_map: Optional[dict[str, str]] = None
) -> str:
    """
    Convert a Korean artist or credit person name to English/Romanized form.
    Prioritizes explicit known_en_map, preserves English names untouched, and
    splits standard 2-4 syllable Korean names into 'Surname Given' (e.g. 김태오 -> Kim Taeo).
    """
    raw = (name or "").strip()
    if not raw:
        return ""

    if known_en_map:
        key = raw.lower()
        if key in known_en_map and known_en_map[key]:
            return known_en_map[key]

    if not has_hangul(raw):
        return raw

    # Handle inline "한글 (English)" or "English (한글)"
    m_par = re.match(r"^([^\(]+?)\s*\(\s*([A-Za-z0-9\s.&'\-]+)\s*\)$", raw)
    if m_par:
        return m_par.group(2).strip()

    # Standard 3-4 char Korean personal name without spaces starting with known surname
    # (2-syllable stage names like '하늘' romanize as a single word 'Haneul' rather than 'Ha Neul')
    if re.fullmatch(r"[\uAC00-\uD7A3]{3,4}", raw) and raw[0] in _SURNAME_MAP:
        surname_en = _SURNAME_MAP[raw[0]]
        given_rom = _romanize_hangul_run(raw[1:])
        given_en = (given_rom[0].upper() + given_rom[1:]) if given_rom else ""
        return f"{surname_en} {given_en}".strip()

    return romanize_korean(raw)
