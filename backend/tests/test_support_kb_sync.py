"""Sync & integrity tests for docs/support_kb/* against live backend constants."""

from __future__ import annotations

import json
import re
from pathlib import Path

from app.compiler import ooxml_reader
from app.core import hub_economy, security, studio_room
from app.data.quiz_bank import QUIZ_BANK

REPO_ROOT = Path(__file__).resolve().parents[2]
KB_DIR = REPO_ROOT / "docs" / "support_kb"

EXPECTED_MD_FILES = [
    "01_overview_privacy_security.md",
    "02_economy_passes_missions.md",
    "03_studio_audio.md",
    "04_creative_release.md",
    "05_community_account.md",
    "06_policies_troubleshooting_faq.md",
]

FORBIDDEN_SUBSTRINGS = [
    # Legacy / removed features
    "끼리 에디션",
    "kkiri_hoodie",
    "kkiri_indie",
    "kkiri_dj",
    "kkiri_artist",
    "sony_kr",
    # Internal budget amounts & engineering metrics/identifiers
    "$2.00",
    "$3.00",
    "73,975",
    "77.99%",
    "CatBoost",
    "LAION-CLAP",
    "2 vCPU",
    "15분 TTL",
    "hub_economy.py",
    "studio_room.py",
    "ooxml_reader.py",
    "ooxml_patcher.py",
    "docx_compiler.py",
    "doctor_qa_kb.json",
    "WorkGuardContext",
    "ON DELETE CASCADE",
    "hub_daily_passes",
    "hub_mission_wallets",
    "is_lossy_filename",
    "maxUnlockedStep",
    "parentUid",
    "skip_master_cache",
    # Broken / placeholder links
    "/legal/terms",
    "/legal/privacy",
    "/legal/policy",
    "VITE_KAKAO_OPENCHAT_URL",
    "[시행일:",
    "[운영자/",
    "[고객지원",
]


def _load_facts() -> dict:
    facts_path = KB_DIR / "policy_facts.json"
    assert facts_path.exists(), f"Missing {facts_path}"
    return json.loads(facts_path.read_text(encoding="utf-8"))


def test_policy_facts_matches_hub_economy() -> None:
    facts = _load_facts()

    assert facts["shell_wallet"]["hard_cap"] == hub_economy.MAX_MISSION_SHELLS
    assert facts["shell_wallet"]["ttl_days"] == hub_economy.SHELL_EXPIRE_DAYS

    passes = facts["daily_free_passes"]
    assert passes["single_analysis"] == hub_economy.DAILY_SINGLE_LIMIT
    assert passes["mastering_base"] == hub_economy.DAILY_MASTER_BASE
    assert passes["deep_coach_login_free"] == hub_economy.DAILY_DEEP_COACH_FREE
    assert passes["deep_coach_max_total"] == hub_economy.DAILY_DEEP_COACH_MAX

    costs = facts["shell_costs"]
    assert costs["mastering_extra"] == hub_economy.MASTER_EXTRA_SHELL_COST
    assert costs["one_track_wav_24bit"] == hub_economy.MIX_EXTRA_SHELL_COST
    assert costs["deep_coach_extra"] == hub_economy.DEEP_COACH_SHELL_COST
    assert costs["title_selector_2_to_5"] == hub_economy.TITLE_EP_SHELL_COST
    assert costs["title_selector_6_to_10"] == hub_economy.TITLE_SHELL_COST
    assert costs["ai_artwork"] == hub_economy.COVER_SHELL_COST
    assert costs["ai_artwork_daily_max"] == hub_economy.DAILY_COVER_MAX

    assert "room_kkiri_edition_standard" not in costs
    assert "room_kkiri_edition_premium" not in costs

    missions = facts["daily_missions"]
    assert missions["count"] == len(hub_economy.MISSION_DEFS)
    bonus_keys = sorted(
        m["key"] for m in hub_economy.MISSION_DEFS if m.get("reward_master_bonus", 0) > 0
    )
    assert sorted(missions["mastering_bonus_missions"]) == bonus_keys
    assert passes["mastering_mission_bonus_max"] == sum(
        m.get("reward_master_bonus", 0) for m in hub_economy.MISSION_DEFS
    )
    assert passes["mastering_max_total"] == (
        passes["mastering_base"] + passes["mastering_mission_bonus_max"]
    )
    assert missions["quiz_bank_total"] == len(QUIZ_BANK)


