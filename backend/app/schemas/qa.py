from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field

CellSeverity = Literal["PASS", "AUTO_FIXED", "WARN", "ERROR"]
ColorMode = Literal["RGB", "CMYK", "YCCK", "GRAYSCALE", "UNKNOWN"]


class QAIssue(BaseModel):
    rule_id: str
    severity: Literal["ERROR", "WARN"]
    cell_ref: Optional[str] = None
    field_key: str
    message: str
    suggestion_value: Optional[str] = None
    can_apply_all: bool = False


class AudioFileQAReport(BaseModel):
    filename: str
    sample_rate: int
    bit_depth: int
    channels: int
    format_tag: int
    duration_sec: float
    true_peak_dbtp: Optional[float] = None
    integrated_lufs: Optional[float] = None
    has_hard_clipping: bool = False
    leading_silence_sec: Optional[float] = None
    trailing_silence_sec: Optional[float] = None
    sha256: Optional[str] = None
    byte_size: Optional[int] = None
    status: Literal["PASS", "WARN", "ERROR"] = "PASS"
    issues: list[str] = Field(default_factory=list)


class CoverArtQAReport(BaseModel):
    filename: str
    width: int
    height: int
    color_mode: ColorMode = "RGB"
    file_size_mb: float
    has_transparency: bool = False
    has_exif_orientation: bool = False
    has_embedded_icc: bool = False
    ocr_detected_text: list[str] = Field(default_factory=list)
    is_blurry: bool = False
    has_ai_metadata: bool = False
    sha256: Optional[str] = None
    byte_size: Optional[int] = None
    status: Literal["PASS", "WARN", "ERROR"] = "PASS"
    issues: list[str] = Field(default_factory=list)


class LocalMediaQAReport(BaseModel):
    audio_files: list[AudioFileQAReport] = Field(default_factory=list)
    cover_art: Optional[CoverArtQAReport] = None


class QASummary(BaseModel):
    error_count: int = 0
    warn_count: int = 0
    auto_fixed_count: int = 0
    pass_count: int = 0
    can_export_clean: bool = True
