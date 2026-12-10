from __future__ import annotations

import re
import unicodedata

from app.dictionaries.rules_data import (
    APPLE_MINOR_WORDS,
    CONTROL_CHAR_REGEX,
    EMOJI_REGEX,
    FEAT_IN_TITLE_REGEX,
    LYRICS_REPEAT_REGEX,
    LYRICS_SECTION_LABEL_REGEX,
    PLACEHOLDER_PATTERNS,
    ISRC_REGEX,
)


def _capitalize_word(word: str) -> str:
    if not word:
        return word
    # Preserve intentional dotted acronyms like D.E.M.O.N
    if "." in word and len(word) > 2 and all(len(part) <= 2 for part in word.split(".") if part):
        return word.upper()
    if "-" in word:
        return "-".join(_capitalize_word(p) for p in word.split("-"))
    return word[0].upper() + word[1:].lower()


def _title_case_segment(segment: str) -> str:
    tokens = segment.split(" ")
    non_empty_indices = [i for i, t in enumerate(tokens) if t]
    if not non_empty_indices:
        return segment
    first_idx = non_empty_indices[0]
    last_idx = non_empty_indices[-1]
    out: list[str] = []
    for idx, token in enumerate(tokens):
        if not token:
            out.append(token)
            continue
        # Separate leading/trailing punctuation if any
        m = re.match(r"^([^A-Za-z0-9]*)(.*?)([^A-Za-z0-9]*)$", token)
        if not m:
            out.append(token)
            continue
        lead, core, trail = m.groups()
        if not core:
            out.append(token)
            continue
        lower_core = core.lower()
        # Preserve Roman numerals or dotted acronyms
        if "." in core and len(core) > 2 and all(len(p) <= 2 for p in core.split(".") if p):
            new_core = core.upper()
        elif idx == first_idx or idx == last_idx:
            new_core = _capitalize_word(core)
        elif lower_core in APPLE_MINOR_WORDS:
            new_core = lower_core
        else:
            new_core = _capitalize_word(core)
        out.append(f"{lead}{new_core}{trail}")
    return " ".join(out)


def to_apple_title_case(title: str) -> str:
    """Apply Apple Music Style Guide Title Case, handling parentheses/brackets."""
    if not title or not title.strip():
        return title
    # Split out bracketed/parenthesized segments and apply title case inside each
    parts = re.split(r"(\([^\)]*\)|\[[^\]]*\])", title.strip())
    result_parts: list[str] = []
    for part in parts:
        if not part:
            continue
        if (part.startswith("(") and part.endswith(")")) or (
            part.startswith("[") and part.endswith("]")
        ):
            inner = part[1:-1]
            # Keep feat. lowercase prefix per Apple convention
            feat_m = re.match(r"^(feat\.|ft\.|with)\s+(.*)$", inner.strip(), re.I)
            if feat_m:
                prefix = "feat." if feat_m.group(1).lower().startswith("f") else "with"
                result_parts.append(f"{part[0]}{prefix} {feat_m.group(2).strip()}{part[-1]}")
            else:
                result_parts.append(f"{part[0]}{_title_case_segment(inner)}{part[-1]}")
        else:
            result_parts.append(_title_case_segment(part))
    return re.sub(r"\s+", " ", "".join(result_parts)).strip()


def has_apple_title_case_violation(title: str) -> bool:
    """Check if an English-containing title violates Apple Music Title Case rules."""
    if not title or not re.search(r"[A-Za-z]{2,}", title):
        return False
    # Ignore titles that are mostly Korean with only short markers
    ascii_words = re.findall(r"[A-Za-z][A-Za-z'\.]*", title)
    if not ascii_words:
        return False
    expected = to_apple_title_case(title)
    if title.strip() == expected:
        return False
    # Check extreme violations (ALL CAPS, all lower, alternating/random case, or minor words capitalized / major words lowercased)
    letters = "".join(c for c in title if c.isalpha() and ord(c) < 128)
    if letters and (letters.isupper() or letters.islower()):
        # Allow dotted acronyms like D.E.M.O.N
        if "." in title and all(len(p) <= 2 for p in title.split(".") if p):
            return False
        return True
    return title.strip() != expected


def strip_emoji_and_control_chars(text: str) -> tuple[str, bool]:
    if not text:
        return text, False
    cleaned = CONTROL_CHAR_REGEX.sub("", text)
    cleaned = EMOJI_REGEX.sub("", cleaned)
    cleaned = cleaned.replace("\u00a0", " ").strip()
    return cleaned, cleaned != text


def is_valid_isrc(code: str) -> bool:
    if not code:
        return False
    return bool(ISRC_REGEX.match(code.strip().upper()))


def is_valid_gtin(code: str) -> bool:
    digits = re.sub(r"\s+", "", code.strip())
    if not digits.isdigit() or len(digits) not in (12, 13):
        return False
    body = digits[:-1]
    check = int(digits[-1])
    total = 0
    for idx, ch in enumerate(reversed(body)):
        weight = 3 if idx % 2 == 0 else 1
        total += int(ch) * weight
    expected = (10 - (total % 10)) % 10
    return expected == check


