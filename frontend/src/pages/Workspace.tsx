import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { ArrowDown, BookOpen, Check, ChevronDown, ChevronRight, ExternalLink, FileText, LoaderCircle, Plus, Send, Sparkles, Trash2 } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { api, streamChat } from "../api";
import type { Citation, ChatResult, Evidence, Source } from "../types";

const statuses: Record<Source["status"], string> = {
  pending: "Queued", processing: "Indexing", ready: "Ready", failed: "Failed",
};

export default function WorkspacePage() {
  const { workspaceId = "" } = useParams();
  const [sources, setSources] = useState<Source[]>([]);
  const [urls, setUrls] = useState("");
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<ChatResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const [researchMode, setResearchMode] = useState(false);
  const [researchRun, setResearchRun] = useState<{ id: string; status: string; report?: string; plan?: string[]; steps?: string[]; mock?: boolean; error?: string; usage?: { tokens?: { input_tokens?: number; output_tokens?: number } | null; estimated_cost?: string } } | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(true);
  const [evidenceOpen, setEvidenceOpen] = useState(true);
  const [conversationId, setConversationId] = useState<string>();
  const [status, setStatus] = useState("");
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [studyResult, setStudyResult] = useState<{ kind: string; content: string; mock: boolean } | null>(null);
  const [studyBusy, setStudyBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const loadSources = useCallback(async () => {
    try {
      setSources(await api.sources(workspaceId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load sources.");
    }
  }, [workspaceId]);

  useEffect(() => {
    void loadSources();
    const timer = window.setInterval(() => void loadSources(), 2500);
    return () => { window.clearInterval(timer); abortRef.current?.abort(); };
  }, [loadSources]);

  async function addUrls(event: React.FormEvent) {
    event.preventDefault();
    const values = urls.split(/[\n,]+/).map((value) => value.trim()).filter(Boolean);
    if (!values.length) return;
    setAdding(true);
    setError("");
    try {
      await api.addSources(workspaceId, values);
      setUrls("");
      await loadSources();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add URLs.");
    } finally {
      setAdding(false);
    }
  }

  async function deleteSource(sourceId: string) {
    try {
      await api.deleteSource(workspaceId, sourceId);
      await loadSources();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not delete the source.");
    }
  }

  async function ask() {
    if (!question.trim() || busy) return;
    setBusy(true);
    setError("");
    setStatus("Planning");
    setResult(null);
    setActiveCitation(null);
    abortRef.current = new AbortController();
    try {
      const response = await streamChat(workspaceId, question.trim(), conversationId, setStatus, abortRef.current.signal);
      setResult(response);
      setConversationId(response.conversation_id);
      setQuestion("");
    } catch (reason) {
      if (!(reason instanceof DOMException && reason.name === "AbortError")) {
        setError(reason instanceof Error ? reason.message : "The research request failed.");
      }
    } finally {
      setBusy(false);
      setStatus("");
    }
  }

  async function startResearch() {
    if (!question.trim() || busy) return;
    setBusy(true);
    setError("");
    setResearchRun(null);
    try {
      const start = await fetch(`${import.meta.env.VITE_API_URL || "http://localhost:8000"}/api/workspaces/${workspaceId}/research`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...apiKeyHeader() },
        body: JSON.stringify({ question: question.trim() }),
      });
      if (!start.ok) throw new Error((await start.json()).detail || "Could not start research.");
      const run = await start.json() as { id: string; status: string };
      setResearchRun(run);
      setQuestion("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not start research.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!researchRun || researchRun.status === "ready" || researchRun.status === "failed") return;
    const poll = window.setInterval(async () => {
      try {
        const response = await fetch(`${import.meta.env.VITE_API_URL || "http://localhost:8000"}/api/workspaces/${workspaceId}/research/${researchRun.id}`);
        if (!response.ok) throw new Error("Could not retrieve report status.");
        const body = await response.json();
        setResearchRun(body);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not retrieve report.");
      }
    }, 1400);
    return () => window.clearInterval(poll);
  }, [researchRun, workspaceId]);

  function handleAsk(event: React.FormEvent) {
    event.preventDefault();
    if (researchMode) void startResearch();
    else void ask();
  }

  async function createStudy(kind: "summary" | "flashcards" | "quiz") {
    setStudyBusy(true);
    setError("");
    try {
      const generated = await api.study(workspaceId, kind, selectedSources);
      setStudyResult({ kind, ...generated });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create study material.");
    } finally {
      setStudyBusy(false);
    }
  }
  const readyCount = sources.filter((source) => source.status === "ready").length;
  return (
    <div className="workspace-view">
      {error && <div className="workspace-error" role="alert">{error}<button onClick={() => setError("")}>Dismiss</button></div>}
      <div className="workspace-toolbar">
        <div><div className="eyebrow">RESEARCH WORKSPACE</div><h1>Web source analysis</h1></div>
        <div className="toolbar-meta"><span className="live-dot" />{readyCount} source{readyCount === 1 ? "" : "s"} ready</div>
      </div>
      <div className="research-layout">
        <aside className={`panel source-panel ${sourcesOpen ? "" : "panel-collapsed"}`}>
          <button className="panel-heading" onClick={() => setSourcesOpen(!sourcesOpen)}><span><FileText size={16} />Sources <b>{sources.length}</b></span><ChevronDown size={15} /></button>
          {sourcesOpen && <>
            <form className="url-form" onSubmit={addUrls}>
              <label htmlFor="source-urls">Add webpage URLs</label>
              <textarea id="source-urls" value={urls} onChange={(event) => setUrls(event.target.value)} placeholder={"https://example.com/article\nPaste multiple URLs"} rows={3} />
              <button className="button-primary button-full" disabled={adding || !urls.trim()}>{adding ? <LoaderCircle className="spin" size={15} /> : <Plus size={16} />}{adding ? "Adding sources…" : "Add to workspace"}</button>
              <small>Only public HTTP(S) pages are fetched. JavaScript-rendered pages may not be readable.</small>
            </form>
            <div className="source-list">
              {sources.map((source) => <div className="source-item" key={source.id}>
                <span className={`source-status status-${source.status}`} title={statuses[source.status]}>{source.status === "ready" ? <Check size={11} /> : source.status === "processing" ? <LoaderCircle className="spin" size={11} /> : null}</span>
                <input className="source-select" type="checkbox" aria-label={`Select ${source.title || source.url}`} checked={selectedSources.includes(source.id)} disabled={source.status !== "ready"} onChange={(event) => setSelectedSources((current) => event.target.checked ? [...current, source.id] : current.filter((id) => id !== source.id))} />
                <div className="source-info"><b title={source.title || source.url}>{source.title || source.url}</b><span>{statuses[source.status]}</span>{source.error && <small className="source-error">{source.error}</small>}</div>
                <button className="icon-button source-delete" aria-label="Remove source" onClick={() => void deleteSource(source.id)}><Trash2 size={14} /></button>
              </div>)}
              {!sources.length && <div className="source-empty">Add your first page to begin building a source library.</div>}
            </div>
            <div className="study-tools">
              <span>Study tools <small>select ready sources</small></span>
              <div><button disabled={!selectedSources.length || studyBusy} onClick={() => void createStudy("summary")}>Summary</button><button disabled={!selectedSources.length || studyBusy} onClick={() => void createStudy("flashcards")}>Cards</button><button disabled={!selectedSources.length || studyBusy} onClick={() => void createStudy("quiz")}>Quiz</button></div>
            </div>
          </>}
        </aside>

        <section className="panel conversation-panel">
          <div className="conversation-head"><div className="mode-tabs"><button className={!researchMode ? "selected" : ""} onClick={() => setResearchMode(false)}>Ask</button><button className={researchMode ? "selected" : ""} onClick={() => setResearchMode(true)}>Research report</button></div><span className="grounding-label"><span /> Grounded answers</span></div>
          <div className="conversation-body">
            {!result && !researchRun && <div className="chat-welcome">
              <div className="welcome-icon"><Sparkles size={21} /></div>
              <h2>{researchMode ? "Build a research brief" : "Ask your sources anything."}</h2>
              <p>{researchMode ? "Get a structured report with a visible plan, findings, and references." : "Answers are based on indexed pages and include citations you can inspect."}</p>
              {readyCount === 0 && <div className="callout-muted"><BookOpen size={15} /> Add at least one source to get grounded answers.</div>}
            </div>}
            {studyResult && <div className="answer-card study-card">
              {studyResult.mock && <div className="mock-banner"><Sparkles size={14} /> Demo mode — mock output, not AI-generated.</div>}
              <div className="report-state"><BookOpen size={16} />{studyResult.kind[0].toUpperCase() + studyResult.kind.slice(1)}</div>
              <div className="answer-markdown"><ReactMarkdown>{studyResult.content}</ReactMarkdown></div>
            </div>}
            {result && <div className="answer-card">
              {result.mock && <div className="mock-banner"><Sparkles size={14} /> Demo mode — mock output, not AI-generated.</div>}
              <div className="agent-trail">{result.steps.map((step) => <span key={step}><Check size={12} />{step}</span>)}</div>
              <div className="answer-markdown"><ReactMarkdown>{result.answer}</ReactMarkdown></div>
              {!!result.citations.length && <div className="citation-pills">{result.citations.map((citation) => <button key={citation.number} onClick={() => setActiveCitation(citation)}>[{citation.number}] {citation.title}</button>)}</div>}
              <div className="usage-note">{result.usage?.tokens ? `${result.usage.tokens.input_tokens + result.usage.tokens.output_tokens} provider-reported tokens` : "Token usage unavailable"} · {result.usage?.estimated_cost || "Cost estimate unavailable"}</div>
            </div>}
            {busy && <div className="agent-status"><LoaderCircle className="spin" size={16} /><span>{status || "Working"}…</span></div>}
            {researchRun && <div className="answer-card report-card">
              {researchRun.mock && <div className="mock-banner"><Sparkles size={14} /> Demo mode — mock report output, not AI-generated.</div>}
              <div className="report-state"><Sparkles size={16} />{researchRun.status === "ready" ? "Research report ready" : researchRun.status === "failed" ? "Research failed" : "Researching sources…"}</div>
              {!!researchRun.plan?.length && <div className="plan-list"><b>Visible plan</b>{researchRun.plan.map((item, index) => <span key={item}>{index + 1}. {item}</span>)}</div>}
              {researchRun.status === "failed" && <p className="source-error">{researchRun.error}</p>}
              {!!researchRun.steps?.length && <div className="agent-trail">{researchRun.steps.map((step) => <span key={step}><Check size={12} />{step}</span>)}</div>}
              {researchRun.report && <><div className="answer-markdown"><ReactMarkdown>{researchRun.report}</ReactMarkdown></div><button className="button-secondary" onClick={() => downloadMarkdown(researchRun.report || "")}>Export Markdown</button></>}
              {researchRun.status === "ready" && <div className="usage-note">{researchRun.usage?.tokens?.input_tokens || researchRun.usage?.tokens?.output_tokens ? `${(researchRun.usage.tokens?.input_tokens || 0) + (researchRun.usage.tokens?.output_tokens || 0)} provider-reported tokens` : "Token usage unavailable"} · {researchRun.usage?.estimated_cost || "Cost estimate unavailable"}</div>}
              {researchRun.status !== "ready" && researchRun.status !== "failed" && <div className="agent-status"><LoaderCircle className="spin" size={16} />Planning, retrieving, analyzing, and verifying…</div>}
            </div>}
          </div>
          <form className="question-form" onSubmit={handleAsk}>
            <textarea value={question} onChange={(event) => setQuestion(event.target.value)} placeholder={researchMode ? "What should this research report investigate?" : "Ask a question about your sources…"} rows={2} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); if (researchMode) void startResearch(); else void ask(); } }} />
            <div className="question-footer"><span>Enter to send · Shift + Enter for a new line</span><button className="send-button" disabled={busy || !question.trim()} aria-label={researchMode ? "Start report" : "Ask question"}><span>{researchMode ? "Research" : "Ask"}</span>{researchMode ? <ArrowDown size={16} /> : <Send size={15} />}</button></div>
          </form>
        </section>

        <aside className={`panel evidence-panel ${evidenceOpen ? "" : "panel-collapsed"}`}>
          <button className="panel-heading" onClick={() => setEvidenceOpen(!evidenceOpen)}><span><BookOpen size={16} />Evidence</span><ChevronDown size={15} /></button>
          {evidenceOpen && <div className="evidence-content">
            {activeCitation ? <div className="citation-detail">
              <button className="back-link" onClick={() => setActiveCitation(null)}><ChevronRight size={14} />All evidence</button>
              <span className="citation-number">[{activeCitation.number}] Citation details</span>
              <h3>{activeCitation.title}</h3>
              <a className="evidence-url" href={activeCitation.url} target="_blank" rel="noreferrer">{activeCitation.url}<ExternalLink size={12} /></a>
              <span className="section-tag">{activeCitation.section || "Page"}</span>
              <p className="excerpt-box">“{activeCitation.excerpt}”</p>
            </div> : result ? <>
              <div className="retrieval-transparency"><div className="transparency-title"><Sparkles size={14} />Retrieval transparency</div><span className="query-label">Rewritten query</span><p>{result.retrieval.rewritten_query}</p><div className="rerank-state">Reranking: {result.retrieval.reranking}</div></div>
              <div className="evidence-list">{result.retrieval.chunks.map((item, index) => <EvidenceCard key={item.id} item={item} index={index} onClick={() => setActiveCitation({
                number: index + 1, source_id: item.source_id, title: item.title, url: item.source_url, section: item.section, excerpt: item.text,
              })} />)}</div>
            </> : <div className="evidence-empty"><div className="evidence-empty-icon"><BookOpen size={20} /></div><b>No evidence yet</b><p>Ask a question to see retrieved passages, scores, and source details here.</p></div>}
          </div>}
        </aside>
      </div>
    </div>
  );
}

function EvidenceCard({ item, index, onClick }: { item: Evidence; index: number; onClick: () => void }) {
  return <button className="evidence-card" onClick={onClick}>
    <div className="evidence-card-head"><span className="evidence-ref">[{index + 1}] {item.title}</span><ChevronRight size={14} /></div>
    <span className="evidence-section">{item.section || "Page"}</span>
    <p>{item.text.slice(0, 210)}{item.text.length > 210 ? "…" : ""}</p>
    <div className="score-row"><span>RRF score</span><b>{item.rrf_score?.toFixed(4) ?? "—"}</b></div>
  </button>;
}

function apiKeyHeader(): Record<string, string> {
  const key = localStorage.getItem("webmind_api_key");
  return key ? { "X-API-Key": key } : {};
}

function downloadMarkdown(markdown: string) {
  const file = new Blob([markdown], { type: "text/markdown" });
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "webmind-research-report.md";
  anchor.click();
  URL.revokeObjectURL(url);
}

