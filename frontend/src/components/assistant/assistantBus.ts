/** Window events that let any page talk to the AI assistant popup, and hear back from it. */

export const ASSISTANT_OPEN = 'assistant:open';
export const ASSISTANT_ACTION_DONE = 'assistant:action-done';

export interface OpenAssistantOptions {
  text: string;
  /** true: send now as the first message of a fresh chat. false/omitted: only prefill the composer. */
  send?: boolean;
}

export function openAssistant(opts: OpenAssistantOptions): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<OpenAssistantOptions>(ASSISTANT_OPEN, { detail: opts }));
}

/** Runs cb each time a confirmed chat action succeeds. Returns the unsubscribe function. */
export function onAssistantActionDone(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => cb();
  window.addEventListener(ASSISTANT_ACTION_DONE, handler);
  return () => window.removeEventListener(ASSISTANT_ACTION_DONE, handler);
}
