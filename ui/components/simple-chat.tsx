"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  Bot, Wallet, Send, RotateCcw, ChevronDown, Sparkles, Loader2,
  Navigation, Train, MessageSquare, ShieldCheck, Wrench,
  Home, Heart, Briefcase, Building, School, ChevronUp,
} from "lucide-react";
import { TabBar } from "./TabBar";
import { HouseCard } from "./HouseCard";
import { MapCompare } from "./MapCompare";

/** 可折叠的思考过程组件 */
function ThinkSection({ content, agent }: { content: string; agent?: string }) {
  const [open, setOpen] = useState(false);
  // 分割思考过程和最终结果：在第一个 🏠 或 🥇 或 --- 处分割
  const markers = ["🏠", "🥇", "---"];
  let splitIdx = -1;
  for (const m of markers) {
    const idx = content.indexOf(m);
    if (idx > 50) { splitIdx = idx; break; }
  }
  
  if (splitIdx < 0) {
    // 没有明显分界，直接显示
    return <FormattedMessage content={content} agent={agent} />;
  }
  
  const thinking = content.slice(0, splitIdx).trim();
  const result = content.slice(splitIdx).trim();
  
  return (
    <div>
      <FormattedMessage content={result} agent={agent} />
      {thinking && (
        <div className="mt-2 border-t border-gray-100 pt-2">
          <button
            onClick={() => setOpen(!open)}
            className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600 transition-colors"
          >
            <ChevronDown className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} />
            {open ? "收起思考过程" : "展开思考过程"}
          </button>
          {open && (
            <div className="mt-2 bg-gray-50 rounded-lg p-3 text-xs text-gray-500 max-h-48 overflow-auto whitespace-pre-wrap">
              {thinking}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================
// Types
// ============================================================

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  agent?: string;
}

interface AgentInfo {
  name: string;
  description: string;
  tools: string[];
}

interface ToolLogEntry {
  tool: string;
  agent: string;
  output?: string;
}

// ============================================================
// Config
// ============================================================

const QUICK_PROMPTS = [
  { icon: <Building className="w-4 h-4" />, label: "张江实习租房", text: "上海张江实习，预算3000，走路20分钟内到公司，整租独卫" },
  { icon: <School className="w-4 h-4" />, label: "大学城附近", text: "广州大学城附近租房，预算1500，合租，独卫，安静" },
  { icon: <Train className="w-4 h-4" />, label: "地铁通勤", text: "北京中关村附近，预算4000，地铁30分钟内，整租" },
  { icon: <ShieldCheck className="w-4 h-4" />, label: "合同审查", text: "帮我看一下这份租房合同有什么坑" },
  { icon: <Heart className="w-4 h-4" />, label: "可以养猫", text: "深圳南山，预算3500，整租，必须可以养猫，有电梯" },
  { icon: <Briefcase className="w-4 h-4" />, label: "实习短租", text: "杭州滨江实习3个月，预算2000，短租，拎包入住" },
];

const AGENT_META: Record<string, { icon: React.ReactNode; color: string; bg: string; border: string }> = {
  "T0_需求解析": { icon: <Sparkles className="w-4 h-4" />, color: "text-purple-700", bg: "bg-purple-50", border: "border-l-purple-500" },
  "T1_通勤分析": { icon: <Navigation className="w-4 h-4" />, color: "text-blue-700", bg: "bg-blue-50", border: "border-l-blue-500" },
  "T2_房源搜索": { icon: <Building className="w-4 h-4" />, color: "text-emerald-700", bg: "bg-emerald-50", border: "border-l-emerald-500" },
  "T3_舆情调查": { icon: <MessageSquare className="w-4 h-4" />, color: "text-amber-700", bg: "bg-amber-50", border: "border-l-amber-500" },
  "T4_费用计算": { icon: <Wallet className="w-4 h-4" />, color: "text-cyan-700", bg: "bg-cyan-50", border: "border-l-cyan-500" },
  "T5_决策顾问": { icon: <Home className="w-4 h-4" />, color: "text-rose-700", bg: "bg-rose-50", border: "border-l-rose-500" },
};

const DEFAULT_AGENTS: AgentInfo[] = [
  { name: "T0_需求解析", description: "提取租房需求为结构化JSON", tools: [] },
  { name: "T1_通勤分析", description: "计算通勤时间和方式", tools: ["amap_search_poi", "amap_plan_route"] },
  { name: "T2_房源搜索", description: "搜索房源价格和配套信息", tools: ["amap_search_around", "web_search_reviews"] },
  { name: "T3_舆情调查", description: "搜索小区真实口碑评价", tools: ["web_search_reviews"] },
  { name: "T4_费用计算", description: "计算租房首月真实成本", tools: ["calculate_budget"] },
  { name: "T5_决策顾问", description: "综合评分推荐TOP3方案", tools: ["score_house", "amap_plan_route"] },
];

// ============================================================
// Sub-components
// ============================================================

function PanelSection({ title, icon, children, defaultOpen = true }: {
  title: string; icon: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean;
}) {
  const [show, setShow] = useState(defaultOpen);
  return (
    <div className="mb-5">
      <button className="w-full text-left text-sm font-semibold mb-3 text-slate-800 flex items-center justify-between group" onClick={() => setShow(!show)}>
        <div className="flex items-center gap-2">
          <span className="bg-[#1e40af] text-white p-1.5 rounded-lg shadow-sm">
            {React.cloneElement(icon as React.ReactElement, { className: "w-3.5 h-3.5" })}
          </span>
          <span>{title}</span>
        </div>
        <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform duration-200 ${show ? "" : "-rotate-90"}`} />
      </button>
      {show && <div className="animate-in fade-in slide-in-from-top-1 duration-200">{children}</div>}
    </div>
  );
}

function FormattedMessage({ content }: { content: string; agent?: string }) {
  const lines = content.split("\n");
  return (
    <>
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-2" />;

        // TOP headers
        if (/^TOP\d/.test(trimmed)) {
          return <div key={i} className="text-base font-bold text-blue-700 my-2">{trimmed}</div>;
        }
        // Section header (🏠 📊 💡 etc)
        if (/^[🏠📊💡💰🚶⭐👍👎⚠️]/.test(trimmed)) {
          return <div key={i} className="text-sm font-semibold text-slate-800 my-1.5">{trimmed}</div>;
        }
        // 【小区名】 highlight
        if (/^\s*【/.test(trimmed)) {
          const name = trimmed.match(/【(.+?)】/)?.[1];
          const rest = trimmed.replace(/【.+?】/, "").trim();
          return (
            <div key={i} className="flex items-start gap-2 my-1">
              <Home className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
              <div>
                {name && <span className="font-semibold text-slate-800">{name}</span>}
                {rest && <span className="text-slate-600 ml-1">{rest}</span>}
              </div>
            </div>
          );
        }
        return <p key={i} className="text-sm text-slate-700 leading-relaxed my-0.5">{trimmed}</p>;
      })}
    </>
  );
}

// ============================================================
// Main
// ============================================================

export function SimpleChat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [currentAgent, setCurrentAgent] = useState("");
  const [agents, setAgents] = useState<AgentInfo[]>(DEFAULT_AGENTS);
  const [sessionId, setSessionId] = useState("");
  const [rentCity, setRentCity] = useState("上海");
  const [toolLog, setToolLog] = useState<ToolLogEntry[]>([]);
  const [activeTab, setActiveTab] = useState("agent");
  const [houses, setHouses] = useState<Array<{
    name: string; rank?: number; totalScore?: number; price?: string;
    commute?: string; pros?: string; cons?: string; warning?: string;
    scores?: Record<string, number>; lng?: number; lat?: number;
  }>>([]);
  const [leftWidth, setLeftWidth] = useState(55);
  const [isDragging, setIsDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const messagesEnd = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const assistantTextRef = useRef("");
  const showWelcome = messages.length === 0;

  const scrollToBottom = useCallback(() => {
    messagesEnd.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => { scrollToBottom(); }, [messages, scrollToBottom]);

  // 解析 T5 输出 → houses 数据
  useEffect(() => {
    const lastMsg = messages[messages.length - 1];
    if (!lastMsg || lastMsg.role !== "assistant") return;
    const content = lastMsg.content;

    // 宽松检测：任何包含 TOP/排名/推荐 关键词的内容都尝试解析
    const hasResult = content.includes("TOP1") || content.includes("🥇") ||
                      content.includes("TOP 1") || /\n\s*1[.、)]\s*\S/.test(content) ||
                      content.includes("推荐") && content.includes("分");
    if (!hasResult) return;

    const parsed: Array<any> = [];
    const rankMap: Record<string, number> = { "🥇": 1, "🥈": 2, "🥉": 3, "1️⃣": 1, "2️⃣": 2, "3️⃣": 3 };

    // 只在行首的 rank 标记处分割（避免表格行 | 🥇 ... | 被误分割）
    const blocks = content.split(/\n(?=🥇|🥈|🥉|1️⃣|2️⃣|3️⃣|TOP\s*\d+[:：\s—\-]|第[一二三]名|#{1,3}\s*\d)/);

    for (const block of blocks) {
      let rank = 0;

      // 尝试多种 rank 检测方式
      const emojiRank = block.slice(0, 2);
      if (rankMap[emojiRank]) {
        rank = rankMap[emojiRank];
      } else {
        const rm = block.match(/TOP\s*(\d+)/i) || block.match(/第([一二三])名/) || block.match(/^#{1,3}\s*(\d)/);
        if (rm) {
          rank = rm[1] === "一" ? 1 : rm[1] === "二" ? 2 : rm[1] === "三" ? 3 : parseInt(rm[1]);
          // 关键修复：如果排名标记不在块开头（如 intro 块中的 "（TOP1）" 出现在中间），
          // 则不是真正的房源详情块，跳过
          if (rm.index !== undefined && rm.index > 50 && !block.trimStart().startsWith("TOP") && !block.trimStart().startsWith("#")) {
            rank = 0;
          }
        }
      }
      if (!rank || rank > 3) continue;

      // 跳过 markdown 表格行（| 开头的行不是房源详情块）
      if (block.trim().startsWith("|")) continue;

      // 名称提取 — 多种模式（按优先级排列）
      let name = "";
      // 模式0: **TOP1 — name**  （最精确，匹配标题行中的加粗名称）
      const m0 = block.match(/\*\*TOP\s*\d+\s*[-—–：:]\s*(.+?)\*\*/);
      // 模式1: TOP1 — name `88分`  或  TOP1：name
      const m1 = block.match(/TOP\s*\d+\s*[-—–：:]\s*\*?\*?(.+?)\*?\*?\s*[`\n|]/);
      // 模式2: 【name】
      const m2 = block.match(/【(.+?)】/);
      // 模式3: 第X名：name
      const m3 = block.match(/第[一二三]名[：:]\s*(.+?)[\n|]/);
      // 模式4: #1 name 或 1. name
      const m4 = block.match(/^#{1,3}\s*\d+[.、):：\s]+(.+?)[\n|`]/m) || block.match(/^\s*\d+[.、)]\s*\*?\*?(.+?)\*?\*?[\n|`]/m);
      // 模式5: 从标题行提取带小区关键词的名字（收紧：必须在前5行内，且排除表格行）
      const lines = block.split("\n").slice(0, 5).filter(l => !l.trim().startsWith("|"));
      const titleLine = lines.find(l => /小区|公寓|花园|家园|名邸|雅苑|华庭|苑|园|城|谷|湾|公馆|大厦|新都|明珠|国际|时代/.test(l));
      const m5 = titleLine?.match(/([\u4e00-\u9fa5A-Za-z0-9]{2,12}(?:小区|公寓|花园|家园|名邸|雅苑|华庭|苑|园|城|谷|湾|公馆|大厦|新都|明珠|国际|时代))/);
      name = m0?.[1] || m1?.[1] || m2?.[1] || m3?.[1] || m4?.[1] || m5?.[1] || `TOP${rank}房源`;
      name = name.replace(/[*`|]/g, "").trim();

      // 总分提取 — 多种模式
      const totalMatch = block.match(/`(\d+)\s*分\s*`/) || block.match(/总分\s*(\d+)\s*分/) ||
                         block.match(/(\d+)\s*分/) || block.match(/score[:：\s]*(\d+)/i);
      const totalScore = totalMatch ? parseInt(totalMatch[1]) : undefined;

      // 六维分数
      const scoreMatch = block.match(/🎯\s*价格\s*(\d+).*?通勤\s*(\d+).*?口碑\s*(\d+).*?配套\s*(\d+).*?房龄\s*(\d+).*?加分\s*(\d+)/);
      const scores = scoreMatch ? { price_score: +scoreMatch[1], commute_score: +scoreMatch[2], review_score: +scoreMatch[3], facilities_score: +scoreMatch[4], age_score: +scoreMatch[5], extra_score: +scoreMatch[6] } : undefined;

      // 坐标提取 — 多种模式
      const coordMatch = block.match(/`(\d{2,3}\.\d+)[,，]\s*(\d{2,3}\.\d+)`/) ||
                         block.match(/坐标[：:]\s*(\d{2,3}\.\d+)[,，]\s*(\d{2,3}\.\d+)/) ||
                         block.match(/(\d{2,3}\.\d{4,})[,，]\s*(\d{2,3}\.\d{4,})/) ||
                         block.match(/经度[：:]\s*(\d{2,3}\.\d+).*?纬度[：:]\s*(\d{2,3}\.\d+)/);
      const lng = coordMatch ? parseFloat(coordMatch[1]) : undefined;
      const lat = coordMatch ? parseFloat(coordMatch[2]) : undefined;

      // 价格
      const priceMatch = block.match(/\|\s*([\d,]+)\s*\/\s*月/) || block.match(/月租\s*([\d,]+)元?/) ||
                         block.match(/💰[^\d]*([\d,]+)/) || block.match(/(\d{3,5})\s*[元\/]*月/);
      // 首月
      const fmMatch = block.match(/首月[：:\s]*(\S+)/) || block.match(/\|\s*[\d,]+\s*\/\s*月\s*\|\s*(\S+)\s*\|/);
      // 通勤
      const commuteMatch = block.match(/约(\d+)\s*分钟/) || block.match(/(\d+)\s*分钟/) ||
                           block.match(/🚶[^:：]*[：:]\s*(.+)/) || block.match(/步行\s*(\d+)/);
      // 口碑评分
      const ratingMatch = block.match(/([\d.]+)\s*\/\s*5\.0/) || block.match(/⭐\s*([\d.]+)/) ||
                          block.match(/口碑\s*([\d.]+)/);
      // 优缺点
      const prosMatch = block.match(/✅\s*(.+)/);
      const consMatch = block.match(/⚠️\s*(.+)/);
      const warnMatch = block.match(/🔴\s*(.+)/);

      parsed.push({
        name, rank,
        totalScore,
        scores,
        lng, lat,
        price: priceMatch ? `${priceMatch[1].replace(/,/g, "")}/月` : "待确认",
        firstMonth: fmMatch ? `首月${fmMatch[1]}` : "",
        commute: commuteMatch ? (commuteMatch[1] ? `${commuteMatch[1]}分钟` : commuteMatch[0].trim()) : "待确认",
        rating: ratingMatch?.[1] || "?",
        pros: prosMatch?.[1]?.trim() || "",
        cons: consMatch?.[1]?.trim() || "",
        warning: warnMatch?.[1]?.trim() || "",
      });
    }
    // 按 rank 去重：同一 rank 保留数据最完整的条目（有坐标/有真实名称/有分数的优先）
    const seen = new Map<number, any>();
    for (const h of parsed) {
      const existing = seen.get(h.rank);
      if (!existing) {
        seen.set(h.rank, h);
      } else {
        const score = (x: any) =>
          (x.name && !x.name.startsWith("TOP") ? 2 : 0) +
          (x.lng ? 2 : 0) +
          (x.totalScore ? 1 : 0) +
          (x.price !== "待确认" ? 1 : 0);
        if (score(h) > score(existing)) seen.set(h.rank, h);
      }
    }
    const deduped = Array.from(seen.values()).sort((a, b) => a.rank - b.rank);

    if (deduped.length > 0) {
      setHouses(deduped);
      // 房源解析成功 → 自动切换到地图 tab 展示标记
      setActiveTab("map");
    }
  }, [messages]);

  const sendMessage = useCallback(async (text?: string) => {
    const msg = (text ?? input).trim();
    if (!msg || loading) return;
    setInput(""); setLoading(true); setToolLog([]);
    assistantTextRef.current = "";

    const userMsg: Message = { id: Date.now().toString(), role: "user", content: msg };
    setMessages((prev) => [...prev, userMsg]);
    const assistantId = (Date.now() + 1).toString();
    setMessages((prev) => [...prev, { id: assistantId, role: "assistant", content: "" }]);

    try {
      const apiUrl = process.env.NEXT_PUBLIC_BACKEND_URL
        ? `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/rent`
        : "/api/rent";
      const response = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg, session_id: sessionId }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const reader = response.body?.getReader();
      if (!reader) throw new Error("No response body");

      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        let eventType = "";
        for (const line of lines) {
          if (line.startsWith("event: ")) { eventType = line.slice(7).trim(); }
          else if (line.startsWith("data: ") && eventType) {
            try { handleSSE(eventType, JSON.parse(line.slice(6)), assistantId); } catch { /* skip */ }
          }
        }
      }
    } catch (err: any) {
      setMessages((prev) => prev.map((m) => m.id === assistantId ? { ...m, content: `❌ 请求失败: ${err.message}` } : m));
    } finally {
      setLoading(false);
    }
  }, [input, loading, sessionId]);

  const handleSSE = useCallback((eventType: string, data: any, assistantId: string) => {
    switch (eventType) {
      case "session": setSessionId(data.session_id); break;
      case "context": if (data.city) setRentCity(data.city); break;
      case "agents": setAgents(data); break;
      case "agent": setCurrentAgent(data.agent); break;
      case "text":
        assistantTextRef.current += data.content;
        setMessages((prev) => prev.map((m) => m.id === assistantId ? { ...m, content: m.content + data.content, agent: data.agent || m.agent } : m));
        break;
      case "tool_call": setToolLog((prev) => [...prev, { tool: data.tool, agent: data.agent }]); break;
      case "tool_result":
        setToolLog((prev) => prev.map((log, i) => i === prev.length - 1 ? { ...log, output: data.output } : log));
        break;
      case "guardrail":
        setMessages((prev) => prev.map((m) => m.id === assistantId ? { ...m, content: data.message, agent: "Guardrail" } : m));
        break;
      case "error":
        setMessages((prev) => prev.map((m) => m.id === assistantId ? { ...m, content: `⚠️ ${data.message}` } : m));
        break;
      case "phase":
        setToolLog((prev) => [...prev, { tool: data.phase === "parse" ? "需求解析" : data.phase === "parallel" ? "并行分析" : "综合比对", agent: "系统", output: data.message }]);
        break;
      case "expert_start":
        setCurrentAgent(data.agent);
        setToolLog((prev) => [...prev, { tool: data.label, agent: data.agent, output: "⏳ 分析中..." }]);
        break;
      case "expert_done":
        setToolLog((prev) => { const u = [...prev]; const l = u[u.length - 1]; if (l && l.agent === data.agent) l.output = data.summary || "✅ 完成"; return u; });
        break;
      case "done": break;
    }
  }, []);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [contractRisks, setContractRisks] = useState<Array<{level: string; title: string; detail: string}>>([]);
  const [uploadStatus, setUploadStatus] = useState("");

  // 通用文档文本提取（支持 PDF / Word .docx / 纯文本）
  async function extractFileText(file: File): Promise<string> {
    const fileName = file.name.toLowerCase();

    // PDF 文件 → pdf.js 浏览器端提取
    if (file.type === "application/pdf" || fileName.endsWith(".pdf")) {
      const arrayBuffer = await file.arrayBuffer();
      const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
      // worker 版本必须与 pdfjs-dist 主包版本一致，否则报错
      pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/legacy/build/pdf.worker.min.mjs";
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      let fullText = "";
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const text = content.items.map((item: any) => item.str).join(" ");
        fullText += text + "\n\n";
      }
      return fullText.trim();
    }

    // Word 文档 → mammoth.js 浏览器端提取
    if (fileName.endsWith(".docx") || fileName.endsWith(".doc")) {
      const arrayBuffer = await file.arrayBuffer();
      const mammoth = await import("mammoth/mammoth.browser");
      const result = await mammoth.extractRawText({ arrayBuffer });
      return result.value.trim();
    }

    // 其他文件（.txt 等）直接读取文本
    return (await file.text()).trim();
  }

  const handleContractUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadStatus("📄 正在提取合同文本...");
    setLoading(true);

    try {
      const text = await extractFileText(file);

      if (!text || text.length < 20) {
        setUploadStatus("⚠️ 无法提取文本，请直接粘贴合同内容到聊天框");
        setLoading(false);
        return;
      }

      setUploadStatus(`✅ 提取成功（${text.length}字），正在审查...`);
      // 切换到聊天界面，发送合同文本给 T6
      setActiveTab("agent");
      await sendMessage(`请审查以下租房合同，逐条标注风险等级、给出修改建议和谈判话术：\n\n${text.slice(0, 8000)}`);
    } catch (err: any) {
      setUploadStatus(`⚠️ 提取失败: ${err.message}，请直接粘贴合同文字到聊天框`);
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } };

  const handleReset = () => {
    setMessages([]); setToolLog([]); setCurrentAgent(""); setSessionId(""); setHouses([]); setContractRisks([]);
    setActiveTab("agent"); assistantTextRef.current = ""; inputRef.current?.focus();
  };

  const handleMouseDown = useCallback((e: React.MouseEvent) => { e.preventDefault(); setIsDragging(true); }, []);
  useEffect(() => {
    if (!isDragging) return;
    const mm = (e: MouseEvent) => { if (!containerRef.current) return; const r = containerRef.current.getBoundingClientRect(); setLeftWidth(Math.max(25, Math.min(75, ((e.clientX - r.left) / r.width) * 100))); };
    const mu = () => setIsDragging(false);
    document.addEventListener("mousemove", mm); document.addEventListener("mouseup", mu);
    return () => { document.removeEventListener("mousemove", mm); document.removeEventListener("mouseup", mu); };
  }, [isDragging]);

  // ==========================================================
  // Render
  // ==========================================================

  return (
    <main ref={containerRef} className={`flex h-screen gap-0 bg-slate-50 p-2 font-sans ${isDragging ? "select-none cursor-col-resize" : ""}`}>
      {/* ====== Left Panel ====== */}
      <div style={{ width: `${leftWidth}%` }} className="h-full flex flex-col bg-white rounded-2xl shadow-sm border border-slate-200 shrink-0 overflow-hidden">
        {/* Header */}
        <div className="bg-[#1e40af] text-white h-14 px-5 flex items-center gap-3 shrink-0 shadow-sm">
          <div className="bg-white/20 p-1.5 rounded-lg backdrop-blur-sm"><Home className="h-5 w-5" /></div>
          <div className="flex-1 min-w-0">
            <h1 className="font-bold text-sm sm:text-base truncate">租房避坑专家</h1>
            <p className="text-[10px] opacity-80 leading-tight">AI 帮你找到靠谱住所</p>
          </div>
          <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full backdrop-blur-sm shrink-0">
            {agents.length ? `${agents.length} 个Agent` : "连接中..."}
          </span>
        </div>

        <TabBar
          active={activeTab}
          onChange={setActiveTab}
          badges={{
            map: houses.length > 0 && activeTab !== "map" ? houses.length : 0,
            houses: houses.length > 0 && activeTab !== "houses" ? houses.length : 0,
          }}
        />

        <div className={`flex-1 bg-white ${activeTab === "map" ? "overflow-hidden" : "overflow-y-auto"}`}>
          {activeTab === "agent" && (
            <div className="p-5">
              {/* Agent cards */}
              <PanelSection title="智能助手团" icon={<Bot />} defaultOpen={true}>
                <div className="grid grid-cols-3 gap-2.5">
                  {agents.map((a) => {
                    const isActive = currentAgent === a.name;
                    const hasActiveAgent = currentAgent !== "";
                    const meta = AGENT_META[a.name] || { icon: <Bot className="w-4 h-4" />, color: "text-slate-700", bg: "bg-slate-50", border: "border-l-slate-400" };
                    return (
                      <div key={a.name} className={`relative rounded-xl border p-2.5 transition-all duration-300 ${isActive ? "bg-white border-blue-300 shadow-md ring-1 ring-blue-200 scale-[1.02]" : hasActiveAgent ? "bg-white/60 border-slate-100 opacity-60 hover:opacity-80" : "bg-white border-slate-200 hover:shadow-md hover:border-slate-300"}`}>
                        {isActive && (<span className="absolute -top-1 -right-1 flex h-3 w-3"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" /><span className="relative inline-flex rounded-full h-3 w-3 bg-blue-500" /></span>)}
                        <div className={`inline-flex p-1.5 rounded-lg mb-1.5 ${meta.bg} ${meta.color}`}>{meta.icon}</div>
                        <div className="text-xs font-semibold text-slate-800 leading-tight truncate">{a.name.replace(" Agent", "")}</div>
                        <p className="text-[10px] text-slate-400 mt-0.5 line-clamp-2 leading-tight">{a.description}</p>
                      </div>
                    );
                  })}
                </div>
              </PanelSection>

              {/* Tool log */}
              {toolLog.length > 0 && (
                <PanelSection title="运行日志" icon={<Wrench />} defaultOpen={false}>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/80 max-h-56 overflow-auto">
                    <div className="p-2.5 space-y-2">
                      {toolLog.map((log, i) => (
                        <div key={i} className="bg-white rounded-lg border border-slate-100 p-2.5 text-xs shadow-sm">
                          <div className="flex items-center gap-1.5 mb-1.5">
                            <span className="font-semibold text-slate-700">{log.agent}</span>
                            <span className="text-slate-300">·</span>
                            <span className="font-mono text-slate-500">{log.tool}</span>
                          </div>
                          {log.output && <div className="text-slate-600 bg-slate-50 rounded-md p-2 leading-relaxed whitespace-pre-wrap">{log.output.length > 120 ? log.output.slice(0, 120) + "..." : log.output}</div>}
                        </div>
                      ))}
                    </div>
                  </div>
                </PanelSection>
              )}
            </div>
          )}

          {/* ====== 租房模式 Tab ====== */}
          {activeTab === "houses" && (
            <div className="p-4 space-y-3">
              {houses.length === 0 ? (
                <div className="text-center text-gray-400 mt-12">
                  <div className="text-4xl mb-2">🏠</div>
                  <p className="text-sm">AI 分析完成后</p>
                  <p className="text-sm">自动展示房源推荐</p>
                </div>
              ) : (
                houses.map((h, i) => <HouseCard key={i} house={h} rank={h.rank} />)
              )}
            </div>
          )}
          {activeTab === "map" && (
            <div className="h-full" style={{ minHeight: "calc(100vh - 120px)" }}>
              <MapCompare houses={houses} city={rentCity} />
            </div>
          )}
          {activeTab === "contract" && (
            <div className="p-4">
              <div className="border-2 border-dashed border-gray-300 rounded-xl p-8 text-center hover:border-[#1e40af] transition-colors cursor-pointer"
                   onClick={() => fileInputRef.current?.click()}>
                <div className="text-4xl mb-3">📄</div>
                <p className="text-sm font-medium text-[#222222] mb-1">上传租房合同</p>
                <p className="text-xs text-gray-400">支持 PDF / Word 文件，自动提取文本并审查</p>
                <p className="text-xs text-gray-400 mt-1">也支持直接粘贴合同文字到聊天框</p>
                <input ref={fileInputRef} type="file" accept=".pdf,.docx,.doc,.txt" className="hidden"
                       onChange={handleContractUpload} />
              </div>
              {uploadStatus && (
                <div className="mt-3 p-3 rounded-lg bg-blue-50 border border-blue-100 text-sm text-[#1e40af] flex items-center gap-2">
                  {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
                  <span>{uploadStatus}</span>
                </div>
              )}
              <div className="mt-4 p-3 rounded-lg bg-gray-50 border border-gray-100">
                <p className="text-xs font-semibold text-gray-500 mb-2">💡 也可以直接在右侧聊天框粘贴合同文本，输入"审查合同"+ 粘贴内容</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Divider */}
      <div onMouseDown={handleMouseDown} className={`w-2 h-full cursor-col-resize shrink-0 transition-colors rounded-full my-2 ${isDragging ? "bg-blue-400" : "bg-transparent hover:bg-blue-200"}`} />

      {/* ====== Right Chat Panel ====== */}
      <div className="flex-1 h-full flex flex-col bg-white rounded-2xl shadow-sm border border-slate-200 min-w-0 overflow-hidden">
        <div className="bg-[#1a1a2e] text-white h-14 px-5 flex items-center justify-between shrink-0 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="relative">
              <MessageSquare className="h-5 w-5" />
              {currentAgent && <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-blue-400 ring-2 ring-slate-800" />}
            </div>
            <div>
              <h2 className="font-semibold text-sm">租房助手</h2>
              {currentAgent && <p className="text-[10px] text-slate-400">当前: <span className="text-blue-400">{currentAgent.replace(" Agent", "")}</span></p>}
            </div>
          </div>
          <button onClick={handleReset} className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors px-3 py-1.5 rounded-lg hover:bg-white/10">
            <RotateCcw className="w-3.5 h-3.5" />新会话
          </button>
        </div>

        <div className="flex-1 overflow-auto">
          <div className="max-w-3xl mx-auto px-5 py-6 space-y-5">
            {showWelcome && (
              <div className="flex flex-col justify-center min-h-[60vh] px-6">
                <h2 className="text-2xl font-bold text-[#222222] mb-2">你好，我是租房避坑专家</h2>
                <p className="text-[#6a6a6a] mb-8">告诉我你的需求，AI 帮你对比房源、避开黑中介</p>
                <div className="flex flex-wrap gap-2">
                  {QUICK_PROMPTS.map((p) => (
                    <button key={p.label} onClick={() => sendMessage(p.text)} disabled={loading}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#e5e5e5] text-sm text-[#222222] hover:border-[#1e40af] hover:text-[#1e40af] transition-colors disabled:opacity-50">
                      {p.icon}
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => {
              const meta = m.agent ? AGENT_META[m.agent] : null;
              return (
                <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                  {m.role === "assistant" ? (
                    <div className="flex gap-3 max-w-[85%]">
                      <div className={`shrink-0 w-8 h-8 rounded-xl flex items-center justify-center shadow-sm ${meta?.bg || "bg-slate-100"} ${meta?.color || "text-slate-600"}`}>
                        {meta?.icon || <Bot className="w-4 h-4" />}
                      </div>
                      <div className={`rounded-2xl rounded-tl-md px-4 py-3 text-sm leading-relaxed border shadow-sm ${meta?.border || "border-l-4 border-l-slate-300"} bg-white border-slate-100`}>
                        {m.agent && <div className={`text-[10px] font-bold uppercase tracking-wider mb-1.5 ${meta?.color || "text-slate-400"}`}>{m.agent}</div>}
                        <ThinkSection content={m.content} agent={m.agent} />
                        {loading && !m.content && (
                          <div className="flex gap-1.5 mt-2 py-1">
                            <span className="w-2 h-2 bg-slate-300 rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                            <span className="w-2 h-2 bg-slate-300 rounded-full animate-bounce" style={{ animationDelay: "120ms" }} />
                            <span className="w-2 h-2 bg-slate-300 rounded-full animate-bounce" style={{ animationDelay: "240ms" }} />
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="max-w-[75%] rounded-2xl rounded-tr-md px-4 py-2.5 text-sm leading-relaxed bg-[#1e40af] text-white shadow-md">
                      <div className="whitespace-pre-wrap">{m.content}</div>
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={messagesEnd} />
          </div>
        </div>

        <div className="border-t border-slate-100 bg-white p-4 shrink-0">
          <div className="max-w-3xl mx-auto flex gap-3">
            <input ref={inputRef} type="text" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={handleKeyDown}
              placeholder="描述你的租房需求... (Enter 发送)" disabled={loading}
              className="w-full pl-4 pr-4 py-3 border border-slate-200 rounded-xl text-sm bg-slate-50/50 focus:outline-none focus:ring-2 focus:ring-[#1e40af]/30 focus:border-[#1e40af] focus:bg-white transition-all disabled:opacity-50 placeholder:text-slate-400" />
            <button onClick={() => sendMessage()} disabled={loading || !input.trim()}
              className="px-5 py-3 bg-[#1e40af] text-white rounded-xl text-sm font-semibold hover:bg-[#1e3a8a] disabled:opacity-40 transition-all flex items-center gap-2">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}发送
            </button>
          </div>
          <p className="text-center text-[10px] text-slate-300 mt-2">租房避坑专家 · AI 智能比对 · 基于高德地图实时数据</p>
        </div>
      </div>
    </main>
  );
}
