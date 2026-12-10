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
  });

  async complete(messages: ChatMessage[], tools: ToolSpec[], options: CompleteOptions = {}): Promise<ChatReply> {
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
    };
    const requestOptions = options.signal ? { signal: options.signal } : undefined;
    if (!options.onDelta) {
      const res = await this.client.chat.completions.create(params, requestOptions);
      const msg = res.choices[0]?.message;
      return {
        content: msg?.content ?? '',
        toolCalls: (msg?.tool_calls ?? []).flatMap((c) =>
          c.type === 'function' ? [{ id: c.id, name: c.function.name, arguments: c.function.arguments }] : [],
        ),
      };
    }

    // Streaming: text goes to onDelta; tool calls arrive in pieces, joined by their index.
    const stream = await this.client.chat.completions.create({ ...params, stream: true }, requestOptions);
    let content = '';
    const calls: ToolCall[] = [];
    for await (const chunk of stream) {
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
