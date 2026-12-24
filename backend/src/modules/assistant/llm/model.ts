import { env } from '../../../config/env';
import { AzureOpenAiModel } from './azure-openai.model';
import type { ChatModel } from './chat-model';
import { FakeChatModel } from './fake.model';

let azure: ChatModel | null = null;

/** The model the assistant talks to, or null when none is configured (tests use the fake one). */
export function configuredModel(): ChatModel | null {
  if (env.assistantFakeModel) return new FakeChatModel();
  const { endpoint, apiKey, deployment } = env.azureOpenAi;
  if (!endpoint || !apiKey || !deployment) return null;
  return (azure ??= new AzureOpenAiModel());
}
