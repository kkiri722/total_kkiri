from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Optional

from app.schemas.release import CanonicalRelease, RiskGates, TargetMarket


class BaseMemoParser(ABC):
    @abstractmethod
    def parse(
        self,
        raw_text: str,
        lyrics_files: Optional[dict[str, str]] = None,
        target_market: TargetMarket = "BOTH",
        risk_gates: Optional[RiskGates] = None,
    ) -> CanonicalRelease:
        raise NotImplementedError
