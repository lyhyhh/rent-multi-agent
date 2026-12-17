# 多 Agent 租房咨询系统

问一句"张江上班，预算 3000，步行 20 分钟以内"，系统派出 7 个 Agent 分头去查：高德搜小区、算通勤路线和时长、查周边配套、搜口碑、算首月开销，然后汇总成 TOP3 推荐并打分；拿到合同可以直接丢进来逐条审风险。

上海租房场景，避坑导向。

## 为什么是 7 个 Agent，而不是一个 Prompt

四个专家的活各自要调不同的外部数据，一次大模型调用既拿不到实时数据，也只能串行：

| Agent | 职责 | 手上的工具 |
|-------|------|-----------|
| T0 需求解析 | 把自然语言抠成结构化 JSON（城市/区域/预算/通勤方式/特殊需求）；缺信息最多追问 1 轮 | — |
| T1 通勤分析 | 搜目标区域小区 → 逐个算到公司的通勤时间，筛掉超预算的 | 高德 POI、高德路径规划 |
| T2 房源搜索 | 小区周边配套、租金行情 | 高德周边检索、房租搜索、高德 POI |
| T3 舆情调查 | 搜已入住评价、避坑信息 | 口碑搜索（DuckDuckGo + DeepSeek 摘要） |
| T4 费用计算 | 首月开销拆分：押金 / 中介费 / 水电 / 通勤 | 费用计算器 |
| T5 决策顾问 | 汇总四位专家意见，出 TOP3 + 坐标 + 风险提示 | 6 维评分、高德路径规划 |
| T6 合同审查 | 逐条对照法律知识库审合同 | —（注入 `rental_law.txt`） |

编排在 `python-backend/rent_api.py`：

```
T0 解析需求
    ↓
T1 / T2 / T3 / T4  ← asyncio.gather 四路并行
    ↓
T5 汇总 → TOP3（流式吐字）
    ↓
（用户丢合同）T6 单独走，不进圆桌
```

四个专家的结果用 `asyncio.gather` 一起等，整轮耗时取决于最慢的那一路，不是四路相加。任意一路报错不影响其他三路，T5 会把失败的那路标成"暂不可用"继续汇总。

## 不跑全流程的分支

每次都跑 7 个 Agent 太贵也太慢，所以入口先做分诊：

- **合同审查**：消息里带"合同 / 审查 / 条款 / 违约 / 转租"且长度 > 20 → 直接派 T6，不重跑圆桌。
- **跟进问题**：已有对话历史，且消息 ≤ 15 字或含"押金 / 地铁 / 还有 / 换一个 / 口碑"等关键词 → 走快速应答（T4，2-3 句），不重新生成整套对比。
- **独立简单查询**：首轮只问通勤或合同 → 简单模式。

## 6 维评分引擎

`rent/rent_scoring.py`，纯函数，不依赖大模型，可单独跑：

| 维度 | 权重 | 算法 |
|------|------|------|
| 价格合理性 | 0.30 | 不超预算 → 高斯衰减，越省分越高；超预算 → 每超 1% 扣 0.8 分 |
| 通勤便利度 | 0.30 | 不超目标时长 → 高斯衰减；超出 → 每分钟扣 4 分 |
| 口碑评价 | 0.20 | 5 分制 ×20 |
| 周边配套 | 0.10 | 每项配套 20 分，满分 100 |
| 房龄 | 0.05 | 每 1 年扣 3 分 |
| 加分项 | 0.05 | 电梯 +25、独卫 +25 |

权重写在文件顶部的 `DEFAULT_WEIGHTS` 里，改权重不用动逻辑。总分向下取整，同时返回各项分数和文字拆解（"价格 X 分 + 通勤 Y 分 + …"），面试或答辩时能直接解释每个分怎么来的。

## 合同审查

`rent/rental_law.txt` 是一个 3.4KB 的法律知识库，按 8 类风险点整理：押金、违约金/提前解约、转租、维修责任、水电燃气、中介费/服务费、格式条款、必备条款，每类写了法定上限、法律依据（《民法典》条款）、常见陷阱。T6 启动时把整个知识库注入指令，输出按风险等级分档：

```
⚠️ 合同风险分析（X 处风险）
🔴 高风险：[条款名]  原文 + 问题（依据知识库）+ 建议修改文本 + 谈判话术
🟡 需关注：[条款名]  ...
🟢 正常：[条款名]
```

## 护栏

