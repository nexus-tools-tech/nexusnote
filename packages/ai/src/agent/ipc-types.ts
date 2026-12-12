export interface AgentToolResponse {
  ok: boolean;
  result: Record<string, unknown>;
  error?: string;
  truncated?: boolean;
}
