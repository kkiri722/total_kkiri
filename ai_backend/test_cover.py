"""Unit tests for KKIRI AI Album Cover Studio router (backend/routers/cover.py)."""

import base64
import io
import json
import sys
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import patch

from PIL import Image

_BACKEND_DIR = Path(__file__).resolve().parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from routers import cover  # noqa: E402


class CoverTests(unittest.TestCase):
    def test_build_prompts_respects_style_and_user_across_all_variants(self):
        pal, variants = cover._build_prompts(
            genre="k-pop",
            valence=0.72,
            energy=0.81,
            acousticness=0.15,
            tempo=128.0,
            user_prompt="비오는 새벽 네온사인",
            art_style="analog_film",
            title="Midnight Chrome",
            artist="KKIRI",
            typography=True,
            market="kr",
        )
        self.assertIn("colors", pal)
        self.assertEqual([v["id"] for v in variants], ["A", "B", "C"])
        for v in variants:
            p = v["prompt"]
            self.assertIn("Kodak Portra 400", p)
            self.assertIn("rainy", p)
            self.assertIn("neon signs", p)
            self.assertNotIn("BPM", p)
            self.assertIn("Absolutely no text", p)
            self.assertIn("Clean, uncluttered".lower(), p.lower())

    def test_direct_cover_prompts_with_gemini_parses_sanitizes_and_guards(self):
        fake_response = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "text": json.dumps(
                                    {
                                        "A": "Commercial hero still life of chrome headphones beside BTS poster and blood light reflections on dark obsidian glass.",
                                        "B": "Rain-soaked Seoul subway window at dawn, warm bokeh streetlamps and cinematic Kodak film grain atmosphere with dramatic shadows.",
                                        "C": "Sculptural translucent liquid-metal cassette suspended in soft cyan studio rim lighting against deep charcoal void.",
                                    }
                                )
                            }
                        ]
                    }
                }
            ]
        }

        captured_urls = []

        def fake_http_json(url, payload, headers, timeout=45):
            captured_urls.append((url, payload))
            return fake_response

        with patch.object(cover, "_http_json", side_effect=fake_http_json):
            res = cover._direct_cover_prompts_with_gemini(
                "fake-gemini-key",
                genre="r-n-b",
                valence=0.35,
                energy=0.55,
                acousticness=0.30,
                tempo=92.0,
                user_prompt="비 오는 새벽 지하철 창밖",
                art_style="analog_film",
                title="새벽 감성",
                artist="뉴진스",
                typography=True,
                market="kr",
                pal={"hue": "cool melancholic", "signature_colors": ["#1e3a8a"]},
            )

        self.assertIsNotNone(res)
        self.assertEqual(set(res.keys()), {"A"})
        self.assertTrue(captured_urls[0][0].endswith("gemini-helium:generateContent"))
        self.assertEqual(
            captured_urls[0][1]["generationConfig"]["thinkingConfig"]["thinkingLevel"],
            "MINIMAL",
        )
        self.assertNotIn("BTS", res["A"])
        self.assertIn("contemporary music icon", res["A"])
        self.assertNotIn("blood", res["A"].lower())
        self.assertIn("red light", res["A"])
        for val in res.values():
            self.assertIn("Absolutely no text", val)

    def test_direct_cover_prompts_preserves_long_prompt_without_360_truncation(self):
        long_prompt = (
            "Cinematic 35mm medium-format film photograph of a quiet coastal bus shelter at dusk, "
            "weathered concrete walls textured with subtle sea mist and damp moss, warm sodium streetlamp "
            "glowing softly across a wet wooden bench holding a single folded cream canvas tote bag, "
            "distant slate-blue horizon fading into muted coral twilight clouds, authentic Kodak Portra 400 grain, "
            "shallow depth of field focusing sharply on water droplets along the bench edge, poetic solitary framing "
            "with generous sky breathing room and refined editorial color contrast, balanced square composition."
        )
        self.assertGreater(len(long_prompt), 480)
        fake_response = {
            "candidates": [
                {"content": {"parts": [{"text": json.dumps({"A": long_prompt})}]}}
            ]
        }
        with patch.object(cover, "_http_json", return_value=fake_response):
            res = cover._direct_cover_prompts_with_gemini(
                "fake-gemini-key",
                genre="k-pop",
                valence=0.5,
                energy=0.6,
                acousticness=0.25,
                tempo=118.0,
                user_prompt="",
                art_style="auto",
                title="Dusk Stop",
                artist="KKIRI",
                typography=False,
                market="kr",
                pal={"hue": "balanced twilight", "signature_colors": ["#1e3a8a"]},
            )
        self.assertIsNotNone(res)
        self.assertIn("balanced square composition.", res["A"])
        self.assertGreater(len(res["A"]), 550)

    def test_direct_cover_prompts_with_gemini_falls_back_on_failure(self):
        with (
            patch.dict("os.environ", {"ANTHROPIC_API_KEY": ""}, clear=False),
            patch.object(cover, "_http_json", side_effect=RuntimeError("network timeout")),
        ):
            res = cover._direct_cover_prompts_with_gemini(
                "fake-gemini-key",
                genre="pop",
                valence=0.6,
                energy=0.6,
                acousticness=0.2,
                tempo=115.0,
                user_prompt="밤하늘",
                art_style="y2k_chrome",
                title="Night",
                artist="KKIRI",
                typography=False,
                market="global",
                pal={"hue": "balanced twilight"},
            )
        self.assertIsNone(res)

    def test_generate_real_image_google_sends_aspect_ratio_and_retries_on_400(self):
        img = Image.new("RGB", (64, 64), color=(20, 200, 120))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        b64_png = base64.b64encode(buf.getvalue()).decode("ascii")

        calls = []

        def fake_http_json(url, payload, headers, timeout=45):
            calls.append(payload)
            if len(calls) == 1:
                raise urllib.error.HTTPError(
                    url, 400, "Bad Request", None, io.BytesIO(b"imageConfig not supported")
                )
            return {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"inlineData": {"mimeType": "image/png", "data": b64_png}}
                            ]
                        }
                    }
                ]
            }

        with patch.object(cover, "_http_json", side_effect=fake_http_json):
            uri = cover._generate_real_image("google", "fake-key", "A sculptural chrome sphere")

        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0]["generationConfig"]["imageConfig"]["aspectRatio"], "1:1")
        self.assertNotIn("imageConfig", calls[1]["generationConfig"])
        self.assertTrue(uri.startswith("data:image/jpeg;base64,"))

    def test_encode_compact_image_uri_returns_jpeg_data_uri_with_ai_xmp(self):
        img = Image.new("RGBA", (32, 32), color=(255, 80, 140, 200))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        uri = cover._encode_compact_image_uri(buf.getvalue(), "image/png")
        self.assertTrue(uri.startswith("data:image/jpeg;base64,"))
        decoded = base64.b64decode(uri.split(",", 1)[1])
        with Image.open(io.BytesIO(decoded)) as out_img:
            self.assertEqual(out_img.format, "JPEG")
            self.assertEqual(out_img.size, (32, 32))
            xmp_bytes = out_img.info.get("xmp")
            self.assertIsNotNone(xmp_bytes)
            self.assertIn(b"trainedAlgorithmicMedia", xmp_bytes)

    def test_generate_cover_calls_image_api_once_in_single_master_mode(self):
        gen_calls = []

        def fake_gen(provider, key, prompt):
            gen_calls.append((provider, prompt))
            return "data:image/jpeg;base64,AAAA"

        with (
            patch.object(cover, "extract_bearer_token", return_value="tok"),
            patch.object(
                cover,
                "verify_supabase_user_token",
                return_value={"user_id": "u1", "email": "user@example.com"},
            ),
            patch.object(cover.HUB_ECONOMY, "verify_can_use", return_value={"mission_shells": 20}),
            patch.object(cover.DEEP_COACH_GUARD, "acquire_user_inflight", return_value=True),
            patch.object(cover.DEEP_COACH_GUARD, "release_user_inflight"),
            patch.object(
                cover.HUB_ECONOMY,
                "consume_feature",
                return_value={
                    "economy": {"mission_shells": 15},
                    "shells_spent": 5,
                    "used_source": "mission_shells",
                },
            ),
            patch.object(cover, "ensure_monthly_chart_fresh"),
            patch.object(cover, "_resolve_image_provider", return_value=("google", "fake-key")),
            patch.object(cover, "_direct_cover_prompts_with_gemini", return_value=None),
            patch.object(cover, "_check_cover_quota"),
            patch.object(cover, "_generate_real_image", side_effect=fake_gen),
        ):
            res = cover.generate_cover(
                request=None,
                genre="k-pop",
                valence=0.6,
                energy=0.7,
                acousticness=0.2,
                tempo=120.0,
                album_title="Test",
                artist_name="KKIRI",
                include_typography=True,
                user_prompt="",
                art_style="y2k_chrome",
                market="kr",
                authorization="Bearer tok",
            )

        self.assertEqual(len(gen_calls), 1)
        self.assertEqual(res["edition_mode"], "single_master")
        self.assertTrue(res["ai_metadata_embedded"])
        self.assertIn("image_model", res)
        self.assertEqual(len(res["covers"]), 1)
        self.assertEqual(res["covers"][0]["id"], "A")
        self.assertIn("model", res["covers"][0])

    def test_auto_art_style_uses_chart_palette_and_auto_direction(self):
        fake_trend = {"colors": [("#112233", 0.5), ("#445566", 0.3), ("#778899", 0.2)], "n": 400, "brightness": 0.4, "saturation": 0.35}
        with patch.object(cover, "_get_genre_trend", return_value=fake_trend):
            pal, variants = cover._build_prompts(
                genre="r-n-b",
                valence=0.45,
                energy=0.52,
                acousticness=0.4,
                tempo=94.0,
                user_prompt="새벽 골목길 가로등",
                art_style="auto",
                title="Dawn",
                artist="KKIRI",
                typography=True,
                market="kr",
            )
        self.assertEqual(pal["colors"], ["#112233", "#445566", "#778899"])
        prompt_a = variants[0]["prompt"]
        self.assertNotIn("Kodak Portra 400", prompt_a)
        self.assertNotIn("sculptural liquid-metal 3D chrome", prompt_a)

        captured_payloads = []
        fake_resp = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "text": json.dumps(
                                    {"A": "Warm candid editorial twilight photograph of an empty misty Seoul alley glowing beneath amber streetlamps."}
                                )
                            }
                        ]
                    }
                }
            ]
        }

        def fake_http(url, payload, headers, timeout=45):
            captured_payloads.append(payload)
            return fake_resp

        with patch.object(cover, "_http_json", side_effect=fake_http):
            directed = cover._direct_cover_prompts_with_gemini(
                "fake-key",
                genre="r-n-b",
                valence=0.45,
                energy=0.52,
                acousticness=0.4,
                tempo=94.0,
                user_prompt="새벽 골목길 가로등",
                art_style="auto",
                title="Dawn",
                artist="KKIRI",
                typography=True,
                market="kr",
                pal=pal,
            )

        self.assertIsNotNone(directed)
        self.assertIn("A", directed)
        brief_text = captured_payloads[0]["contents"][0]["parts"][0]["text"]
        self.assertIn("Art Direction Mode (auto)", brief_text)

        with (
            patch.object(cover, "extract_bearer_token", return_value="tok"),
            patch.object(
                cover,
                "verify_supabase_user_token",
                return_value={"user_id": "u1", "email": "user@example.com"},
            ),
            patch.object(cover.HUB_ECONOMY, "verify_can_use", return_value={"mission_shells": 20}),
            patch.object(cover.DEEP_COACH_GUARD, "acquire_user_inflight", return_value=True),
            patch.object(cover.DEEP_COACH_GUARD, "release_user_inflight"),
            patch.object(
                cover.HUB_ECONOMY,
                "consume_feature",
                return_value={"economy": {"mission_shells": 15}, "shells_spent": 5, "used_source": "mission_shells"},
            ),
            patch.object(cover, "ensure_monthly_chart_fresh"),
            patch.object(cover, "_resolve_image_provider", return_value=("google", "fake-key")),
            patch.object(cover, "_direct_cover_prompts_with_gemini", return_value={"A": "Warm twilight photo"}),
            patch.object(cover, "_check_cover_quota"),
            patch.object(cover, "_generate_real_image", return_value="data:image/jpeg;base64,BBBB"),
        ):
            res = cover.generate_cover(
                request=None,
                genre="r-n-b",
                valence=0.45,
                energy=0.52,
                acousticness=0.4,
                tempo=94.0,
                album_title="Dawn",
                artist_name="KKIRI",
                include_typography=True,
                user_prompt="새벽 골목길 가로등",
                art_style="auto",
                market="kr",
                authorization="Bearer tok",
            )

        self.assertEqual(res["art_style"], "auto")
        self.assertEqual(res["style_label"], cover._STYLE_LABELS["auto"])
        self.assertTrue(res["art_directed"])

    def test_generate_real_image_google_defaults_to_nano_banana_3_and_falls_back_to_2_1(self):
        img = Image.new("RGB", (32, 32), color=(40, 180, 220))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        b64_png = base64.b64encode(buf.getvalue()).decode("ascii")

        called_urls = []
        called_payloads = []

        def fake_http_json(url, payload, headers, timeout=45):
            called_urls.append(url)
            called_payloads.append(payload)
            if "gemini-nano-banana-3:" in url:
                raise urllib.error.HTTPError(
                    url, 404, "Not Found", None, io.BytesIO(b"model not found")
                )
            return {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"inlineData": {"mimeType": "image/png", "data": b64_png}}
                            ]
                        }
                    }
                ]
            }

        with (
            patch.dict("os.environ", {"GEMINI_IMAGE_MODEL": ""}, clear=False),
            patch.object(cover, "_http_json", side_effect=fake_http_json),
        ):
            uri = cover._generate_real_image("google", "fake-key", "Warm twilight editorial street photo")

        self.assertEqual(len(called_urls), 2)
        self.assertIn("gemini-nano-banana-3:generateContent", called_urls[0])
        self.assertIn("gemini-nano-banana-2.1:generateContent", called_urls[1])
        self.assertEqual(
            called_payloads[0]["generationConfig"]["thinkingConfig"]["thinkingLevel"],
            "MINIMAL",
        )
        self.assertNotIn("thinkingConfig", called_payloads[1]["generationConfig"])
        self.assertEqual(getattr(cover._LAST_IMAGE_MODEL, "model", None), "gemini-nano-banana-2.1")
        self.assertTrue(uri.startswith("data:image/jpeg;base64,"))
        decoded = base64.b64decode(uri.split(",", 1)[1])
        with Image.open(io.BytesIO(decoded)) as out_img:
            self.assertIn(b"trainedAlgorithmicMedia", out_img.info.get("xmp") or b"")

    def test_direct_cover_prompts_falls_back_to_claude_haiku_5_5_without_temperature(self):
        seen_calls = []

        def fake_http_json(url, payload, headers, timeout=45):
            seen_calls.append((url, payload, headers))
            if "generativelanguage.googleapis.com" in url:
                raise RuntimeError("gemini temporary outage")
            return {
                "content": [
                    {
                        "type": "text",
                        "text": json.dumps(
                            {
                                "A": "Intimate analog 35mm still life of a ceramic teacup on weathered linen beside soft twilight rain shadows on plaster wall."
                            }
                        ),
                    }
                ]
            }

        with (
            patch.dict("os.environ", {"ANTHROPIC_API_KEY": "sk-ant-test", "ANTHROPIC_MODEL": ""}, clear=False),
            patch.object(cover, "_http_json", side_effect=fake_http_json),
        ):
            res = cover._direct_cover_prompts_with_gemini(
                "fake-gemini-key",
                genre="indie-pop",
                valence=0.5,
                energy=0.45,
                acousticness=0.65,
                tempo=96.0,
                user_prompt="",
                art_style="auto",
                title="Rain Tea",
                artist="KKIRI",
                typography=False,
                market="kr",
                pal={"hue": "balanced twilight"},
            )

        self.assertIsNotNone(res)
        self.assertIn("ceramic teacup", res["A"])
        anth_call = next(c for c in seen_calls if "api.anthropic.com" in c[0])
        self.assertEqual(anth_call[1]["model"], "claude-haiku-5-5")
        self.assertNotIn("temperature", anth_call[1])
        self.assertEqual(anth_call[2]["x-api-key"], "sk-ant-test")

    def test_generate_cover_falls_back_to_openai_on_google_image_failure(self):
        calls = []

        def fake_gen(provider, key, prompt):
            calls.append(provider)
            if provider == "google":
                raise RuntimeError("google down")
            cover._LAST_IMAGE_MODEL.model = "gpt-image-1"
            return "data:image/jpeg;base64,OPENAI_OK"

        with (
            patch.dict("os.environ", {"OPENAI_API_KEY": "sk-openai-test"}, clear=False),
            patch.object(cover, "extract_bearer_token", return_value="tok"),
            patch.object(cover, "verify_supabase_user_token", return_value={"user_id": "u1", "email": "u@example.com"}),
            patch.object(cover.HUB_ECONOMY, "verify_can_use", return_value={"mission_shells": 20}),
            patch.object(cover.DEEP_COACH_GUARD, "acquire_user_inflight", return_value=True),
            patch.object(cover.DEEP_COACH_GUARD, "release_user_inflight"),
            patch.object(
                cover.HUB_ECONOMY,
                "consume_feature",
                return_value={"economy": {"mission_shells": 15}, "shells_spent": 5, "used_source": "mission_shells"},
            ),
            patch.object(cover, "ensure_monthly_chart_fresh"),
            patch.object(cover, "_resolve_image_provider", return_value=("google", "fake-key")),
            patch.object(cover, "_direct_cover_prompts_with_gemini", return_value=None),
            patch.object(cover, "_check_cover_quota"),
            patch.object(cover, "_generate_real_image", side_effect=fake_gen),
        ):
            res = cover.generate_cover(
                request=None,
                genre="pop",
                valence=0.5,
                energy=0.5,
                acousticness=0.3,
                tempo=110.0,
                album_title="Test",
                artist_name="KKIRI",
                include_typography=False,
                user_prompt="",
                art_style="auto",
                market="kr",
                authorization="Bearer tok",
            )
        self.assertEqual(calls, ["google", "openai"])
        self.assertEqual(res["covers"][0]["source"], "openai")
        self.assertEqual(res["image_model"], "gpt-image-1")

    def test_prompt_strength_and_composition_modes(self):
        _, artistic_variants = cover._build_prompts(
            "indie-pop", 0.5, 0.4, 0.6, 95, "컵", "auto", "Cup", "KKIRI", True,
            market="kr", prompt_strength="artistic", composition="wide_scene",
        )
        self.assertIn("NEVER a plain isolated product shot", artistic_variants[0]["prompt"])
        self.assertIn("Expansive wide atmospheric environment shot", artistic_variants[0]["prompt"])

        _, balanced_variants = cover._build_prompts(
            "indie-pop", 0.5, 0.4, 0.6, 95, "컵", "auto", "Cup", "KKIRI", True,
            market="kr", prompt_strength="balanced", composition="minimal_space",
        )
        self.assertIn("cinematic album-cover world", balanced_variants[0]["prompt"])
        self.assertIn("Minimalist gallery composition", balanced_variants[0]["prompt"])

        _, strict_variants = cover._build_prompts(
            "indie-pop", 0.5, 0.4, 0.6, 95, "컵", "auto", "Cup", "KKIRI", True,
            market="kr", prompt_strength="strict", composition="auto",
        )
        self.assertIn("unmistakable visual focal point", strict_variants[0]["prompt"])
        self.assertNotIn("Composition Framing", strict_variants[0]["prompt"])

        seen_payloads = []

        def fake_http_json(url, payload, headers, timeout=45):
            seen_payloads.append(payload)
            return {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": json.dumps(
                                        {
                                            "A": "Poetic rain-lit ceramic cup silhouette framed against deep indigo window shadows for a soulful indie album sleeve."
                                        }
                                    )
                                }
                            ]
                        }
                    }
                ]
            }

        with patch.object(cover, "_http_json", side_effect=fake_http_json):
            res = cover._direct_cover_prompts_with_gemini(
                "fake-gemini-key",
                genre="indie-pop",
                valence=0.5,
                energy=0.4,
                acousticness=0.6,
                tempo=95.0,
                user_prompt="컵",
                art_style="auto",
                title="Cup",
                artist="KKIRI",
                typography=True,
                market="kr",
                pal={"hue": "twilight"},
                prompt_strength="artistic",
                composition="macro_detail",
            )
        self.assertIsNotNone(res)
        sent_text = seen_payloads[0]["contents"][0]["parts"][0]["text"]
        self.assertIn("NEVER render a plain isolated product photo", sent_text)
        self.assertIn("Prompt Fidelity Mode: artistic", sent_text)
        self.assertIn("Composition Framing (macro_detail)", sent_text)


if __name__ == "__main__":
    unittest.main()
