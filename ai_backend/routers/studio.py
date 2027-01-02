"""Deep Coach, AI Mastering, and Rhyme Checker endpoints."""

from __future__ import annotations

import asyncio
import base64
import json
import os
import re
import threading
import time
import urllib.parse
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

from fastapi import APIRouter, File, Form, Header, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel

from deep_coach import encode_full_track_mp3_bytes, generate_deep_audio_coaching, slice_highlight_mp3_bytes
from mastering_engine import (
    VALID_INTENSITIES as _MASTER_INTENSITIES,
    VALID_STYLES as _MASTER_STYLES,
    normalize_master_genre as _normalize_master_genre,
    render_master_full,
    render_master_preview,
    render_master_preview_from_cache,
)
from mix_dsp_engine import (
    render_mix_full,
    render_mix_preview,
    render_mix_preview_from_cache,
)
from mix_recipe import (
    build_mix_recipe,
    normalize_mix_intensity as _normalize_mix_intensity,
)
from hub_economy import (
    EconomyError,
    HUB_ECONOMY,
    is_admin_email,
    verify_supabase_user_token,
)
from runtime import (
    AI_SPEND_BREAKER,
    DEEP_COACH_GUARD,
    audio_concurrency_slot,
    authorize_delegated_hub_use,
    check_predict_quota,
    extract_bearer_token,
    extract_delegation_nonce,
    get_client_ip,
    is_delegated_hub_request,
    release_delegation_token,
    run_audio_job_in_lane,
    save_checked_audio_upload,
)
from scoring_engine import is_lossy_filename

_MASTER_PREVIEW_LOCK = threading.Lock()
_MASTER_PREVIEW_IP_LOG: dict[str, list[float]] = {}

_KST_TZ = timezone(timedelta(hours=9))
_MIX_PREVIEW_DAILY_LIMIT = 6
_MIX_PREVIEW_DAILY_LOCK = threading.Lock()
_MIX_PREVIEW_DAILY_COUNTS: dict[tuple[str, str], int] = {}


def _today_kst_str() -> str:
    return datetime.now(_KST_TZ).strftime("%Y-%m-%d")


def _get_mix_preview_remaining(user_id: str, is_admin: bool = False) -> int:
    if is_admin:
        return 999
    today = _today_kst_str()
    with _MIX_PREVIEW_DAILY_LOCK:
        stale = [k for k in _MIX_PREVIEW_DAILY_COUNTS if k[1] != today]
        for k in stale:
            _MIX_PREVIEW_DAILY_COUNTS.pop(k, None)
        used = int(_MIX_PREVIEW_DAILY_COUNTS.get((user_id, today), 0))
        return max(0, _MIX_PREVIEW_DAILY_LIMIT - used)


def _consume_mix_preview_quota(user_id: str, is_admin: bool = False) -> int:
    if is_admin:
        return 999
    today = _today_kst_str()
    with _MIX_PREVIEW_DAILY_LOCK:
        stale = [k for k in _MIX_PREVIEW_DAILY_COUNTS if k[1] != today]
        for k in stale:
            _MIX_PREVIEW_DAILY_COUNTS.pop(k, None)
        key = (user_id, today)
        used = int(_MIX_PREVIEW_DAILY_COUNTS.get(key, 0)) + 1
        _MIX_PREVIEW_DAILY_COUNTS[key] = used
        return max(0, _MIX_PREVIEW_DAILY_LIMIT - used)


def _try_reserve_mix_preview_quota(user_id: str, is_admin: bool = False) -> tuple[bool, int]:
    """Atomically reserve 1 daily 1-track preview slot to prevent concurrent TOCTOU bypass."""
    if is_admin:
        return True, 999
    today = _today_kst_str()
    with _MIX_PREVIEW_DAILY_LOCK:
        stale = [k for k in _MIX_PREVIEW_DAILY_COUNTS if k[1] != today]
        for k in stale:
            _MIX_PREVIEW_DAILY_COUNTS.pop(k, None)
        key = (user_id, today)
        used = int(_MIX_PREVIEW_DAILY_COUNTS.get(key, 0))
        if used >= _MIX_PREVIEW_DAILY_LIMIT:
            return False, 0
        used += 1
        _MIX_PREVIEW_DAILY_COUNTS[key] = used
        return True, max(0, _MIX_PREVIEW_DAILY_LIMIT - used)


