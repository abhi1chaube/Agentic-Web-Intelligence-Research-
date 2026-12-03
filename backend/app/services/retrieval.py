import logging
import re
from typing import Any

import chromadb
from rank_bm25 import BM25Okapi

from app.config import settings
from app.db import SessionLocal
from app.models import Chunk, Source
from app.services.providers import make_embeddings, make_reranker

logger = logging.getLogger(__name__)
_chroma: chromadb.ClientAPI | None = None


def chroma_client() -> chromadb.ClientAPI:
    global _chroma
    if _chroma is None:
        _chroma = chromadb.PersistentClient(path=settings.chroma_path)
    return _chroma


def collection_for(workspace_id: str) -> Any:
    return chroma_client().get_or_create_collection(name=f"ws_{workspace_id.replace('-', '')}")


def index_chunks(workspace_id: str, source: Source, chunks: list[Chunk]) -> None:
    if not chunks:
        return
    embedding_provider = make_embeddings()
    vectors = embedding_provider.embed_documents([chunk.text for chunk in chunks])
    collection_for(workspace_id).upsert(
        ids=[chunk.id for chunk in chunks],
        embeddings=vectors,
        documents=[chunk.text for chunk in chunks],
        metadatas=[
            {
                "workspace_id": workspace_id,
                "source_id": source.id,
                "source_url": source.url,
                "title": source.title,
                "section": chunk.section,
                "chunk_index": chunk.chunk_index,
            }
            for chunk in chunks
        ],
    )


def remove_source_vectors(workspace_id: str, source_id: str) -> None:
    try:
        collection_for(workspace_id).delete(where={"source_id": source_id})
    except Exception:
        logger.exception("Could not remove source vectors for %s", source_id)
        raise


def _tokenize(text: str) -> list[str]:
    return re.findall(r"\w+", text.lower())


def reciprocal_rank_fusion(rankings: list[list[str]], constant: int = 60) -> dict[str, float]:
    scores: dict[str, float] = {}
    for ranking in rankings:
        for rank, item_id in enumerate(ranking, start=1):
            scores[item_id] = scores.get(item_id, 0) + 1 / (constant + rank)
    return scores


def _rerank(query: str, items: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], str]:
    reranker = make_reranker()
    if not reranker or not items:
        return items, "not used"
    try:
        response = reranker.rerank(query, [item["text"] for item in items])
        ordered = [items[index] | {"rerank_score": score} for index, score in response]
        return ordered, "Cohere Rerank"
    except Exception as exc:
        logger.error("Reranking failed (%s); retaining RRF order", type(exc).__name__)
        return items, "not used"


def hybrid_search(workspace_id: str, query: str, limit: int = 8, mode: str = "hybrid") -> dict[str, Any]:
    with SessionLocal() as db:
        rows = db.query(Chunk, Source).join(Source, Chunk.source_id == Source.id).filter(
            Chunk.workspace_id == workspace_id, Source.status == "ready"
        ).all()
    if not rows:
        return {"query": query, "chunks": [], "reranking": "not used"}

    items = [
        {
            "id": chunk.id,
            "text": chunk.text,
            "source_id": source.id,
            "source_url": source.url,
            "title": source.title,
            "section": chunk.section,
            "chunk_index": chunk.chunk_index,
        }
        for chunk, source in rows
    ]
    rankings: list[list[str]] = []
    if mode in {"hybrid", "hybrid+rerank", "vector"}:
        query_vector = make_embeddings().embed_query(query)
        result = collection_for(workspace_id).query(
            query_embeddings=[query_vector], n_results=min(len(items), limit * 3), include=[]
        )
        ids = result.get("ids", [[]])[0]
        rankings.append(ids)
    if mode in {"hybrid", "hybrid+rerank", "keyword"}:
        tokenized = [_tokenize(item["text"]) for item in items]
        bm25 = BM25Okapi(tokenized)
        scores = bm25.get_scores(_tokenize(query))
        keyword_order = sorted(range(len(scores)), key=lambda index: scores[index], reverse=True)[: limit * 3]
        rankings.append([items[index]["id"] for index in keyword_order if scores[index] > 0])

    by_id = {item["id"]: item for item in items}
    ordered = []
    ranks = reciprocal_rank_fusion(rankings)
    for item_id, score in sorted(ranks.items(), key=lambda pair: pair[1], reverse=True)[: limit * 2]:
        ordered.append(by_id[item_id] | {"rrf_score": round(score, 6)})
    if mode == "hybrid+rerank" or (mode == "hybrid" and settings.cohere_api_key):
        ordered, reranker = _rerank(query, ordered)
    else:
        reranker = "not used"

    # Keep multiple sources represented when relevant without hiding the score order.
    selected: list[dict[str, Any]] = []
    seen_sources: set[str] = set()
    for item in ordered:
        if item["source_id"] not in seen_sources or len(selected) >= max(2, limit // 2):
            selected.append(item)
            seen_sources.add(item["source_id"])
    selected.extend(item for item in ordered if item not in selected)
    return {"query": query, "chunks": selected[:limit], "reranking": reranker}

