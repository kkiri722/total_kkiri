"""
KKIRI AI v5.0 — Deep Coach Runtime Config, Audio Highlight Slicer & Supabase Shell Guard

Extracted from deep_coach.py to keep coaching prompt/inference and runtime/quota
guard modules cohesive and easy to maintain while preserving all deep_coach exports.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Any

import librosa
import numpy as np
from fastapi import HTTPException
from scipy.io import wavfile

_HERE_DIR = Path(__file__).resolve().parent
_ROOT_DIR = _HERE_DIR.parent

_DAW_LABELS = {
    "universal": "Universal Studio Mastering & Mixing DSP (Parametric EQ, Dynamic EQ, VCA/FET Compressor, Multiband Dynamics, De-Esser, M/S Imager, True-Peak Limiter)",
    "logic": "Logic Pro (Channel EQ, Compressor, Multipressor, ChromaVerb, Adaptive Limiter)",
    "cubase": "Cubase (Frequency 2, VintageCompressor, MultibandCompressor, REVerence, Limiter)",
    "ableton": "Ableton Live (EQ Eight, Glue Compressor, Multiband Dynamics, Reverb, Limiter)",
    "fl": "FL Studio (Fruity Parametric EQ 2, Fruity Limiter, Maximus, Fruity Reeverb 2)",
    "free": "Free Plugins (TDR Nova, LoudMax, OTT, Valhalla Supermassive, Youlean Loudness Meter)",
}

_RESPONSE_SCHEMA = {
    "type": "OBJECT",
    "required": [
        "headline",
        "producer_directing",
        "ear_audit",
        "timecode_notes",
        "release_action",
    ],
    "properties": {
        "headline": {"type": "STRING"},
        "producer_directing": {
            "type": "OBJECT",
            "required": ["title", "moment_sec", "observation", "studio_move"],
            "properties": {
                "title": {"type": "STRING"},
                "moment_sec": {"type": "INTEGER"},
                "observation": {"type": "STRING"},
                "studio_move": {"type": "STRING"},
            },
        },
        "ear_audit": {
            "type": "OBJECT",
            "required": [
                "vocal_tone_and_diction",
                "arrangement_and_groove",
                "hook_memorability",
            ],
            "properties": {
                "vocal_tone_and_diction": {"type": "STRING"},
                "arrangement_and_groove": {"type": "STRING"},
                "hook_memorability": {"type": "STRING"},
            },
        },
        "timecode_notes": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "required": [
                    "clip_sec",
                    "section_label",
                    "tag",
                    "measured_fact",
                    "comment",
                    "action_fix",
                    "ear_check",
                ],
                "properties": {
                    "clip_sec": {"type": "INTEGER"},
                    "section_label": {"type": "STRING"},
                    "tag": {
                        "type": "STRING",
                        "enum": ["KILLING_PART", "MIX_BOTTLENECK", "ARRANGEMENT_TIP"],
                    },
                    "measured_fact": {"type": "STRING"},
                    "comment": {"type": "STRING"},
                    "action_fix": {"type": "STRING"},
                    "ear_check": {"type": "STRING"},
                },
            },
        },
        "release_action": {
            "type": "OBJECT",
            "required": ["mastering_target", "shortform_cut_strategy"],
            "properties": {
                "mastering_target": {"type": "STRING"},
                "shortform_cut_strategy": {"type": "STRING"},
            },
        },
    },
}


def _fmt_sec(sec: float) -> str:
    sec_i = max(0, int(round(sec)))
    return f"{sec_i // 60}:{sec_i % 60:02d}"


def _parse_env_file(path: Path) -> dict[str, str]:
    parsed: dict[str, str] = {}
    if not path.exists():
        return parsed
    with open(path, "r", encoding="utf-8-sig", errors="ignore") as f:
        for raw_line in f:
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            key = k.strip()
            if key.startswith("export "):
                key = key[7:].strip()
            if key:
                parsed[key] = v.strip().strip('"').strip("'")
    return parsed


def _load_runtime_config() -> dict[str, str]:
    """Safely load API/Supabase runtime configuration without exposing secrets."""
    backend_env = _parse_env_file(_HERE_DIR / ".env")
    hub_backend_env = _parse_env_file(_ROOT_DIR / "backend" / ".env")
    frontend_env = _parse_env_file(_ROOT_DIR / "frontend" / ".env")

    def _pick(*keys: str) -> str:
        for k in keys:
            val = (
                os.environ.get(k)
                or backend_env.get(k)
                or hub_backend_env.get(k)
                or frontend_env.get(k)
            )
            if val:
                return val.strip()
        return ""

    return {
        "gemini_api_key": _pick("GEMINI_API_KEY", "GOOGLE_API_KEY"),
        "gemini_audio_model": _pick("GEMINI_AUDIO_MODEL") or "gemini-helium",
        "openai_api_key": _pick("OPENAI_API_KEY"),
        "openai_audio_model": _pick("OPENAI_AUDIO_MODEL") or "gpt-audio-1.5",
        "supabase_url": (
            _pick("SUPABASE_URL", "VITE_SUPABASE_URL")
            or "https://jinythhqgbrklnbabklx.supabase.co"
        ).rstrip("/"),
        "supabase_anon_key": (
            _pick("SUPABASE_ANON_KEY", "VITE_SUPABASE_ANON_KEY")
            or "sb_publishable_5HKAt-NGu7RufucCGEEbLw_A-cblrIq"
        ),
    }


def _resolve_ffmpeg_binary() -> str:
    """Locate ffmpeg on PATH, refreshing Windows registry PATH or WinGet packages if needed."""
    env_bin = os.environ.get("FFMPEG_BIN", "").strip()
    if env_bin and os.path.isfile(env_bin):
        return env_bin

    found = shutil.which("ffmpeg")
    if found:
        return found

    if os.name == "nt":
        candidate_dirs: list[str] = []
        try:
            import winreg

            for root, subkey in (
                (winreg.HKEY_CURRENT_USER, r"Environment"),
                (winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
            ):
                try:
                    with winreg.OpenKey(root, subkey) as key:
                        raw_path, _ = winreg.QueryValueEx(key, "Path")
                        for entry in str(raw_path).split(os.pathsep):
                            expanded = os.path.expandvars(entry.strip())
                            if expanded and os.path.isdir(expanded):
                                candidate_dirs.append(expanded)
                except OSError:
                    continue
        except ImportError:
            pass

        local_appdata = os.environ.get("LOCALAPPDATA", "")
        if local_appdata:
            winget_pkgs = Path(local_appdata) / "Microsoft" / "WinGet" / "Packages"
            if winget_pkgs.is_dir():
                for exe in winget_pkgs.glob("Gyan.FFmpeg*/*/bin/ffmpeg.exe"):
                    candidate_dirs.append(str(exe.parent))

        if candidate_dirs:
            cur_parts = os.environ.get("PATH", "").split(os.pathsep)
            cur_norm = {os.path.normcase(p) for p in cur_parts if p}
            added = [d for d in candidate_dirs if os.path.normcase(d) not in cur_norm]
            if added:
                os.environ["PATH"] = os.pathsep.join([*cur_parts, *added])
            found = shutil.which("ffmpeg")
            if found:
                return found

    raise RuntimeError("ffmpeg binary is not available on PATH")


try:
    _resolve_ffmpeg_binary()
except RuntimeError:
    pass


def slice_highlight_mp3_bytes(
    source_audio_path: str | Path | None = None,
    highlight_offset: float = 0.0,
    y_full_48k: np.ndarray | None = None,
    clip_seconds: float = 36.0,
    sample_rate: int = 24000,
    bitrate: str = "96k",
) -> tuple[bytes, float]:
    """
    Slice up to clip_seconds audio from file path (fast direct ffmpeg on ASCII paths)
    or in-memory 48kHz array, encode to stereo MP3, and clean up temp files.
    """
    ffmpeg_bin = _resolve_ffmpeg_binary()
    sr_str = str(int(sample_rate))
    br_str = str(bitrate)

    # Fast zero-RAM path when source_audio_path is ASCII (e.g. FastAPI NamedTemporaryFile)
    if y_full_48k is None and source_audio_path is not None:
        src_str = str(source_audio_path)
        if src_str.isascii() and os.path.exists(src_str):
            fast_mp3_path = None
            try:
                with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as mf:
                    fast_mp3_path = mf.name
                proc = subprocess.run(
                    [
                        ffmpeg_bin,
                        "-y",
                        "-v",
                        "error",
                        "-ss",
                        f"{max(0.0, float(highlight_offset)):.2f}",
                        "-t",
                        f"{float(clip_seconds):.2f}",
                        "-i",
                        src_str,
                        "-vn",
                        "-ac",
                        "2",
                        "-ar",
                        sr_str,
                        "-b:a",
                        br_str,
                        fast_mp3_path,
                    ],
                    capture_output=True,
                    text=True,
                    timeout=45,
                )
                if proc.returncode == 0 and os.path.exists(fast_mp3_path):
                    with open(fast_mp3_path, "rb") as f:
                        fast_bytes = f.read()
                    if fast_bytes:
                        try:
                            actual_fast_dur = round(float(librosa.get_duration(path=fast_mp3_path)), 2)
                        except Exception:
                            actual_fast_dur = round(float(clip_seconds), 2)
                        if actual_fast_dur >= 1.5:
                            return fast_bytes, actual_fast_dur
            except Exception:
                pass
            finally:
                if fast_mp3_path and os.path.exists(fast_mp3_path):
                    try:
                        os.remove(fast_mp3_path)
                    except OSError:
                        pass

    if y_full_48k is None:
        if source_audio_path is None:
            raise ValueError("Either source_audio_path or y_full_48k must be provided")
        y_loaded, _ = librosa.load(
            str(source_audio_path),
            sr=48000,
            mono=False,
            offset=max(0.0, float(highlight_offset)),
            duration=float(clip_seconds),
        )
        y_hl = np.asarray(y_loaded, dtype=np.float32)
        if y_hl.ndim == 1:
            y_hl = np.vstack([y_hl, y_hl])
        elif y_hl.shape[0] == 1:
            y_hl = np.vstack([y_hl[0], y_hl[0]])
        elif y_hl.shape[0] > 2:
            y_hl = y_hl[:2, :]
    else:
        arr = np.asarray(y_full_48k, dtype=np.float32)
        if arr.ndim == 1:
            arr = np.vstack([arr, arr])
        elif arr.shape[0] == 1:
            arr = np.vstack([arr[0], arr[0]])
        elif arr.shape[0] > 2:
            arr = arr[:2, :]
        n_samples = arr.shape[-1]
        s48 = max(0, int(round(highlight_offset * 48000)))
        e48 = min(n_samples, s48 + int(round(clip_seconds * 48000)))
        y_hl = arr[:, s48:e48]
        if y_hl.shape[-1] < 48000 * 2:
            y_hl = arr[:, : min(n_samples, int(round(clip_seconds * 48000)))]

    actual_dur = round(float(y_hl.shape[-1]) / 48000.0, 2)
    pcm_i16 = np.clip(y_hl.T, -1.0, 1.0)
    pcm_i16 = (pcm_i16 * 32767.0).astype(np.int16)

    wav_path = None
    mp3_path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as wf:
            wav_path = wf.name
        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as mf:
            mp3_path = mf.name

        wavfile.write(wav_path, 48000, pcm_i16)
        proc = subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-v",
                "error",
                "-i",
                wav_path,
                "-vn",
                "-ac",
                "2",
                "-ar",
                sr_str,
                "-b:a",
                br_str,
                mp3_path,
            ],
            capture_output=True,
            text=True,
            timeout=45,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"ffmpeg encode failed: {proc.stderr.strip()}")

        with open(mp3_path, "rb") as f:
            mp3_bytes = f.read()
        if not mp3_bytes:
            raise RuntimeError("ffmpeg produced empty mp3 output")
        return mp3_bytes, actual_dur
    finally:
        for p in (wav_path, mp3_path):
            if p and os.path.exists(p):
                try:
                    os.remove(p)
                except OSError:
                    pass


def encode_full_track_mp3_bytes(
    source_audio_path: str | Path | None = None,
    y_full_48k: np.ndarray | None = None,
    max_seconds: float = 240.0,
    sample_rate: int = 22050,
    bitrate: str = "56k",
) -> tuple[bytes, float]:
    """Encode full song from 0:00 (up to 240s cap) to lightweight 22.05kHz stereo 56kbps MP3."""
    return slice_highlight_mp3_bytes(
        source_audio_path=source_audio_path,
        highlight_offset=0.0,
        y_full_48k=y_full_48k,
        clip_seconds=max_seconds,
        sample_rate=sample_rate,
        bitrate=bitrate,
    )


class SupabaseShellGuard:
    """Server-side JWT verification, per-user concurrency lock, IP/day limits & shell deduction."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._inflight_users: set[str] = set()
        self._buckets: dict[str, dict[str, Any]] = {}

    def check_quota(self, ip: str, bucket: str = "deep_coach") -> None:
        bucket_k = str(bucket or "deep_coach").strip().lower()
        if bucket_k == "audio_render":
            per_ip_hr = int(os.environ.get("AUDIO_RENDER_LIMIT_PER_IP_HOUR", "40"))
            per_day = int(os.environ.get("AUDIO_RENDER_LIMIT_PER_DAY", "800"))
            day_msg = "금일 오디오 렌더링 서버 한도가 모두 소진되었습니다. 내일 다시 이용해 주세요."
            hr_msg = f"시간당 오디오 렌더링 요청 한도({per_ip_hr}회)를 초과했습니다. 잠시 후 다시 시도해 주세요."
        else:
            bucket_k = "deep_coach"
            per_ip_hr = int(os.environ.get("DEEP_COACH_LIMIT_PER_IP_HOUR", "20"))
            per_day = int(os.environ.get("DEEP_COACH_LIMIT_PER_DAY", "400"))
            day_msg = "금일 정밀 AI 청음 코칭 서버 한도가 모두 소진되었습니다. 내일 다시 이용해 주세요."
            hr_msg = f"시간당 정밀 코칭 요청 한도({per_ip_hr}회)를 초과했습니다. 잠시 후 다시 시도해 주세요."

        now = time.time()
        today = datetime.now().strftime("%Y-%m-%d")
        with self._lock:
            state = self._buckets.setdefault(
                bucket_k, {"ip_log": {}, "day_count": {"day": "", "n": 0}}
            )
            day_count = state["day_count"]
            ip_log: dict[str, list[float]] = state["ip_log"]

            if day_count["day"] != today:
                day_count["day"] = today
                day_count["n"] = 0
            if per_day > 0 and day_count["n"] >= per_day:
                raise HTTPException(status_code=429, detail=day_msg)

            recent = [t for t in ip_log.get(ip, []) if now - t < 3600.0]
            if per_ip_hr > 0 and len(recent) >= per_ip_hr:
                raise HTTPException(status_code=429, detail=hr_msg)

            recent.append(now)
            ip_log[ip] = recent
            if len(ip_log) > 5000:
                for k in [k for k, v in ip_log.items() if not v or now - v[-1] >= 3600.0]:
                    ip_log.pop(k, None)
            day_count["n"] += 1

    def acquire_user_inflight(self, user_id: str) -> bool:
        with self._lock:
            if user_id in self._inflight_users:
                return False
            self._inflight_users.add(user_id)
            return True

    def release_user_inflight(self, user_id: str) -> None:
        with self._lock:
            self._inflight_users.discard(user_id)

    def _supabase_request(
        self,
        path: str,
        bearer_token: str,
        method: str = "GET",
        payload: dict[str, Any] | None = None,
    ) -> Any:
        cfg = _load_runtime_config()
        sb_url = cfg["supabase_url"]
        sb_key = cfg["supabase_anon_key"]
        if not sb_url or not sb_key:
            raise HTTPException(status_code=500, detail="Supabase server configuration missing")

        url = f"{sb_url}{path}"
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = {
            "apikey": sb_key,
            "Authorization": f"Bearer {bearer_token}",
            "Content-Type": "application/json",
        }
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=12) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 403):
                raise HTTPException(status_code=401, detail="로그인이 필요하거나 세션이 만료되었습니다.") from e
            raise HTTPException(status_code=502, detail=f"Supabase verification error (HTTP {e.code})") from e
        except Exception as e:
            raise HTTPException(status_code=502, detail="인증 서버 연결 중 오류가 발생했습니다.") from e

    def verify_user_and_balance(self, bearer_token: str, required_shells: int = 3) -> dict[str, Any]:
        if not bearer_token or bearer_token.count(".") != 2:
            raise HTTPException(status_code=401, detail="로그인이 필요한 기능입니다.")

        try:
            rows = self._supabase_request(
                "/rest/v1/user_wallets?select=user_id,tokens,billing_blocked&limit=1",
                bearer_token=bearer_token,
                method="GET",
            )
        except HTTPException as exc:
            # Backward compatibility before billing_blocked column migration runs
            if exc.status_code != 401:
                raise
            rows = self._supabase_request(
                "/rest/v1/user_wallets?select=user_id,tokens&limit=1",
                bearer_token=bearer_token,
                method="GET",
            )

        if not isinstance(rows, list) or len(rows) == 0:
            raise HTTPException(status_code=401, detail="유효한 사용자 지갑을 찾을 수 없습니다.")

        wallet = rows[0]
        if bool(wallet.get("billing_blocked", False)):
            raise HTTPException(
                status_code=403,
                detail="부정 환불 이력으로 서비스 이용이 제한된 계정입니다. 1:1 고객센터에 문의해 주세요.",
            )

        tokens = int(wallet.get("tokens") or 0)
        if tokens < required_shells:
            raise HTTPException(
                status_code=402,
                detail=f"조개가 부족합니다. (필요: {required_shells}개, 보유: {tokens}개)",
            )
        return {"user_id": str(wallet["user_id"]), "tokens": tokens}

    def consume_user_shells(
        self,
        bearer_token: str,
        cost: int = 3,
        feature: str = "studio_feature",
        meta: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "p_cost": int(cost),
            "p_feature": str(feature or "studio_feature")[:64],
            "p_meta": meta,
        }
        try:
            res = self._supabase_request(
                "/rest/v1/rpc/consume_shells",
                bearer_token=bearer_token,
                method="POST",
                payload=payload,
            )
        except HTTPException as exc:
            # Fallback to legacy 1-arg RPC signature before SQL migration runs
            if exc.status_code not in (400, 401, 502):
                raise
            res = self._supabase_request(
                "/rest/v1/rpc/consume_shells",
                bearer_token=bearer_token,
                method="POST",
                payload={"p_cost": int(cost)},
            )

        if isinstance(res, dict) and res.get("blocked"):
            raise HTTPException(
                status_code=403,
                detail=str(res.get("message") or "부정 환불 이력으로 서비스 이용이 제한된 계정입니다."),
            )
        if not isinstance(res, dict) or not res.get("ok"):
            tokens = int(res.get("tokens", 0)) if isinstance(res, dict) else 0
            raise HTTPException(
                status_code=402,
                detail=f"조개 차감 실패 (보유: {tokens}개)",
            )
        return res

    def reward_daily_analysis_shell(
        self,
        bearer_token: str,
        device_hash: str | None = None,
        ip_hash: str | None = None,
    ) -> dict[str, Any] | None:
        """Best-effort launch (+6) or daily (+1) shell gift after single track analysis."""
        clean = (bearer_token or "").strip()
        if not clean or clean.count(".") != 2:
            return None
        payload = {
            "p_device_hash": device_hash or None,
            "p_ip_hash": ip_hash or None,
        }
        try:
            try:
                res = self._supabase_request(
                    "/rest/v1/rpc/reward_daily_analysis_shell",
                    bearer_token=clean,
                    method="POST",
                    payload=payload,
                )
            except HTTPException as exc:
                # Fallback to legacy 0-arg RPC signature before SQL migration runs
                if exc.status_code not in (400, 404):
                    raise
                res = self._supabase_request(
                    "/rest/v1/rpc/reward_daily_analysis_shell",
                    bearer_token=clean,
                    method="POST",
                    payload={},
                )
            if isinstance(res, dict) and "tokens" in res:
                awarded = bool(res.get("awarded", False))
                return {
                    "awarded": awarded,
                    "tokens": int(res.get("tokens") or 0),
                    "shells_added": int(res.get("shells_added") or (1 if awarded else 0)),
                    "launch_bonus_awarded": bool(res.get("launch_bonus_awarded", False)),
                }
        except Exception as exc:
            print(f"[daily_analysis_reward] skipped: {exc}")
        return None
