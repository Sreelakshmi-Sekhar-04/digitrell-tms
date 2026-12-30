import path from 'path';

const isProduction = process.env.NODE_ENV === 'production';
const list = (v?: string) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/** Demo/staging opt-in to run the mock e-way bill provider with NODE_ENV=production. Never for a real production. */
const ewayAllowMockInProd = ['1', 'true'].includes((process.env.EWAY_ALLOW_MOCK_IN_PROD ?? '').toLowerCase());

function ewayProvider(): 'mock' | 'gsp' {
  const v = (process.env.EWAY_PROVIDER ?? '').trim().toLowerCase();
  if (!v) {
    if (isProduction) throw new Error('EWAY_PROVIDER must be set to "mock" or "gsp" in production');
    return 'mock';
  }
  if (v !== 'mock' && v !== 'gsp') throw new Error('EWAY_PROVIDER must be "mock" or "gsp"');
  if (v === 'mock' && isProduction) {
    if (!ewayAllowMockInProd)
      throw new Error(
        'EWAY_PROVIDER=mock is not allowed in production: mock e-way bills are not valid. Use "gsp", or set EWAY_ALLOW_MOCK_IN_PROD=true for a demo/staging deployment only.',
      );
    console.warn('[eway] WARNING: the MOCK e-way bill provider is running in production (EWAY_ALLOW_MOCK_IN_PROD). Bills are simulated and NOT valid.');
  }
  return v;
}

/** Every environment setting the API reads, in one place. */
export const env = {
  isProduction,
  port: Number(process.env.PORT) || 4000,
  /** Comma-separated web app origins; required in production, any origin in development. */
  corsOrigins: list(process.env.CORS_ORIGIN),
  uploadDir: process.env.UPLOAD_DIR || path.resolve(process.cwd(), 'uploads'),
  /** Web app address, for links sent to people without a login (the consignee's delivery link). */
  appUrl: (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, ''),
  /** Signs delivery-code hashes. Required in production; a fixed value elsewhere. */
  deliveryOtpSecret: process.env.DELIVERY_OTP_SECRET || (isProduction ? '' : 'dev-delivery-otp-secret'),
  /** SMS gateway (POST {to, message}); empty = no SMS (development shows the text instead). */
  smsWebhookUrl: process.env.SMS_WEBHOOK_URL || '',
  smsWebhookToken: process.env.SMS_WEBHOOK_TOKEN || '',
  /** Wati (WhatsApp Business API v3). Validated by watiConfig() when used, not at boot, so the app starts without it. */
  wati: {
    apiKey: process.env.WATI_API_KEY || '',
    baseUrl: process.env.WATI_BASE_URL || '',
    webhookToken: process.env.WATI_WEBHOOK_TOKEN || '',
    tplAssigned: process.env.WATI_TPL_TRIP_ASSIGNED || 'trip_assigned',
    /** Empty = no trip-update template is sent. */
    tplUpdate: process.env.WATI_TPL_TRIP_UPDATE || '',
    /** Empty = the account's default channel. */
    channel: process.env.WATI_CHANNEL || null,
  },
  /** Test and demo stand-ins only; always empty in production, where they are not mounted. */
  integrationKey: isProduction ? '' : process.env.INTEGRATION_KEY || 'dev-integration-key',
  /** E-way bill provider: 'mock' (simulated) or 'gsp'. Production must set it explicitly. */
  ewayProvider: ewayProvider(),
  /** Demo/staging only: allows EWAY_PROVIDER=mock when NODE_ENV=production. Mock bills are labelled "not valid". */
  ewayAllowMockInProd,
  /** Mock provider only: lets invoice-number suffixes force failures. Never on in production. */
  ewayMockFailures: !isProduction && ['1', 'true'].includes((process.env.EWAY_MOCK_FAILURES ?? '').toLowerCase()),
  /** Shipper chat assistant on Azure OpenAI; without endpoint and key the assistant answers 503. */
  azureOpenAi: {
    endpoint: process.env.AZURE_OPENAI_ENDPOINT || '',
    apiKey: process.env.AZURE_OPENAI_API_KEY || '',
    // Falls back to the AI insights deployments, routing first (a fast chat model suits tool calling).
    deployment:
      process.env.AZURE_OPENAI_DEPLOYMENT ||
      process.env.AZURE_OPENAI_DEPLOYMENT_ROUTING ||
      process.env.AZURE_OPENAI_DEPLOYMENT_REASONING ||
      '',
    apiVersion: process.env.AZURE_OPENAI_API_VERSION || '2024-10-21',
    /** Voice input: speech-to-text deployment (gpt-4o-transcribe or whisper). Empty switches voice off. */
    transcribeDeployment: process.env.AZURE_OPENAI_DEPLOYMENT_TRANSCRIBE || '',
    transcribeApiVersion: process.env.AZURE_OPENAI_TRANSCRIBE_API_VERSION || '2025-03-01-preview',
  },
  /** Cost limits for the assistant (per user; in memory, so per API instance). */
  assistantMaxOutputTokens: Number(process.env.ASSISTANT_MAX_OUTPUT_TOKENS) || 800,
  assistantRatePerMin: Number(process.env.ASSISTANT_RATE_PER_MIN) || 20,
  assistantDailyQuota: Number(process.env.ASSISTANT_DAILY_QUOTA) || 200,
  /** Tests only: ASSISTANT_FAKE_MODEL=1 swaps Azure for a deterministic model (ignored in production). */
  /** Staff may see invite and reset links only when this is set AND it is not production (default: never shown). */
  platformShowInviteLinks: !isProduction && process.env.PLATFORM_SHOW_INVITE_LINKS === '1',
  /** Staff cookie is Secure unless this dev flag is set (never honoured in production). */
  platformInsecureCookie: !isProduction && process.env.PLATFORM_INSECURE_COOKIE === '1',
  assistantFakeModel: !isProduction && process.env.ASSISTANT_FAKE_MODEL === '1',
} as const;
