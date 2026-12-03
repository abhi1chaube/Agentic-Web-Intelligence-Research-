import { useEffect, useState } from "react";
import { BookOpen, ChevronRight, FolderOpen, LayoutDashboard, Moon, Settings2, Sun, Gauge } from "lucide-react";
import { Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import Dashboard from "./pages/Dashboard";
import SettingsPage from "./pages/Settings";
import WorkspacePage from "./pages/Workspace";
import EvaluationPage from "./pages/Evaluation";

export default function App() {
  const [dark, setDark] = useState(() => localStorage.getItem("webmind_theme") === "dark");
  const location = useLocation();

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("webmind_theme", dark ? "dark" : "light");
  }, [dark]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="brand" to="/">
          <span className="brand-mark"><BookOpen size={19} /></span>
          <span>WebMind<span className="brand-ai"> AI</span></span>
        </Link>
        <div className="sidebar-label">Workspace</div>
        <nav className="nav-links">
          <NavLink end to="/"><LayoutDashboard size={17} />Dashboard</NavLink>
          <NavLink to="/workspaces"><FolderOpen size={17} />Workspaces</NavLink>
          <NavLink to="/evaluation"><Gauge size={17} />Evaluation</NavLink>
          <NavLink to="/settings"><Settings2 size={17} />Settings</NavLink>
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note">Research grounded in your sources.</div>
          <button className="theme-toggle" onClick={() => setDark(!dark)}>
            {dark ? <Sun size={16} /> : <Moon size={16} />}
            {dark ? "Light appearance" : "Dark appearance"}
          </button>
        </div>
      </aside>
      <main className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <span>WebMind</span><ChevronRight size={14} />
            <span>{location.pathname.startsWith("/workspace/") ? "Research workspace" : location.pathname === "/settings" ? "Settings" : location.pathname === "/evaluation" ? "Evaluation" : "Overview"}</span>
          </div>
          <span className="local-badge"><span /> Your private research space</span>
        </header>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/workspaces" element={<Dashboard />} />
          <Route path="/workspace/:workspaceId" element={<WorkspacePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/evaluation" element={<EvaluationPage />} />
          <Route path="*" element={<Dashboard />} />
        </Routes>
      </main>
    </div>
  );
}

