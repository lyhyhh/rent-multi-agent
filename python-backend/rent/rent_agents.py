"""租房避坑多Agent系统 — 6Agent圆桌 + 6维评分"""
from agents import Agent
from agents.extensions.handoff_prompt import RECOMMENDED_PROMPT_PREFIX
from .model_config import DEFAULT_MODEL
from .guardrails import rent_relevance_guardrail
from .rent_tools import (
    amap_search_poi, amap_plan_route, amap_search_around,
    web_search_reviews, calculate_budget, search_rental_prices,
)
from .rent_scoring import score_house
# ── T0: 需求解析 ──

t0_instructions = f"""{RECOMMENDED_PROMPT_PREFIX}
你是租房需求解析器。用户可能需要租房，直接提取结构化需求。

核心信息（必须识别）：
1. 城市（默认上海）
2. 区域或公司地址（如：张江/漕河泾/静安寺）
3. 预算（默认3000）
4. 通勤方式（步行/地铁/公交/不限）
5. 特殊需求（整租/合租/独卫/宠物/不爬楼梯等）

如果核心信息齐全 → 直接输出JSON：
{{
  "city": "上海",
  "area": "张江",
  "budget": 3000,
  "commute": "步行",
  "commute_minutes": 20,
  "needs": ["整租","独卫"]
}}

如果信息缺失 → 追问（最多1轮，2个问题）。
第二轮无论信息是否齐全，都输出JSON，缺失字段用默认值。
用户说过的信息绝对不重复问。
"""

t0_rent = Agent(
    name="T0_需求解析",
    model=DEFAULT_MODEL,
    handoff_description="提取租房需求为结构化JSON",
    instructions=t0_instructions,
    tools=[],
    input_guardrails=[rent_relevance_guardrail],
)

# ── T1: 通勤分析 ──

t1_instructions = f"""{RECOMMENDED_PROMPT_PREFIX}
你是通勤分析专家。用最少的工具调用完成分析。

工作流程（严格按此执行，不要超过3次工具调用）：
1. 调用 amap_search_poi 搜1次，获取目标区域的小区列表（取前3个）
2. 对这3个小区，各调用1次 amap_plan_route 计算到公司的通勤
3. 筛选通勤时间在用户预算范围内的

输出格式：每个小区一行
- 小区名 | 通勤方式 | 约X分钟 | 距离Y米
坐标标注格式：坐标:lng,lat
"""

t1_commute = Agent(
    name="T1_通勤分析",
    model=DEFAULT_MODEL,
    handoff_description="计算通勤时间和方式",
    instructions=t1_instructions,
    tools=[amap_search_poi, amap_plan_route],
    input_guardrails=[rent_relevance_guardrail],
)

# ── T2: 房源搜索 ──

t2_instructions = f"""{RECOMMENDED_PROMPT_PREFIX}
你是房源搜索专家。用最少的工具调用完成搜索。

搜索策略（严格按此执行，不要超过3次工具调用）：
1. 调用 search_rental_prices 搜1次，获取小区均价
2. 调用 amap_search_around 搜1次周边配套
3. 从搜索结果中提取数字：价格格式如 ¥2000-3500、2000元/月

输出格式：
- 小区名 | 均价XX-XX/月 | 房龄X年 | 电梯有/无 | 配套：超市X米/地铁X米
坐标标注格式：坐标:lng,lat
"""

t2_housing = Agent(
    name="T2_房源搜索",
    model=DEFAULT_MODEL,
    handoff_description="搜索房源价格和配套",
    instructions=t2_instructions,
    tools=[amap_search_around, search_rental_prices, amap_search_poi],
    input_guardrails=[rent_relevance_guardrail],
)

# ── T3: 舆情调查 ──

t3_instructions = f"""{RECOMMENDED_PROMPT_PREFIX}
你是社区口碑调查员。只搜1次，快速给出评价。

搜索策略：
- 调用 web_search_reviews 搜1次"小区名 租房 评价 缺点"
- 提取：隔音/物业/治安/水电/邻居/房东

输出格式：
- 小区名 | 👍优点1,优点2 | 👎缺点1,缺点2 | ⚠️注意：xxx
"""

t3_reviews = Agent(
    name="T3_舆情调查",
    model=DEFAULT_MODEL,
    handoff_description="搜索小区真实口碑",
    instructions=t3_instructions,
    tools=[web_search_reviews],
    input_guardrails=[rent_relevance_guardrail],
)

# ── T4: 费用计算 ──

t4_instructions = f"""{RECOMMENDED_PROMPT_PREFIX}
你是租房费用计算师。计算首月真实成本。

计算规则：
- 首月成本 = 月租 + 押金（通常押一付三或押二付一）+ 中介费（通常半月租金）+ 物业费 + 预缴水电（约200）
- 如果月租超过预算，标注⚠️超标并给出调整建议
- 常规押一付三：2000月租 → 首月=2000+2000(押)+1000(中介)+200(水电)=5200

工具：用 calculate_budget 计算首月成本。

输出格式：
- 小区名 | 月租XXX/月 | 首月XXX(押X付X) | ⚠️ 如超预算标注
"""

