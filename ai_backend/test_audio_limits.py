"""Unit tests for backend audio duration limits (server protection <= 6 minutes)."""

import io
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import soundfile as sf
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import runtime  # noqa: E402
from routers import studio  # noqa: E402


def _make_wav_bytes(seconds: float, sr: int = 8000) -> bytes:
    buf = io.BytesIO()
    samples = np.zeros(int(round(seconds * sr)), dtype=np.float32)
    sf.write(buf, samples, sr, format="WAV", subtype="PCM_16")
    return buf.getvalue()


class AudioLimitTests(unittest.TestCase):
    def test_default_duration_limit_is_6_minutes(self):
        self.assertEqual(runtime.MAX_AUDIO_DURATION_SEC, 360.0)

    def test_validate_audio_duration_allows_short_and_rejects_over_limit(self):
        with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as f:
            tmp_path = f.name
        try:
            with sf.SoundFile(tmp_path, "w", samplerate=8000, channels=1, subtype="PCM_16") as wf:
                wf.write(np.zeros(8000 * 3, dtype=np.float32))

            dur = runtime.validate_audio_duration(tmp_path, max_duration_sec=360.0)
            self.assertAlmostEqual(dur, 3.0, places=2)

            with patch.object(runtime, "probe_audio_duration_sec", return_value=362.0):
                with self.assertRaises(HTTPException) as ctx:
                    runtime.validate_audio_duration(tmp_path, max_duration_sec=360.0)
                self.assertEqual(ctx.exception.status_code, 400)
                self.assertIn("6분", ctx.exception.detail)
                self.assertIn("6:02", ctx.exception.detail)
        finally:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)

    def test_master_preview_rejects_over_6_minutes_before_heavy_dsp(self):
        app = FastAPI()
        app.include_router(studio.build_studio_router(lambda *args, **kwargs: None))
        client = TestClient(app)

        wav_bytes = _make_wav_bytes(seconds=2.0)
        with patch.object(runtime, "probe_audio_duration_sec", return_value=420.0), patch.object(
            studio, "render_master_preview"
        ) as mock_render:
            resp = client.post(
                "/api/master-preview",
                files={"file": ("long_mix.wav", wav_bytes, "audio/wav")},
                data={"style": "balanced", "intensity": "standard"},
            )

        self.assertEqual(resp.status_code, 400)
        self.assertIn("6분", resp.json()["detail"])
        mock_render.assert_not_called()

    def test_master_full_rejects_over_6_minutes_without_deducting_shells(self):
        app = FastAPI()
        app.include_router(studio.build_studio_router(lambda *args, **kwargs: None))
        client = TestClient(app)

        wav_bytes = _make_wav_bytes(seconds=2.0)
        with patch.object(
            studio,
            "verify_supabase_user_token",
            return_value={"user_id": "u-dur", "email": "user@example.com"},
        ), patch.object(
            studio.HUB_ECONOMY,
            "verify_can_use",
            return_value={"mission_shells": 20},
        ), patch.object(runtime.DEEP_COACH_GUARD, "check_quota"), patch.object(
            runtime.DEEP_COACH_GUARD, "acquire_user_inflight", return_value=True
        ), patch.object(runtime.DEEP_COACH_GUARD, "release_user_inflight") as mock_release, patch.object(
            studio.HUB_ECONOMY, "consume_feature"
        ) as mock_consume, patch.object(
            runtime, "probe_audio_duration_sec", return_value=365.0
        ), patch.object(
            studio, "render_master_full"
        ) as mock_render:
            resp = client.post(
                "/api/master-full",
                headers={"Authorization": "Bearer tok"},
                files={"file": ("long_mix.wav", wav_bytes, "audio/wav")},
                data={"style": "balanced", "intensity": "standard", "output_format": "mp3"},
            )

        self.assertEqual(resp.status_code, 400)
        self.assertIn("6분", resp.json()["detail"])
        mock_render.assert_not_called()
        mock_consume.assert_not_called()
        mock_release.assert_called_once_with("u-dur")

    def test_upload_limit_supports_24bit_wav_handoff_and_dsp_preview_lane_exists(self):
        self.assertEqual(runtime.MAX_AUDIO_BYTES, 80 * 1024 * 1024)
        self.assertIn("dsp_preview", runtime._LANE_CONFIGS)
        _, slots, _, _ = runtime._LANE_CONFIGS["dsp_preview"]
        self.assertGreaterEqual(slots, 4)

    def test_shell_guard_separates_deep_coach_and_audio_render_buckets(self):
        from deep_coach import SupabaseShellGuard

        guard = SupabaseShellGuard()
        with patch.dict(
            os.environ,
            {
                "DEEP_COACH_LIMIT_PER_IP_HOUR": "2",
                "DEEP_COACH_LIMIT_PER_DAY": "50",
                "AUDIO_RENDER_LIMIT_PER_IP_HOUR": "3",
                "AUDIO_RENDER_LIMIT_PER_DAY": "50",
            },
            clear=False,
        ):
            guard.check_quota("1.2.3.4", bucket="deep_coach")
            guard.check_quota("1.2.3.4", bucket="deep_coach")
            with self.assertRaises(HTTPException) as ctx_dc:
                guard.check_quota("1.2.3.4", bucket="deep_coach")
            self.assertEqual(ctx_dc.exception.status_code, 429)
            self.assertIn("정밀 코칭", ctx_dc.exception.detail)

            # Separate bucket: audio_render must still have its full allowance
            guard.check_quota("1.2.3.4", bucket="audio_render")
            guard.check_quota("1.2.3.4", bucket="audio_render")
            guard.check_quota("1.2.3.4", bucket="audio_render")
            with self.assertRaises(HTTPException) as ctx_ar:
                guard.check_quota("1.2.3.4", bucket="audio_render")
            self.assertEqual(ctx_ar.exception.status_code, 429)
            self.assertIn("오디오 렌더링", ctx_ar.exception.detail)

    def test_master_full_admin_bypasses_ip_quota_check(self):
        app = FastAPI()
        app.include_router(studio.build_studio_router(lambda *args, **kwargs: None))
        client = TestClient(app)

        wav_bytes = _make_wav_bytes(seconds=2.0)
        with patch.object(
            studio,
            "verify_supabase_user_token",
            return_value={"user_id": "u-admin", "email": "admin@example.com"},
        ), patch.object(
            studio,
            "is_admin_email",
            return_value=True,
        ), patch.object(
            runtime.DEEP_COACH_GUARD,
            "check_quota",
            side_effect=AssertionError("admin must bypass check_quota"),
        ), patch.object(
            runtime.DEEP_COACH_GUARD,
            "acquire_user_inflight",
            return_value=True,
        ), patch.object(
            runtime.DEEP_COACH_GUARD,
            "release_user_inflight",
        ), patch.object(
            runtime,
            "probe_audio_duration_sec",
            return_value=10.0,
        ), patch.object(
            studio,
            "render_master_full",
            return_value=(b"MP3DATA", "audio/mpeg", "mp3", {"lufs": -10.0}),
        ):
            resp = client.post(
                "/api/master-full",
                headers={"Authorization": "Bearer tok"},
                files={"file": ("admin_mix.wav", wav_bytes, "audio/wav")},
                data={"style": "balanced", "intensity": "standard", "output_format": "mp3"},
            )
        self.assertEqual(resp.status_code, 200)

    def test_save_checked_audio_upload_deletes_temp_file_on_cancelled_error(self):
        import asyncio

        created_paths = []
        orig_ntf = runtime.tempfile.NamedTemporaryFile

        def _tracking_ntf(*args, **kwargs):
            tmp = orig_ntf(*args, **kwargs)
            created_paths.append(tmp.name)
            return tmp

        class _CancellingUpload:
            filename = "demo.wav"

            def __init__(self):
                self._calls = 0

            async def read(self, _size=-1):
                self._calls += 1
                if self._calls == 1:
                    return b"RIFF0000WAVE"
                raise asyncio.CancelledError("client disconnected")

        async def _run():
            with patch.object(runtime.tempfile, "NamedTemporaryFile", side_effect=_tracking_ntf):
                await runtime.save_checked_audio_upload(_CancellingUpload())

        with self.assertRaises(asyncio.CancelledError):
            asyncio.run(_run())

        self.assertEqual(len(created_paths), 1)
        self.assertFalse(os.path.exists(created_paths[0]))

    def test_evict_preview_clip_removes_cached_entry_immediately(self):
        import mastering_engine

        pid = "test-non-music-evict-id"
        with mastering_engine._PREVIEW_CACHE_LOCK:
            mastering_engine._PREVIEW_CLIP_CACHE[pid] = {"pcm": b"dummy"}
        try:
            self.assertTrue(mastering_engine.evict_preview_clip(pid))
            self.assertFalse(mastering_engine.evict_preview_clip(pid))
            with mastering_engine._PREVIEW_CACHE_LOCK:
                self.assertNotIn(pid, mastering_engine._PREVIEW_CLIP_CACHE)
        finally:
            with mastering_engine._PREVIEW_CACHE_LOCK:
                mastering_engine._PREVIEW_CLIP_CACHE.pop(pid, None)


if __name__ == "__main__":
    unittest.main()
