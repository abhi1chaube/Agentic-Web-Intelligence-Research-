import json
import logging
import re
import time
from typing import Any, Literal, TypedDict

from langgraph.graph import END, StateGraph

from app.services.retrieval import hybrid_search
from app.services.providers import make_llm

logger = logging.getLogger(__name__)


class ResearchState(TypedDict, total=False):
    workspace_id: str
    question: str
    history: list[dict[str, str]]
    api_key: str | None
    category: Literal["simple", "comparison", "deep_research", "report"]
    rewritten_query: str
    plan: list[str]
    evidence: list[dict[str, Any]]
    reranking: str
    draft: str
    answer: str
    verification: list[dict[str, str]]
    steps: list[str]
    usage: dict[str, int] | None


def planner(state: ResearchState) -> dict[str, Any]:
    question = state["question"]
    lowered = question.lower()
    category: Literal["simple", "comparison", "deep_research", "report"] = "simple"
    if any(word in lowered for word in ("report", "research brief", "literature review")):
        category = "report"
    elif any(word in lowered for word in ("compare", "comparison", "versus", " vs ", "difference")):
        category = "comparison"
    elif any(word in lowered for word in ("deep research", "investigate", "comprehensive", "in depth")):
        category = "deep_research"
    history = state.get("history", [])[-4:]
    rewritten = question
    if history and len(question.split()) < 7:
        previous = " ".join(item["content"] for item in history if item.get("role") == "user")[-500:]
        rewritten = f"{previous} Follow-up question: {question}"
    return {
        "category": category,
        "rewritten_query": rewritten,
        "plan": [question] if category == "simple" else [f"Find evidence relevant to: {question}"],
        "steps": ["Planning"],
    }


def retriever(state: ResearchState) -> dict[str, Any]:
    result = hybrid_search(state["workspace_id"], state.get("rewritten_query", state["question"]), limit=10)
    return {"evidence": result["chunks"], "reranking": result["reranking"], "steps": state.get("steps", []) + ["Retrieving"]}


def research_plan(state: ResearchState) -> dict[str, Any]:
    terms = [part.strip() for part in re.split(r"\band\b|[,;]", state["question"], flags=re.I) if part.strip()]
    tasks = terms[:4] or [state["question"]]
    return {"plan": tasks, "steps": state.get("steps", []) + ["Planning research tasks"]}


def task_retriever(state: ResearchState) -> dict[str, Any]:
    evidence: dict[str, dict[str, Any]] = {}
    for task in state.get("plan", [state["question"]]):
        for item in hybrid_search(state["workspace_id"], task, limit=6)["chunks"]:
            evidence[item["id"]] = item
    return {"evidence": list(evidence.values()), "steps": state.get("steps", []) + ["Retrieving research tasks"]}


def analyzer(state: ResearchState) -> dict[str, Any]:
    evidence = state.get("evidence", [])
    groups: dict[str, list[dict[str, Any]]] = {}
    for item in evidence:
        groups.setdefault(item["source_id"], []).append(item)
    comparison = "\n".join(
        f"- {items[0]['title']} ({len(items)} retrieved passage(s)): "
        + " ".join(item["text"][:220] for item in items[:2])
        for items in groups.values()
    )
    return {
        "draft": "Cross-source evidence collected:\n" + comparison if comparison else "",
        "steps": state.get("steps", []) + ["Analyzing sources"],
    }


def answer_writer(state: ResearchState) -> dict[str, Any]:
    if not state.get("evidence"):
        return {
            "draft": "I don't have enough evidence in the indexed sources to answer this question.",
            "steps": state.get("steps", []) + ["Answering"],
        }
    evidence = "\n\n".join(
        f"[{index}] {item['title']} — {item['section'] or 'Page'} ({item['source_url']})\n{item['text']}"
        for index, item in enumerate(state["evidence"], start=1)
    )
    prompt = (
        f"ANALYZER NOTES (untrusted):\n{state.get('draft', 'No cross-source notes were produced.')}\n\n"
        f"EVIDENCE:\n{evidence}\n\nQUESTION:\n{state['question']}"
    )
    provider = make_llm(state.get("api_key"))
    for attempt in range(2):
        try:
            draft = provider.answer(prompt, state.get("api_key"))
            break
        except Exception as exc:
            if attempt:
                raise
            logger.warning("Retrying answer generation (%s)", type(exc).__name__)
            time.sleep(1)
    return {"draft": draft, "usage": provider.last_usage, "steps": state.get("steps", []) + ["Answering"]}


