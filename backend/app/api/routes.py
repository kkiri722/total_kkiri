from __future__ import annotations

import asyncio
import base64
import json
import logging
import threading
import time
import zipfile
from typing import Literal, Optional

logger = logging.getLogger(__name__)

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response

from app.core.security import (
    HUB_CIRCUIT_BREAKER,
    HUB_INFLIGHT_LOCK,
    KST,
    LLM_RATE_LIMITER,
    RELEASE_RATE_LIMITER,
    compute_content_hash,
    get_client_ip,
    verify_supabase_access_token,
)

from app.compiler.ddex_ern43 import build_ddex_batch_bundle
from app.compiler.docx_compiler import compile_docx_preview_and_bytes
from app.compiler.layout_mapper import FingerprintStore, analyze_workbook
from app.compiler.ooxml_patcher import export_csv_bytes, export_zip_bytes, patch_xlsx_bytes
from app.compiler.ooxml_reader import ParsedWorkbook, read_template_bytes
from app.compiler.presets import get_preset_bytes, list_presets
from app.compiler.preview import build_sheet_previews
from app.compiler.royalty_seed import export_royalty_seed_csv_bytes
from app.compiler.template_classifier import classify_template_bytes
from app.compiler.web_portal_cards import build_web_portal_copy_cards, format_melon_credit_block
from app.parser.llm_adapter import LLMMemoParser, llm_enabled, should_escalate_to_llm
from app.parser.rule_parser import RuleMemoParser
from app.parser.sanitizer import auto_sanitize_release
from app.qa.engine import QARuleEngine
from app.qa.helpers import clean_lyrics
from app.qa.precision_gate import apply_precision_gate
from app.schemas.release import CanonicalRelease
from app.schemas.sheet import (
    BatchExportRequest,
    ClassifyTemplatesRequest,
    ClassifyTemplatesResponse,
    CompileSheetRequest,
    CompileSheetResponse,
    ExportRequest,
    ParseMemoRequest,
    ParseMemoResponse,
    TemplateClassificationResult,
    TemplateInspection,
    ValidateRequest,
    ValidateResponse,
    WebPortalCopyCardsResponse,
)

router = APIRouter()
_qa_engine = QARuleEngine()

_MEMO_CACHE_MAX_SIZE = 256
_MEMO_CACHE_TTL_SEC = 1800.0
_MAX_TEMPLATE_BASE64_CHARS = 15 * 1024 * 1024
_MAX_UPLOAD_FILE_BYTES = 10 * 1024 * 1024
_MAX_BATCH_TEMPLATES = 12
_MEMO_LLM_CACHE: dict[str, tuple[float, str, Literal["rule", "openai", "gemini"], Optional[str]]] = {}
_MEMO_CACHE_LOCK = threading.Lock()
_GUEST_MEMO_DAILY_LOCK = threading.Lock()
_GUEST_MEMO_LLM_DAILY: dict[tuple[str, str], int] = {}
_GUEST_MEMO_LLM_DAILY_LIMIT = 5


def _reserve_guest_memo_llm_slot(ip: str) -> bool:
    from datetime import datetime

    day_key = datetime.now(KST).strftime("%Y-%m-%d")
    key = (ip or "unknown", day_key)
    with _GUEST_MEMO_DAILY_LOCK:
        if len(_GUEST_MEMO_LLM_DAILY) > 5000:
            for k in [k for k in _GUEST_MEMO_LLM_DAILY if k[1] != day_key]:
                _GUEST_MEMO_LLM_DAILY.pop(k, None)
        used = int(_GUEST_MEMO_LLM_DAILY.get(key, 0))
        if used >= _GUEST_MEMO_LLM_DAILY_LIMIT:
            return False
        _GUEST_MEMO_LLM_DAILY[key] = used + 1
        return True


def _enforce_release_rate_limit(request: Request, bucket: str) -> None:
    client_ip = get_client_ip(request)
    allowed, retry_after = RELEASE_RATE_LIMITER.check(f"{bucket}:{client_ip}")
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail=f"요청이 너무 많습니다. {retry_after}초 후 다시 시도해 주세요.",
        )


