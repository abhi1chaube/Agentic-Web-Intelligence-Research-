import type { ChatResult, Source, Workspace } from "./types";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";

export function apiHeaders(): HeadersInit {
  const key = window.localStorage.getItem("webmind_api_key");
  return key ? { "X-API-Key": key } : {};
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}/api${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...apiHeaders(),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail || `Request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const api = {
  workspaces: () => request<Workspace[]>("/workspaces"),
  createWorkspace: (name: string) =>
    request<Workspace>("/workspaces", { method: "POST", body: JSON.stringify({ name }) }),
  deleteWorkspace: (id: string) => request<void>(`/workspaces/${id}`, { method: "DELETE" }),
  sources: (workspaceId: string) => request<Source[]>(`/workspaces/${workspaceId}/sources`),
  addSources: (workspaceId: string, urls: string[]) =>
    request<Source[]>(`/workspaces/${workspaceId}/sources`, {
      method: "POST",
      body: JSON.stringify({ urls }),
    }),
  deleteSource: (workspaceId: string, sourceId: string) =>
    request<void>(`/workspaces/${workspaceId}/sources/${sourceId}`, { method: "DELETE" }),
  study: (workspaceId: string, kind: string, sourceIds: string[]) =>
    request<{ content: string; mock: boolean }>(`/workspaces/${workspaceId}/knowledge/${kind}`, {
      method: "POST",
      body: JSON.stringify({ source_ids: sourceIds }),
    }),
};

export async function streamChat(
  workspaceId: string,
  question: string,
  conversationId: string | undefined,
  onStatus: (status: string) => void,
  signal: AbortSignal,
): Promise<ChatResult> {
  const response = await fetch(`${API_URL}/api/workspaces/${workspaceId}/chat/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...apiHeaders() },
    body: JSON.stringify({ question, conversation_id: conversationId }),
    signal,
  });
  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail || `Request failed (${response.status})`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop() || "";
    for (const event of events) {
      const eventName = event.match(/^event: (\w+)/m)?.[1];
      const data = event.match(/^data: (.+)$/m)?.[1];
      if (!data) continue;
      const parsed = JSON.parse(data) as ChatResult | { step: string } | { detail: string };
      if (eventName === "status") onStatus((parsed as { step: string }).step);
      if (eventName === "error") throw new Error((parsed as { detail: string }).detail);
      if (eventName === "result") return parsed as ChatResult;
    }
  }
  throw new Error("The research stream ended before returning a result.");
}