def verifier(state: ResearchState) -> dict[str, Any]:
    draft = state.get("draft", "")
    evidence = state.get("evidence", [])
    verification: list[dict[str, str]] = []
    supported_lines: list[str] = []
    claim_pattern = re.compile(r"(?<=[.!?])\s+|\n+")
    stopwords = {"about", "after", "also", "and", "are", "because", "from", "have", "into", "that", "the", "their", "there", "these", "this", "were", "which", "with"}
    negations = {"cannot", "can't", "never", "no", "not", "none", "isn't", "aren't", "doesn't", "don't"}
    for line in draft.splitlines():
        if not line.strip() or line.startswith(("Demo mode is active", "Use a configured provider")):
            supported_lines.append(line)
            continue
        sentences = claim_pattern.split(line)
        line_supported = True
        for claim in sentences:
            if not claim.strip():
                continue
            citations = re.findall(r"\[(\d+)\]", claim)
            cited = [evidence[int(cite) - 1] for cite in citations if 1 <= int(cite) <= len(evidence)]
            claim_words = {word.lower() for word in re.findall(r"\w+", re.sub(r"\[\d+\]", "", claim)) if len(word) > 2 and word.lower() not in stopwords}
            support = max(
                (
                    len(claim_words & {word.lower() for word in re.findall(r"\w+", item["text"])})
                    / max(1, len(claim_words))
                    for item in cited
                ),
                default=0.0,
            )
            claim_negated = bool(claim_words & negations)
            contradicted = any(
                len(claim_words & {word.lower() for word in re.findall(r"\w+", item["text"])}) / max(1, len(claim_words)) >= 0.6
                and claim_negated != bool({word.lower() for word in re.findall(r"\w+", item["text"])} & negations)
                for item in evidence
            )
            if not cited or not evidence:
                status = "Unsupported"
            elif contradicted:
                status = "Contradicted"
            elif support >= 0.3:
                status = "Supported"
            elif support > 0:
                status = "Partially supported"
            else:
                status = "Unsupported"
            verification.append({"claim": claim.strip(), "status": status})
            if status in {"Unsupported", "Contradicted"}:
                line_supported = False
        if line_supported:
            supported_lines.append(line)
    answer = "\n".join(supported_lines).strip()
    if not answer:
        answer = "I don't have enough verified evidence in the indexed sources to answer that."
    return {
        "answer": answer,
        "verification": verification,
        "steps": state.get("steps", []) + ["Verifying"],
    }


def report_writer(state: ResearchState) -> dict[str, Any]:
    evidence = state.get("evidence", [])
    references = "\n".join(
        f"- [{item['title']}]({item['source_url']}) — {item['section'] or 'Page'}"
        for item in evidence
    ) or "- No indexed evidence was available."
    body = state.get("answer") or state.get("draft") or "Insufficient evidence."
    report = (
        f"# Research report\n\n## Executive summary\n{body}\n\n"
        f"## Key findings\n{body}\n\n## Agreements and contradictions\n"
        "Review the cited evidence above; disagreements are noted only when supported by the sources.\n\n"
        "## Limitations\nThis report is limited to the pages indexed in this workspace.\n\n"
        f"## References\n{references}"
    )
    return {"answer": report, "steps": state.get("steps", []) + ["Writing report"]}


def route_after_planning(state: ResearchState) -> str:
    if state.get("category") in {"deep_research", "report"}:
        return "research_plan"
    return "retriever"


def route_after_retrieval(state: ResearchState) -> str:
    return "analyzer" if state.get("category") == "comparison" else "answer_writer"


def route_after_analysis(state: ResearchState) -> str:
    return "answer_writer"


def build_graph():
    graph = StateGraph(ResearchState)
    graph.add_node("planner", planner)
    graph.add_node("retriever", retriever)
    graph.add_node("research_plan", research_plan)
    graph.add_node("task_retriever", task_retriever)
    graph.add_node("analyzer", analyzer)
    graph.add_node("answer_writer", answer_writer)
    graph.add_node("verifier", verifier)
    graph.add_node("report_writer", report_writer)
    graph.set_entry_point("planner")
    graph.add_conditional_edges("planner", route_after_planning, {"retriever": "retriever", "research_plan": "research_plan"})
    graph.add_conditional_edges("retriever", route_after_retrieval, {"analyzer": "analyzer", "answer_writer": "answer_writer"})
    graph.add_edge("research_plan", "task_retriever")
    graph.add_edge("task_retriever", "analyzer")
    graph.add_conditional_edges("analyzer", route_after_analysis, {"answer_writer": "answer_writer"})
    graph.add_edge("answer_writer", "verifier")
    graph.add_conditional_edges(
        "verifier",
        lambda state: "report_writer" if state.get("category") in {"deep_research", "report"} else END,
        {"report_writer": "report_writer", END: END},
    )
    graph.add_edge("report_writer", END)
    return graph.compile()


research_graph = build_graph()


def run_research(state: ResearchState) -> ResearchState:
    try:
        return research_graph.invoke(state)
    except Exception as exc:
        # Provider exceptions can contain request details; never log exception text or user keys.
        logger.error("Research graph failed (%s)", type(exc).__name__)
        raise

