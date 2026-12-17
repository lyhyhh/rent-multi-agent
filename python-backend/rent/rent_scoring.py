"""6维加权评分引擎 — 可脱离LLM独立运行"""
import math
from typing import Optional

from agents import function_tool

DEFAULT_WEIGHTS = {
    "price": 0.30,       # 价格合理性
    "commute": 0.30,     # 通勤便利度
    "reviews": 0.20,     # 口碑评价
    "facilities": 0.10,  # 周边配套
    "age": 0.05,         # 房龄/新旧
    "extra": 0.05,       # 加分项（独卫/阳台/电梯等）
}


@function_tool
async def score_house(
    price: float,
    budget: float,
    commute_minutes: int,
    commute_target: int,
    review_score: float,
    facilities_count: int,
    age_years: int,
    has_elevator: bool,
    has_private_bath: bool,
) -> dict:
    """6维评分，返回各项分数+总分"""

    # 1. 价格评分（高斯衰减）
    if price <= budget:
        price_s = 100 * math.exp(-((price / budget - 1) ** 2) * 10)
    else:
        ratio = price / budget
        price_s = max(0, 100 - (ratio - 1) * 80)
    price_s = round(price_s)

    # 2. 通勤评分
    if commute_minutes <= commute_target:
        commute_s = 100 * math.exp(-((commute_minutes / max(commute_target, 1) - 1) ** 2) * 5)
    else:
        commute_s = max(0, 100 - (commute_minutes - commute_target) * 4)
    commute_s = round(commute_s)

    # 3. 口碑评分（0-5转0-100）
    review_s = round(min(100, review_score * 20))

    # 4. 配套评分（超市/地铁/医院每项20分，最多100）
    facilities_s = min(100, facilities_count * 20)

    # 5. 房龄评分（新房100，每5年-15分）
    age_s = max(0, 100 - age_years * 3)

    # 6. 加分项（电梯+独卫各25分）
    extra_s = 0
    if has_elevator:
        extra_s += 25
    if has_private_bath:
        extra_s += 25

    total = round(
        price_s * DEFAULT_WEIGHTS["price"]
        + commute_s * DEFAULT_WEIGHTS["commute"]
        + review_s * DEFAULT_WEIGHTS["reviews"]
        + facilities_s * DEFAULT_WEIGHTS["facilities"]
        + age_s * DEFAULT_WEIGHTS["age"]
        + extra_s * DEFAULT_WEIGHTS["extra"]
    )

    return {
        "total": total,
        "price_score": price_s,
        "commute_score": commute_s,
        "review_score": review_s,
        "facilities_score": facilities_s,
        "age_score": age_s,
        "extra_score": extra_s,
        "breakdown": (
            f"价格{price_s}分 + 通勤{commute_s}分 + "
            f"口碑{review_s}分 + 配套{facilities_s}分 + "
            f"房龄{age_s}分 + 加分{extra_s}分"
        ),
    }