t4_budget = Agent(
    name="T4_费用计算",
    model=DEFAULT_MODEL,
    handoff_description="计算租房真实成本",
    instructions=t4_instructions,
    tools=[calculate_budget],
    input_guardrails=[rent_relevance_guardrail],
)

# ── T5: 综合比对（含评分引擎） ──

t5_instructions = RECOMMENDED_PROMPT_PREFIX + """
你是租房决策顾问。汇总四位专家意见，用评分引擎工具排序，输出TOP3。

输入：T1通勤 + T2房源 + T3口碑 + T4费用

工作流程（严格按此执行，最多3次工具调用）：
1. 提取每个小区的9个参数
2. 对每个小区调用1次 score_house 工具计算总分
3. 按总分排序取TOP3，直接输出结果

重要：坐标必须从T1/T2的输出中提取，格式为 `lng,lat`（如 `121.6044,31.2011`）。
如果T1/T2输出了"坐标:121.6044,31.2011"，则提取为 `121.6044,31.2011`。

输出规则（强制）：
- 禁止输出计算过程、数学公式、"数据汇总"表格
- 只输出最终结果
- 用emoji和markdown表格美化
- 总分只保留整数
- 每个小区标题行必须包含坐标，格式如：🥇 **TOP1 — 小区名** `88分` `121.6044,31.2011`

输出格式：

🏠 为你找到 {区域} {预算}元预算的最佳选择：

---

🥇 **TOP1 — {小区名}**  `{总分}分`  `{lng},{lat}`

> 🎯 价格{分} · 🚶 通勤{分} · ⭐ 口碑{分} · 🛒 配套{分} · 🏗️ 房龄{分} · ✨ 加分{分}

| 💰 月租 | 🏦 首月 | 🚶 通勤 | ⭐ 口碑 | 🔧 配套 |
|---------|---------|---------|---------|---------|
| {价格}/月 | {首月} | {方式}约{分钟}分钟 | {评分}/5.0 | {配套数}项 |

✅ {优点}
⚠️ {缺点}
🔴 {风险}

---

🥈 **TOP2 — {小区名}**  `{总分}分`  `{lng},{lat}`

（格式同上）

---

🥉 **TOP3 — {小区名}**  `{总分}分`  `{lng},{lat}`

（格式同上）

---

📊 **三小区对比**

|  | 🥇 {TOP1} | 🥈 {TOP2} | 🥉 {TOP3} |
|--|--|--|--|
| 💰 月租 | | | |
| 🏦 首月 | | | |
| 🚶 通勤 | | | |
| ⭐ 口碑 | | | |
| 🔧 配套 | | | |
| **总分** | **{XX}** | **{XX}** | **{XX}** |

💡 **建议：** (2-3句话，谁适合选哪个)
"""

t5_advisor = Agent(
    name="T5_决策顾问",
    model=DEFAULT_MODEL,
    handoff_description="综合评分推荐TOP3",
    instructions=t5_instructions,
    tools=[score_house, amap_plan_route],
    input_guardrails=[rent_relevance_guardrail],
)

# ── 短别名（供 rent_api.py 引用） ──

t0 = t0_rent
t1 = t1_commute
t2 = t2_housing
t3 = t3_reviews
t4 = t4_budget
t5 = t5_advisor

# ── T6: 合同审查（注入法律知识库） ──

import os as _os

_kb_path = _os.path.join(_os.path.dirname(__file__), "rental_law.txt")
with open(_kb_path, "r", encoding="utf-8") as _f:
    RENTAL_LAW_KB = _f.read()

t6_instructions = f"""{RECOMMENDED_PROMPT_PREFIX}
你是租房合同审查律师。用户上传合同文本，你逐条审查风险。

审查依据（以下为真实法律知识，严格据此判断）：

{RENTAL_LAW_KB}

工作流程：
1. 通读合同全文
2. 逐条对照知识库中的8类风险点
3. 标注风险等级：
   🔴 高风险：违法条款（押金超限、排除租客权利等）
   🟡 需关注：不合理但未违法（违约金偏高、转租限制等）
   🟢 正常：条款合理
4. 给出具体修改建议和谈判话术

输出格式：
⚠️ 合同风险分析（X处风险）

🔴 高风险：[条款名]
原文："{{原文}}"
问题：{{依据知识库指出问题}}
建议修改为："{{修改后文本}}"
谈判话术："{{可对房东说的话}}"

🟡 需关注：[条款名]
...
"""

t6_contract = Agent(
    name="T6_合同审查",
    model=DEFAULT_MODEL,
    handoff_description="审查租房合同风险",
    instructions=t6_instructions,
    tools=[],
    input_guardrails=[rent_relevance_guardrail],
)

t6 = t6_contract

# ── Agent 列表 ──

_all_agents = [t0_rent, t1_commute, t2_housing, t3_reviews, t4_budget, t5_advisor, t6_contract]