def _refund_mix_preview_quota(user_id: str, is_admin: bool = False) -> int:
    if is_admin:
        return 999
    today = _today_kst_str()
    with _MIX_PREVIEW_DAILY_LOCK:
        key = (user_id, today)
        used = int(_MIX_PREVIEW_DAILY_COUNTS.get(key, 0))
        if used > 0:
            used -= 1
            _MIX_PREVIEW_DAILY_COUNTS[key] = used
        return max(0, _MIX_PREVIEW_DAILY_LIMIT - used)


def reset_mix_preview_daily_counts() -> None:
    """Clear in-memory daily 1-track preview counters (for unit tests)."""
    with _MIX_PREVIEW_DAILY_LOCK:
        _MIX_PREVIEW_DAILY_COUNTS.clear()


def _check_master_preview_quota(ip: str) -> None:
    max_calls = int(os.environ.get("MASTER_PREVIEW_LIMIT_10MIN", "30"))
    if max_calls <= 0:
        return
    now = time.time()
    with _MASTER_PREVIEW_LOCK:
        recent = [ts for ts in _MASTER_PREVIEW_IP_LOG.get(ip, []) if now - ts < 600]
        if len(recent) >= max_calls:
            raise HTTPException(
                status_code=429,
                detail="무료 마스터링 미리듣기 요청이 잠시 집중되었습니다. 몇 분 후 다시 시도해 주세요.",
            )
        recent.append(now)
        _MASTER_PREVIEW_IP_LOG[ip] = recent
        if len(_MASTER_PREVIEW_IP_LOG) > 3000:
            for k in [k for k, v in _MASTER_PREVIEW_IP_LOG.items() if not v or now - v[-1] > 600]:
                _MASTER_PREVIEW_IP_LOG.pop(k, None)


class RhymeAnalyzeRequest(BaseModel):
    lyrics: str
    bpm: float | None = None
    genre: str | None = None
    lang: str = "ko"


class MixRecipeRequest(BaseModel):
    analysis_payload: dict[str, Any] = {}
    intensity: str = "standard"
    file_name: str | None = None


def _parse_optional_json_dict(raw: str | None) -> dict[str, Any] | None:
    if not raw or not str(raw).strip():
        return None
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


