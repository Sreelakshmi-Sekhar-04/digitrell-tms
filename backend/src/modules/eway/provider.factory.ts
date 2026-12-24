import { env } from '../../config/env';
import { HttpError } from '../../errors/http-error';
import type { EwayProvider } from './eway.provider';
import { MockProvider } from './mock.provider';

let mock: MockProvider | null = null;

/** The configured provider. `gsp` arrives in Phase 2; until then asking for it is a clear 503, not a silent mock. */
export function getProvider(): EwayProvider {
  if (env.ewayProvider === 'mock') return (mock ??= new MockProvider());
  throw new HttpError(503, 'EWB_PROVIDER_UNAVAILABLE', 'GSP provider not available yet.');
}
