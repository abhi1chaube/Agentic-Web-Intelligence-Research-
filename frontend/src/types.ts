export interface Workspace {
  id: string;
  name: string;
  created_at: string;
  source_count: number;
}

export interface Source {
  id: string;
  workspace_id: string;
  url: string;
  title: string;
  status: "pending" | "processing" | "ready" | "failed";
  error?: string | null;
}

export interface Evidence {
  id: string;
  source_id: string;
  source_url: string;
  title: string;
  section: string;
  text: string;
  rrf_score?: number;
}

export interface Citation {
  number: number;
  source_id: string;
  title: string;
  url: string;
  section: string;
  excerpt: string;
}

export interface ChatResult {
  conversation_id: string;
  answer: string;
  citations: Citation[];
  retrieval: {
    rewritten_query: string;
    chunks: Evidence[];
    reranking: string;
  };
  plan: string[];
  steps: string[];
  verification: { claim: string; status: string }[];
  mock: boolean;
  usage?: {
    tokens: { input_tokens: number; output_tokens: number } | null;
    estimated_cost: string;
  };
}