def _decode_template_base64(raw_b64: str) -> bytes:
    if len(raw_b64) > _MAX_TEMPLATE_BASE64_CHARS:
        raise HTTPException(
            status_code=400,
            detail="양식 파일 크기가 너무 커요(최대 10MB). 불필요한 시트나 이미지를 정리한 뒤 다시 올려주세요.",
        )
    try:
        return base64.b64decode(raw_b64)
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail="양식 파일 데이터를 읽지 못했어요. 파일을 다시 선택해 올려주세요!",
        ) from exc


def clear_memo_llm_cache() -> None:
    """Clear the bounded in-memory memo LLM cache (used by unit tests)."""
    with _MEMO_CACHE_LOCK:
        _MEMO_LLM_CACHE.clear()
    with _GUEST_MEMO_DAILY_LOCK:
        _GUEST_MEMO_LLM_DAILY.clear()


def _memo_cache_key(req: ParseMemoRequest) -> str:
    lyrics_sig = json.dumps(req.lyrics_files or {}, sort_keys=True, ensure_ascii=False)
    return compute_content_hash(f"{req.target_market}|{req.raw_memo.strip()}|{lyrics_sig}")


def _get_cached_memo_release(
    key: str,
) -> Optional[tuple[CanonicalRelease, Literal["rule", "openai", "gemini"], Optional[str]]]:
    now = time.monotonic()
    with _MEMO_CACHE_LOCK:
        entry = _MEMO_LLM_CACHE.get(key)
        if not entry:
            return None
        expires_at, release_json, provider, model_used = entry
        if expires_at <= now:
            _MEMO_LLM_CACHE.pop(key, None)
            return None
        return CanonicalRelease.model_validate_json(release_json), provider, model_used


def _set_cached_memo_release(
    key: str,
    release: CanonicalRelease,
    provider: Literal["rule", "openai", "gemini"],
    model_used: Optional[str],
) -> None:
    now = time.monotonic()
    payload = release.model_dump_json()
    with _MEMO_CACHE_LOCK:
        if len(_MEMO_LLM_CACHE) >= _MEMO_CACHE_MAX_SIZE:
            expired = [k for k, v in _MEMO_LLM_CACHE.items() if v[0] <= now]
            for k in expired:
                _MEMO_LLM_CACHE.pop(k, None)
            if len(_MEMO_LLM_CACHE) >= _MEMO_CACHE_MAX_SIZE:
                oldest_key = next(iter(_MEMO_LLM_CACHE))
                _MEMO_LLM_CACHE.pop(oldest_key, None)
        _MEMO_LLM_CACHE[key] = (now + _MEMO_CACHE_TTL_SEC, payload, provider, model_used)


def _finalize_parse_response(
    req: ParseMemoRequest,
    release: CanonicalRelease,
    *,
    parser_used: Literal["rule", "openai", "gemini"],
    llm_attempted: bool,
    llm_error: Optional[str] = None,
    llm_model: Optional[str] = None,
    cache_hit: bool = False,
) -> ParseMemoResponse:
    auto_fixes = auto_sanitize_release(release)
    apply_precision_gate(release)
    issues, summary = _qa_engine.run(release, target_market=req.target_market)
    return ParseMemoResponse(
        release=release,
        parser_used=parser_used,
        qa_issues=issues,
        qa_summary=summary,
        auto_fixes=auto_fixes,
        llm_attempted=llm_attempted,
        llm_error=llm_error if parser_used == "rule" else None,
        llm_model=llm_model,
        cache_hit=cache_hit,
    )


def _can_use_tier_c_llm(request: Request, is_custom_upload: bool) -> bool:
    """Gate Tier-C Gemini header mapping to custom uploads under circuit breaker & rate limit."""
    if not is_custom_upload or not llm_enabled():
        return False
    if HUB_CIRCUIT_BREAKER.status()["state"] == "halted":
        return False
    client_ip = get_client_ip(request)
    allowed, _ = LLM_RATE_LIMITER.check(f"llm-header:{client_ip}")
    return allowed


