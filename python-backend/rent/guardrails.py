from __future__ import annotations as _annotations

import json
import re

from pydantic import BaseModel

from agents import (
    Agent,
    GuardrailFunctionOutput,
    RunContextWrapper,
    Runner,
    TResponseInputItem,
    input_guardrail,
)

from .model_config import DEFAULT_MODEL


class RelevanceOutput(BaseModel):
    """Schema for relevance guardrail decisions."""

    reasoning: str
    is_relevant: bool


def _parse_json_from_text(text: str, require_fields: list[str] | None = None) -> dict:
    """Extract JSON object from text, handling markdown code blocks.

    If require_fields is provided, only return a dict that contains ALL required fields.
    Otherwise falls back to a safe default.
    """
    if not text or not text.strip():
        return {"reasoning": "empty response", "is_relevant": True}
    # Try to find JSON in markdown code blocks first
    match = re.search(r"```(?:json)?\s*\n?(.*?)\n?```", text, re.DOTALL)
    if match:
        text = match.group(1)
    # Try direct JSON parse
    try:
        result = json.loads(text)
        if isinstance(result, dict):
            if require_fields is None or all(f in result for f in require_fields):
                return result
        # Model returned wrong shape, try regex for correct object
    except json.JSONDecodeError:
        pass
    # Try to find a JSON object that has the required fields
    for obj_match in re.finditer(r"\{[^{}]*\}", text, re.DOTALL):
        try:
            result = json.loads(obj_match.group())
            if isinstance(result, dict):
                if require_fields is None or all(f in result for f in require_fields):
                    return result
        except json.JSONDecodeError:
            continue
    return {"reasoning": "unparseable or wrong shape", "is_relevant": True}


# ── 租房相关性护栏 ──

rent_relevance_agent = Agent(
    model=DEFAULT_MODEL,
    name="Rent Relevance Guardrail",
    instructions=(
        "判断用户输入是否与租房相关。"
        "允许的话题：租房、租房子、找房、整租、合租、独卫、通勤、地铁、"
        "小区、房源、中介、押金、合同、违约金、转租、水电、物业、"
        "预算、首月、月租、房东、室友、短租、长租、搬家。"
        "城市名称如'上海''北京''深圳''广州''杭州'也可以接受。"
        "普通问候如'你好'、'谢谢'、'OK'也可以接受。"
        "重要：对话中的短回复也要接受，如'张江'、'3000'、'整租'、'步行'、"
        "'可以'、'好的'、'安静'、'有电梯'等，"
        "这些是用户回答Agent提问的必要对话环节，只要不超过15字或明显是回答对上个问题的延续，一律放行。"
        "拒绝的话题：旅游、景点、美食打卡、写代码、炒股、医疗咨询等明显不相关的内容。"
        "你只评估最新一条用户消息，不要参考之前的聊天记录。"
        "如果话题与租房相关或是合理对话延续，返回 is_relevant=True，否则返回 False。"
        "你必须只返回一个 JSON 对象："
        '{"reasoning": "...", "is_relevant": true}'
    ),
)


@input_guardrail(name="Rent Relevance Guardrail")
async def rent_relevance_guardrail(
    context: RunContextWrapper[None], agent: Agent, input: str | list[TResponseInputItem]
) -> GuardrailFunctionOutput:
    """Guardrail to check if input is relevant to renting."""
    if isinstance(input, str) and len(input.strip()) <= 15:
        return GuardrailFunctionOutput(
            output_info=RelevanceOutput(reasoning="短对话延续", is_relevant=True),
            tripwire_triggered=False,
        )
    result = await Runner.run(
        rent_relevance_agent,
        input,
        context=context.context.state if hasattr(context.context, "state") else context.context,
        max_turns=2,
    )
    data = _parse_json_from_text(result.final_output, require_fields=["is_relevant"])
    final = RelevanceOutput(**data)
    return GuardrailFunctionOutput(output_info=final, tripwire_triggered=not final.is_relevant)
