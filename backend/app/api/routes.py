from __future__ import annotations

import base64
import json
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response

from app.core.security import HUB_CIRCUIT_BREAKER, LLM_RATE_LIMITER, get_client_ip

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
from app.parser.llm_adapter import LLMMemoParser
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


def _load_template(
    preset_id: Optional[str],
    template_base64: Optional[str],
    template_filename: Optional[str],
) -> tuple[ParsedWorkbook, str]:
    if template_base64:
        try:
            raw = base64.b64decode(template_base64)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid template_base64: {exc}") from exc
        fname = template_filename or "uploaded_template.xlsx"
        try:
            return read_template_bytes(raw, fname), fname
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    pid = preset_id or "sony_kr"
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
def parse_memo(req: ParseMemoRequest, request: Request) -> ParseMemoResponse:
    force_rule = req.use_llm is not True
    if req.use_llm is True:
        client_ip = get_client_ip(request)
        allowed, retry_after = LLM_RATE_LIMITER.check(f"llm:{client_ip}")
        if not allowed:
            raise HTTPException(
                status_code=429,
                detail=f"AI 파싱 요청이 너무 많습니다. {retry_after}초 후 다시 시도해 주세요.",
            )
        if HUB_CIRCUIT_BREAKER.status()["state"] == "halted":
            force_rule = True

    parser = LLMMemoParser()
    release = parser.parse(
        raw_text=req.raw_memo,
        lyrics_files=req.lyrics_files,
        target_market=req.target_market,
        risk_gates=req.risk_gates,
        force_rule=force_rule,
    )
    auto_fixes = auto_sanitize_release(release)
    apply_precision_gate(release)
    issues, summary = _qa_engine.run(release, target_market=req.target_market)
    return ParseMemoResponse(
        release=release,
        parser_used=parser.last_provider_used,
        qa_issues=issues,
        qa_summary=summary,
        auto_fixes=auto_fixes,
        llm_attempted=parser.llm_attempted,
        llm_error=parser.last_error if parser.last_provider_used == "rule" else None,
        llm_model=parser.last_model_used,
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
def classify_templates(req: ClassifyTemplatesRequest) -> ClassifyTemplatesResponse:
    results: list[TemplateClassificationResult] = []
    for item in req.templates:
        try:
            raw = base64.b64decode(item.base64)
            results.append(classify_template_bytes(raw, item.filename))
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
    file: Optional[UploadFile] = File(default=None),
    preset_id: Optional[str] = Query(default=None),
    preset_id_form: Optional[str] = Form(default=None),
) -> TemplateInspection:
    if file is not None:
        raw = await file.read()
        fname = file.filename or "template.xlsx"
        try:
            wb = read_template_bytes(raw, fname)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    else:
        pid = preset_id or preset_id_form or "sony_kr"
        try:
            raw, fname = get_preset_bytes(pid)
        except (KeyError, FileNotFoundError) as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        wb = read_template_bytes(raw, fname)

    if wb.file_format == "docx":
        previews, _, _ = compile_docx_preview_and_bytes(wb, CanonicalRelease())
        return TemplateInspection(
            filename=fname,
            file_format="docx",
            template_fingerprint=wb.template_fingerprint,
            sheet_names=[s.name for s in wb.sheets],
            sheets=previews,
            matched_from_cache=False,
        )

    plans = analyze_workbook(wb, allow_llm=False)
    previews, _ = build_sheet_previews(wb, plans)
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
def compile_sheet(req: CompileSheetRequest) -> CompileSheetResponse:
    wb, _ = _load_template(req.preset_id, req.template_base64, req.template_filename)
    apply_precision_gate(req.release, req.media_report)
    cards = build_web_portal_copy_cards(req.release, req.target_market)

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
        wb, column_overrides=req.column_overrides, fingerprint_store=fp_store, allow_llm=False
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
def export_xlsx(req: ExportRequest) -> Response:
    wb, _ = _load_template(req.preset_id, req.template_base64, req.template_filename)
    if wb.file_format != "xlsx":
        raise HTTPException(
            status_code=400, detail="CSV 템플릿은 /api/export/csv를 사용해 주세요."
        )
    plans = analyze_workbook(wb, column_overrides=req.column_overrides)
    patched_bytes, _, _ = patch_xlsx_bytes(
        wb, plans, req.release, req.target_market, req.cell_overrides
    )
    return Response(
        content=patched_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": 'attachment; filename="kkiri_release_compiled.xlsx"'
        },
    )


@router.post("/api/export/docx")
def export_docx(req: ExportRequest) -> Response:
    wb, _ = _load_template(req.preset_id, req.template_base64, req.template_filename)
    if wb.file_format != "docx":
        raise HTTPException(
            status_code=400, detail="Word(.docx) 템플릿만 /api/export/docx로 내보낼 수 있습니다."
        )
    _, patched_docx, _ = compile_docx_preview_and_bytes(
        wb, req.release, req.target_market, req.cell_overrides
    )
    return Response(
        content=patched_docx,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={
            "Content-Disposition": 'attachment; filename="kkiri_release_compiled.docx"'
        },
    )


@router.post("/api/export/csv")
def export_csv(req: ExportRequest) -> Response:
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
def export_zip(req: ExportRequest) -> Response:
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
def export_batch_zip(req: BatchExportRequest) -> Response:
    if not req.templates:
        raise HTTPException(status_code=400, detail="컴파일할 양식이 1개 이상 필요합니다.")

    bundle: dict[str, bytes] = {}
    manifest: list[dict[str, str]] = []
    used_names: set[str] = set()

    for tmpl in req.templates:
        try:
            raw_bytes = base64.b64decode(tmpl.base64)
            wb = read_template_bytes(raw_bytes, tmpl.filename)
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
            plans = analyze_workbook(wb, allow_llm=False)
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
def export_ddex_zip(req: ExportRequest) -> Response:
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
def export_royalty_seed_csv(req: ExportRequest) -> Response:
    csv_bytes = export_royalty_seed_csv_bytes(req.release)
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="kkiri_royalty_seed.csv"'
        },
    )
