import path from 'path';

const isProduction = process.env.NODE_ENV === 'production';
const list = (v?: string) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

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
  /** Test and demo stand-ins only; always empty in production, where they are not mounted. */
  integrationKey: isProduction ? '' : process.env.INTEGRATION_KEY || 'dev-integration-key',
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
