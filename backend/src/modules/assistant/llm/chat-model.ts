/** What the assistant needs from a language model: kept small so tests can swap in a fake. */
export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema of the arguments. */
  parameters: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  name: string;
  /** Raw JSON text exactly as the model wrote it. */
  arguments: string;
}

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; content: string; toolCallId: string; toolName: string };

export interface ChatReply {
  content: string;
  toolCalls: ToolCall[];
}

export interface CompleteOptions {
  /** Called with each chunk of answer text as it is produced (streaming). */
  onDelta?: (text: string) => void;
  /** Told when the model service is busy (429) and the call is being retried. */
  onStatus?: (text: string) => void;
  /** Aborts the model call, for example when the user closes the chat. */
  signal?: AbortSignal;
  /** Answer with ONE JSON object only (no tools, no streaming). Used by the understanding layer. */
  json?: boolean;
}

export interface ChatModel {
  complete(messages: ChatMessage[], tools: ToolSpec[], options?: CompleteOptions): Promise<ChatReply>;
}
