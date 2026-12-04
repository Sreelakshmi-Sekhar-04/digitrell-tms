/** Shapes of /api/assistant (see backend assistant.mapper.ts and assistant.service.ts). */
export interface AssistantConversation {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ActionStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';

export interface AssistantAction {
  id: string;
  kind: 'CREATE_BOOKING';
  title: string;
  lines: { label: string; value: string }[];
  status: ActionStatus;
  expiresAt: string;
  result?: { tripId: string; tripNumber: string } | null;
}

export interface AssistantMessageRecord {
  action?: AssistantAction | null;
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface ConversationListResponse {
  conversations: AssistantConversation[];
}

export interface ConversationDetailResponse {
  conversation: AssistantConversation;
  messages: AssistantMessageRecord[];
}

export interface TripRef {
  number: string;
  id: string;
}

/** Events of POST /messages/stream. */
export type AssistantStreamEvent =
  | { event: 'conversation'; data: { conversationId: string } }
  | { event: 'tool'; data: { name: string; label: string } }
  | { event: 'delta'; data: { text: string } }
  | { event: 'done'; data: { reply: string; toolsUsed: string[]; trips: TripRef[]; action?: AssistantAction | null } }
  | { event: 'action'; data: AssistantAction }
  | { event: 'error'; data: { code: string; message: string } };

export interface ChatError {
  code: string;
  message: string;
  /** True when sending the same text again can help. */
  retryable: boolean;
}

export interface ChatMessage {
  /** Local id for new messages, server id for loaded history. */
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: 'streaming' | 'done' | 'stopped' | 'error';
  trips: TripRef[];
  action?: AssistantAction | null;
  error?: ChatError;
}
