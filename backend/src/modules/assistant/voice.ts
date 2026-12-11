import type { RequestHandler } from 'express';
import { AzureOpenAI, toFile } from 'openai';
import { env } from '../../config/env';
import { HttpError, badRequest } from '../../errors/http-error';
import { prisma } from '../../lib/prisma';
import { uploadSingle } from '../../middleware/upload.middleware';
import { asyncHandler } from '../../utils/async-handler';
import { companyOf, userOf } from '../../utils/request.utils';
import { checkUsage } from './assistant.limits';

/**
 * Voice input: the user records speech in the chat, the audio is transcribed here and the text goes back to
 * the client, which sends it as a normal message with source "voice". Audio stays in memory for the one request
 * and is never stored. The transcript is never logged.
 */

export const VOICE_MAX_BYTES = 10 * 1024 * 1024;
const MAX_SECONDS = 90;
const PROMPT_ADDRESSES = 12;

export interface Transcript {
  text: string;
  language?: string;
}
export interface Transcriber {
  transcribe(audio: { data: Buffer; fileName: string; mimeType: string }, prompt: string): Promise<Transcript>;
}

export const voiceEnabled = () =>
  env.assistantFakeModel ||
  !!(env.azureOpenAi.endpoint && env.azureOpenAi.apiKey && env.azureOpenAi.transcribeDeployment);

/** What the bytes are, from their first bytes (the browser's mime type is not trusted). */
function sniff(b: Buffer): { ext: string; mime: string } | null {
  const at = (i: number, s: string) => b.length >= i + s.length && b.subarray(i, i + s.length).toString('latin1') === s;
  if (b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3)
    return { ext: 'webm', mime: 'audio/webm' };
  if (at(0, 'OggS')) return { ext: 'ogg', mime: 'audio/ogg' };
  if (at(4, 'ftyp')) return { ext: 'm4a', mime: 'audio/mp4' };
  if (at(0, 'RIFF') && at(8, 'WAVE')) return { ext: 'wav', mime: 'audio/wav' };
  if (at(0, 'ID3') || (b.length > 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0))
    return { ext: 'mp3', mime: 'audio/mpeg' };
  return null;
}

/** Seconds of a PCM wav (other formats cannot be measured cheaply; their size cap bounds them). */
function wavSeconds(b: Buffer): number | null {
  if (b.length < 44 || b.subarray(0, 4).toString('latin1') !== 'RIFF') return null;
  const byteRate = b.readUInt32LE(28);
  return byteRate > 0 ? (b.length - 44) / byteRate : null;
}

class AzureTranscriber implements Transcriber {
  private client = new AzureOpenAI({
    endpoint: env.azureOpenAi.endpoint,
    apiKey: env.azureOpenAi.apiKey,
    apiVersion: env.azureOpenAi.transcribeApiVersion,
    deployment: env.azureOpenAi.transcribeDeployment,
  });

  async transcribe(audio: { data: Buffer; fileName: string; mimeType: string }, prompt: string): Promise<Transcript> {
    const model = env.azureOpenAi.transcribeDeployment;
    const file = await toFile(audio.data, audio.fileName, { type: audio.mimeType });
    // Only whisper returns the detected language (verbose_json); gpt-4o-transcribe answers plain json.
    if (/whisper/i.test(model)) {
      const res = (await this.client.audio.transcriptions.create({
        model,
        file,
        prompt,
        response_format: 'verbose_json',
      })) as { text: string; language?: string };
      return { text: res.text ?? '', ...(res.language ? { language: res.language } : {}) };
    }
    const res = await this.client.audio.transcriptions.create({ model, file, prompt, response_format: 'json' });
    return { text: res.text ?? '' };
  }
}

/** Tests only (fake model): a fixed transcript, no Azure. */
class FakeTranscriber implements Transcriber {
  async transcribe(): Promise<Transcript> {
    return { text: 'book a truck from Bhiwandi to Pune tomorrow 14 ton Eicher 32ft', language: 'english' };
  }
}

let azure: Transcriber | null = null;
const transcriber = (): Transcriber =>
  env.assistantFakeModel ? new FakeTranscriber() : (azure ??= new AzureTranscriber());

/** A short hint of domain words (and the company's saved address names) so names and units come out right. */
async function promptFor(companyId: string): Promise<string> {
  const rows = await prisma.address
    .findMany({
      where: { companyId, isActive: true },
      orderBy: { name: 'asc' },
      take: PROMPT_ADDRESSES,
      select: { name: true },
    })
    .catch(() => []);
  const names = rows.map((r) => r.name).join(', ');
  return `Freight booking. Words: truck, tonnes, ton, LR, POD, pickup, drop, 32ft, Eicher, Tata, container, carrier, shipment, invoice.${names ? ` Places: ${names}.` : ''}`.slice(
    0,
    600,
  );
}

const handle = asyncHandler(async (req, res) => {
  if (!voiceEnabled())
    throw new HttpError(503, 'VOICE_NOT_CONFIGURED', 'Voice input is not set up on this server yet.');
  const file = req.file;
  if (!file || !file.size) throw badRequest('No audio was received. Record again and hold the button a little longer.');
  const kind = sniff(file.buffer);
  if (!kind) throw new HttpError(400, 'AUDIO_TYPE', 'That audio format is not supported. Record again.');
  const seconds = wavSeconds(file.buffer);
  if (seconds != null && seconds > MAX_SECONDS)
    throw new HttpError(
      400,
      'AUDIO_TOO_LONG',
      `That recording is longer than ${MAX_SECONDS} seconds. Keep it shorter.`,
    );
  checkUsage(userOf(req).id);

  let out: Transcript;
  try {
    out = await transcriber().transcribe(
      { data: file.buffer, fileName: `speech.${kind.ext}`, mimeType: kind.mime },
      await promptFor(companyId(req)),
    );
  } catch (e) {
    const status = (e as { status?: number }).status;
    console.error('assistant transcription failed', status ?? (e as Error).name); // never the audio or text
    if (status === 400) throw new HttpError(400, 'AUDIO_UNREADABLE', 'That recording could not be read. Record again.');
    throw new HttpError(502, 'TRANSCRIBE_FAILED', 'Could not turn your voice into text. Try again or type.');
  }
  const text = out.text.trim();
  if (!text) throw new HttpError(422, 'AUDIO_EMPTY', 'No speech was heard. Record again, closer to the microphone.');
  res.json({ text, ...(out.language ? { language: out.language } : {}) });
});
const companyId = companyOf;

export const voiceStatus: RequestHandler = (_req, res) => {
  res.json({ enabled: voiceEnabled() });
};

/** POST /api/assistant/transcribe: multipart field `audio`, 200 { text, language? }. */
export const transcribeHandlers: RequestHandler[] = [
  uploadSingle('audio', VOICE_MAX_BYTES, 'That recording is over 10 MB. Keep it shorter.'),
  handle,
];
