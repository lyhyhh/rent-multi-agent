"""租房规划上下文"""
from __future__ import annotations as _annotations

from dataclasses import dataclass, field

from chatkit.agents import AgentContext


@dataclass
class RentContext:
    """租房规划上下文"""

    # 用户需求
    city: str = "上海"
    area: str = ""  # 目标区域（如：张江/漕河泾）
    budget: int = 3000  # 月租预算
    commute: str = "步行"  # 通勤方式
    commute_minutes: int = 20  # 期望通勤时长
    needs: list = field(default_factory=list)  # 特殊需求（整租/合租/独卫等）

    # 内部追踪
    review_round: int = 0


class RentAgentChatContext(AgentContext[dict]):
    """
    AgentContext wrapper used during rent planning runs.
    Holds the persisted RentContext in `state`.
    """

    state: RentContext


def create_initial_context() -> RentContext:
    """创建默认租房上下文"""
    return RentContext()


def public_context(ctx: RentContext) -> dict:
    """返回前端展示的上下文"""
    return {
        "city": ctx.city,
        "area": ctx.area or "待指定",
        "budget": ctx.budget,
        "commute": ctx.commute,
        "commute_minutes": ctx.commute_minutes,
        "needs": ctx.needs,
    }
