"""租房Agent工具：高德API + 联网搜索 + 费用计算"""
import os
import re

import httpx
from agents import function_tool

AMAP_KEY = os.getenv("AMAP_API_KEY", "")

# 兜底小区数据（高德不可用时）
from .rent_data import SHANGHAI_ZHANGJIANG


# ── 高德API封装 ──

async def _amap_get(endpoint: str, params: dict) -> dict:
    """调用高德Web服务API"""
    params["key"] = AMAP_KEY
    async with httpx.AsyncClient(timeout=10) as client:
        resp = await client.get(f"https://restapi.amap.com/v3{endpoint}", params=params)
        return resp.json()


@function_tool
async def amap_search_poi(keywords: str, city: str = "上海", types: str = "商务住宅|住宅区|小区") -> str:
    """搜索小区/住宅POI。keywords如'张江 小区'或'玉兰香苑'，city如'上海'"""
    if not AMAP_KEY:
        return _fallback_poi(keywords, city)

    result = await _amap_get("/place/text", {
        "keywords": keywords,
        "city": city,
        "types": types,
        "offset": 10,
        "extensions": "all",
    })

    pois = result.get("pois", [])
    if not pois:
        return f"未找到'{keywords}'相关小区"

    lines = []
    for p in pois[:8]:
        lines.append(
            f"- {p['name']} | 📍{p.get('address','')} | "
            f"坐标:{p.get('location','')}"
        )
    return "\n".join(lines)


def _fallback_poi(keywords: str, city: str) -> str:
    """高德不可用时用本地数据兜底"""
    lines = []
    for s in SHANGHAI_ZHANGJIANG:
        lines.append(
            f"- {s['name']} | 💰{s['price_range']}元/月 | "
            f"房龄{s['age']}年 | 电梯{'有' if s.get('elevator') else '无'} | "
            f"👍{s['pros']} | 👎{s['cons']}"
        )
    if lines:
        return f"{city} 兜底小区数据：\n" + "\n".join(lines)
    return f"未找到'{keywords}'相关小区（高德Key未配置，本地数据也不匹配）"


@function_tool
async def amap_plan_route(origin: str, destination: str, city: str = "上海") -> str:
    """规划两点间通勤路径（步行/公交）。origin/destination支持名称或坐标"""
    if not AMAP_KEY:
        return f"路径规划暂不可用。建议使用百度地图查看 '{origin}' → '{destination}' 的通勤方案。"

    # 先地理编码
    geo_origin = await _amap_get("/geocode/geo", {"address": origin, "city": city})
    geo_dest = await _amap_get("/geocode/geo", {"address": destination, "city": city})

    o_loc = geo_origin.get("geocodes", [{}])[0].get("location", "")
    d_loc = geo_dest.get("geocodes", [{}])[0].get("location", "")

    if not o_loc or not d_loc:
        return f"无法定位'{origin}'或'{destination}'"

    lines = [f"坐标:{o_loc}"]

    # 步行（租房场景最常用，先算步行）
    walk = await _amap_get("/direction/walking", {
        "origin": o_loc, "destination": d_loc,
    })
    w_path = walk.get("route", {}).get("paths", [{}])[0]
    walk_dist = w_path.get("distance", "?")
    walk_dur = w_path.get("duration", "?")

    if walk_dur != "?":
        walk_min = int(walk_dur) // 60
        lines.append(f"步行约{walk_dist}米，约{walk_min}分钟")
        # 步行20分钟内 → 不再查公交，省一次API调用
        if walk_min <= 20:
            return " | ".join(lines)

    # 公交（步行超20分钟时才查）
    bus_result = await _amap_get("/direction/transit/integrated", {
        "origin": o_loc, "destination": d_loc, "city": city,
    })
    bus_route = bus_result.get("route", {})
    if bus_route:
        bus_dur = bus_route.get("duration", "?")
        bus_dist = bus_route.get("distance", "?")
        if bus_dur != "?":
            lines.append(f"公交约{bus_dist}米，约{int(bus_dur)//60}分钟")

    return " | ".join(lines) if len(lines) > 1 else f"无法规划'{origin}'到'{destination}'的路径"


