from __future__ import annotations

import re

APPLE_MINOR_WORDS: set[str] = {
    "a",
    "an",
    "and",
    "as",
    "at",
    "but",
    "by",
    "for",
    "from",
    "in",
    "into",
    "nor",
    "of",
    "off",
    "on",
    "onto",
    "or",
    "out",
    "over",
    "so",
    "the",
    "to",
    "up",
    "with",
    "yet",
}

PROHIBITED_ARTIST_REGEX = re.compile(
    r"(?i)\b(prod\.?|dj|guitar|piano|singer|lo-?fi|sped\s?up|workout|meditation|white\s?noise|asmr)\b"
    r"|(?:힐링|자장가|동요)"
    r"|\(\d{4}\)"
)

ARTIST_MULTI_SEPARATOR_REGEX = re.compile(
    r"\s(?:&|and|with|x|feat\.?|ft\.?|vs\.?)\s", re.I
)

VA_ABBR_REGEX = re.compile(r"(?i)^(v\.?/?a\.?|various(\sartist)?|varios)$")

CONTROL_CHAR_REGEX = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\t]")

EMOJI_REGEX = re.compile(
    "["
    "\U0001F300-\U0001F9FF"
    "\U0001FA00-\U0001FAFF"
    "\U00002700-\U000027BF"
    "\U00002600-\U000026FF"
    "]+",
    flags=re.UNICODE,
)

PROHIBITED_TITLE_REGEX = re.compile(
    r"(?i)(original\s?mix|album\s?version|official(\s?(audio|music\s?video))?|"
    r"exclusive|digital\s?single|dolby\s?atmos|lossless|24-?bit|prod\.?\s?by|"
    r"\.(wav|mp3|flac)|^\d+[\.\-\s_])"
)

COVER_MARKER_REGEX = re.compile(
    r"(?i)(원곡|원작자|tribute\s+to|cover\s+of|originally\s+performed\s+by)"
)

FEAT_IN_TITLE_REGEX = re.compile(
    r"(?i)(?:[\(\[]\s*(?:(?:feat\.|ft\.|featuring)\s*|(?:feat|ft)\s+)([^\)\]]+)[\)\]]"
    r"|\s+(?:(?:feat\.|ft\.|featuring)\s*|(?:feat|ft)\s+)(.+)$)"
)

EXPLICIT_IN_TITLE_REGEX = re.compile(
    r"(?i)\s*[\(\[]\s*(explicit|dirty)(\s?ver\.?|\sversion)?\s*[\)\]]"
)

LYRICS_REPEAT_REGEX = re.compile(
    r"(?i)(\(?\s*(repeat|반복|후렴)\s*[x×*]?\s*\d*\s*\)?|[x×]\s*[2-9]\b)"
)

LYRICS_SECTION_LABEL_REGEX = re.compile(
    r"(?im)^\s*(?:\[|\()?(verse|chorus|pre-?chorus|post-?chorus|bridge|hook|intro|outro|interlude|rap|refrain|drop|coda|solo|narration|spoken|\d+절|후렴구?|간주|랩|브릿지|브리지|인트로|아웃트로|코러스|프리코러스|벌스|작사|작곡|곡\s*가사)\b[^\n]*$"
)

PLACEHOLDER_PATTERNS: list[re.Pattern[str]] = [
    re.compile(r"기입\s*금지"),
    re.compile(r"기발행한\s*ISRC"),
    re.compile(r"미기입시.*발급"),
    re.compile(r"홍길동"),
    re.compile(r"YYYY-MM-DD"),
    re.compile(r"○○"),
    re.compile(r"\{\{[^}]+\}\}"),
    re.compile(r"^예\s*:"),
    re.compile(r"이메일\s*내용에\s*작성되어\s*있는"),
]

PROFANITY_WORDS: list[str] = [
    "개새끼",
    "새끼",
    "지랄",
    "존나",
    "씨발",
    "시발",
    "병신",
    "좆",
    "ㅈ같은",
    "ㅈㄷ",
    "섹스",
    "fuck",
    "fucking",
    "shit",
    "bitch",
    "asshole",
    "motherfucker",
    "dick",
]

SELF_CENSORED_REGEX = re.compile(r"(\*{2,}|xx+|ㅈ같은|ㅈㄷ|ㅅㅂ|ㅂㅅ|ㅆㅂ)", re.I)

ISRC_REGEX = re.compile(r"^[A-Z]{2}-?[A-Z0-9]{3}-?\d{2}-?\d{5}$")

COVER_FORBIDDEN_OCR_REGEX = re.compile(
    r"(?i)(https?://|www\.|\.com\b|\.kr\b|@[a-z0-9_]+|\bqr\b|out\s*now|"
    r"\bspotify\b|\byoutube\b|\bapple\s*music\b|\bsingle\b|\bep\b|\bprice\b)"
)