def test_policy_facts_matches_studio_room_and_security() -> None:
    facts = _load_facts()
    sr_facts = facts["studio_room"]
    costs = facts["shell_costs"]

    rooms = [v for v in studio_room.STUDIO_CATALOG_ITEMS.values() if v["kind"] == "room"]
    items = [v for v in studio_room.STUDIO_CATALOG_ITEMS.values() if v["kind"] == "item"]
    trophies = [i for i in items if i["source"] == "trophy"]
    props = [i for i in items if i["source"] != "trophy"]

    assert sr_facts["maps_total"] == len(rooms)
    assert sr_facts["maps_free"] == sum(1 for r in rooms if r["source"] == "starter")
    assert sr_facts["maps_paid"] == sum(1 for r in rooms if r["source"] == "shell_shop")
    assert sorted({r["cost"] for r in rooms if r["source"] == "shell_shop"}) == [
        costs["room_paid_map"]
    ]

    assert sr_facts["props_total"] == len(props)
    assert sr_facts["props_starter_free"] == sum(
        1 for i in props if i["source"] == "starter"
    )
    assert sr_facts["props_shell_shop"] == sum(
        1 for i in props if i["source"] == "shell_shop"
    )
    assert sr_facts["trophies_total"] == len(trophies)
    assert sorted({i["cost"] for i in props if i["source"] == "shell_shop"}) == [
        costs["room_small_prop"],
        costs["room_medium_large_prop"],
    ]
    assert "kkiri_editions_total" not in sr_facts

    assert sr_facts["max_placed_items"] == studio_room.MAX_PLACED_ITEMS
    assert sr_facts["max_wall_frames"] == studio_room.MAX_WALL_FRAMES
    assert sr_facts["lighting_moods_total"] == len(studio_room.VALID_LIGHTING_MOODS)

    sec = facts["security_and_account"]
    assert sec["login_lockout_max_attempts"] == security.AUTH_LOGIN_LOCKOUT.max_attempts
    assert sec["login_lockout_minutes"] == security.AUTH_LOGIN_LOCKOUT.lockout_seconds // 60
    assert "hub_daily_ai_cap_usd" not in sec
    assert "ai_backend_daily_cap_usd" not in sec
    assert "refund_receipt_ttl_minutes" not in sec

    rel = facts["audio_and_release_limits"]
    assert rel["release_template_max_mb"] == ooxml_reader.MAX_TEMPLATE_FILE_BYTES // (
        1024 * 1024
    )
    assert "release_zip_max_entries" not in rel
    assert "release_qa_rules_count" not in rel


def test_support_kb_markdown_structure_and_no_forbidden_strings() -> None:
    facts_text = (KB_DIR / "policy_facts.json").read_text(encoding="utf-8")
    for bad in FORBIDDEN_SUBSTRINGS:
        assert bad not in facts_text, f"Forbidden string {bad!r} in policy_facts.json"

    section_ids: set[str] = set()
    for name in EXPECTED_MD_FILES:
        md_path = KB_DIR / name
        assert md_path.exists(), f"Missing KB markdown: {md_path}"
        text = md_path.read_text(encoding="utf-8")
        assert len(text.strip()) > 500, f"KB file unexpectedly short: {name}"

        for bad in FORBIDDEN_SUBSTRINGS:
            assert bad not in text, f"Forbidden string {bad!r} found in {name}"

        parts = re.split(r"(?m)^(?=## \[KB-)", text)
        sections = [p for p in parts if p.startswith("## [KB-")]
        assert len(sections) >= 4, f"Expected >=4 KB sections in {name}, got {len(sections)}"

        for sec in sections:
            header = sec.splitlines()[0]
            m = re.match(r"^## \[(KB-\d{2}-\d{2})\] .+", header)
            assert m, f"Malformed section header in {name}: {header}"
            sec_id = m.group(1)
            assert sec_id not in section_ids, f"Duplicate section ID: {sec_id}"
            section_ids.add(sec_id)
            assert "- **키워드:**" in sec, f"Missing 키워드 metadata in {sec_id} ({name})"
            assert "- **바로가기:**" in sec, f"Missing 바로가기 metadata in {sec_id} ({name})"
            assert "- **근거:**" in sec, f"Missing 근거 metadata in {sec_id} ({name})"


def test_bundled_kb_data_matches_docs_support_kb() -> None:
    """Ensure backend/app/support_bot/kb_data stays byte-for-byte synced with docs/support_kb."""
    from app.support_bot import kb_loader

    bundled_dir = REPO_ROOT / "backend" / "app" / "support_bot" / "kb_data"
    assert bundled_dir.is_dir(), f"Missing bundled KB dir: {bundled_dir}"
    assert kb_loader.KB_DIR == bundled_dir

    for fname in ["policy_facts.json", *EXPECTED_MD_FILES]:
        src = KB_DIR / fname
        dst = bundled_dir / fname
        assert dst.exists(), f"Missing bundled KB file: {dst}"
        assert dst.read_text(encoding="utf-8") == src.read_text(encoding="utf-8"), (
            f"Bundled KB drifted out of sync with docs/support_kb: {fname}"
        )
