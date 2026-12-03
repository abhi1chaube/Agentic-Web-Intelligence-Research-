import { useEffect, useState } from "react";
import { Activity, Gauge, Play, RotateCw } from "lucide-react";
import { apiHeaders, api } from "../api";
import type { Workspace } from "../types";

type Metrics = {
  precision_at_5: number;
  recall_at_5: number;
  mrr: number;
  latency_ms: number;
  reranking: string;
};

type EvalResult = { status: string; message?: string; results: Record<string, Metrics> | null; created_at?: string };
const API_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";

export default function EvaluationPage() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [result, setResult] = useState<EvalResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void api.workspaces().then((items) => {
      setWorkspaces(items);
      if (items[0]) setWorkspaceId(items[0].id);
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load workspaces."));
  }, []);

  useEffect(() => {
    if (!workspaceId) return;
    void fetch(`${API_URL}/api/evaluation/results?workspace_id=${encodeURIComponent(workspaceId)}`)
      .then((response) => response.json())
      .then((data: EvalResult) => setResult(data))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load evaluation."));
  }, [workspaceId]);

  async function run() {
    if (!workspaceId) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/evaluation/run?workspace_id=${encodeURIComponent(workspaceId)}`, {
        method: "POST",
        headers: apiHeaders(),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Evaluation failed.");
      setResult(data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Evaluation failed.");
    } finally {
      setLoading(false);
    }
  }

  return <div className="page-content evaluation-page">
    <div className="page-title"><div className="eyebrow"><Gauge size={13} /> RETRIEVAL QUALITY</div><h1>Mini evaluation</h1><p>Measure retrieval quality against a small set of source-grounded questions.</p></div>
    <section className="settings-card eval-controls">
      <div><h2>Run retrieval benchmarks</h2><p>Evaluation is only computed when the expected public sources and passages are indexed.</p></div>
      <div className="eval-actions">
        <select aria-label="Evaluation workspace" value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)}>
          <option value="">Choose workspace</option>
          {workspaces.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select>
        <button className="button-primary" onClick={() => void run()} disabled={!workspaceId || loading}><Play size={14} />{loading ? "Running…" : "Run evaluation"}</button>
      </div>
    </section>
    {error && <div role="alert" className="error-banner">{error}</div>}
    {!result || result.status === "none" ? <div className="empty-state eval-empty"><div className="empty-icon"><Activity size={21} /></div><h3>No evaluation run yet</h3><p>Run the benchmark after adding the expected evaluation pages to the selected workspace.</p></div> : <>
      <div className="eval-run-meta"><span><RotateCw size={13} /> Last run: {result.created_at ? new Date(result.created_at).toLocaleString() : "just now"}</span><span>Ground-truth set: 2 questions</span></div>
      <div className="eval-table-wrap"><table className="eval-table"><thead><tr><th>Retriever</th><th>Precision@5</th><th>Recall@5</th><th>MRR</th><th>Latency</th><th>Reranking</th></tr></thead><tbody>
        {Object.entries(result.results || {}).map(([method, metrics]) => <tr key={method}><th>{method.replace("+", " + ")}</th><td>{metrics.precision_at_5.toFixed(3)}</td><td>{metrics.recall_at_5.toFixed(3)}</td><td>{metrics.mrr.toFixed(3)}</td><td>{metrics.latency_ms.toFixed(1)} ms</td><td>{metrics.reranking}</td></tr>)}
      </tbody></table></div>
    </>}
    <section className="settings-card eval-method"><h2>Methodology</h2><p>For each of two checked-in questions, relevant chunks are selected by expected source URL plus overlap with a ground-truth excerpt. Precision@5, Recall@5, and reciprocal rank are calculated from the actual indexed chunks; latency is measured per retrieval call. The reranker row uses Cohere only when configured—otherwise its status remains “not used.” No scores are shown until a run completes.</p></section>
  </div>;
}

