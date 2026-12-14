"""SAG2 零向量多跳检索（对齐 docs/RESEARCH_SAG2_RAG.md）。

SAG2（Zleap, arXiv:2610.22588）本质 = SQLite FTS5 + BM25 + 查询时决策模型
+ 多跳词法扩展，是 RAG 的检索增强而非替代。这里的取舍：
- 索引阶段零模型调用（jieba 预分词可选，缺失则用 Unicode bigram + CJK 单字降级）；
- 查询阶段默认 2 跳，本地 rerank（词覆盖率 + 专名加权）替代闭源 Jev；
- 四分区（habit / draft / hotspot / topic）分字段，靠 partition 过滤。

纯标准库可运行：jieba 缺失不报错，只是分词质量下降。
"""
from __future__ import annotations

import math
import re
import sqlite3
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable

from ..config import Settings, get_settings

PARTITIONS = ("habit", "draft", "hotspot", "topic")
_CJK = re.compile(r"[\u4e00-\u9fff]")
_TOKEN_RE = re.compile(r"[a-zA-Z0-9_]+|[\u4e00-\u9fff]")


def _load_jieba():
    try:
        import jieba  # type: ignore
        return jieba
    except ImportError:
        return None


def tokenize(text: str, user_dict: Iterable[str] | None = None) -> list[str]:
    """中文优先 jieba（含专名词典），降级为 CJK 单字 + ASCII 词。"""
    jieba = _load_jieba()
    if jieba is not None:
        for w in user_dict or []:
            if w:
                jieba.add_word(w)
        return [t for t in jieba.lcut(text) if t.strip()]
    # 降级：ASCII 整词 + CJK 单字（bigram 让 FTS5 也能近似匹配复合词）
    raw = _TOKEN_RE.findall(text)
    out: list[str] = []
    for t in raw:
        if _CJK.match(t):
            out.append(t)
            if len(t) > 1:
                out.extend(t[i:i + 2] for i in range(len(t) - 1))
        else:
            out.append(t.lower())
    return out


def _fts_query(query: str, user_dict: Iterable[str] | None = None) -> str:
    """构造 FTS5 MATCH 表达式：token 用引号包裹并 OR 连接，容忍部分命中。"""
    tokens = [t for t in tokenize(query, user_dict) if t.strip()]
    if not tokens:
        return '""'
    seen: set[str] = set()
    uniq = []
    for t in tokens:
        if t not in seen:
            seen.add(t)
            uniq.append(t)
    return " OR ".join(f'"{t}"' for t in uniq)


@dataclass
class RetrievalHit:
    doc_id: str
    partition: str
    title: str
    text: str
    score: float
    bm25: float
    hop: int
    meta: dict[str, Any]


