from unittest.mock import patch

import pytest

from app.agents.graph import answer_writer, planner, route_after_planning, route_after_retrieval, verifier
from app.security import UnsafeURLError, validate_public_url
from app.services.chunking import split_text
from app.services.ingestion import extract_page
from app.services.retrieval import reciprocal_rank_fusion
from app.services.providers import DemoLLM
from app.main import citations_for


@pytest.mark.parametrize("url", ["file:///etc/passwd", "ftp://example.com", "http://localhost", "http://127.0.0.1"])
def test_rejects_non_public_urls(url):
    with pytest.raises(UnsafeURLError):
        validate_public_url(url)


@patch("app.security.socket.getaddrinfo", return_value=[(2, 1, 6, "", ("93.184.216.34", 0))])
def test_accepts_public_http_url(_lookup):
    assert validate_public_url("https://example.com") == "https://example.com"


def test_chunking_respects_size_and_overlap():
    chunks = split_text("Alpha sentence. " * 30, size=80, overlap=12)
    assert len(chunks) > 1
    assert all(len(chunk) <= 80 for chunk in chunks)
    assert chunks[0] and chunks[-1]


def test_extraction_fails_on_empty_page():
    with pytest.raises(ValueError, match="No readable"):
        extract_page("<html><head><title>Empty</title></head><body></body></html>", "https://example.com")


def test_extracts_title_headings_and_content():
    page = extract_page(
        "<html><head><title>Research</title></head><body><h1>Findings</h1><p>Evidence is visible.</p></body></html>",
        "https://example.com",
    )
    assert page.title == "Research"
    assert page.sections[0][0] == "Findings"
    assert "Evidence is visible" in page.sections[0][1]


def test_planner_routes_query_types():
    state = planner({"question": "Compare the approaches", "workspace_id": "w"})
    assert state["category"] == "comparison"
    assert route_after_planning(state) == "retriever"
    assert route_after_retrieval(state) == "analyzer"
    report = planner({"question": "Write a research report"})
    assert route_after_planning(report) == "research_plan"


def test_rrf_fuses_vector_and_keyword_rankings():
    scores = reciprocal_rank_fusion([["a", "b"], ["b", "c"]])
    assert scores["b"] > scores["a"] > scores["c"]


def test_empty_retrieval_returns_insufficient_evidence():
    draft = answer_writer({"question": "What happened?", "evidence": [], "steps": []})
    checked = verifier({"draft": draft["draft"], "evidence": [], "steps": []})
    assert "not enough evidence" in checked["answer"].lower()


def test_verifier_removes_unsupported_claims_and_flags_contradictions():
    evidence = [
        {"text": "Asyncio supports concurrent code using async tasks.", "source_id": "one"},
        {"text": "Asyncio does not support concurrent code using async tasks.", "source_id": "two"},
    ]
    checked = verifier({
        "draft": "Asyncio supports concurrent code [1].\nThe moon is cheese [1].",
        "evidence": evidence,
        "steps": [],
    })
    assert checked["verification"][0]["status"] == "Contradicted"
    assert checked["verification"][1]["status"] == "Unsupported"
    assert "moon is cheese" not in checked["answer"]


def test_citation_generation_preserves_exact_excerpt():
    excerpt = "The source describes a measured result."
    citations = citations_for(
        [{"source_id": "s1", "title": "Source", "source_url": "https://example.com", "section": "Results", "text": excerpt}],
        "The source describes a measured result [1].",
    )
    assert citations[0]["excerpt"] == excerpt
    assert citations[0]["section"] == "Results"


def test_demo_provider_identifies_mock_output():
    output = DemoLLM().answer("EVIDENCE:\n[1] Source\nExample evidence text.\n\nQUESTION: Explain")
    assert "mock response" in output
    assert "[1]" in output