@function_tool
async def amap_search_around(location: str, keywords: str = "超市|医院|地铁", radius: int = 1000) -> str:
    """搜索小区周边配套POI。location支持坐标'121.xx,31.xx'"""
    if not AMAP_KEY:
        return "周边搜索暂不可用。"

    result = await _amap_get("/place/around", {
        "location": location, "keywords": keywords,
        "radius": radius, "offset": 5,
    })
    pois = result.get("pois", [])
    if not pois:
        return f"周边{radius}米内未找到{keywords}"

    lines = [f"周边{radius}米内{keywords}："]
    for p in pois[:5]:
        dist = p.get("distance", "?")
        lines.append(f"  - {p['name']} | {dist}米 | 📍{p.get('address','')}")
    return "\n".join(lines)


@function_tool
async def web_search_reviews(query: str) -> str:
    """联网搜索小区口碑评价。先通过 DuckDuckGo 获取真实搜索结果，再用 DeepSeek 总结"""
    # ── Step 1: 真实 web 搜索（DuckDuckGo Instant Answer API） ──
    search_snippets: list[str] = []
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(
                "https://api.duckduckgo.com/",
                params={
                    "q": query,
                    "format": "json",
                    "no_html": "1",
                    "skip_disambig": "1",
                },
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"},
            )
            data = resp.json()

            if data.get("AbstractText"):
                search_snippets.append(data["AbstractText"])

            for topic in data.get("RelatedTopics", [])[:6]:
                if isinstance(topic, dict):
                    text = topic.get("Text", "")
                    if text and len(text) > 20:
                        search_snippets.append(text)
                elif isinstance(topic, list):
                    for sub in topic[:2]:
                        if isinstance(sub, dict) and sub.get("Text"):
                            search_snippets.append(sub["Text"])
    except Exception:
        pass

    # ── Step 2: 用 DeepSeek 总结搜索结果 ──
    api_key = os.getenv("DEEPSEEK_API_KEY", "")
    if not api_key:
        if search_snippets:
            return "搜索结果（未经AI总结）：\n" + "\n".join(f"- {s}" for s in search_snippets[:5])
        return "搜索功能暂不可用（DeepSeek Key未配置）"

    try:
        if search_snippets:
            system_msg = (
                "你是租房信息搜索助手。根据以下网络搜索结果，总结小区的真实住户评价。"
                "回答包含：隔音、物业、治安、水电、邻居、房东等维度。100-200字，不说废话。"
            )
            user_msg = (
                f"搜索关键词：{query}\n\n"
                f"网络搜索结果：\n" + "\n".join(f"- {s}" for s in search_snippets[:5]) +
                "\n\n请基于以上搜索结果总结。如果搜索结果不包含具体评价，请如实说明。"
            )
        else:
            system_msg = (
                "你是租房信息搜索助手。未找到直接搜索结果，请根据你的知识回答，"
                "并注明'以下信息仅供参考，建议查看大众点评或小红书获取最新评价'。"
                "回答包含：隔音、物业、治安、水电、邻居、房东等维度。100-200字。"
            )
            user_msg = f"搜索以下信息：{query}"

        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(
                "https://api.deepseek.com/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": "deepseek-chat",
                    "messages": [
                        {"role": "system", "content": system_msg},
                        {"role": "user", "content": user_msg},
                    ],
                    "temperature": 0.3,
                    "max_tokens": 600,
                },
            )
            data = resp.json()
            content = data["choices"][0]["message"]["content"]
            return content.strip()
    except Exception:
        if search_snippets:
            return "搜索结果（AI总结失败）：\n" + "\n".join(f"- {s}" for s in search_snippets[:5])
        return f"[搜索失败] 建议在小红书或大众点评查看'{query}'的最新评价。"