class Sag2Retriever:
    """SQLite FTS5 多跳检索器；一个连接 + 锁，轻量够用。"""

    def __init__(self, settings: Settings | None = None, db_path: str | None = None):
        self.settings = settings or get_settings()
        self.db_path = db_path or self.settings.retrieval_db_path
        self.max_hops = self.settings.retrieval_max_hops
        self.top_k = self.settings.retrieval_top_k
        self._lock = threading.RLock()
        Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = self._connect()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS documents (
                doc_id TEXT PRIMARY KEY,
                partition TEXT NOT NULL,
                title TEXT NOT NULL DEFAULT '',
                text TEXT NOT NULL,
                meta TEXT NOT NULL DEFAULT '{}'
            );
            CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
                doc_id UNINDEXED, partition UNINDEXED, title, text,
                tokenize='unicode61 remove_diacritics 2'
            );
            CREATE INDEX IF NOT EXISTS idx_documents_partition ON documents(partition);
            """
        )
        return conn

    def index_document(
        self,
        doc_id: str,
        text: str,
        *,
        partition: str = "hotspot",
        title: str = "",
        meta: dict[str, Any] | None = None,
        user_dict: Iterable[str] | None = None,
    ) -> None:
        """索引/覆盖单篇文档。索引阶段零模型调用。"""
        if partition not in PARTITIONS:
            raise ValueError(f"未知分区 {partition}，应为 {PARTITIONS}")
        import json

        toks = tokenize(f"{title} {text}", user_dict)
        fts_text = " ".join(toks)
        with self._lock:
            self._conn.execute(
                "INSERT INTO documents(doc_id, partition, title, text, meta) VALUES(?,?,?,?,?) "
                "ON CONFLICT(doc_id) DO UPDATE SET partition=excluded.partition, title=excluded.title, "
                "text=excluded.text, meta=excluded.meta",
                (doc_id, partition, title, text, json.dumps(meta or {}, ensure_ascii=False)),
            )
            self._conn.execute("DELETE FROM docs_fts WHERE doc_id = ?", (doc_id,))
            self._conn.execute(
                "INSERT INTO docs_fts(doc_id, partition, title, text) VALUES(?,?,?,?)",
                (doc_id, partition, " ".join(tokenize(title, user_dict)), fts_text),
            )
            self._conn.commit()

    def index_many(self, docs: Iterable[dict[str, Any]], user_dict: Iterable[str] | None = None) -> int:
        count = 0
        for d in docs:
            self.index_document(
                str(d["doc_id"]), str(d.get("text", "")),
                partition=str(d.get("partition", "hotspot")),
                title=str(d.get("title", "")), meta=d.get("meta"), user_dict=user_dict,
            )
            count += 1
        return count

    def _bm25_search(self, query: str, top_k: int, partitions: tuple[str, ...] | None, hop: int) -> list[RetrievalHit]:
        import json

        match = _fts_query(query)
        clauses = ["docs_fts MATCH ?"]
        args: list[Any] = [match]
        if partitions:
            ph = ",".join("?" for _ in partitions)
            clauses.append(f"d.partition IN ({ph})")
            args.extend(partitions)
        args.append(top_k)
        # docs_fts 可索引列只有 title/text 两列（doc_id/partition 是 UNINDEXED），
        # 故 bm25 只给两个权重；title 权重更高。
        sql = (
            "SELECT d.doc_id, d.partition, d.title, d.text, d.meta, "
            "bm25(docs_fts, 5.0, 1.0) AS score "
            "FROM docs_fts JOIN documents d ON d.doc_id = docs_fts.doc_id "
            f"WHERE {' AND '.join(clauses)} ORDER BY score LIMIT ?"
        )
        with self._lock:
            rows = self._conn.execute(sql, args).fetchall()
        hits: list[RetrievalHit] = []
        for r in rows:
            raw = float(r["score"])
            # FTS5 bm25() 返回负值、越小越相关；转成越大越相关的正数
            bm25 = -raw
            hits.append(RetrievalHit(
                doc_id=r["doc_id"], partition=r["partition"], title=r["title"],
                text=r["text"], score=bm25, bm25=bm25, hop=hop,
                meta=json.loads(r["meta"] or "{}"),
            ))
        return hits

    def _rerank(self, query: str, hits: list[RetrievalHit]) -> list[RetrievalHit]:
        """本地 rerank：BM25 主序 + 查询词覆盖率 + 专名精确命中加成。"""
        q_tokens = set(tokenize(query))
        if not q_tokens:
            return hits
        for h in hits:
            text_tokens = set(tokenize(f"{h.title} {h.text}"))
            coverage = len(q_tokens & text_tokens) / len(q_tokens)
            exact = 1.0 if query.strip() and query.strip() in f"{h.title} {h.text}" else 0.0
            h.score = 0.7 * _sigmoid(h.bm25) + 0.25 * coverage + 0.05 * exact
        return sorted(hits, key=lambda x: x.score, reverse=True)

    def _expand_terms(self, query: str, hits: list[RetrievalHit]) -> str:
        """多跳词法扩展：从首跳高分文档抽专有名词/高频词，拼成第二跳查询。"""
        q_tokens = set(tokenize(query))
        freq: dict[str, int] = {}
        for h in hits[:5]:
            for t in tokenize(f"{h.title} {h.text}"):
                if t in q_tokens or len(t) < 2:
                    continue
                freq[t] = freq.get(t, 0) + 1
        ranked = sorted(freq.items(), key=lambda kv: (-kv[1], -len(kv[0])))[:6]
        extra = " ".join(t for t, _ in ranked)
        return f"{query} {extra}".strip()

    def search(
        self,
        query: str,
        *,
        top_k: int | None = None,
        max_hops: int | None = None,
        partitions: tuple[str, ...] | None = None,
    ) -> dict[str, Any]:
        """返回 {query, hits, hops, decision}，decision 记录查询时决策理由。"""
        k = top_k or self.top_k
        hops = self.max_hops if max_hops is None else max(0, min(3, max_hops))
        first = self._bm25_search(query, k * 2, partitions, hop=0)
        # 查询时决策：首跳命中不足或无专名时才扩展，避免无谓的第二跳开销
        need_more = len(first) < k and hops >= 1
        all_hits = list(first)
        expanded_query = query
        if need_more:
            expanded_query = self._expand_terms(query, first)
            if expanded_query.strip() != query.strip():
                second = self._bm25_search(expanded_query, k * 2, partitions, hop=1)
                known = {h.doc_id for h in all_hits}
                all_hits.extend(h for h in second if h.doc_id not in known)
                if hops >= 2 and len(all_hits) < k:
                    third_query = self._expand_terms(expanded_query, second)
                    if third_query.strip() != expanded_query.strip():
                        third = self._bm25_search(third_query, k * 2, partitions, hop=2)
                        known = {h.doc_id for h in all_hits}
                        all_hits.extend(h for h in third if h.doc_id not in known)
        ranked = self._rerank(query, all_hits)[:k]
        return {
            "query": query,
            "expandedQuery": expanded_query,
            "hits": [h.__dict__ for h in ranked],
            "hops": (2 if hops >= 2 and need_more else 1 if need_more else 0),
            "decision": "expand" if need_more else "single_hop",
            "engine": "sqlite-fts5-bm25+local-rerank",
        }

    def close(self) -> None:
        with self._lock:
            self._conn.close()


def _sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x))


_RETRIEVER: Sag2Retriever | None = None


def get_retriever() -> Sag2Retriever:
    global _RETRIEVER
    if _RETRIEVER is None:
        _RETRIEVER = Sag2Retriever()
    return _RETRIEVER