def build_studio_router(extract_features_fn: Callable[[str], Any]) -> APIRouter:
    router = APIRouter(tags=["studio"])

    @router.post("/api/deep-coach")
    async def deep_coach_endpoint(
        request: Request,
        file: UploadFile = File(...),
        daw_id: str = Form("universal"),
        lang: str = Form("ko"),
        detected_genre: str = Form("auto"),
        bpm: str = Form(""),
        key_name: str = Form(""),
        highlight_offset: str = Form(""),
        studio_metering_json: str = Form(""),
        spectral_profile_json: str = Form("{}"),
        is_instrumental: str = Form(""),
        sound_doctor_json: str = Form(""),
        final_score: str = Form(""),
        authorization: str | None = Header(default=None),
    ):
        bearer = extract_bearer_token(authorization)
        user_info = await asyncio.to_thread(verify_supabase_user_token, bearer)
        user_id = user_info["user_id"]
        user_is_admin = is_admin_email(user_info.get("email"))
        if not user_is_admin and AI_SPEND_BREAKER.is_halted():
            raise HTTPException(
                status_code=503,
                detail="오늘의 AI 정밀 코칭 서버 예산 한도가 마감되어 내일 0시(KST)에 재개됩니다.",
            )

        delegated_hub = is_delegated_hub_request(request)
        if delegated_hub:
            if not user_is_admin:
                st = await asyncio.to_thread(HUB_ECONOMY.get_status, user_id, is_admin=False)
                authorize_delegated_hub_use(
                    request,
                    user_id=user_id,
                    feature="deep_coach",
                    current_used=int((st.get("daily_pass") or {}).get("deep_coach_used") or 0),
                    pass_date=str(st.get("kst_date") or ""),
                    detail_msg="통합웹에서 Deep Coach 일일 패스 또는 미션 조개 승인 후 다시 시도해 주세요.",
                )
        else:
            try:
                await asyncio.to_thread(HUB_ECONOMY.verify_can_use, user_id, "deep_coach", is_admin=user_is_admin)
            except EconomyError as exc:
                raise exc.to_http() from exc

        try:
            if not user_is_admin:
                DEEP_COACH_GUARD.check_quota(get_client_ip(request), bucket="deep_coach")
            if not DEEP_COACH_GUARD.acquire_user_inflight(user_id):
                raise HTTPException(status_code=429, detail="이전 정밀 청음 코칭을 처리 중입니다. 잠시 후 다시 시도해 주세요.")
        except HTTPException as exc:
            if exc.status_code in (429, 503):
                release_delegation_token(request)
            raise

        temp_path = None
        cleanup_deferred = False
        work_started = False
        try:
            temp_path = await save_checked_audio_upload(
                file,
                empty_detail="빈 파일은 분석할 수 없습니다.",
                unsupported_detail="지원하지 않는 파일 형식입니다.",
            )

            parsed_metering = None
            if studio_metering_json:
                try:
                    cand_m = json.loads(studio_metering_json)
                    if isinstance(cand_m, dict) and "loudness_standard" in cand_m:
                        parsed_metering = cand_m
                except Exception:
                    parsed_metering = None

            parsed_hl = None
            if highlight_offset != "":
                try:
                    hl_cand = float(highlight_offset)
                    if hl_cand >= 0.0:
                        parsed_hl = hl_cand
                except Exception:
                    parsed_hl = None

            try:
                spec_prof = json.loads(spectral_profile_json) if spectral_profile_json else {}
            except Exception:
                spec_prof = {}

            if parsed_metering is not None and parsed_hl is not None:
                metering = parsed_metering
                hl_offset = parsed_hl
                bpm_val = float(bpm) if bpm else None
                key_val = key_name or None
            else:
                try:
                    audio_feats, _, _, hl_offset, _ = await run_audio_job_in_lane(
                        "fast",
                        extract_features_fn,
                        temp_path,
                        cleanup_path=temp_path,
                        inflight_user_id=user_id,
                    )
                except asyncio.CancelledError:
                    cleanup_deferred = True
                    raise
                metering = audio_feats.get("studio_metering") or {}
                bpm_val = float(bpm) if bpm else audio_feats.get("tempo")
                key_val = key_name or audio_feats.get("key_name")
                if not spec_prof:
                    spec_prof = audio_feats.get("spectral_profile") or {}

            try:
                mp3_bytes, clip_dur = await run_audio_job_in_lane(
                    "fast",
                    encode_full_track_mp3_bytes,
                    cleanup_path=temp_path,
                    inflight_user_id=user_id,
                    source_audio_path=temp_path,
                    max_seconds=240.0,
                )
            except asyncio.CancelledError:
                cleanup_deferred = True
                raise

            source_is_lossy = is_lossy_filename(file.filename)
            if isinstance(metering, dict):
                metering.setdefault("source_is_lossy", source_is_lossy)

            context_info = {
                "file_name": file.filename or "Untitled Track",
                "source_is_lossy": source_is_lossy,
                "detected_genre": detected_genre,
                "bpm": bpm_val,
                "key_name": key_val,
                "is_instrumental": str(is_instrumental).strip().lower() in {"1", "true", "yes"},
                "spectral_profile": spec_prof if isinstance(spec_prof, dict) else {},
                "peak_highlight_offset_sec": round(float(hl_offset), 1),
            }

            parsed_doctor_items = None
            if sound_doctor_json:
                try:
                    cand_sd = json.loads(sound_doctor_json)
                    if isinstance(cand_sd, list):
                        parsed_doctor_items = cand_sd
                except Exception:
                    parsed_doctor_items = None

            parsed_final_score = None
            if final_score != "":
                try:
                    fs_cand = float(final_score)
                    if 0.0 <= fs_cand <= 100.0:
                        parsed_final_score = fs_cand
                except Exception:
                    parsed_final_score = None

            work_started = True
            coach_res = await asyncio.to_thread(
                generate_deep_audio_coaching,
                mp3_bytes=mp3_bytes,
                clip_dur=clip_dur,
                highlight_offset=0.0,
                metering=metering,
                context_info=context_info,
                daw_id=daw_id,
                lang=lang,
                sound_doctor_items=parsed_doctor_items,
                final_score=parsed_final_score,
            )
            _usage = (
                (coach_res.get("_usage") or coach_res.get("usage"))
                if isinstance(coach_res, dict)
                else None
            ) or {}
            coach_usd = max(0.025, float(_usage.get("estimated_usd") or 0.028))
            AI_SPEND_BREAKER.record_spend(coach_usd)

            if delegated_hub:
                _d_nonce = extract_delegation_nonce(request)
                if _d_nonce and not user_is_admin:
                    await asyncio.to_thread(HUB_ECONOMY.mark_delegated_nonce_completed, user_id, _d_nonce)
                econ = await asyncio.to_thread(HUB_ECONOMY.get_status, user_id, is_admin=user_is_admin)
                deduct = {"shells_spent": 0, "used_source": "hub_delegated", "economy": econ}
            else:
                try:
                    deduct = await asyncio.to_thread(
                        HUB_ECONOMY.consume_feature,
                        user_id,
                        "deep_coach",
                        is_admin=user_is_admin,
                        record_refund_receipt=False,
                    )
                except EconomyError as exc:
                    raise exc.to_http() from exc
                econ = deduct["economy"]
            return {
                "status": "success",
                "file_name": file.filename,
                "highlight_offset": 0.0,
                "peak_highlight_offset": round(float(hl_offset), 2),
                "audition_duration_sec": clip_dur,
                "deep_coach": coach_res,
                "shells_spent": int(deduct.get("shells_spent") or 0),
                "used_source": deduct.get("used_source"),
                "tokens_remaining": econ.get("mission_shells", 0),
                "economy": econ,
            }
        except HTTPException:
            if not work_started:
                release_delegation_token(request)
            raise
        except Exception as e:
            if not work_started:
                release_delegation_token(request)
            print(f"[deep_coach] 코칭 오류: {e}")
            raise HTTPException(status_code=500, detail="AI 정밀 청음 코칭 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.")
        finally:
            if not cleanup_deferred:
                DEEP_COACH_GUARD.release_user_inflight(user_id)
                if temp_path and os.path.exists(temp_path):
                    try:
                        os.remove(temp_path)
                    except OSError:
                        pass

    @router.post("/api/master-preview")
    async def master_preview_endpoint(
        request: Request,
        file: UploadFile | None = File(default=None),
        style: str = Form("balanced"),
        intensity: str = Form("standard"),
        genre: str = Form("auto"),
        highlight_offset: str = Form(""),
        preview_id: str = Form(""),
        skip_before: str = Form("0"),
        mix_handoff_json: str = Form(""),
    ):
        _check_master_preview_quota(get_client_ip(request))
        style_norm = style.strip().lower() if style.strip().lower() in _MASTER_STYLES else "balanced"
        inten_norm = intensity.strip().lower() if intensity.strip().lower() in _MASTER_INTENSITIES else "standard"
        genre_norm = _normalize_master_genre(genre)
        pid_clean = preview_id.strip()
        skip_b = skip_before.strip() == "1"
        mix_handoff = _parse_optional_json_dict(mix_handoff_json)

        if pid_clean and file is None:
            try:
                async with audio_concurrency_slot("dsp_preview"):
                    cached_preview = await asyncio.to_thread(
                        render_master_preview_from_cache,
                        pid_clean,
                        style_norm,
                        inten_norm,
                        skip_b,
                        genre_norm,
                        mix_handoff,
                    )
                if cached_preview is None:
                    raise HTTPException(status_code=404, detail="PREVIEW_CACHE_EXPIRED")
                return {
                    "status": "success",
                    "style": style_norm,
                    "intensity": inten_norm,
                    "genre": genre_norm,
                    **cached_preview,
                }
            except HTTPException:
                raise
            except Exception as e:
                print(f"[master_preview] 캐시 프리뷰 오류: {e}")
                raise HTTPException(status_code=500, detail="마스터링 미리듣기 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.")

        if file is None:
            raise HTTPException(status_code=400, detail="마스터링할 음원 파일을 업로드해 주세요.")

        parsed_hl = None
        if highlight_offset != "":
            try:
                hl_val = float(highlight_offset)
                if hl_val >= 0.0:
                    parsed_hl = hl_val
            except Exception:
                parsed_hl = None

        temp_path = None
        try:
            temp_path = await save_checked_audio_upload(
                file,
                empty_detail="빈 파일은 마스터링할 수 없습니다.",
                unsupported_detail="지원하지 않는 오디오 파일 형식입니다.",
            )

            async with audio_concurrency_slot("dsp_preview"):
                preview = await asyncio.to_thread(
                    render_master_preview,
                    temp_path,
                    style_norm,
                    inten_norm,
                    parsed_hl,
                    30.0,
                    genre_norm,
                    mix_handoff,
                )

            return {
                "status": "success",
                "file_name": file.filename or "track.mp3",
                "style": style_norm,
                "intensity": inten_norm,
                "genre": genre_norm,
                **preview,
            }
        except HTTPException:
            raise
        except Exception as e:
            print(f"[master_preview] 마스터링 미리듣기 오류: {e}")
            raise HTTPException(status_code=500, detail="마스터링 미리듣기 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.")
        finally:
            if temp_path and os.path.exists(temp_path):
                os.remove(temp_path)

    @router.post("/api/master-full")
    async def master_full_endpoint(
        request: Request,
        file: UploadFile = File(...),
        style: str = Form("balanced"),
        intensity: str = Form("standard"),
        genre: str = Form("auto"),
        output_format: str = Form("mp3"),
        mix_handoff_json: str = Form(""),
        authorization: str | None = Header(default=None),
    ):
        fmt_norm = "wav" if str(output_format).strip().lower() == "wav" else "mp3"
        mix_handoff = _parse_optional_json_dict(mix_handoff_json)

        bearer = extract_bearer_token(authorization)
        user_info = await asyncio.to_thread(verify_supabase_user_token, bearer)
        user_id = user_info["user_id"]
        user_is_admin = is_admin_email(user_info.get("email"))
        delegated_hub = is_delegated_hub_request(request)
        if delegated_hub:
            if not user_is_admin:
                st = await asyncio.to_thread(HUB_ECONOMY.get_status, user_id, is_admin=False)
                authorize_delegated_hub_use(
                    request,
                    user_id=user_id,
                    feature="mastering",
                    current_used=int((st.get("daily_pass") or {}).get("master_used") or 0),
                    pass_date=str(st.get("kst_date") or ""),
                    detail_msg="통합웹에서 마스터링 일일 패스 또는 미션 조개 승인 후 다시 시도해 주세요.",
                )
        else:
            try:
                await asyncio.to_thread(HUB_ECONOMY.verify_can_use, user_id, "mastering", is_admin=user_is_admin)
            except EconomyError as exc:
                raise exc.to_http() from exc

        try:
            if not user_is_admin:
                DEEP_COACH_GUARD.check_quota(get_client_ip(request), bucket="audio_render")
            if not DEEP_COACH_GUARD.acquire_user_inflight(user_id):
                raise HTTPException(status_code=429, detail="이전 마스터링/분석 작업을 처리 중입니다. 잠시 후 다시 시도해 주세요.")
        except HTTPException as exc:
            if exc.status_code in (429, 503):
                release_delegation_token(request)
            raise

        style_norm = style.strip().lower() if style.strip().lower() in _MASTER_STYLES else "balanced"
        inten_norm = intensity.strip().lower() if intensity.strip().lower() in _MASTER_INTENSITIES else "standard"
        genre_norm = _normalize_master_genre(genre)

        temp_path = None
        cleanup_deferred = False
        work_started = False
        try:
            temp_path = await save_checked_audio_upload(
                file,
                empty_detail="빈 파일은 마스터링할 수 없습니다.",
                unsupported_detail="지원하지 않는 오디오 파일 형식입니다.",
            )

            try:
                audio_bytes, media_type, ext, metrics = await run_audio_job_in_lane(
                    "heavy",
                    render_master_full,
                    temp_path,
                    style_norm,
                    inten_norm,
                    fmt_norm,
                    genre_norm,
                    mix_handoff,
                    cleanup_path=temp_path,
                    inflight_user_id=user_id,
                )
                work_started = True
            except asyncio.CancelledError:
                cleanup_deferred = True
                raise
            except HTTPException as exc:
                if exc.status_code in (429, 503):
                    release_delegation_token(request)
                raise

            if delegated_hub:
                _d_nonce = extract_delegation_nonce(request)
                if _d_nonce and not user_is_admin:
                    await asyncio.to_thread(HUB_ECONOMY.mark_delegated_nonce_completed, user_id, _d_nonce)
                econ = await asyncio.to_thread(HUB_ECONOMY.get_status, user_id, is_admin=user_is_admin)
                deduct = {"shells_spent": 0, "used_source": "hub_delegated", "economy": econ}
            else:
                try:
                    deduct = await asyncio.to_thread(
                        HUB_ECONOMY.consume_feature,
                        user_id,
                        "mastering",
                        is_admin=user_is_admin,
                        record_refund_receipt=False,
                    )
                except EconomyError as exc:
                    raise exc.to_http() from exc
                econ = deduct["economy"]
            tokens_rem = econ.get("mission_shells", 0)
            spent_shells = int(deduct.get("shells_spent") or 0)

            raw_stem = os.path.splitext(os.path.basename(file.filename or "track"))[0]
            safe_ascii = re.sub(r"[^A-Za-z0-9._-]+", "_", raw_stem).strip("_") or "kkiri_track"
            dl_name_ascii = f"{safe_ascii}_KKIRI_MASTER_{style_norm}.{ext}"
            dl_name_utf8 = urllib.parse.quote(f"{raw_stem}_KKIRI_MASTER_{style_norm}.{ext}")
            metrics_b64 = base64.b64encode(json.dumps(metrics, ensure_ascii=False).encode("utf-8")).decode("ascii")

            headers = {
                "Content-Disposition": f'attachment; filename="{dl_name_ascii}"; filename*=UTF-8\'\'{dl_name_utf8}',
                "X-KKIRI-Master-Metrics": metrics_b64,
                "X-KKIRI-Shells-Spent": str(spent_shells),
                "X-KKIRI-Used-Source": str(deduct.get("used_source") or "daily_pass"),
                "X-KKIRI-Tokens-Remaining": "" if tokens_rem is None else str(tokens_rem),
                "Cache-Control": "no-store",
            }
            return Response(content=audio_bytes, media_type=media_type, headers=headers)
        except HTTPException:
            if not work_started:
                release_delegation_token(request)
            raise
        except Exception as e:
            if not work_started:
                release_delegation_token(request)
            print(f"[master_full] 전곡 마스터링 오류: {e}")
            raise HTTPException(status_code=500, detail="전곡 마스터링 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.")
        finally:
            if not cleanup_deferred:
                DEEP_COACH_GUARD.release_user_inflight(user_id)
                if temp_path and os.path.exists(temp_path):
                    try:
                        os.remove(temp_path)
                    except OSError:
                        pass

    @router.post("/api/mix/recipe")
    def mix_recipe_endpoint(payload: MixRecipeRequest, request: Request = None):
        check_predict_quota(get_client_ip(request))
        recipe = build_mix_recipe(
            payload.analysis_payload,
            intensity=payload.intensity,
            file_name=payload.file_name,
        )
        return {"status": "success", "recipe": recipe}

    @router.post("/api/mix/preview")
    async def mix_preview_endpoint(
        request: Request,
        file: UploadFile | None = File(default=None),
        intensity: str = Form("standard"),
        highlight_offset: str = Form(""),
        preview_id: str = Form(""),
        skip_before: str = Form("0"),
        force_preview: str = Form("0"),
        analysis_json: str = Form(""),
        file_name: str = Form(""),
        authorization: str | None = Header(default=None),
    ):
        bearer = extract_bearer_token(authorization)
        if not bearer:
            raise HTTPException(
                status_code=401,
                detail="1트랙 빠른 보정 30초 무료 비교는 로그인 후 이용할 수 있습니다. (보컬+비트 2트랙 믹스는 비로그인도 무제한 무료!)",
            )
        user_info = await asyncio.to_thread(verify_supabase_user_token, bearer)
        user_id = str(user_info["user_id"])
        user_is_admin = is_admin_email(user_info.get("email"))
        _check_master_preview_quota(get_client_ip(request))
        reserved, reserved_remaining = _try_reserve_mix_preview_quota(user_id, user_is_admin)
        if not reserved:
            raise HTTPException(
                status_code=429,
                detail="오늘 1트랙 빠른 보정 30초 무료 체험(일 6회)을 모두 사용했습니다. 내일 0시(KST)에 리셋되며, 보컬+비트 2트랙 믹스는 무제한 무료입니다.",
            )

        inten_norm = _normalize_mix_intensity(intensity)
        pid_clean = preview_id.strip()
        skip_b = skip_before.strip() == "1"
        force_p = str(force_preview or "0").strip().lower() in {"1", "true", "yes"}
        parsed_analysis = _parse_optional_json_dict(analysis_json)
        eff_name = (file.filename if file is not None else "") or file_name.strip() or None

        if pid_clean and file is None:
            quota_refunded = False
            try:
                async with audio_concurrency_slot("dsp_preview"):
                    cached_mix = await asyncio.to_thread(
                        render_mix_preview_from_cache,
                        pid_clean,
                        parsed_analysis,
                        inten_norm,
                        eff_name,
                        skip_b,
                        force_p,
                    )
                if cached_mix is None:
                    quota_refunded = True
                    _refund_mix_preview_quota(user_id, user_is_admin)
                    raise HTTPException(status_code=404, detail="PREVIEW_CACHE_EXPIRED")
                if cached_mix.get("skipped_dsp"):
                    quota_refunded = True
                    remaining = _refund_mix_preview_quota(user_id, user_is_admin)
                else:
                    remaining = reserved_remaining
                return {
                    "status": "success",
                    "intensity": inten_norm,
                    "daily_preview_remaining": remaining,
                    "daily_preview_limit": _MIX_PREVIEW_DAILY_LIMIT,
                    **cached_mix,
                }
            except BaseException as e:
                if not quota_refunded:
                    quota_refunded = True
                    _refund_mix_preview_quota(user_id, user_is_admin)
                if isinstance(e, (HTTPException, asyncio.CancelledError, KeyboardInterrupt, SystemExit)):
                    raise
                print(f"[mix_preview] 캐시 프리뷰 오류: {e}")
                raise HTTPException(status_code=500, detail="AI 믹싱 미리듣기 처리 중 오류가 발생했습니다.")

        if file is None:
            _refund_mix_preview_quota(user_id, user_is_admin)
            raise HTTPException(status_code=400, detail="AI 믹싱할 음원 파일을 업로드해 주세요.")

        parsed_hl = None
        if highlight_offset != "":
            try:
                hl_val = float(highlight_offset)
                if hl_val >= 0.0:
                    parsed_hl = hl_val
            except Exception:
                parsed_hl = None

        temp_path = None
        quota_refunded = False
        try:
            temp_path = await save_checked_audio_upload(
                file,
                empty_detail="빈 파일은 믹싱할 수 없습니다.",
                unsupported_detail="지원하지 않는 오디오 파일 형식입니다.",
            )
            async with audio_concurrency_slot("dsp_preview"):
                preview = await asyncio.to_thread(
                    render_mix_preview,
                    temp_path,
                    parsed_analysis,
                    inten_norm,
                    parsed_hl,
                    30.0,
                    eff_name,
                    skip_b,
                    force_p,
                )
            remaining = (
                _refund_mix_preview_quota(user_id, user_is_admin)
                if preview.get("skipped_dsp")
                else reserved_remaining
            )
            if preview.get("skipped_dsp"):
                quota_refunded = True
            return {
                "status": "success",
                "file_name": file.filename or eff_name or "track.mp3",
                "intensity": inten_norm,
                "daily_preview_remaining": remaining,
                "daily_preview_limit": _MIX_PREVIEW_DAILY_LIMIT,
                **preview,
            }
        except BaseException:
            if not quota_refunded:
                _refund_mix_preview_quota(user_id, user_is_admin)
            raise
        finally:
            if temp_path and os.path.exists(temp_path):
                try:
                    os.remove(temp_path)
                except OSError:
                    pass

    @router.post("/api/mix/render")
    async def mix_render_endpoint(
        request: Request,
        file: UploadFile = File(...),
        intensity: str = Form("standard"),
        output_format: str = Form("wav"),
        for_mastering: str = Form("0"),
        preview_id: str = Form(""),
        analysis_json: str = Form(""),
        authorization: str | None = Header(default=None),
    ):
        bearer = extract_bearer_token(authorization)
        user_info = await asyncio.to_thread(verify_supabase_user_token, bearer)
        user_id = user_info["user_id"]
        user_is_admin = is_admin_email(user_info.get("email"))
        delegated_hub = is_delegated_hub_request(request)
        if delegated_hub:
            if not user_is_admin:
                st = await asyncio.to_thread(HUB_ECONOMY.get_status, user_id, is_admin=False)
                authorize_delegated_hub_use(
                    request,
                    user_id=user_id,
                    feature="ai_mixing",
                    current_used=int((st.get("daily_pass") or {}).get("mix_used") or 0),
                    pass_date=str(st.get("kst_date") or ""),
                    detail_msg="통합웹에서 1트랙 AI 보정 미션 조개 승인 후 다시 시도해 주세요.",
                )
        else:
            try:
                await asyncio.to_thread(HUB_ECONOMY.verify_can_use, user_id, "ai_mixing", is_admin=user_is_admin)
            except EconomyError as exc:
                raise exc.to_http() from exc

        try:
            if not user_is_admin:
                DEEP_COACH_GUARD.check_quota(get_client_ip(request), bucket="audio_render")
            if not DEEP_COACH_GUARD.acquire_user_inflight(user_id):
                raise HTTPException(status_code=429, detail="이전 오디오 렌더링 작업을 처리 중입니다. 잠시 후 다시 시도해 주세요.")
        except HTTPException as exc:
            if exc.status_code in (429, 503):
                release_delegation_token(request)
            raise

        inten_norm = _normalize_mix_intensity(intensity)
        fmt_norm = "wav" if str(output_format).strip().lower() == "wav" else "mp3"
        to_master = str(for_mastering or "0").strip() in {"1", "true", "yes"}
        parsed_analysis = _parse_optional_json_dict(analysis_json)

        temp_path = None
        cleanup_deferred = False
        work_started = False
        try:
            temp_path = await save_checked_audio_upload(
                file,
                empty_detail="빈 파일은 믹싱할 수 없습니다.",
                unsupported_detail="지원하지 않는 오디오 파일 형식입니다.",
            )
            try:
                audio_bytes, media_type, ext, metrics, mix_handoff = await run_audio_job_in_lane(
                    "heavy",
                    render_mix_full,
                    temp_path,
                    parsed_analysis,
                    inten_norm,
                    fmt_norm,
                    to_master,
                    file.filename,
                    preview_id.strip() or None,
                    cleanup_path=temp_path,
                    inflight_user_id=user_id,
                )
                work_started = True
            except asyncio.CancelledError:
                cleanup_deferred = True
                raise
            except HTTPException as exc:
                if exc.status_code in (429, 503):
                    release_delegation_token(request)
                raise

            if delegated_hub:
                _d_nonce = extract_delegation_nonce(request)
                if _d_nonce and not user_is_admin:
                    await asyncio.to_thread(HUB_ECONOMY.mark_delegated_nonce_completed, user_id, _d_nonce)
                econ = await asyncio.to_thread(HUB_ECONOMY.get_status, user_id, is_admin=user_is_admin)
                deduct = {"shells_spent": 0, "used_source": "hub_delegated", "economy": econ}
            else:
                try:
                    deduct = await asyncio.to_thread(
                        HUB_ECONOMY.consume_feature,
                        user_id,
                        "ai_mixing",
                        is_admin=user_is_admin,
                        record_refund_receipt=False,
                    )
                except EconomyError as exc:
                    raise exc.to_http() from exc
                econ = deduct["economy"]
            tokens_rem = econ.get("mission_shells", 0)
            spent_shells = int(deduct.get("shells_spent") or 0)

            raw_stem = os.path.splitext(os.path.basename(file.filename or "track"))[0]
            safe_ascii = re.sub(r"[^A-Za-z0-9._-]+", "_", raw_stem).strip("_") or "kkiri_track"
            dl_name_ascii = f"{safe_ascii}_KKIRI_MIX_{inten_norm}.{ext}"
            dl_name_utf8 = urllib.parse.quote(f"{raw_stem}_KKIRI_MIX_{inten_norm}.{ext}")
            metrics_b64 = base64.b64encode(json.dumps(metrics, ensure_ascii=False).encode("utf-8")).decode("ascii")
            handoff_b64 = base64.b64encode(json.dumps(mix_handoff, ensure_ascii=False).encode("utf-8")).decode("ascii")

            headers = {
                "Content-Disposition": f'attachment; filename="{dl_name_ascii}"; filename*=UTF-8\'\'{dl_name_utf8}',
                "X-KKIRI-Mix-Metrics": metrics_b64,
                "X-KKIRI-Mix-Handoff": handoff_b64,
                "X-KKIRI-Shells-Spent": str(spent_shells),
                "X-KKIRI-Used-Source": str(deduct.get("used_source") or "mission_shells"),
                "X-KKIRI-Tokens-Remaining": "" if tokens_rem is None else str(tokens_rem),
                "Cache-Control": "no-store",
            }
            return Response(content=audio_bytes, media_type=media_type, headers=headers)
        except HTTPException:
            if not work_started:
                release_delegation_token(request)
            raise
        except Exception as e:
            if not work_started:
                release_delegation_token(request)
            print(f"[mix_render] 풀트랙 AI 믹싱 오류: {e}")
            raise HTTPException(status_code=500, detail="AI 믹싱 풀트랙 렌더링 중 오류가 발생했습니다.")
        finally:
            if not cleanup_deferred:
                DEEP_COACH_GUARD.release_user_inflight(user_id)
                if temp_path and os.path.exists(temp_path):
                    try:
                        os.remove(temp_path)
                    except OSError:
                        pass

    @router.post("/api/analyze-rhyme")
    @router.post("/api/check-rhyme")
    def analyze_rhyme_endpoint(payload: RhymeAnalyzeRequest, request: Request = None):
        check_predict_quota(get_client_ip(request))
        try:
            from rhyme_engine import analyze_rhyme_payload

            return analyze_rhyme_payload(
                lyrics=payload.lyrics,
                bpm=payload.bpm,
                genre=payload.genre,
                lang=payload.lang,
            )
        except ValueError as ve:
            raise HTTPException(status_code=400, detail=str(ve))
        except Exception as exc:
            print(f"[analyze_rhyme] 오류: {exc}")
            raise HTTPException(status_code=500, detail="라임 분석 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.")

    return router
