import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Router, type Request } from 'express';
import { env } from '../../config/env.js';
import { sendError, sendSuccess } from '../../middleware/response.js';
import { validateBody } from '../../middleware/validate.js';
import { createGeminiModel, type AgentModel } from '../agents/model.js';
import { requireLogin } from '../assistant/assistant.routes.js';
import { createChat } from './chat.js';
import { createSender, isSignedByMeta, isVerifyToken, readMessages, type SendText, type WhatsAppConfig } from './cloudApi.js';
import { farmDataSchema, LinkStore } from './links.js';

const LINKS_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.data/whatsapp-links.json');

/** Null until every WHATSAPP_ value is set. */
function configFromEnv(): WhatsAppConfig | null {
  const config: WhatsAppConfig = {
    accessToken: env.WHATSAPP_ACCESS_TOKEN,
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
    appSecret: env.WHATSAPP_APP_SECRET,
    verifyToken: env.WHATSAPP_VERIFY_TOKEN,
    number: env.WHATSAPP_NUMBER.replace(/\D/g, ''),
  };
  return Object.values(config).every(Boolean) ? config : null;
}

export interface WhatsAppParts {
  config: WhatsAppConfig | null;
  send?: SendText;
  links?: LinkStore;
}

/** Without a login only on this computer, see requireLogin. */
const userOf = (req: Request) => req.user?.id ?? 'local';

/** Must be added before the app's own JSON parser: the signature is made from the unchanged bytes. */
export function createWhatsAppRouter(
  model: AgentModel | null = env.GEMINI_API_KEY ? createGeminiModel(env.GEMINI_API_KEY, env.GEMINI_MODEL) : null,
  parts: WhatsAppParts = { config: configFromEnv() }
) {
  const router = Router();
  const { config } = parts;

  if (!config) {
    router.get('/whatsapp/status', requireLogin, (req, res) => sendSuccess(req, res, { configured: false, phone_ending: null }));
    router.use('/whatsapp', (req, res) => sendError(req, res, 503, 'WHATSAPP_NOT_CONFIGURED', 'Set the WHATSAPP_ values in server/.env to use WhatsApp.'));
    return router;
  }

  const links = parts.links ?? new LinkStore(LINKS_FILE);
  const answer = createChat(links, parts.send ?? createSender(config), model, env.ASSISTANT_QUESTIONS_PER_DAY);
  const json = express.json({ limit: '1mb' });

  // Meta asks this once, when the address is entered in its dashboard.
  router.get('/whatsapp/webhook', (req, res) => {
    if (req.query['hub.mode'] !== 'subscribe' || !isVerifyToken(req.query['hub.verify_token'], config.verifyToken)) return res.sendStatus(403);
    return res.type('text/plain').send(String(req.query['hub.challenge'] ?? ''));
  });

  router.post('/whatsapp/webhook', express.raw({ type: () => true, limit: '3mb' }), (req, res) => {
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body) || !isSignedByMeta(body, req.get('x-hub-signature-256'), config.appSecret)) return res.sendStatus(401);
    let delivery: unknown;
    try {
      delivery = JSON.parse(body.toString('utf8'));
    } catch {
      return res.sendStatus(400);
    }
    // Meta repeats deliveries that are not confirmed quickly, so the answer follows afterwards.
    res.sendStatus(200);
    for (const message of readMessages(delivery, config.phoneNumberId)) void answer(message);
    return undefined;
  });

  router.get('/whatsapp/status', requireLogin, (req, res) =>
    sendSuccess(req, res, { configured: true, phone_ending: links.byUser(userOf(req))?.phone.slice(-4) ?? null })
  );

  router.post('/whatsapp/link', requireLogin, json, validateBody(farmDataSchema), (req, res) => {
    const code = links.createCode(userOf(req), req.body);
    return sendSuccess(req, res, { url: `https://wa.me/${config.number}?text=${encodeURIComponent(`LINK ${code}`)}` });
  });

  router.put('/whatsapp/farm', requireLogin, json, validateBody(farmDataSchema), (req, res) =>
    links.update(userOf(req), req.body) ? sendSuccess(req, res, null) : sendError(req, res, 404, 'NOT_LINKED', 'No WhatsApp number is connected.')
  );

  router.delete('/whatsapp/link', requireLogin, (req, res) => {
    const link = links.byUser(userOf(req));
    if (link) links.remove(link);
    return sendSuccess(req, res, null);
  });

  return router;
}