@function_tool
async def calculate_budget(plan_text: str) -> str:
    """从房源方案中提取并计算租房首月真实成本。

    提取项：月租、押金、中介费、物业费、水电费。
    首月成本 = 月租 + 押金 + 中介费 + 物业费 + 预缴水电(约200)。
    """
    # 月租（格式如 2500元/月、¥2500、2500/月）
    rent_match = re.findall(r'[¥]?\s*(\d{3,5})\s*(?:元?/\s*月|元?/?月)', plan_text)
    rent = max(int(r) for r in rent_match) if rent_match else 0

    # 押金（格式如 押一付三、押金2000、押2个月）
    deposit = 0
    deposit_month_match = re.search(r'押([一二两2])\s*付([一二两23])', plan_text)
    if deposit_month_match:
        deposit_months_map = {"一": 1, "二": 2, "两": 2, "1": 1, "2": 2}
        deposit_key = deposit_month_match.group(1)
        deposit_months = deposit_months_map.get(deposit_key, 1)
        deposit = rent * deposit_months
    else:
        deposit_match = re.search(r'押金[：:]?\s*(\d{3,5})', plan_text)
        if deposit_match:
            deposit = int(deposit_match.group(1))

    # 中介费（格式如 中介费1000、中介费半月、无中介费）
    agency_fee = 0
    if "无中介费" in plan_text or "免中介费" in plan_text:
        agency_fee = 0
    else:
        agency_match = re.search(r'中介费[：:]?\s*(\d{3,5})', plan_text)
        if agency_match:
            agency_fee = int(agency_match.group(1))
        elif "半月" in plan_text and rent > 0:
            agency_fee = rent // 2
        elif rent > 0:
            agency_fee = rent // 2  # 默认半月租金

    # 物业费
    property_match = re.search(r'物业费?[：:]?\s*(\d{2,4})', plan_text)
    property_fee = int(property_match.group(1)) if property_match else 0

    # 水电费预缴
    utilities = 200  # 默认预缴200

    total = rent + deposit + agency_fee + property_fee + utilities

    breakdown = (
        f"首月成本明细：\n"
        f"  月租: {rent}元\n"
        f"  押金: {deposit}元\n"
        f"  中介费: {agency_fee}元\n"
        f"  物业费: {property_fee}元\n"
        f"  预缴水电: {utilities}元\n"
        f"  ────────────\n"
        f"  首月总计: {total}元"
    )

    return breakdown


# ── 租房工具 ──

@function_tool
async def search_rental_prices(query: str) -> str:
    """搜索小区租房价格 — DuckDuckGo + 正则提取。
    query格式如'玉兰香苑 租房 价格'，结果包含安居客/链家/贝壳摘要和提取的价格范围。"""
    search_query = f"{query} 租房 价格 site:anjuke.com OR site:lianjia.com OR site:ke.com"

    try:
        from duckduckgo_search import DDGS
        with DDGS() as ddgs:
            results = list(ddgs.text(search_query, max_results=5))

        if not results:
            return f"未找到 {query} 的租房价格信息"

        price_hints = []
        for r in results:
            body = r.get("body", "")
            title = r.get("title", "")
            prices = re.findall(r'(¥?\s*\d{3,5}\s*[-~至]\s*\d{3,5}\s*(?:元|/月)?)', body + title)
            price_hints.extend(prices)

        summary_lines = [f"- {r['title']}: {r['body'][:100]}" for r in results[:3]]
        summary = "\n".join(summary_lines)
        if price_hints:
            summary += f"\n\n💡 提取到的价格范围: {', '.join(price_hints[:5])}"

        return summary
    except ImportError:
        return f"搜索功能不可用(需安装 duckduckgo_search): {query}"
    except Exception as e:
        return f"搜索失败: {str(e)}"
