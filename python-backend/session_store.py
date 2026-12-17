"""文件持久化会话存储 — 后端重启后可恢复多轮对话。

每个会话保存为 data/sessions/{session_id}.json，包含：
- context: RentContext 序列化（城市/区域/预算等）
- input_items: 对话历史
- created_at: 创建时间
"""
from __future__ import annotations

import json
import threading
from dataclasses import asdict
from datetime import datetime
from pathlib import Path
from uuid import uuid4

from rent.context import RentContext, create_initial_context

SESSIONS_DIR = Path(__file__).parent / "data" / "sessions"


class SessionStore:
    """JSON 文件持久化的会话存储。

    使用原子写入（先写 .tmp 再 rename）避免写入中途崩溃导致数据损坏。
    线程安全（写入加锁）。
    """

    def __init__(self, base_dir: Path | None = None):
        self.base_dir = base_dir or SESSIONS_DIR
        self.base_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()

    def _path(self, session_id: str) -> Path:
        return self.base_dir / f"{session_id}.json"

    def create(self) -> tuple[dict, str]:
        """创建新会话，返回 (session_dict, session_id)"""
        session_id = uuid4().hex[:12]
        session: dict = {
            "context": create_initial_context(),
            "input_items": [],
            "created_at": datetime.now().isoformat(),
        }
        self._write(session_id, session)
        return session, session_id

    def get(self, session_id: str) -> dict | None:
        """读取会话，不存在返回 None"""
        path = self._path(session_id)
        if not path.exists():
            return None
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            # 反序列化 context dict → RentContext
            ctx_data = data.get("context")
            if isinstance(ctx_data, dict):
                data["context"] = RentContext(**ctx_data)
            return data
        except (json.JSONDecodeError, IOError, TypeError):
            return None

    def save(self, session_id: str, session: dict) -> None:
        """保存会话（增量更新）"""
        self._write(session_id, session)

    def _write(self, session_id: str, data: dict) -> None:
        """原子写入：先写 .tmp，再 rename"""
        path = self._path(session_id)
        serializable = dict(data)
        # RentContext → dict
        ctx = serializable.get("context")
        if isinstance(ctx, RentContext):
            serializable["context"] = asdict(ctx)
        with self._lock:
            tmp = path.with_suffix(".tmp")
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(serializable, f, ensure_ascii=False, default=str)
            tmp.replace(path)

    def get_or_create(self, session_id: str) -> tuple[dict, str]:
        """获取已有会话或创建新会话"""
        if session_id:
            session = self.get(session_id)
            if session is not None:
                return session, session_id
        return self.create()

    def count(self) -> int:
        """返回已持久化的会话数"""
        return len(list(self.base_dir.glob("*.json")))
