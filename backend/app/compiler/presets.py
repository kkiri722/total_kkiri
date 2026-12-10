from __future__ import annotations

from dataclasses import dataclass

from app.config import get_settings


@dataclass(frozen=True)
class PresetInfo:
    id: str
    name: str
    description: str
    target_market: str
    filename: str
    category: str = "distributor"


PRESETS: dict[str, PresetInfo] = {
    "sony_kr": PresetInfo(
        id="sony_kr",
        name="소니뮤직 국내 릴리즈 양식",
        description="상단 앨범 정보 + 하단 트랙리스트 + 앨범 소개글 다중 표 구조 (실물 소니뮤직 국내 양식 기반)",
        target_market="KR",
        filename="sony_kr_preset.xlsx",
    ),
    "sony_global": PresetInfo(
        id="sony_global",
        name="소니뮤직 해외 릴리즈 양식",
        description="영문 앨범/아티스트 정보 + SNS + 트랙리스트 구조 (실물 소니뮤직 해외 양식 기반)",
        target_market="GLOBAL",
        filename="sony_global_preset.xlsx",
    ),
    "riak_mims": PresetInfo(
        id="riak_mims",
        name="RIAK MIMS 음반정보지",
        description="상단 앨범 정보 표 + 하단 트랙 표 다중 구조 + 신보/양수 드롭다운 및 UCI 공란 보호",
        target_market="KR",
        filename="riak_mims_preset.xlsx",
    ),
    "mipi_bulk": PresetInfo(
        id="mipi_bulk",
        name="MiPi 일괄등록 (국내 ERP)",
        description="1행=1트랙 평탄화 양식 + 2시트 장르코드표 드롭다운 유효성 검증 구조",
        target_market="KR",
        filename="mipi_bulk_preset.xlsx",
        category="erp",
    ),
    "global_orchard": PresetInfo(
        id="global_orchard",
        name="글로벌 직배급 시트 (Orchard형)",
        description="영문 전용 평탄화 양식 — feat. 제목 분리 및 Apple Title Case 자동 교정 검증",
        target_market="GLOBAL",
        filename="global_orchard_preset.xlsx",
    ),
    "standard": PresetInfo(
        id="standard",
        name="표준 평탄화 릴리즈 시트 (드롭다운 포함)",
        description="1행=1트랙 평탄화 범용 구조 + 2번째 시트 장르/앨범유형 드롭다운 포함",
        target_market="BOTH",
        filename="standard_release_preset.xlsx",
    ),
}


def get_preset_bytes(preset_id: str) -> tuple[bytes, str]:
    if preset_id not in PRESETS:
        raise KeyError(f"Unknown preset_id: {preset_id}")
    info = PRESETS[preset_id]
    path = get_settings().templates_dir / info.filename
    if not path.exists():
        raise FileNotFoundError(f"Preset file missing: {path}")
    return path.read_bytes(), info.filename


def list_presets() -> list[dict[str, str]]:
    return [
        {
            "id": p.id,
            "name": p.name,
            "description": p.description,
            "target_market": p.target_market,
            "filename": p.filename,
            "category": p.category,
        }
        for p in PRESETS.values()
    ]
