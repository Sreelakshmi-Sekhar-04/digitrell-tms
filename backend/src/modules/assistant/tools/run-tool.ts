import { HttpError } from '../../../errors/http-error';
import { toToolText } from '../assistant.mapper';
import type { Tool, ToolContext } from '../assistant.types';

/** Runs one tool call from a toolset; bad arguments or an HttpError become an error result for the model. */
export async function runTool(ctx: ToolContext, tools: Tool[], name: string, rawArgs: string): Promise<string> {
  const tool = tools.find((t) => t.spec.name === name);
  if (!tool) return toToolText({ error: `Unknown tool ${name}.` });
  let args: Record<string, unknown>;
  try {
    const parsed: unknown = rawArgs.trim() ? JSON.parse(rawArgs) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    args = parsed as Record<string, unknown>;
  } catch {
    return toToolText({ error: 'Arguments must be a JSON object.' });
  }
  try {
    return toToolText(await tool.run(ctx, args));
  } catch (e) {
    if (e instanceof HttpError) return toToolText({ error: e.message, fields: e.fields });
    console.error('assistant tool failed', name, e);
    return toToolText({ error: 'The lookup failed. Try again later.' });
  }
}
