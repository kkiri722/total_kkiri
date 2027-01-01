"""Unit & integration tests for 2-Stage CatBoost contextual rhyme suggestion reranking."""

from __future__ import annotations

import sys
import time
import unittest
from pathlib import Path

import numpy as np

_BACKEND_DIR = Path(__file__).resolve().parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

import rhyme_engine  # noqa: E402


class _MockRhymeModel:
    """Deterministic stub model mapping candidates to predictable scores."""

    def __init__(self, scores: list[float]) -> None:
        self._scores = scores

    def predict(self, df):
        assert len(df) == len(self._scores)
        return np.array(self._scores, dtype=float)


class RhymeRerankTests(unittest.TestCase):
    def test_replace_bar_tail_word_handles_wildcard_korean_and_english(self):
        self.assertEqual(
            rhyme_engine._replace_bar_tail_word("세상이 매긴 가격을 ?", "세서", True),
            "세상이 매긴 가격을 세서",
        )
        self.assertEqual(
            rhyme_engine._replace_bar_tail_word("밤새며 음악을 틀어", "걸어", False),
            "밤새며 음악을 걸어",
        )
        self.assertEqual(
            rhyme_engine._replace_bar_tail_word("Midnight climbing on the wire", "fire", False),
            "Midnight climbing on the fire",
        )
        self.assertEqual(
            rhyme_engine._replace_bar_tail_word("solo", "flow", False),
            "flow",
        )

    def test_rerank_bar_suggestions_sorts_by_delta_and_assigns_tiers(self):
        candidates = ["단어1", "단어2", "단어3", "단어4", "단어5", "단어6"]
        mock_bundle = {
            "model": _MockRhymeModel([50.2, 55.5, 52.0, 50.0, 58.0, 48.0]),
            "emb_map": {},
        }
        base_fe = {"syllable_count_cv": 0.40}
        details = rhyme_engine._rerank_bar_suggestions(
            bar_idx=1,
            candidates=candidates,
            active_raw=["내 이름 앞엔 자격이 됐어", "세상이 매긴 가격을 ?"],
            eval_lines=["내 이름 앞엔 자격이 됐어", "세상이 매긴 가격을"],
            wildcard_flags=[False, True],
            base_score=50.0,
            base_fe=base_fe,
            bundle=mock_bundle,
            lang="ko",
            top_k=5,
        )
        self.assertEqual(len(details), 5)
        self.assertEqual([d["word"] for d in details], ["단어5", "단어2", "단어3", "단어1", "단어4"])
        self.assertEqual(details[0]["fit_tier"], "strong")
        self.assertEqual(details[0]["fit_label"], "밀착 추천")
        self.assertEqual(details[1]["fit_tier"], "strong")
        self.assertEqual(details[2]["fit_tier"], "good")
        self.assertEqual(details[2]["fit_label"], "라임 ↑")
        self.assertIn(details[3]["fit_tier"], {"rhythm", "match"})

    def test_rerank_falls_back_gracefully_without_model(self):
        details = rhyme_engine._rerank_bar_suggestions(
            bar_idx=0,
            candidates=["a", "b", "c"],
            active_raw=["test a", "test b"],
            eval_lines=["test a", "test b"],
            wildcard_flags=[False, False],
            base_score=50.0,
            base_fe={"syllable_count_cv": 0.1},
            bundle={"model": None, "emb_map": {}},
            lang="en",
            top_k=5,
        )
        self.assertEqual([d["word"] for d in details], ["a", "b", "c"])
        self.assertTrue(all(d["fit_tier"] == "match" and d["delta"] == 0.0 for d in details))

    def test_analyze_rhyme_payload_reranks_priority_bars_in_ko_and_en(self):
        samples = [
            (
                "ko",
                "\n".join(
                    [
                        "내 이름 앞엔 자격이 됐어",
                        "세상이 매긴 가격을 ?",
                        "밤새며 거친 음악을 틀어",
                        "메마른 사막을 걸어",
                    ]
                ),
            ),
            (
                "ko",
                "\n".join(
                    [
                        "내 이름 앞엔 자격이 됐어",
                        "세상이 매긴 가격이 세서",
                        "밤새며 음악을 틀어",
                        "메마른 사막을 걸어",
                        "불빛이 번지는 거친 도로",
                        "심장을 울리는 낮고 무거운 로우",
                        "흔들린 시선은 거울에 비춰",
                        "어제보다 오늘 더 단단히 딛고 가",
                    ]
                ),
            ),
            (
                "en",
                "\n".join(
                    [
                        "Midnight pressure climbing higher on the wire",
                        "Every bar is burning brighter in the fire",
                        "Chasing shadows through the static of the night",
                        "Waiting for the city neon to ignite",
                        "Paper thin promises fading in the cold",
                        "Heavy is the story that never got told",
                        "Studio bassline locking tight across the vibe",
                        "Every single night I feel alive",
                    ]
                ),
            ),
        ]

        # Warm up model bundle once
        rhyme_engine.analyze_rhyme_payload(samples[0][1], lang=samples[0][0])

        for lang, text in samples:
            t0 = time.perf_counter()
            res = rhyme_engine.analyze_rhyme_payload(text, lang=lang)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            self.assertEqual(res["status"], "success")
            bars = res["bars"]
            reranked_bars = [b for b in bars if b.get("reranked")]
            self.assertGreaterEqual(len(reranked_bars), 1)
            self.assertLessEqual(len(reranked_bars), 3)
            for b in bars:
                self.assertIsInstance(b["suggestions"], list)
                self.assertLessEqual(len(b["suggestions"]), 5)
                self.assertEqual(len(b["suggestions"]), len(b["suggestion_details"]))
                self.assertEqual(b["suggestions"], [d["word"] for d in b["suggestion_details"]])
            if lang == "ko" and "?" in text:
                self.assertTrue(bars[1]["reranked"])
            self.assertLess(elapsed_ms, 5000.0, f"Unexpectedly slow rhyme rerank ({elapsed_ms:.1f}ms)")


if __name__ == "__main__":
    unittest.main()
