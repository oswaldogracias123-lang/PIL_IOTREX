import crypto from 'node:crypto';
import { z } from 'zod';

const GRAPH_URL = 'https://graph.facebook.com/v26.0';
const SEND_TIMEOUT_MS = 15_000;
/** WhatsApp refuses longer texts. */
const MAX_TEXT = 4096;

export interface WhatsAppConfig {
  accessToken: string;
  phoneNumberId: string;
  appSecret: string;
  verifyToken: string;
  /** The business number with country code, digits only. Farmers write to it. */
  number: string;
}

export type SendText = (to: string, text: string) => Promise<void>;

export function createSender(config: WhatsAppConfig): SendText {
  return async (to, text) => {
    const res = await fetch(`${GRAPH_URL}/${config.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.accessToken}` },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body: text.slice(0, MAX_TEXT) } }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (res.ok) return;
    const problem = (await res.json().catch(() => null)) as { error?: { code?: number; message?: string } } | null;
    throw new Error(`WhatsApp refused the message (${res.status}, code ${problem?.error?.code ?? '-'}): ${problem?.error?.message ?? 'no reason given'}`);
  };
}

function sameText(a: string, b: string): boolean {
  const [x, y] = [a, b].map((value) => crypto.createHash('sha256').update(value).digest());
  return crypto.timingSafeEqual(x!, y!);
}

/** Meta signs every delivery with the app secret. Without this check anyone could write as any farmer. */
export function isSignedByMeta(rawBody: Buffer, header: string | undefined, appSecret: string): boolean {
  const expected = `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  return sameText(header ?? '', expected);
}

export const isVerifyToken = (given: unknown, expected: string) => typeof given === 'string' && sameText(given, expected);

export interface IncomingMessage {
  id: string;
  from: string;
  /** Null for photos, voice notes and everything else that is not text. */
  text: string | null;
  sentAt: number;
}

const deliverySchema = z.object({
  entry: z.array(
    z.object({
      changes: z.array(
        z.object({
          value: z.object({
            metadata: z.object({ phone_number_id: z.string() }).optional(),
            messages: z
              .array(z.object({ id: z.string(), from: z.string(), timestamp: z.string(), type: z.string(), text: z.object({ body: z.string() }).optional() }))
              .optional(),
          }),
        })
      ),
    })
  ),
});

/** Messages in one delivery. Read receipts and other events give an empty list. */
export function readMessages(body: unknown, phoneNumberId: string): IncomingMessage[] {
  const parsed = deliverySchema.safeParse(body);
  if (!parsed.success) return [];
  return parsed.data.entry
    .flatMap((entry) => entry.changes)
    .filter((change) => change.value.metadata?.phone_number_id === phoneNumberId)
    .flatMap((change) => change.value.messages ?? [])
    .filter((message) => message.type !== 'reaction')
    .map((m) => ({ id: m.id, from: m.from, text: m.type === 'text' ? (m.text?.body.trim() ?? '') : null, sentAt: Number(m.timestamp) * 1000 }));
}