def extract_feat_from_title(title: str) -> tuple[str, list[str]]:
    if not title:
        return title, []
    featured: list[str] = []
    cleaned = title
    while True:
        m = FEAT_IN_TITLE_REGEX.search(cleaned)
        if not m:
            break
        raw_feat = m.group(1) or m.group(2) or ""
        parts = [p.strip() for p in re.split(r"[,&]|\band\b", raw_feat) if p.strip()]
        featured.extend(parts)
        cleaned = (cleaned[: m.start()] + " " + cleaned[m.end() :]).strip()
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned, featured


def normalize_global_version(title: str) -> str:
    if not title:
        return title
    out = re.sub(r"\(\s*Inst\.?\s*\)", "(Instrumental)", title, flags=re.I)
    out = re.sub(r"\(\s*Ver\.?\s*\)", "(Version)", out, flags=re.I)
    out = re.sub(r"\bVer\.(\s*[\)\]])", r"Version\1", out, flags=re.I)
    # Convert 2nd+ consecutive (...) into [...]
    parens = list(re.finditer(r"\([^\)]+\)", out))
    if len(parens) >= 2:
        chars = list(out)
        for m in parens[1:]:
            chars[m.start()] = "["
            chars[m.end() - 1] = "]"
        out = "".join(chars)
    return out


def detect_placeholder(text: str) -> bool:
    if not text:
        return False
    t = text.strip()
    return any(p.search(t) for p in PLACEHOLDER_PATTERNS)


def clean_lyrics(lyrics: str) -> tuple[str, list[str]]:
    """Clean lyrics according to Melon/Apple/Spotify guidelines and return (cleaned, changes)."""
    if not lyrics:
        return lyrics, []
    changes: list[str] = []
    lines = lyrics.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    out_lines: list[str] = []
    removed_sections = False
    removed_trailing_punct = False

    for idx, line in enumerate(lines):
        stripped = line.replace("\u00a0", " ").strip()
        # Skip leading track title header like "1. more scream" or "곡 가사"
        if idx <= 2 and re.match(r"^(\d+\.\s+.+|곡\s*가사)$", stripped):
            removed_sections = True
            continue
        if LYRICS_SECTION_LABEL_REGEX.match(stripped):
            removed_sections = True
            continue
        # Remove trailing '.' or ',' unless '...'
        if stripped and not stripped.endswith("...") and stripped[-1] in (".", ","):
            stripped = stripped[:-1].rstrip()
            removed_trailing_punct = True
        out_lines.append(stripped)

    # Collapse 2+ consecutive blank lines to 1 blank line
    collapsed: list[str] = []
    prev_blank = True
    for l in out_lines:
        is_blank = l == ""
        if is_blank and prev_blank:
            continue
        collapsed.append(l)
        prev_blank = is_blank
    while collapsed and collapsed[-1] == "":
        collapsed.pop()

    if removed_sections:
        changes.append("섹션 라벨/헤더 행 제거")
    if removed_trailing_punct:
        changes.append("행말 마침표/쉼표 제거")
    return "\n".join(collapsed), changes


def has_lyrics_repeat_abbr(lyrics: str) -> bool:
    return bool(LYRICS_REPEAT_REGEX.search(lyrics or ""))


def has_lyrics_section_label(lyrics: str) -> bool:
    if not lyrics:
        return False
    for idx, line in enumerate(lyrics.splitlines()):
        s = line.replace("\u00a0", " ").strip()
        if idx <= 2 and re.match(r"^(\d+\.\s+.+|곡\s*가사)$", s):
            return True
        if LYRICS_SECTION_LABEL_REGEX.match(s):
            return True
    return False


def has_lyrics_trailing_punct(lyrics: str) -> bool:
    if not lyrics:
        return False
    for line in lyrics.splitlines():
        s = line.replace("\u00a0", " ").strip()
        if s and not s.endswith("...") and s[-1] in (".", ","):
            return True
    return False


def detect_script_alternation(lyrics: str, audio_lang: str | None) -> bool:
    """Detect alternating native script + romanized/translated lines (LYR-04)."""
    if not lyrics:
        return False
    lines = [l.strip() for l in lyrics.splitlines() if l.strip()]
    if len(lines) < 6:
        return False
    kinds: list[str] = []
    for l in lines[:16]:
        has_ko = bool(re.search(r"[가-힣]", l))
        has_en = bool(re.search(r"[A-Za-z]", l))
        if has_ko and not has_en:
            kinds.append("KO")
        elif has_en and not has_ko:
            kinds.append("EN")
        else:
            kinds.append("MIX")
    alternations = sum(
        1
        for i in range(len(kinds) - 1)
        if kinds[i] in ("KO", "EN")
        and kinds[i + 1] in ("KO", "EN")
        and kinds[i] != kinds[i + 1]
    )
    ratio = alternations / max(1, len(kinds) - 1)
    return alternations >= 5 and ratio >= 0.65


def normalize_nfc_lower(text: str) -> str:
    return unicodedata.normalize("NFC", text).strip().lower()