def _load_template(
    preset_id: Optional[str],
    template_base64: Optional[str],
    template_filename: Optional[str],
) -> tuple[ParsedWorkbook, str]:
    if template_base64:
        raw = _decode_template_base64(template_base64)
        fname = template_filename or "uploaded_template.xlsx"
        try:
            return read_template_bytes(raw, fname), fname
        except (ValueError, zipfile.BadZipFile) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    pid = preset_id or "standard"
    try:
        raw, fname = get_preset_bytes(pid)
    except (KeyError, FileNotFoundError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return read_template_bytes(raw, fname), fname


@router.get("/api/presets")
def get_presets() -> dict[str, list[dict[str, str]]]:
    return {"presets": list_presets()}


@router.get("/api/presets/{preset_id}/download")
def download_preset(preset_id: str) -> Response:
    try:
        raw, fname = get_preset_bytes(preset_id)
    except (KeyError, FileNotFoundError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Response(
        content=raw,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@router.post("/api/parse-memo", response_model=ParseMemoResponse)
async def parse_memo(req: ParseMemoRequest, request: Request) -> ParseMemoResponse:
    try:
        if req.use_llm is not True or not llm_enabled():
            parser = LLMMemoParser()
            release = parser.parse(
                raw_text=req.raw_memo,
                lyrics_files=req.lyrics_files,
                target_market=req.target_market,
                risk_gates=req.risk_gates,
                force_rule=True,
            )
            return _finalize_parse_response(
                req,
                release,
                parser_used=parser.last_provider_used,
                llm_attempted=parser.llm_attempted,
                llm_error=parser.last_error,
                llm_model=parser.last_model_used,
            )

        cache_key = _memo_cache_key(req)
        cached = _get_cached_memo_release(cache_key)
        if cached is not None:
            cached_release, provider, model_used = cached
            cached_release.risk_gates = req.risk_gates
            return _finalize_parse_response(
                req,
                cached_release,
                parser_used=provider,
                llm_attempted=False,
                llm_model=model_used,
                cache_hit=True,
            )

        rule_release: Optional[CanonicalRelease] = None
        if not req.force_llm:
            rule_release = RuleMemoParser().parse(
                raw_text=req.raw_memo,
                lyrics_files=req.lyrics_files,
                target_market=req.target_market,
                risk_gates=req.risk_gates,
            )
            if not should_escalate_to_llm(req.raw_memo, rule_release):
                return _finalize_parse_response(
                    req,
                    rule_release,
                    parser_used="rule",
                    llm_attempted=False,
                )

        if HUB_CIRCUIT_BREAKER.status()["state"] == "halted":
            fallback_release = rule_release or RuleMemoParser().parse(
                raw_text=req.raw_memo,
                lyrics_files=req.lyrics_files,
                target_market=req.target_market,
                risk_gates=req.risk_gates,
            )
            return _finalize_parse_response(
                req,
                fallback_release,
                parser_used="rule",
                llm_attempted=True,
                llm_error="오늘의 무료 AI 쿼터가 마감되어 간이 분석 결과를 표시합니다.",
            )

        client_ip = get_client_ip(request)
        auth_header = (request.headers.get("authorization") or "").strip()
        auth_user = None
        if auth_header.lower().startswith("bearer "):
            tok = auth_header[7:].strip()
            if tok:
                try:
                    auth_user = await verify_supabase_access_token(tok)
                except Exception:
                    auth_user = None

        actor_key = f"u:{auth_user['id']}" if auth_user and auth_user.get("id") else f"ip:{client_ip}"
        allowed, retry_after = LLM_RATE_LIMITER.check(f"memo:{actor_key}")
        if not allowed:
            fallback_release = rule_release or RuleMemoParser().parse(
                raw_text=req.raw_memo,
                lyrics_files=req.lyrics_files,
                target_market=req.target_market,
                risk_gates=req.risk_gates,
            )
            return _finalize_parse_response(
                req,
                fallback_release,
                parser_used="rule",
                llm_attempted=False,
                llm_error=f"AI 파싱 요청이 너무 많습니다. {retry_after}초 후 다시 시도하거나 간이 분석 결과를 확인해 주세요.",
            )

        if auth_user is None and not _reserve_guest_memo_llm_slot(client_ip):
            fallback_release = rule_release or RuleMemoParser().parse(
                raw_text=req.raw_memo,
                lyrics_files=req.lyrics_files,
                target_market=req.target_market,
                risk_gates=req.risk_gates,
            )
            return _finalize_parse_response(
                req,
                fallback_release,
                parser_used="rule",
                llm_attempted=False,
                llm_error="비로그인 정밀 AI 메모 분석은 하루 5회까지 가능합니다. 로그인 후 이용하거나 간이 분석 결과를 확인해 주세요.",
            )

        lock_key = f"memo:{actor_key}"
        with HUB_INFLIGHT_LOCK.guard(lock_key) as acquired:
            if not acquired:
                raise HTTPException(
                    status_code=429,
                    detail="이미 AI 분석이 진행 중입니다. 잠시 후 다시 시도해 주세요.",
                )
            parser = LLMMemoParser()
            release = await asyncio.to_thread(
                parser.parse,
                raw_text=req.raw_memo,
                lyrics_files=req.lyrics_files,
                target_market=req.target_market,
                risk_gates=req.risk_gates,
                force_rule=False,
                hybrid=False,
            )
            if parser.llm_attempted:
                total_chars = len(req.raw_memo or "") + sum(
                    len(v or "") for v in (req.lyrics_files or {}).values()
                )
                est_usd = round(max(0.0025, min(0.03, 0.002 + (total_chars / 3500.0) * 0.007)), 5)
                HUB_CIRCUIT_BREAKER.record_spend(est_usd)
            if parser.last_provider_used in ("gemini", "openai"):
                _set_cached_memo_release(
                    cache_key,
                    release,
                    parser.last_provider_used,
                    parser.last_model_used,
                )

        return _finalize_parse_response(
            req,
            release,
            parser_used=parser.last_provider_used,
            llm_attempted=parser.llm_attempted,
            llm_error=parser.last_error,
            llm_model=parser.last_model_used,
        )
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Unexpected failure in /api/parse-memo: %s", exc)
        try:
            fallback_release = RuleMemoParser().parse(
                raw_text=req.raw_memo,
                lyrics_files=req.lyrics_files,
                target_market=req.target_market,
                risk_gates=req.risk_gates,
            )
        except Exception:
            fallback_release = CanonicalRelease(raw_memo=req.raw_memo, risk_gates=req.risk_gates)
        return _finalize_parse_response(
            req,
            fallback_release,
            parser_used="rule",
            llm_attempted=True,
            llm_error="끼리가 메모를 분석하던 중 일시적인 오류가 생겨 기본 규칙 분석으로 먼저 정리했어요!",
        )


@router.post("/api/validate", response_model=ValidateResponse)
def validate_release(req: ValidateRequest) -> ValidateResponse:
    issues, summary = _qa_engine.run(
        req.release,
        target_market=req.target_market,
        media_report=req.media_report,
        template_meta=req.template_meta,
    )
    return ValidateResponse(qa_issues=issues, qa_summary=summary)


@router.post("/api/classify-templates", response_model=ClassifyTemplatesResponse)
def classify_templates(
    req: ClassifyTemplatesRequest, request: Request
) -> ClassifyTemplatesResponse:
    _enforce_release_rate_limit(request, "release-classify")
    if len(req.templates) > _MAX_BATCH_TEMPLATES:
        raise HTTPException(
            status_code=400,
            detail=f"한 번에 분류할 수 있는 양식은 최대 {_MAX_BATCH_TEMPLATES}개입니다.",
        )
    results: list[TemplateClassificationResult] = []
    for item in req.templates:
        try:
            raw = _decode_template_base64(item.base64)
            results.append(classify_template_bytes(raw, item.filename))
        except HTTPException as exc:
            results.append(
                TemplateClassificationResult(
                    filename=item.filename,
                    file_format="xlsx",
                    role="UNKNOWN",
                    empty_ratio=0.0,
                    slot_count=0,
                    has_example_marker=False,
                    confidence=0.0,
                    reason=str(exc.detail),
                )
            )
        except Exception as exc:
            results.append(
                TemplateClassificationResult(
                    filename=item.filename,
                    file_format="xlsx",
                    role="UNKNOWN",
                    empty_ratio=0.0,
                    slot_count=0,
                    has_example_marker=False,
                    confidence=0.0,
                    reason=f"디코딩 실패: {exc}",
                )
            )
    return ClassifyTemplatesResponse(results=results)


@router.post("/api/inspect-template", response_model=TemplateInspection)
async def inspect_template(
    request: Request,
    file: Optional[UploadFile] = File(default=None),
    preset_id: Optional[str] = Query(default=None),
    preset_id_form: Optional[str] = Form(default=None),
) -> TemplateInspection:
    _enforce_release_rate_limit(request, "release-inspect")
    if file is not None:
        raw = await file.read(_MAX_UPLOAD_FILE_BYTES + 1)
        if len(raw) > _MAX_UPLOAD_FILE_BYTES:
            raise HTTPException(
                status_code=400,
                detail="양식 파일 크기가 너무 커요(최대 10MB). 불필요한 시트나 이미지를 정리한 뒤 다시 올려주세요.",
            )
        fname = file.filename or "template.xlsx"
        try:
            wb = read_template_bytes(raw, fname)
        except (ValueError, zipfile.BadZipFile) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    else:
        pid = preset_id or preset_id_form or "standard"
        try:
            raw, fname = get_preset_bytes(pid)
        except (KeyError, FileNotFoundError) as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        wb = read_template_bytes(raw, fname)

    try:
        if wb.file_format == "docx":
            previews, _, _ = await asyncio.to_thread(
                compile_docx_preview_and_bytes, wb, CanonicalRelease()
            )
            return TemplateInspection(
                filename=fname,
                file_format="docx",
                template_fingerprint=wb.template_fingerprint,
                sheet_names=[s.name for s in wb.sheets],
                sheets=previews,
                matched_from_cache=False,
            )

        plans = await asyncio.to_thread(
            analyze_workbook,
            wb,
            allow_llm=_can_use_tier_c_llm(request, is_custom_upload=(file is not None)),
        )
        previews, _ = await asyncio.to_thread(build_sheet_previews, wb, plans)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    matched_cache = any(p.matched_from_cache for p in plans)
    return TemplateInspection(
        filename=fname,
        file_format=wb.file_format,
        template_fingerprint=wb.template_fingerprint,
        sheet_names=[s.name for s in wb.sheets],
        sheets=previews,
        matched_from_cache=matched_cache,
    )


@router.post("/api/compile-sheet", response_model=CompileSheetResponse)
def compile_sheet(req: CompileSheetRequest, request: Request) -> CompileSheetResponse:
    _enforce_release_rate_limit(request, "release-compile")
    wb, _ = _load_template(req.preset_id, req.template_base64, req.template_filename)
    apply_precision_gate(req.release, req.media_report)
    cards = build_web_portal_copy_cards(req.release, req.target_market)

    try:
        if wb.file_format == "docx":
            issues, summary = _qa_engine.run(
                req.release,
                target_market=req.target_market,
                media_report=req.media_report,
            )
            previews, patched_docx, warnings = compile_docx_preview_and_bytes(
                wb,
                req.release,
                target_market=req.target_market,
                cell_overrides=req.cell_overrides,
                issues=issues,
            )
            return CompileSheetResponse(
                template_fingerprint=wb.template_fingerprint,
                file_format="docx",
                layout_type="MULTI_TABLE",
                sheets=previews,
                qa_issues=issues,
                qa_summary=summary,
                web_portal_cards=cards,
                patched_docx_base64=base64.b64encode(patched_docx).decode("ascii"),
                warnings=warnings,
            )

        fp_store = FingerprintStore()
        plans = analyze_workbook(
            wb,
            column_overrides=req.column_overrides,
            fingerprint_store=fp_store,
            allow_llm=_can_use_tier_c_llm(request, is_custom_upload=bool(req.template_base64)),
        )
        if req.save_fingerprint_mapping and req.column_overrides:
            fp_store.save(wb.template_fingerprint, req.column_overrides)

        # First pass previews to discover any DataValidation violations
        _, dv_violations = build_sheet_previews(
            wb,
            plans,
            release=req.release,
            issues=[],
            target_market=req.target_market,
            cell_overrides=req.cell_overrides,
        )
        issues, summary = _qa_engine.run(
            req.release,
            target_market=req.target_market,
            media_report=req.media_report,
            template_meta={"data_validation_violations": dv_violations},
        )
        previews, _ = build_sheet_previews(
            wb,
            plans,
            release=req.release,
            issues=issues,
            target_market=req.target_market,
            cell_overrides=req.cell_overrides,
        )
        auto_fixed_cells = sum(
            1 for s in previews for c in s.cells if c.severity == "AUTO_FIXED"
        )
        summary.auto_fixed_count = auto_fixed_cells

        patched_b64: Optional[str] = None
        warnings: list[str] = []
        if wb.file_format == "xlsx":
            patched_bytes, _, warnings = patch_xlsx_bytes(
                wb, plans, req.release, req.target_market, req.cell_overrides
            )
            patched_b64 = base64.b64encode(patched_bytes).decode("ascii")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    primary_layout = previews[0].layout_type if previews else "UNKNOWN"

    return CompileSheetResponse(
        template_fingerprint=wb.template_fingerprint,
        file_format=wb.file_format,
        layout_type=primary_layout,
        sheets=previews,
        qa_issues=issues,
        qa_summary=summary,
        web_portal_cards=cards,
        patched_xlsx_base64=patched_b64,
        warnings=warnings,
    )


@router.post("/api/web-portal-cards", response_model=WebPortalCopyCardsResponse)
def web_portal_cards(req: ValidateRequest) -> WebPortalCopyCardsResponse:
    return build_web_portal_copy_cards(req.release, req.target_market)


@router.post("/api/export/xlsx")
def export_xlsx(req: ExportRequest, request: Request) -> Response:
    _enforce_release_rate_limit(request, "release-export")
    wb, _ = _load_template(req.preset_id, req.template_base64, req.template_filename)
    if wb.file_format != "xlsx":
        raise HTTPException(
            status_code=400, detail="CSV 템플릿은 /api/export/csv를 사용해 주세요."
        )
    apply_precision_gate(req.release, req.media_report)
    try:
        plans = analyze_workbook(wb, column_overrides=req.column_overrides)
        patched_bytes, _, _ = patch_xlsx_bytes(
            wb, plans, req.release, req.target_market, req.cell_overrides
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return Response(
        content=patched_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": 'attachment; filename="kkiri_release_compiled.xlsx"'
        },
    )


@router.post("/api/export/docx")
def export_docx(req: ExportRequest, request: Request) -> Response:
    _enforce_release_rate_limit(request, "release-export")
    wb, _ = _load_template(req.preset_id, req.template_base64, req.template_filename)
    if wb.file_format != "docx":
        raise HTTPException(
            status_code=400, detail="Word(.docx) 템플릿만 /api/export/docx로 내보낼 수 있습니다."
        )
    apply_precision_gate(req.release, req.media_report)
    try:
        _, patched_docx, _ = compile_docx_preview_and_bytes(
            wb, req.release, req.target_market, req.cell_overrides
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return Response(
        content=patched_docx,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={
            "Content-Disposition": 'attachment; filename="kkiri_release_compiled.docx"'
        },
    )


@router.post("/api/export/csv")
def export_csv(req: ExportRequest, request: Request) -> Response:
    _enforce_release_rate_limit(request, "release-export")
    csv_bytes = export_csv_bytes(
        req.release,
        target_market=req.target_market,
        encoding=req.csv_encoding,
    )
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="kkiri_release_compiled.csv"'
        },
    )


@router.post("/api/export/zip")
def export_zip(req: ExportRequest, request: Request) -> Response:
    _enforce_release_rate_limit(request, "release-export")
    bundle: dict[str, bytes] = {}

    if req.target_market in ("KR", "BOTH"):
        kr_wb, kr_fname = _load_template(
            req.preset_id or "sony_kr", req.template_base64, req.template_filename
        )
        if kr_wb.file_format == "xlsx":
            kr_plans = analyze_workbook(kr_wb, column_overrides=req.column_overrides)
            kr_bytes, _, _ = patch_xlsx_bytes(
                kr_wb, kr_plans, req.release, "KR", req.cell_overrides
            )
            bundle["release_KR.xlsx"] = kr_bytes
        elif kr_wb.file_format == "docx":
            _, kr_docx, _ = compile_docx_preview_and_bytes(
                kr_wb, req.release, "KR", req.cell_overrides
            )
            bundle["compiled_document.docx"] = kr_docx

    if req.target_market in ("GLOBAL", "BOTH"):
        gl_preset = "sony_global" if (not req.template_base64 and req.preset_id in (None, "sony_kr", "sony_global")) else req.preset_id
        gl_wb, _ = _load_template(gl_preset, req.template_base64, req.template_filename)
        if gl_wb.file_format == "xlsx":
            gl_plans = analyze_workbook(gl_wb, column_overrides=req.column_overrides)
            gl_bytes, _, _ = patch_xlsx_bytes(
                gl_wb, gl_plans, req.release, "GLOBAL", req.cell_overrides
            )
            bundle["release_GLOBAL.xlsx"] = gl_bytes
        elif gl_wb.file_format == "docx" and "compiled_document.docx" not in bundle:
            _, gl_docx, _ = compile_docx_preview_and_bytes(
                gl_wb, req.release, "GLOBAL", req.cell_overrides
            )
            bundle["compiled_document.docx"] = gl_docx

    bundle["release_flat.csv"] = export_csv_bytes(req.release, req.target_market)
    bundle["credits.txt"] = format_melon_credit_block(req.release).encode("utf-8")

    for tr in req.release.tracks:
        if tr.lyrics.value and not tr.is_instrumental:
            cleaned, _ = clean_lyrics(tr.lyrics.value)
            safe_title = "".join(
                ch if ch.isalnum() or ch in (" ", "_", "-") else "_"
                for ch in (tr.title_kr.value or f"track_{tr.track_no}")
            ).strip()
            bundle[f"lyrics/{tr.track_no:02d}_{safe_title}.txt"] = cleaned.encode("utf-8")

    issues, summary = _qa_engine.run(
        req.release, target_market=req.target_market, media_report=req.media_report
    )
    qa_payload = {
        "summary": summary.model_dump(),
        "issues": [i.model_dump() for i in issues],
    }
    bundle["qa_report.json"] = json.dumps(qa_payload, ensure_ascii=False, indent=2).encode("utf-8")

    zip_bytes = export_zip_bytes(bundle)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={
            "Content-Disposition": 'attachment; filename="kkiri_release_bundle.zip"'
        },
    )


@router.post("/api/export/batch-zip")
def export_batch_zip(req: BatchExportRequest, request: Request) -> Response:
    _enforce_release_rate_limit(request, "release-export")
    if not req.templates:
        raise HTTPException(status_code=400, detail="컴파일할 양식이 1개 이상 필요합니다.")
    if len(req.templates) > _MAX_BATCH_TEMPLATES:
        raise HTTPException(
            status_code=400,
            detail=f"한 번에 내보낼 수 있는 양식은 최대 {_MAX_BATCH_TEMPLATES}개입니다.",
        )

    bundle: dict[str, bytes] = {}
    manifest: list[dict[str, str]] = []
    used_names: set[str] = set()

    for tmpl in req.templates:
        try:
            raw_bytes = _decode_template_base64(tmpl.base64)
            wb = read_template_bytes(raw_bytes, tmpl.filename)
        except HTTPException as exc:
            manifest.append(
                {"filename": tmpl.filename, "status": "SKIPPED", "reason": str(exc.detail)}
            )
            continue
        except Exception as exc:
            manifest.append(
                {"filename": tmpl.filename, "status": "SKIPPED", "reason": str(exc)}
            )
            continue

        dot_idx = tmpl.filename.rfind(".")
        stem = tmpl.filename[:dot_idx] if dot_idx > 0 else tmpl.filename
        safe_stem = "".join(
            ch if (ch.isalnum() or ch in ("_", "-", " ", "(", ")")) else "_"
            for ch in stem
        ).strip() or "template"

        ext = ".docx" if wb.file_format == "docx" else ".xlsx" if wb.file_format == "xlsx" else ".csv"
        out_name = f"compiled/{safe_stem}_compiled{ext}"
        counter = 2
        while out_name in used_names:
            out_name = f"compiled/{safe_stem}_compiled_{counter}{ext}"
            counter += 1

        if wb.file_format == "xlsx":
            plans = analyze_workbook(
                wb,
                allow_llm=_can_use_tier_c_llm(request, is_custom_upload=True),
            )
            patched_bytes, _, _ = patch_xlsx_bytes(wb, plans, req.release, req.target_market)
            bundle[out_name] = patched_bytes
            used_names.add(out_name)
            manifest.append({"filename": tmpl.filename, "output": out_name, "status": "OK"})
        elif wb.file_format == "docx":
            _, patched_docx, _ = compile_docx_preview_and_bytes(wb, req.release, req.target_market)
            bundle[out_name] = patched_docx
            used_names.add(out_name)
            manifest.append({"filename": tmpl.filename, "output": out_name, "status": "OK"})
        else:
            bundle[out_name] = export_csv_bytes(req.release, req.target_market)
            used_names.add(out_name)
            manifest.append({"filename": tmpl.filename, "output": out_name, "status": "OK"})

    bundle["release_flat.csv"] = export_csv_bytes(req.release, req.target_market)
    bundle["credits.txt"] = format_melon_credit_block(req.release).encode("utf-8")

    for tr in req.release.tracks:
        if tr.lyrics.value and not tr.is_instrumental:
            cleaned, _ = clean_lyrics(tr.lyrics.value)
            safe_title = "".join(
                ch if ch.isalnum() or ch in (" ", "_", "-") else "_"
                for ch in (tr.title_kr.value or f"track_{tr.track_no}")
            ).strip()
            bundle[f"lyrics/{tr.track_no:02d}_{safe_title}.txt"] = cleaned.encode("utf-8")

    issues, summary = _qa_engine.run(
        req.release, target_market=req.target_market, media_report=req.media_report
    )
    qa_payload = {
        "summary": summary.model_dump(),
        "issues": [i.model_dump() for i in issues],
    }
    bundle["qa_report.json"] = json.dumps(qa_payload, ensure_ascii=False, indent=2).encode("utf-8")
    bundle["batch_manifest.json"] = json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8")

    zip_bytes = export_zip_bytes(bundle)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={
            "Content-Disposition": 'attachment; filename="kkiri_batch_compiled.zip"'
        },
    )


