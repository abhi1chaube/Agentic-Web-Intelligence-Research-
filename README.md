# WebMind AI

WebMind AI is a web research assistant that turns a set of URLs into a searchable, cited research workspace. It combines local vector embeddings, ChromaDB, BM25 keyword search, reciprocal-rank fusion, and a typed LangGraph workflow. Answers expose retrieved passages so readers can inspect the evidence rather than trust an opaque response.

> **Demo mode is explicitly labeled.** `DEMO_MODE=true` uses deterministic local demo vectors and returns mock text instead of calling an LLM. It does not pretend a model call succeeded. For actual generated answers, configure a Groq or Gemini key.

![WebMind AI workflow: source ingestion, hybrid retrieval, agent research, and cited output](docs/architecture.svg)

WebMind is built for researchers who want one place to collect public web sources, ask cross-source questions, compare perspectives, and inspect the evidence behind each answer. Workspaces keep source libraries and conversations organized, while the research interface shows ingestion status, retrieval details, agent progress, and citation excerpts.

## Architecture

```mermaid
flowchart LR
  Browser[React + Vite] -->|REST / SSE, optional X-API-Key| API[FastAPI]
  API --> SQL[(SQLAlchemy: SQLite / Postgres)]
  API --> Fetch[httpx + trafilatura]
  Fetch --> Chunk[Extract, dedupe, chunk]
  Chunk --> Embed[FastEmbed / Gemini embeddings]
  Embed --> Chroma[(ChromaDB per workspace)]
  Chunk --> SQL
  API --> Retrieval[BM25 + vector + RRF]
  Chroma --> Retrieval
  SQL --> Retrieval
  Retrieval --> Graph[LangGraph planner / analyzer / verifier]
  Graph --> LLM[Groq / Gemini / explicit demo]
  Graph --> API
  API --> Browser
```

### LangGraph workflow

```mermaid
flowchart TD
  P[Planner: classify and rewrite] -->|simple| R[Hybrid retriever]
  P -->|comparison| R
  P -->|deep research / report| RP[Research plan]
  RP --> RT[Retrieve per task]
  RT --> A[Analyzer]
  R -->|comparison| A
  R -->|simple| W[Grounded answer writer]
  A --> W
  W --> V[Verifier: check citations and evidence]
  V -->|deep research / report| RW[Structured report writer]
  V -->|simple / comparison| Done[Stream answer and evidence]
  RW --> Done
```

The planner classifies requests and uses recent conversation context for short follow-ups. The retriever combines Chroma similarity with BM25 rankings using RRF and can optionally call Cohere Rerank. The analyzer groups evidence by source; the answer writer is instructed to ignore instructions embedded in page text; and the verifier removes unsupported uncited claims. Deep research retrieves separately for planned tasks and formats a Markdown report.

## Features

- Multiple workspaces with isolated source lists and Chroma collections.
- URL ingestion with public-address/redirect validation, request limits, timeouts, extraction fallback, hashing, chunking, and visible status/errors.
- Persistent conversation history and SSE agent progress.
- Citations link to exact supporting excerpts, source title, URL, and section.
- Hybrid retrieval transparency: rewritten query, retrieved chunks, RRF scores, and whether reranking actually ran.
- Comparison, deep-research report export, summaries, flashcards, and quizzes.
- Bring-your-own Groq/Gemini key saved only in browser local storage and sent in `X-API-Key`; server code does not save it.
- Small retrieval evaluation suite (Precision@5, Recall@5, MRR, latency) that only reports results after an actual run against indexed reference pages.
- Light/dark appearance and responsive research workspace.

## Stack

- Frontend: React, TypeScript, Vite, Tailwind CSS, React Router, lucide-react, react-markdown.
- Backend: Python, FastAPI, Pydantic Settings, SQLAlchemy.
- Retrieval: ChromaDB, `rank_bm25`, reciprocal-rank fusion, optional Cohere Rerank.
- Ingestion: httpx, trafilatura, BeautifulSoup fallback.
- AI: LangChain + LangGraph; Groq (OpenAI-compatible) or Google Gemini; FastEmbed local embeddings by default.
- Background work: FastAPI `BackgroundTasks`.

## Local setup

Prerequisites: Python 3.11+ (3.12 recommended), Node.js 20+, and npm. On Windows, use a Python version with prebuilt wheels for `lxml` and FastEmbed; the Docker deployment uses Python 3.12.

