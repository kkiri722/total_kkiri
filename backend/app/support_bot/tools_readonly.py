"""Strictly READ-ONLY tools for Kkiri Manager.

SECURITY INVARIANT:
- Only imports HUB_ECONOMY and ONLY calls `HUB_ECONOMY.get_status(auth_user_id, is_admin=False)`.
- NEVER imports or calls any write, consume, refund, mission-completion, room-mutation,
  or community-moderation function.
- `auth_user_id` is ALWAYS injected by the server from the verified Supabase JWT.
"""

from __future__ import annotations

from typing import Any

from app.core.hub_economy import HUB_ECONOMY
from app.support_bot.kb_loader import get_policy_section_link, search_support_kb

__all__ = [
    "get_my_economy_snapshot",
    "get_my_today_missions",
    "get_my_economy_and_missions",
    "get_my_analysis_count",
    "search_support_kb",
    "get_policy_section_link",
    "format_account_snapshot_answer",
]


def _snapshot_from_status(status: dict[str, Any]) -> dict[str, Any]:
    dp = status.get("daily_pass") or {}
    return {
        "kst_date": status.get("kst_date"),
        "mission_shells": int(status.get("mission_shells", 0)),
        "max_shells": int(status.get("max_shells", 20)),
        "days_until_expiry": int(status.get("days_until_expiry", 30)),
        "next_expiry_date": status.get("next_expiry_date"),
        "next_expiry_amount": int(status.get("next_expiry_amount", 0)),
        "single_used": int(dp.get("single_used", 0)),
        "single_limit": int(dp.get("single_limit", 10)),
        "single_remaining": int(dp.get("single_remaining", 10)),
        "master_used": int(dp.get("master_used", 0)),
        "master_free_total": int(dp.get("master_free_total", 1)),
        "master_free_remaining": int(dp.get("master_free_remaining", 1)),
        "deep_coach_used": int(dp.get("deep_coach_used", 0)),
        "deep_coach_free_remaining": int(dp.get("deep_coach_free_remaining", 1)),
        "deep_coach_daily_remaining": int(dp.get("deep_coach_daily_remaining", 3)),
        "cover_used": int(dp.get("cover_used", 0)),
        "cover_daily_remaining": int(dp.get("cover_daily_remaining", 1)),
        "cover_free_vouchers": int(dp.get("cover_free_vouchers", 0)),
    }


def _missions_from_status(status: dict[str, Any]) -> dict[str, Any]:
    missions = status.get("missions") or []
    completed_titles = [str(m.get("title", "")) for m in missions if m.get("completed")]
    remaining_titles = [str(m.get("title", "")) for m in missions if not m.get("completed")]
    streak = status.get("streak") or {}
    return {
        "kst_date": status.get("kst_date"),
        "completed_count": len(completed_titles),
        "remaining_count": len(remaining_titles),
        "completed_titles": completed_titles,
        "remaining_titles": remaining_titles,
        "streak_current": int(streak.get("current", 0)),
        "streak_longest": int(streak.get("longest", 0)),
        "attended_today": bool(streak.get("attended_today", False)),
    }


def get_my_economy_and_missions(auth_user_id: str) -> tuple[dict[str, Any], dict[str, Any]]:
    """Fetch economy snapshot and today's missions with a single HUB_ECONOMY.get_status call."""
    status = HUB_ECONOMY.get_status(auth_user_id, is_admin=False)
    return _snapshot_from_status(status), _missions_from_status(status)


def get_my_economy_snapshot(auth_user_id: str) -> dict[str, Any]:
    """Return read-only daily pass & shell balance fields for the authenticated user."""
    status = HUB_ECONOMY.get_status(auth_user_id, is_admin=False)
    return _snapshot_from_status(status)


def get_my_today_missions(auth_user_id: str) -> dict[str, Any]:
    """Return read-only mission completion summary and attendance streak."""
    status = HUB_ECONOMY.get_status(auth_user_id, is_admin=False)
    return _missions_from_status(status)


def get_my_analysis_count(auth_user_id: str) -> dict[str, Any]:
    """Return read-only daily single-track analysis usage for the authenticated user."""
    snap = get_my_economy_snapshot(auth_user_id)
    return {
        "kst_date": snap["kst_date"],
        "single_used": snap["single_used"],
        "single_limit": snap["single_limit"],
        "single_remaining": snap["single_remaining"],
    }


