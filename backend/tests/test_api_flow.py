from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import main
from app.db import Base


def test_workspace_source_and_cited_chat_flow(monkeypatch):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    Base.metadata.create_all(bind=engine)
    monkeypatch.setattr(main, "engine", engine)
    indexed_source_ids: list[str] = []

    def test_db():
        db = factory()
        try:
            yield db
        finally:
            db.close()

    def mark_ready(source_id: str):
        indexed_source_ids.append(source_id)
        with factory() as db:
            source = db.get(main.Source, source_id)
            source.status = "ready"
            source.title = "Mocked source"
            db.commit()

    monkeypatch.setattr(main, "process_source", mark_ready)
    def fake_research(state):
        return {
            "answer": "The source describes a measured result [1].",
            "evidence": [
                {
                    "id": "chunk-1",
                    "source_id": indexed_source_ids[0],
                    "source_url": "https://example.com/article",
                    "title": "Mocked source",
                    "section": "Results",
                    "text": "The source describes a measured result.",
                    "rrf_score": 0.03,
                }
            ],
            "rewritten_query": state["question"],
            "reranking": "not used",
            "plan": [state["question"]],
            "steps": ["Planning", "Retrieving", "Answering", "Verifying"],
            "verification": [],
        }

    monkeypatch.setattr(main, "run_research", fake_research)
    monkeypatch.setattr("app.security.socket.getaddrinfo", lambda *_args: [(2, 1, 6, "", ("93.184.216.34", 0))])
    main.app.dependency_overrides[main.get_db] = test_db
    try:
        with TestClient(main.app) as client:
            workspace_response = client.post("/api/workspaces", json={"name": "Research"})
            assert workspace_response.status_code == 201
            workspace_id = workspace_response.json()["id"]
            source_response = client.post(
                f"/api/workspaces/{workspace_id}/sources",
                json={"urls": ["https://example.com/article"]},
            )
            assert source_response.status_code == 202
            source_id = source_response.json()[0]["id"]
            assert client.get(f"/api/workspaces/{workspace_id}/sources").json()[0]["status"] == "ready"

            chat_response = client.post(
                f"/api/workspaces/{workspace_id}/chat",
                json={"question": "What was measured?"},
            )
            assert chat_response.status_code == 200
            body = chat_response.json()
            assert body["answer"].endswith("[1].")
            assert body["citations"][0]["excerpt"] == "The source describes a measured result."
            assert body["citations"][0]["source_id"] == source_id
    finally:
        main.app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()
