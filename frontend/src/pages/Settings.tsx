import { useState } from "react";
import { Check, Eye, EyeOff, KeyRound, ShieldCheck, Trash2 } from "lucide-react";

export default function SettingsPage() {
  const [key, setKey] = useState(() => localStorage.getItem("webmind_api_key") || "");
  const [showKey, setShowKey] = useState(false);
  const [saved, setSaved] = useState(false);

  function save() {
    if (key.trim()) localStorage.setItem("webmind_api_key", key.trim());
    else localStorage.removeItem("webmind_api_key");
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
  }

  return (
    <div className="page-content settings-page">
      <div className="page-title"><div className="eyebrow">PREFERENCES</div><h1>Settings</h1><p>Connect an AI provider with your own key, or use the server configuration.</p></div>
      <section className="settings-card">
        <div className="settings-card-title"><span className="settings-icon"><KeyRound size={18} /></span><div><h2>Bring your own API key</h2><p>Use your provider key for research requests.</p></div></div>
        <label className="field-label" htmlFor="api-key">Provider API key</label>
        <div className="secret-input">
          <input id="api-key" type={showKey ? "text" : "password"} autoComplete="off" value={key} onChange={(event) => { setKey(event.target.value); setSaved(false); }} placeholder="Paste your Groq or Gemini key" />
          <button aria-label={showKey ? "Hide key" : "Show key"} onClick={() => setShowKey(!showKey)} type="button">{showKey ? <EyeOff size={17} /> : <Eye size={17} />}</button>
        </div>
        <div className="settings-actions">
          <button className="button-primary" onClick={save}>{saved ? <Check size={16} /> : <ShieldCheck size={16} />}{saved ? "Saved in this browser" : "Save key"}</button>
          <button className="button-quiet" onClick={() => { setKey(""); localStorage.removeItem("webmind_api_key"); setSaved(false); }}><Trash2 size={15} />Remove key</button>
        </div>
        <div className="privacy-note"><ShieldCheck size={17} /><span><b>Stored locally, sent only with your requests.</b> This key stays in this browser's local storage, is passed as a request header, and is never saved by WebMind's backend.</span></div>
      </section>
      <section className="settings-card info-card">
        <h2>AI provider</h2>
        <p>The backend uses its configured provider when no browser key is set. The server must be configured for the same provider as the key you enter.</p>
        <div className="provider-row"><span className="provider-logo">G</span><span><b>Groq</b><small>OpenAI-compatible endpoint</small></span><span className="provider-state">Server configured</span></div>
        <div className="provider-row"><span className="provider-logo gemini">✦</span><span><b>Google Gemini</b><small>Alternative supported provider</small></span><span className="provider-state">Server configured</span></div>
      </section>
    </div>
  );
}

