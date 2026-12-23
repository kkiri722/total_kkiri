from __future__ import annotations

import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BACKEND_DIR.parent

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


@pytest.fixture(autouse=True)
def _reset_release_rate_limiter():
    from app.core.security import RELEASE_RATE_LIMITER

    RELEASE_RATE_LIMITER.reset()
    yield
    RELEASE_RATE_LIMITER.reset()
