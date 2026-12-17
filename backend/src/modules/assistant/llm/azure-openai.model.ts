import OpenAI, { AzureOpenAI } from 'openai';
import { env } from '../../../config/env';
import type { ChatMessage, ChatModel, ChatReply, CompleteOptions, ToolCall, ToolSpec } from './chat-model';

type Param = OpenAI.Chat.Completions.ChatCompletionMessageParam;

function toParam(m: ChatMessage): Param {
  if (m.role === 'tool') return { role: 'tool', tool_call_id: m.toolCallId, content: m.content };
  if (m.role === 'assistant') {
    return {
      role: 'assistant',
      content: m.content || null,
      ...(m.toolCalls?.length
        ? {
            tool_calls: m.toolCalls.map((c) => ({
              id: c.id,
              type: 'function' as const,
              function: { name: c.name, arguments: c.arguments },
            })),
          }
        : {}),
    };
  }
  return { role: m.role, content: m.content };
}

/** Chat completions with function tools on an Azure OpenAI deployment. */
export class AzureOpenAiModel implements ChatModel {
  private client = new AzureOpenAI({
    endpoint: env.azureOpenAi.endpoint,
    apiKey: env.azureOpenAi.apiKey,
    apiVersion: env.azureOpenAi.apiVersion,
    deployment: env.azureOpenAi.deployment,
    // We retry a 429 ourselves (once, and say so); the SDK must not wait silently.
    maxRetries: 0,
    timeout: 30_000,
  });

  /** Up to two retries after a 429, each waiting the service's retry-after (at most 20 s) and telling the user. */
  private async withRetry<T>(options: CompleteOptions, call: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await call();
      } catch (e) {
        const err = e as { status?: number; headers?: Record<string, string> | Headers };
        if (err.status !== 429 || attempt >= 2 || options.signal?.aborted) throw e;
        const h = err.headers;
        const raw =
          h && (typeof (h as Headers).get === 'function' ? (h as Headers).get('retry-after') : (h as Record<string, string>)['retry-after']);
        const wait = Math.min(20, Math.max(1, Math.ceil(Number(raw)) || 5));
        console.warn(`assistant model throttled (429), retry-after ${raw ?? 'none'} s, retry ${attempt + 1} of 2`);
        options.onStatus?.(`The AI service is busy, retrying in ${wait} s...`);
        await new Promise((r) => setTimeout(r, wait * 1000));
      }
    }
  }

  async complete(messages: ChatMessage[], tools: ToolSpec[], options: CompleteOptions = {}): Promise<ChatReply> {
    const started = Date.now();
    const log = (u?: { prompt_tokens?: number; completion_tokens?: number } | null) =>
      console.log(`assistant model call: prompt_tokens=${u?.prompt_tokens ?? '?'} completion_tokens=${u?.completion_tokens ?? '?'} tools=${tools.length} ms=${Date.now() - started}`);
    const params = {
      model: env.azureOpenAi.deployment,
      max_tokens: env.assistantMaxOutputTokens,
      messages: messages.map(toParam),
      ...(tools.length
        ? {
            tools: tools.map((t) => ({
              type: 'function' as const,
              function: { name: t.name, description: t.description, parameters: t.parameters },
            })),
          }
        : {}),
      ...(tools.length && options.toolChoice ? { tool_choice: { type: 'function' as const, function: { name: options.toolChoice } } } : {}),
    };
    const requestOptions = options.signal ? { signal: options.signal } : undefined;
    if (!options.onDelta) {
      const res = await this.withRetry(options, () => this.client.chat.completions.create(params, requestOptions));
      log(res.usage);
      const msg = res.choices[0]?.message;
      return {
        content: msg?.content ?? '',
        toolCalls: (msg?.tool_calls ?? []).flatMap((c) =>
          c.type === 'function' ? [{ id: c.id, name: c.function.name, arguments: c.function.arguments }] : [],
        ),
      };
    }

    // Streaming: text goes to onDelta; tool calls arrive in pieces, joined by their index.
    const stream = await this.withRetry(options, () =>
      this.client.chat.completions.create({ ...params, stream: true, stream_options: { include_usage: true } }, requestOptions),
    );
    let content = '';
    const calls: ToolCall[] = [];
    for await (const chunk of stream) {
      if (chunk.usage) log(chunk.usage);
      const delta = chunk.choices[0]?.delta;
      if (!delta) continue;
      if (delta.content) {
        content += delta.content;
        options.onDelta(delta.content);
      }
      for (const part of delta.tool_calls ?? []) {
        const call = (calls[part.index] ??= { id: '', name: '', arguments: '' });
        if (part.id) call.id = part.id;
        if (part.function?.name) call.name += part.function.name;
        if (part.function?.arguments) call.arguments += part.function.arguments;
      }
    }
    return { content, toolCalls: calls.filter((c) => c.name) };
  }
}
