from __future__ import annotations

import os
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from pydantic import BaseModel


BACKEND_DIR = Path(__file__).resolve().parent.parent
TEMPLATES_DIR = BACKEND_DIR / "templates"
DATA_DIR = BACKEND_DIR / "data"
ENV_FILE = BACKEND_DIR / ".env"


class Settings(BaseModel):
    app_name: str = "KKIRI Release Compiler API"
    app_version: str = "0.1.0"
    llm_provider: Literal["none", "openai", "gemini", "anthropic"] = "none"
    llm_model: str = ""
    openai_model: str = ""
    openai_api_key: str = ""
    gemini_api_key: str = ""
    anthropic_model: str = ""
    anthropic_api_key: str = ""
    fingerprint_store_path: Path = DATA_DIR / "template_fingerprints.json"
    templates_dir: Path = TEMPLATES_DIR


def _clean_key(raw: str) -> str:
    val = raw.strip()
    if not val or "여기에" in val or "your_" in val.lower():
        return ""
    return val


def get_settings() -> Settings:
    if ENV_FILE.exists():
        load_dotenv(ENV_FILE, override=False)

    provider_raw = os.getenv("KKIRI_LLM_PROVIDER", "none").strip().lower()
    if provider_raw not in ("none", "openai", "gemini", "anthropic"):
        provider_raw = "none"
    fp_path = os.getenv("KKIRI_FINGERPRINT_STORE_PATH", "").strip()
    return Settings(
        llm_provider=provider_raw,  # type: ignore[arg-type]
        llm_model=os.getenv("KKIRI_LLM_MODEL", "").strip(),
        openai_model=os.getenv("OPENAI_MODEL", "").strip(),
        openai_api_key=_clean_key(os.getenv("OPENAI_API_KEY", "")),
        gemini_api_key=_clean_key(os.getenv("GEMINI_API_KEY", "")),
        anthropic_model=os.getenv("ANTHROPIC_MODEL", "").strip(),
        anthropic_api_key=_clean_key(os.getenv("ANTHROPIC_API_KEY", "")),
        fingerprint_store_path=(
            Path(fp_path) if fp_path else DATA_DIR / "template_fingerprints.json"
        ),
        templates_dir=TEMPLATES_DIR,
    )