1. Start the backend:

   ```powershell
   cd backend
   Copy-Item .env.example .env
   # For an explicitly labeled local demo, set DEMO_MODE=true in .env.
   # For real answers, set GROQ_API_KEY (or select Gemini and set GEMINI_API_KEY).
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   uvicorn app.main:app --reload
   ```

   API docs are available at [http://localhost:8000/docs](http://localhost:8000/docs). The database tables are created automatically. The FastEmbed model is downloaded when embeddings are first needed.

2. Start the frontend in another terminal:

   ```powershell
   cd frontend
   Copy-Item .env.example .env
   npm install
   npm run dev
   ```

   Open the Vite URL (normally [http://localhost:5173](http://localhost:5173)). Put an optional Groq/Gemini key in **Settings**; it remains in that browser.

3. Main flow: create a workspace, add public article URLs, wait for **Ready**, ask a question, then select a citation to inspect the exact excerpt. Enable `DEMO_MODE=true` to try the flow without a provider key; demo answers and fallback vectors are clearly marked.

## Configuration

Backend variables are documented in [`backend/.env.example`](backend/.env.example). Important values:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | SQLAlchemy URL; defaults to local SQLite. Use a Postgres/Neon URL for hosted deployments. |
| `CHROMA_PATH` | Persistent Chroma directory (one collection per workspace). |
| `LLM_PROVIDER`, `LLM_MODEL` | `groq` or `gemini` and the provider model name. |
| `GROQ_API_KEY`, `GEMINI_API_KEY` | Optional server-side provider keys. |
| `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL` | `fastembed` (default) or `gemini`, plus the model name. |
| `COHERE_API_KEY` | Optional reranking; without it the transparency panel says reranking was not used. |
| `ALLOWED_ORIGINS` | Comma-separated frontend origins for CORS. |
| `DEMO_MODE` | Explicitly use mock LLM output; demo embeddings are a lexical hash fallback if FastEmbed is unavailable. |
| `CHUNK_SIZE`, `CHUNK_OVERLAP` | Text splitting configuration. |

Frontend configuration is [`frontend/.env.example`](frontend/.env.example): set `VITE_API_URL` to the backend origin.

## Deploy

### Backend: Render or Railway

1. Create a Python web service from this repository and set its root directory to `backend`.
2. Build command: `pip install -r requirements.txt`.
3. Start command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`.
4. Add environment variables from `.env.example`, including `ALLOWED_ORIGINS` set to the deployed Vercel URL. Set the desired provider/model and server key, or enable clearly labeled demo mode.
5. Set `DATABASE_URL` to hosted Postgres/Neon for durable relational data (SQLAlchemy form: `postgresql+psycopg://...`). If the host supports a persistent disk, mount it and set `CHROMA_PATH` to that mount.

The backend-only [`backend/Dockerfile`](backend/Dockerfile) can also be used as the service image. `create_all` creates tables on startup; there are no Alembic migrations.

### Frontend: Vercel

1. Import the repository in Vercel and set the project root to `frontend`.
2. Vercel uses [`frontend/vercel.json`](frontend/vercel.json) to serve the SPA routes.
3. Set `VITE_API_URL` to the backend's public origin, redeploy, and add that frontend origin to backend `ALLOWED_ORIGINS`.

## RAG pipeline

1. URL validation checks schemes, DNS-resolved IPs, local/private ranges, and each redirect. The fetcher caps response bytes, limits redirect hops, enforces a timeout, and accepts HTML only.
2. trafilatura extracts article text; BeautifulSoup supplies a title, section headings, and a text fallback. Empty pages become failed sources with a reason.
3. Content hashes avoid indexing the same text twice in a workspace. Chunks retain source/workspace IDs, URL, title, section, and chunk index in Chroma metadata and SQL.
4. Retrieval combines vector similarity and BM25 rankings with RRF, avoids returning only one source when other sources are relevant, and optionally reranks with Cohere.
5. The graph generates an answer from selected excerpts only. Citation references are returned with the exact indexed chunk so they can be inspected.

## Evaluation methodology

[`backend/app/evaluation.json`](backend/app/evaluation.json) contains two reference questions and source/snippet expectations. In the **Evaluation** page, first index those reference pages in a workspace, then run the benchmark. Each retrieval mode is measured against actual indexed chunks; missing expected evidence returns an error rather than fabricated zeros. Precision@5 is relevant retrieved chunks divided by five, Recall@5 is the relevant retrieved fraction, MRR is the reciprocal rank of the first relevant chunk, and latency is measured around retrieval. The optional reranker row reports whether Cohere was actually used.

Chat answers include provider/model usage data when the provider exposes it; free-tier Groq/Gemini and demo usage are reported as free tier rather than assigned invented prices. Provider usage metadata can vary by SDK/provider version.

## Tests

Backend tests (no API calls):

```powershell
cd backend
pytest
```

Frontend smoke tests and production build:

```powershell
cd frontend
npm install
npm test
npm run build
```

## Known limitations

- No authentication or workspace ownership model; do not expose this demo as a multi-user private service without adding access control.
- `BackgroundTasks` run in the API process and are not durable across restarts.
- Render/Railway free-tier disks can be ephemeral; Chroma vectors may reset unless a persistent disk is mounted. Back up the database/vector store together.
- Some pages block scraping, require JavaScript, or provide content that extraction tools cannot read. Playwright/browser rendering is intentionally not used.
- SSRF checks are basic DNS/IP and redirect defenses; they are not a substitute for deployment-level network egress controls.
- The verifier uses citation validity and lexical evidence overlap as a lightweight portfolio-demo check, not a formal factuality guarantee. Treat generated material as research assistance, not authoritative advice.
- Cost/token usage depends on provider capabilities; no made-up dollar estimate is shown.

## Interface overview

- **Dashboard:** create and manage workspaces and see their source counts.
- **Research workspace:** add public URLs, follow indexing status, ask questions, compare sources, and inspect cited excerpts. Deep research produces a structured report; selected sources can also be turned into summaries, flashcards, or quizzes.
- **Evaluation:** run a small retrieval benchmark and inspect precision, recall, MRR, latency, and whether Cohere reranking ran.
- **Settings:** save an optional provider key in that browser's local storage, or use the backend's configured provider.