def format_account_snapshot_answer(
    snapshot: dict[str, Any],
    missions: dict[str, Any],
    lang: str = "ko",
) -> str:
    """Format a crisp, zero-LLM real-time answer from read-only economy & mission snapshots."""
    shells = snapshot["mission_shells"]
    max_shells = snapshot["max_shells"]
    expiry_note = ""
    if snapshot.get("next_expiry_date") and snapshot.get("next_expiry_amount", 0) > 0:
        if lang == "en":
            expiry_note = (
                f" (Next expiry: {snapshot['next_expiry_amount']} shell(s) on {snapshot['next_expiry_date']})"
            )
        else:
            expiry_note = (
                f" (가장 빠른 만료 예정: {snapshot['next_expiry_date']} · {snapshot['next_expiry_amount']}개)"
            )

    voucher_line_ko = (
        f"\n- AI 아트워크 무료 이용권: **{snapshot['cover_free_vouchers']}장** 보유"
        if snapshot.get("cover_free_vouchers", 0) > 0
        else ""
    )
    voucher_line_en = (
        f"\n- AI Artwork free voucher: **{snapshot['cover_free_vouchers']}** available"
        if snapshot.get("cover_free_vouchers", 0) > 0
        else ""
    )

    completed_list = missions.get("completed_titles") or []
    remaining_list = missions.get("remaining_titles") or []

    if lang == "en":
        done_str = ", ".join(completed_list) if completed_list else "None yet"
        rem_str = ", ".join(remaining_list) if remaining_list else "All completed!"
        tip_en = (
            f"\n\n💡 **Kkiri Manager tip:** Finish **{remaining_list[0]}** next to grab more shells today!"
            if remaining_list
            else "\n\n💡 **Kkiri Manager tip:** Awesome work — you cleared every mission today!"
        )
        return (
            f"**Your Live Account Snapshot ({snapshot.get('kst_date', 'Today')} KST)**\n\n"
            f"- Mission Shells: **{shells}/{max_shells}**{expiry_note}\n"
            f"- 1-Track Analysis remaining: **{snapshot['single_remaining']}/{snapshot['single_limit']}**\n"
            f"- AI Mastering free remaining: **{snapshot['master_free_remaining']}/{snapshot['master_free_total']}**\n"
            f"- Deep Coach free remaining: **{snapshot['deep_coach_free_remaining']}/1** "
            f"(Daily cap remaining: **{snapshot['deep_coach_daily_remaining']}/3**)\n"
            f"- AI Artwork daily cap remaining: **{snapshot['cover_daily_remaining']}/1**{voucher_line_en}\n"
            f"- Streak: **{missions.get('streak_current', 0)} days** "
            f"(Missions done: {missions.get('completed_count', 0)}/6 — {done_str})\n"
            f"- Remaining missions: {rem_str}"
            f"{tip_en}"
        )

    done_str = ", ".join(completed_list) if completed_list else "아직 완료한 미션이 없어요"
    rem_str = ", ".join(remaining_list) if remaining_list else "오늘 미션 모두 완료!"
    tip_ko = (
        f"\n\n💡 **끼리 매니저 추천:** 오늘 남은 **{remaining_list[0]}** 미션부터 챙겨보시면 조개를 바로 더 모을 수 있어요!"
        if remaining_list
        else "\n\n💡 **끼리 매니저 추천:** 오늘 미션 6개를 모두 끝내셨어요! 정말 멋져요!"
    )
    return (
        f"지금 바로 확인해 드린 **내 계정 현황 ({snapshot.get('kst_date', '오늘')} KST)**이에요!\n\n"
        f"- 보유 미션 조개: **{shells}/{max_shells}개**{expiry_note}\n"
        f"- 1곡 분석 남은 횟수: **{snapshot['single_remaining']}/{snapshot['single_limit']}회**\n"
        f"- AI 마스터링 무료 남음: **{snapshot['master_free_remaining']}/{snapshot['master_free_total']}회**\n"
        f"- Deep Coach 무료 남음: **{snapshot['deep_coach_free_remaining']}/1회** "
        f"(일 상한 남음: **{snapshot['deep_coach_daily_remaining']}/3회**)\n"
        f"- AI 아트워크 일일 잔여: **{snapshot['cover_daily_remaining']}/1회**{voucher_line_ko}\n"
        f"- 연속 출석: **{missions.get('streak_current', 0)}일** "
        f"(오늘 완료 미션 {missions.get('completed_count', 0)}/6: {done_str})\n"
        f"- 남은 미션: {rem_str}"
        f"{tip_ko}"
    )