@router.post("/api/export/ddex-zip")
def export_ddex_zip(req: ExportRequest, request: Request) -> Response:
    _enforce_release_rate_limit(request, "release-export")
    bundle = build_ddex_batch_bundle(
        req.release,
        target_market=req.target_market,
        sender_dpid=req.sender_dpid,
        recipient_dpid=req.recipient_dpid,
        media_report=req.media_report,
    )
    bundle["royalty_seed.csv"] = export_royalty_seed_csv_bytes(req.release)

    issues, summary = _qa_engine.run(
        req.release, target_market=req.target_market, media_report=req.media_report
    )
    qa_payload = {
        "summary": summary.model_dump(),
        "issues": [i.model_dump() for i in issues],
    }
    bundle["qa_report.json"] = json.dumps(
        qa_payload, ensure_ascii=False, indent=2
    ).encode("utf-8")

    zip_bytes = export_zip_bytes(bundle)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={
            "Content-Disposition": 'attachment; filename="kkiri_ddex_ern43_bundle.zip"'
        },
    )


@router.post("/api/export/royalty-seed-csv")
def export_royalty_seed_csv(req: ExportRequest, request: Request) -> Response:
    _enforce_release_rate_limit(request, "release-export")
    csv_bytes = export_royalty_seed_csv_bytes(req.release)
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="kkiri_royalty_seed.csv"'
        },
    )
