from __future__ import annotations

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field

from app.schemas.qa import CellSeverity, LocalMediaQAReport, QAIssue, QASummary
from app.schemas.release import CanonicalRelease, RiskGates, TargetMarket, TrustTier


LayoutType = Literal["MULTI_TABLE", "FLAT_ROW", "UNKNOWN"]


class ProvenanceSpan(BaseModel):
    char_start: int
    char_end: int


class SheetCellPreview(BaseModel):
    ref: str
    row: int
    col: int
    value: str = ""
    original_value: Optional[str] = None
    row_span: int = 1
    col_span: int = 1
    is_header: bool = False
    mapped_key: Optional[str] = None
    track_index: Optional[int] = None
    severity: CellSeverity = "PASS"
    trust_tier: Optional[TrustTier] = None
    trust_warnings: list[str] = Field(default_factory=list)
    issue: Optional[QAIssue] = None
    provenance: Optional[ProvenanceSpan] = None
    bg_hex: Optional[str] = None
    is_bold: bool = False
    text_align: Optional[str] = None


class ColumnMapping(BaseModel):
    header_ref: str
    header_text: str
    mapped_key: str
    confidence: float = 1.0
    trust_tier: Optional[TrustTier] = None
    source: Literal["FINGERPRINT", "SYNONYM", "LLM", "USER_OVERRIDE", "UNMAPPED"] = "SYNONYM"
    target_cell_ref: Optional[str] = None
    col_index: Optional[int] = None
    row_index: Optional[int] = None


class SheetPreview(BaseModel):
    name: str
    max_row: int
    max_col: int
    layout_type: LayoutType = "UNKNOWN"
    cells: list[SheetCellPreview] = Field(default_factory=list)
    column_mappings: list[ColumnMapping] = Field(default_factory=list)
    data_validations: dict[str, list[str]] = Field(default_factory=dict)
    col_widths: dict[int, float] = Field(default_factory=dict)


class TemplateInspection(BaseModel):
    filename: str
    file_format: Literal["xlsx", "csv", "docx"]
    template_fingerprint: str
    sheet_names: list[str]
    sheets: list[SheetPreview]
    matched_from_cache: bool = False


class WebPortalCopyCard(BaseModel):
    id: str
    title: str
    category: str
    content: str
    char_count: int
    recommended_max_chars: Optional[int] = None
    platform_hint: Optional[str] = None


class WebPortalCopyCardsResponse(BaseModel):
    cards: list[WebPortalCopyCard] = Field(default_factory=list)


class ParseMemoRequest(BaseModel):
    raw_memo: str = ""
    lyrics_files: dict[str, str] = Field(default_factory=dict)
    target_market: TargetMarket = "BOTH"
    risk_gates: RiskGates = Field(default_factory=RiskGates)
    use_llm: Optional[bool] = None
    force_llm: bool = False


class AutoFixItem(BaseModel):
    rule_id: str
    field_key: str
    label: str
    before: str = ""
    after: str = ""


class ParseMemoResponse(BaseModel):
    release: CanonicalRelease
    parser_used: Literal["rule", "openai", "gemini"] = "rule"
    qa_issues: list[QAIssue] = Field(default_factory=list)
    qa_summary: QASummary = Field(default_factory=QASummary)
    auto_fixes: list[AutoFixItem] = Field(default_factory=list)
    # AI 분석 시도/실패 정보 (실패 시 간이 분석으로 대체된 사실을 화면에 알리기 위함)
    llm_attempted: bool = False
    llm_error: Optional[str] = None
    llm_model: Optional[str] = None
    cache_hit: bool = False


class ValidateRequest(BaseModel):
    release: CanonicalRelease
    target_market: TargetMarket = "BOTH"
    media_report: Optional[LocalMediaQAReport] = None
    template_meta: Optional[dict[str, Any]] = None


class ValidateResponse(BaseModel):
    qa_issues: list[QAIssue] = Field(default_factory=list)
    qa_summary: QASummary = Field(default_factory=QASummary)


class CompileSheetRequest(BaseModel):
    release: CanonicalRelease
    target_market: TargetMarket = "BOTH"
    preset_id: Optional[str] = "sony_kr"
    template_base64: Optional[str] = None
    template_filename: Optional[str] = None
    column_overrides: dict[str, str] = Field(default_factory=dict)
    cell_overrides: dict[str, str] = Field(default_factory=dict)
    media_report: Optional[LocalMediaQAReport] = None
    save_fingerprint_mapping: bool = True


class CompileSheetResponse(BaseModel):
    template_fingerprint: str
    file_format: Literal["xlsx", "csv", "docx"] = "xlsx"
    layout_type: LayoutType
    sheets: list[SheetPreview]
    qa_issues: list[QAIssue]
    qa_summary: QASummary
    web_portal_cards: WebPortalCopyCardsResponse
    patched_xlsx_base64: Optional[str] = None
    patched_docx_base64: Optional[str] = None
    warnings: list[str] = Field(default_factory=list)


class ExportRequest(BaseModel):
    release: CanonicalRelease
    target_market: TargetMarket = "BOTH"
    preset_id: Optional[str] = "sony_kr"
    template_base64: Optional[str] = None
    template_filename: Optional[str] = None
    column_overrides: dict[str, str] = Field(default_factory=dict)
    cell_overrides: dict[str, str] = Field(default_factory=dict)
    media_report: Optional[LocalMediaQAReport] = None
    csv_encoding: Optional[Literal["utf-8-sig", "utf-8"]] = None
    sender_dpid: str = "PADPIDA0000000001A"
    recipient_dpid: str = "PADPIDA0000000002A"


TemplateRole = Literal["TARGET_TEMPLATE", "EXAMPLE_TEMPLATE", "SOURCE_SHEET", "UNKNOWN"]


class ClassifyTemplateItem(BaseModel):
    filename: str
    base64: str


class ClassifyTemplatesRequest(BaseModel):
    templates: list[ClassifyTemplateItem] = Field(default_factory=list)


class TemplateClassificationResult(BaseModel):
    filename: str
    file_format: Literal["xlsx", "csv", "docx"] = "xlsx"
    role: TemplateRole = "UNKNOWN"
    empty_ratio: float = 1.0
    slot_count: int = 0
    has_example_marker: bool = False
    confidence: float = 0.0
    reason: str = ""


class ClassifyTemplatesResponse(BaseModel):
    results: list[TemplateClassificationResult] = Field(default_factory=list)


class BatchTemplateItem(BaseModel):
    filename: str
    base64: str


class BatchExportRequest(BaseModel):
    release: CanonicalRelease
    target_market: TargetMarket = "BOTH"
    templates: list[BatchTemplateItem] = Field(default_factory=list)
    media_report: Optional[LocalMediaQAReport] = None
