"""租房避坑API — 圆桌会议模式"""
import asyncio
import json
import re
from datetime import datetime, timezone

from fastapi import Request
from fastapi.responses import StreamingResponse

from agents import Runner
from agents.exceptions import InputGuardrailTripwireTriggered
from agents.stream_events import RawResponsesStreamEvent
from chatkit.types import ThreadMetadata

from rent.context import RentAgentChatContext, create_initial_context, public_context
from memory_store import MemoryStore
from session_store import SessionStore


# 文件持久化会话存储 — 重启后可恢复多轮对话
session_store = SessionStore()


def _get_or_create_session(session_id: str) -> tuple[dict, str]:
    return session_store.get_or_create(session_id)


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str, ensure_ascii=False)}\n\n"


def _build_agents_info() -> list:
    from rent.rent_agents import _all_agents
    result = []
    for a in _all_agents:
        tools = []
        for t in getattr(a, "tools", []):
            tools.append(getattr(t, "name", getattr(t, "__name__", str(t))))
        result.append({
            "name": a.name,
            "description": getattr(a, "handoff_description", ""),
            "tools": tools,
        })
    return result


async def chat_stream(request: Request):
    # 先读取原始字节，避免 request.json() 的编码问题
    raw_body = await request.body()
    try:
        body = json.loads(raw_body)
    except (UnicodeDecodeError, json.JSONDecodeError):
        try:
            body = json.loads(raw_body.decode("gbk"))
        except Exception:
            return StreamingResponse(
                iter([_sse("error", {"message": "请求解析失败，请检查编码"})]),
                media_type="text/event-stream",
            )
    message = body.get("message", "").strip()
    session_id = body.get("session_id", "")

    if not message:
        return StreamingResponse(
            iter([_sse("error", {"message": "消息不能为空"})]),
            media_type="text/event-stream",
        )

    session, session_id = _get_or_create_session(session_id)
    session["input_items"].append({"content": message, "role": "user"})
    session_store.save(session_id, session)
    recent_history = session["input_items"][-8:]
    routing_input = recent_history

    # 检测是否是跟进问题，避免重跑完整流水线
    _is_followup = bool(
        len(session["input_items"]) >= 3  # 有对话历史
        and (
            len(message) <= 15  # 短消息
            or any(kw in message for kw in [
                "预算", "多少钱", "首月", "押金", "中介费",
                "怎么去", "地铁", "公交", "走路", "多远", "通勤",
                "还有", "再推荐", "换一个", "别的", "口碑", "评价", "缺点",
                "合同", "违约", "转租", "水电",
            ])
        )
    )

    # 检测是否是合同审查请求
    _is_contract = any(kw in message for kw in [
        "合同", "审查", "帮我看", "有什么坑", "条款", "违约", "转租", "押金条款",
    ]) and len(message) > 20

    # 检测是否是独立简单查询
    _is_simple = len(session["input_items"]) <= 2 and any(kw in message for kw in [
        "通勤", "地铁", "多远", "怎么去",
        "合同", "押金", "转租",
    ])

    store = MemoryStore()
    chat_context = RentAgentChatContext(
        thread=ThreadMetadata(id=f"standalone_{session_id}", created_at=datetime.now(timezone.utc)),
        store=store,
        request_context={},
        state=session["context"],
    )

    async def generate():
        yield _sse("session", {"session_id": session_id})
        yield _sse("agents", _build_agents_info())
        yield _sse("context", public_context(session["context"]))

        from rent.rent_agents import (
            t0, t1, t2, t3, t4, t5,
        )

        try:
            # ── 合同审查：直接用 T6 ──
            if _is_contract:
                from rent.rent_agents import t6
                yield _sse("phase", {"phase": "contract", "message": "📄 T6 合同审查中..."})

                _co_input = routing_input + [
                    {"role": "user", "content": f"请审查以下合同内容，逐条标注风险：\n\n{message}"},
                ]
                _co_result = Runner.run_streamed(
                    t6, _co_input, context=chat_context, max_turns=6,
                )
                _co_name = "T6_合同审查"
                async for event in _co_result.stream_events():
                    if isinstance(event, RawResponsesStreamEvent):
                        data = event.data
                        if getattr(data, "type", "") == "response.output_text.delta":
                            delta = getattr(data, "delta", "")
                            if delta:
                                yield _sse("text", {"content": delta, "agent": _co_name})

                yield _sse("phase", {"phase": "done", "message": "✅ 合同审查完成"})
                yield _sse("done", {"session_id": session_id})
                return

            # ── 快速应答：跟进问题不跑完整流水线 ──
            if _is_followup or _is_simple:
                from rent.rent_agents import t4
                yield _sse("phase", {"phase": "followup", "message": "💬 快速应答中..."})

                _prompt = "根据上面的租房对话，用2-3句话简短回答用户的最新问题。不要重新生成整个对比分析。"

                _fu_input = routing_input + [{"role": "user", "content": _prompt}]
                _fu_result = Runner.run_streamed(
                    t4, _fu_input, context=chat_context, max_turns=3,
                )
                _fu_name = "跟进应答"
                async for event in _fu_result.stream_events():
                    if isinstance(event, RawResponsesStreamEvent):
                        data = event.data
                        if getattr(data, "type", "") == "response.output_text.delta":
                            delta = getattr(data, "delta", "")
                            if delta:
                                yield _sse("text", {"content": delta, "agent": _fu_name})

                yield _sse("phase", {"phase": "done", "message": "✅ 完成"})
                yield _sse("done", {"session_id": session_id})
                return

            # ── 阶段1: T0解析需求 ──
            yield _sse("phase", {"phase": "parse", "message": "🔍 T0 解析需求中..."})

            t0_result = await Runner.run(t0, routing_input, context=chat_context, max_turns=3)
            user_needs = (t0_result.final_output or "").strip()
            print(f"[DEBUG T0 RENT] raw_output({len(user_needs)} chars): {user_needs[:300]}")

            # 匹配含 city/area/budget 字段的 JSON
            _json_match = re.search(r"\{[^{}]*\"(?:city|area|budget)\"[^{}]*\}", user_needs, re.DOTALL)
            if not _json_match:
                _json_match = re.search(r"\{[^{}]*\}", user_needs, re.DOTALL)
            if _json_match:
                try:
                    json.loads(_json_match.group())
                    user_needs = _json_match.group()
                except json.JSONDecodeError:
                    _json_match = None
            else:
                _json_match = None

            if not _json_match:
                # T0 没有输出JSON — 从用户消息推断默认值，强行进入圆桌
                _msg = routing_input[0]["content"] if routing_input else ""
                _guessed_city = "上海"
                _guessed_area = "张江" if "张江" in _msg else "待指定"
                _guessed_budget_str = re.search(r"预算\s*(\d+)", _msg)
                _guessed_budget = int(_guessed_budget_str.group(1)) if _guessed_budget_str else 3000
                _guessed_commute = "步行" if any(w in _msg for w in ["步行","走路"]) else ("地铁" if "地铁" in _msg else "不限")
                print(f"[T0 RENT FALLBACK] city={_guessed_city} area={_guessed_area} budget={_guessed_budget} commute={_guessed_commute}")
                user_needs = json.dumps({
                    "city": _guessed_city, "area": _guessed_area,
                    "budget": _guessed_budget, "commute": _guessed_commute,
                    "commute_minutes": 20, "needs": [],
                }, ensure_ascii=False)
                yield _sse("text", {"content": "\n📋 需求解析完成\n", "agent": "T0_需求解析"})

            yield _sse("text", {"content": "\n📋 需求解析完成\n", "agent": "T0_需求解析"})

            # ── 阶段2: T1/T2/T3/T4 并行启动 ──
            yield _sse("phase", {"phase": "parallel", "message": "⚡ T1/T2/T3/T4 四位专家同时工作中..."})

            expert_input = routing_input + [
                {"role": "assistant", "content": f"[需求解析结果]\n{user_needs}"},
                {"role": "user", "content": "请根据以上需求给出你的专业建议。直接输出，不要问问题。"},
            ]

            async def _safe_run(label, coro):
                try:
                    out = await coro
                    return label, out, None
                except Exception as e:
                    return label, None, str(e)

            results = await asyncio.gather(
                _safe_run("T1", Runner.run(t1, expert_input, context=chat_context, max_turns=10)),
                _safe_run("T2", Runner.run(t2, expert_input, context=chat_context, max_turns=10)),
                _safe_run("T3", Runner.run(t3, expert_input, context=chat_context, max_turns=10)),
                _safe_run("T4", Runner.run(t4, expert_input, context=chat_context, max_turns=6)),
            )

            t1_out, t2_out, t3_out, t4_out = None, None, None, None
            for label, out, err in results:
                _name = {"T1":"T1_通勤分析","T2":"T2_房源搜索","T3":"T3_舆情调查","T4":"T4_费用计算"}[label]
                if err:
                    print(f"[DEBUG PARALLEL] {label} error: {err}")
                    yield _sse("expert_start", {"agent": _name, "label": _name.split("_")[1]})
                    yield _sse("expert_done", {"agent": _name, "summary": f"⚠️ 出错: {err[:100]}"})
                else:
                    if label == "T1": t1_out = out
                    elif label == "T2": t2_out = out
                    elif label == "T3": t3_out = out
                    elif label == "T4": t4_out = out
                    _summary = (out.final_output or "")[:150] if out else ""
                    yield _sse("expert_start", {"agent": _name, "label": _name.split("_")[1]})
                    yield _sse("expert_done", {"agent": _name, "summary": _summary})

            # 如果全部失败，报错退出
            if not any([t1_out, t2_out, t3_out, t4_out]):
                yield _sse("error", {"message": "所有专家Agent均出错，请检查API配置"})
                yield _sse("done", {"session_id": session_id})
                return

            yield _sse("phase", {"phase": "mediate", "message": "🤝 T5 汇总四位专家意见，综合比对..."})

            # ── 阶段3: T5汇总比对 ──
            _t1_text = t1_out.final_output if t1_out else "（通勤分析暂不可用）"
            _t2_text = t2_out.final_output if t2_out else "（房源搜索暂不可用）"
            _t3_text = t3_out.final_output if t3_out else "（舆情调查暂不可用）"
            _t4_text = t4_out.final_output if t4_out else "（费用计算暂不可用）"

            advisor_input = routing_input + [
                {"role": "assistant", "content": (
                    "[T1 通勤分析建议]\n" + _t1_text + "\n\n"
                    "[T2 房源搜索建议]\n" + _t2_text + "\n\n"
                    "[T3 舆情调查建议]\n" + _t3_text + "\n\n"
                    "[T4 费用计算建议]\n" + _t4_text
                )},
                {"role": "user", "content": "请汇总以上四位专家的意见，输出TOP3推荐方案。必须标注每个小区的坐标和风险提示。"},
            ]

            t5_result = Runner.run_streamed(
                t5, advisor_input, context=chat_context, max_turns=8,
            )

            current_name = "T5_决策顾问"
            t5_output_text = ""
            async for event in t5_result.stream_events():
                if isinstance(event, RawResponsesStreamEvent):
                    data = event.data
                    if getattr(data, "type", "") == "response.output_text.delta":
                        delta = getattr(data, "delta", "")
                        if delta:
                            t5_output_text += delta
                            yield _sse("text", {"content": delta, "agent": current_name})

            yield _sse("phase", {"phase": "done", "message": "✅ 房源分析完成"})

            # 保存对话历史
            session["input_items"].append({"content": t5_output_text, "role": "assistant"})
            session_store.save(session_id, session)

        except InputGuardrailTripwireTriggered:
            yield _sse("guardrail", {"triggered": True, "message": "抱歉，我只能回答与租房相关的问题。请描述你的租房需求。"})

        except Exception as e:
            yield _sse("error", {"message": f"处理出错: {str(e)}"})

        yield _sse("done", {"session_id": session_id})

    return StreamingResponse(generate(), media_type="text/event-stream")