`rent/guardrails.py` 的 `rent_relevance_guardrail` 挂在 T0 和 T6 的输入上：跑一个轻量 Agent 判断是不是租房话题，不是就拦下来回固定话术（"我只能回答与租房相关的问题"）。≤ 15 字的短回复直接放行——追问环节用户只会回"张江""3000""整租"，不加这条会误杀。

## 接口

后端 FastAPI（`python-backend/main.py`）：

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/health` | 健康检查 |
| GET | `/api/agents` | 返回 7 个 Agent 的名字、描述、工具列表 |
| POST | `/api/rent` | 主入口，SSE 流式返回 |

SSE 事件类型：`session`（会话 id）、`agents`、`context`、`phase`（当前阶段提示）、`expert_start` / `expert_done`（每个专家的开始与一句话摘要）、`text`（正文增量，带 agent 名）、`guardrail`、`error`、`done`。

会话持久化在 `session_store.py`，落 `python-backend/data/sessions/*.json`，重启服务后多轮对话还能接上。

## 前端

`ui/` 是 Next.js 15 + React 19 + Tailwind：

- `TabBar.tsx` 四个页签：**Agent**（对话）、**房源**（对比卡片 `HouseCard.tsx`）、**地图**（`MapCompare.tsx` 多小区位置对比）、**合同**
- `app/api/rent/route.ts` 是 Next 端的转发代理，把后端 SSE 原样透传给浏览器，关掉了缓冲（`Cache-Control: no-cache, no-transform`）
- 本地模型默认 `gpt-5.2`，设 `USE_DEEPSEEK=true` 走 `deepseek-chat`（OpenAI Agents SDK + 自定义 OpenAIProvider）

## 运行

后端（需要 Python 3.11+，依赖 OpenAI Agents SDK）：

```bash
cd python-backend
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt

cp .env.example .env
# 编辑 .env：DEEPSEEK_API_KEY=... 、USE_DEEPSEEK=true 、AMAP_API_KEY=...

uvicorn main:app --host 0.0.0.0 --port 8000
```

前端（另开终端）：

```bash
cd ui
npm install
npm run dev          # http://localhost:3000，接口默认转发到 http://127.0.0.1:8000
```

跨机或换端口时给前端设环境变量 `BACKEND_URL`。

不填高德 Key 也能跑起来：POI 搜索会退回 `rent/rent_data.py` 里的张江本地兜底数据（5 个小区 + 合同风险速查），但通勤路线和周边检索不可用。

## 目录结构

```
python-backend/
├── main.py                # FastAPI 入口
├── rent_api.py            # 编排：分诊 → T0 → 四路并行 → T5 → SSE
├── session_store.py       # 会话落盘，重启可恢复
├── memory_store.py        # ChatKit 的 MemoryStore 实现
└── rent/
    ├── rent_agents.py     # 7 个 Agent 与指令
    ├── rent_tools.py      # 高德 POI/路径/周边、口碑搜索、费用计算、租金搜索
    ├── rent_scoring.py    # 6 维加权评分
    ├── rent_data.py       # 上海张江兜底数据 + 合同风险速查
    ├── guardrails.py      # 租房相关性护栏
    ├── rental_law.txt     # 合同审查法律知识库（8 类风险点）
    └── model_config.py    # gpt-5.2 / deepseek-chat 切换
ui/
├── app/                   # page.tsx + api/rent 转发代理
└── components/            # simple-chat / HouseCard / MapCompare / TabBar
```

## 出处

起点是 OpenAI 官方的 [openai-cs-agents-demo](https://github.com/openai/openai-cs-agents-demo)（MIT，原 LICENSE 已保留），沿用了它的 OpenAI Agents SDK 骨架、护栏脚本写法和 ChatKit 的会话存储接口。租房业务部分为重写：7 个 Agent 的指令与工具、高德地图接入、并行编排与分诊、6 维评分引擎、法律知识库与合同审查、SSE 接口、前端四个模块。

## 已知不足

- 房源和租金来自搜索与兜底数据，没有接真实房源库；同一城市不同区域的覆盖取决于高德 POI 的返回质量。
- 口碑检索基于 DuckDuckGo 抓取，再让大模型摘要，可能被反爬拦截，也不保证每条评价可追溯。
- 合同审查只是风险提示，不能替代律师意见；知识库是按公开法规条文整理的摘要，不是法规原文库。
- 没有自动化测试，也没有做失败重试之外的容错；一轮圆桌要调十几个工具，成本和耗时不低。
- 兜底数据只覆盖上海张江的几个小区，换城市在没 Key 的情况下信息会很薄。
