import { useEffect, useState } from "react";
import { ArrowUpRight, FileText, FolderOpen, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../api";
import type { Workspace } from "../types";

export default function Dashboard() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    try {
      setWorkspaces(await api.workspaces());
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load workspaces.");
    }
  }
  useEffect(() => { void load(); }, []);

  async function createWorkspace(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api.createWorkspace(name.trim());
      setName("");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create workspace.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteWorkspace(workspace: Workspace) {
    if (!window.confirm(`Delete "${workspace.name}" and all its sources and conversations?`)) return;
    try {
      await api.deleteWorkspace(workspace.id);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not delete workspace.");
    }
  }

  const sourceCount = workspaces.reduce((sum, item) => sum + item.source_count, 0);
  return (
    <div className="page-content dashboard-page">
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><Sparkles size={14} /> YOUR WEB RESEARCH COPILOT</div>
          <h1>Research, <span>without the tab overload.</span></h1>
          <p>Bring your sources together. Ask grounded questions, compare perspectives, and keep every answer traceable.</p>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="orbit orbit-one" /><div className="orbit orbit-two" />
          <div className="hero-document"><BookIcon /></div>
          <div className="floating-chip chip-one">Sources <b>{sourceCount}</b></div>
          <div className="floating-chip chip-two"><span className="dot-green" /> Evidence linked</div>
        </div>
      </section>

      <section className="stats-grid">
        <div className="stat-card"><span className="stat-icon purple"><FolderOpen size={17} /></span><div><strong>{workspaces.length}</strong><span>Workspaces</span></div></div>
        <div className="stat-card"><span className="stat-icon blue"><FileText size={17} /></span><div><strong>{sourceCount}</strong><span>Sources</span></div></div>
        <div className="stat-card"><span className="stat-icon green"><Search size={17} /></span><div><strong>Grounded</strong><span>Answers with evidence</span></div></div>
      </section>

      <section className="section-heading">
        <div><h2>Your workspaces</h2><p>Each workspace is an isolated source library.</p></div>
      </section>
      <form className="create-workspace" onSubmit={createWorkspace}>
        <div className="input-icon"><Plus size={18} /><input value={name} onChange={(event) => setName(event.target.value)} placeholder="Name a new research workspace" maxLength={120} /></div>
        <button className="button-primary" disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create workspace"}<ArrowUpRight size={16} /></button>
      </form>
      {error && <div className="error-banner" role="alert">{error}</div>}

      {workspaces.length ? (
        <div className="workspace-grid">
          {workspaces.map((workspace) => (
            <div className="workspace-card" key={workspace.id}>
              <button className="workspace-delete" aria-label={`Delete ${workspace.name}`} onClick={() => void deleteWorkspace(workspace)}><Trash2 size={14} /></button>
              <Link to={`/workspace/${workspace.id}`} className="workspace-card-link">
                <div className="workspace-card-top"><span className="workspace-symbol"><FolderOpen size={19} /></span><ArrowUpRight size={16} /></div>
                <h3>{workspace.name}</h3>
                <p>{workspace.source_count} {workspace.source_count === 1 ? "source" : "sources"}</p>
                <div className="workspace-card-foot"><span>Created {new Date(workspace.created_at).toLocaleDateString()}</span><span className="open-workspace">Open <ArrowUpRight size={13} /></span></div>
              </Link>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <div className="empty-icon"><FolderOpen size={23} /></div>
          <h3>No workspaces yet</h3>
          <p>Create a workspace above, then add a few webpages to start asking questions.</p>
        </div>
      )}
    </div>
  );
}

function BookIcon() {
  return <div className="book-stack"><FileText size={33} /><span><i /><i /><i /></span></div>;
}

