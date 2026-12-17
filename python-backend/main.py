from __future__ import annotations as _annotations

import os

from dotenv import load_dotenv

load_dotenv()

# 禁用 OpenAI Agents SDK 的 tracing（避免用假 OPENAI_API_KEY 连接 OpenAI 服务器）
os.environ["OPENAI_TRACING_DISABLED"] = "1"
# 用 DeepSeek key 作为 OPENAI_API_KEY 占位，防止 SDK 内部校验报错
if not os.environ.get("OPENAI_API_KEY") or os.environ.get("OPENAI_API_KEY", "").startswith("sk-your"):
    os.environ["OPENAI_API_KEY"] = os.environ.get("DEEPSEEK_API_KEY", "sk-placeholder")

from agents import set_tracing_disabled
set_tracing_disabled(True)

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from rent_api import chat_stream as rent_chat_stream, _build_agents_info as _build_rent_agents_info

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health_check() -> dict:
    return {"status": "healthy"}


@app.get("/api/agents")
async def api_agents() -> list:
    return _build_rent_agents_info()


@app.post("/api/rent")
async def api_rent(request: Request):
    return await rent_chat_stream(request)


