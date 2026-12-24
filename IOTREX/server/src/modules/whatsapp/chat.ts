import type { LangCode } from '../../lib/languages.js';
import { dailyCounter } from '../../middleware/dailyLimit.js';
import type { AgentModel } from '../agents/model.js';
import { askAssistant, type AskRequest } from '../assistant/assistant.js';
import type { IncomingMessage, SendText } from './cloudApi.js';
import type { Link, LinkStore } from './links.js';

const ANSWER_TIMEOUT_MS = 40_000;
const DAY_MS = 86_400_000;
const HISTORY_KEPT = 6;
const MAX_QUESTION = 500;
const REMEMBERED_IDS = 2000;
/** Meta repeats deliveries that failed, for days. Nobody waits for an answer to a question that old. */
const TOO_OLD_MS = 10 * 60_000;

const WRITING = `This conversation is on WhatsApp, not by voice: the reply is read, not heard. You cannot open pages here, so never set open_page and never offer to open one; name the page of the IOTREX app instead. The farm data is what the app sent last.`;

const TEXT: Record<LangCode, Record<'linked' | 'howToLink' | 'badCode' | 'stopped' | 'textOnly' | 'tooLong' | 'limit' | 'failed', string> & { asOf: (date: string) => string; zone: string }> = {
  en: {
    linked: 'Connected to IOTREX ✅ Ask me about watering, weather, crops, money or mandi prices. Your questions and farm figures go to Google Gemini. Send STOP to disconnect.',
    howToLink: 'Hi, this is IOTREX. To connect your farm, open the IOTREX app, go to Alerts & Notifications and tap Connect WhatsApp.',
    badCode: 'This code is wrong or older than 15 minutes. Tap Connect WhatsApp in the IOTREX app to get a new one.',
    stopped: 'Disconnected. Your farm data was removed from WhatsApp chat. You can connect again in the IOTREX app.',
    textOnly: 'I can only read text here. Please type your question.',
    tooLong: 'That message is too long. Please ask in a shorter way.',
    limit: 'The AI question limit for today is used up. Please try again tomorrow.',
    failed: 'I could not get an answer just now. Please try again in a minute.',
    asOf: (date) => `Farm data from ${date}. Open the IOTREX app to update it.`,
    zone: 'Zone',
  },
  hi: {
    linked: 'IOTREX से जुड़ गया ✅ सिंचाई, मौसम, फसल, पैसा या मंडी भाव के बारे में पूछें। आपके सवाल और खेत के आँकड़े Google Gemini को जाते हैं। हटाने के लिए STOP भेजें।',
    howToLink: 'नमस्ते, यह IOTREX है। अपना खेत जोड़ने के लिए IOTREX ऐप में “अलर्ट और सूचनाएं” खोलें और “WhatsApp जोड़ें” दबाएँ।',
    badCode: 'यह कोड गलत है या 15 मिनट से पुराना है। नया कोड पाने के लिए IOTREX ऐप में “WhatsApp जोड़ें” दबाएँ।',
    stopped: 'कनेक्शन हटा दिया गया। आपके खेत का डेटा WhatsApp चैट से मिटा दिया गया है। IOTREX ऐप से फिर जोड़ सकते हैं।',
    textOnly: 'मैं यहाँ सिर्फ़ लिखा हुआ पढ़ सकती हूँ। कृपया सवाल टाइप करें।',
    tooLong: 'संदेश बहुत लंबा है। कृपया छोटा सवाल पूछें।',
    limit: 'आज के AI सवालों की सीमा पूरी हो गई है। कल फिर कोशिश करें।',
    failed: 'अभी जवाब नहीं मिल पाया। एक मिनट बाद फिर कोशिश करें।',
    asOf: (date) => `खेत का डेटा ${date} का है। ताज़ा करने के लिए IOTREX ऐप खोलें।`,
    zone: 'ज़ोन',
  },
  mr: {
    linked: 'IOTREX शी जोडले गेले ✅ सिंचन, हवामान, पीक, पैसे किंवा बाजारभाव याबद्दल विचारा. तुमचे प्रश्न आणि शेताचे आकडे Google Gemini ला जातात. काढण्यासाठी STOP पाठवा.',
    howToLink: 'नमस्कार, हे IOTREX आहे. तुमचे शेत जोडण्यासाठी IOTREX अ‍ॅपमध्ये “अलर्ट आणि सूचना” उघडा आणि “WhatsApp जोडा” दाबा.',
    badCode: 'हा कोड चुकीचा आहे किंवा 15 मिनिटांपेक्षा जुना आहे. नवीन कोडसाठी IOTREX अ‍ॅपमध्ये “WhatsApp जोडा” दाबा.',
    stopped: 'कनेक्शन काढले. तुमच्या शेताचा डेटा WhatsApp चॅटमधून पुसला आहे. IOTREX अ‍ॅपमधून पुन्हा जोडू शकता.',
    textOnly: 'मी इथे फक्त मजकूर वाचू शकते. कृपया प्रश्न टाइप करा.',
    tooLong: 'संदेश खूप मोठा आहे. कृपया छोटा प्रश्न विचारा.',
    limit: 'आजच्या AI प्रश्नांची मर्यादा संपली आहे. उद्या पुन्हा प्रयत्न करा.',
    failed: 'आत्ता उत्तर मिळाले नाही. एका मिनिटाने पुन्हा प्रयत्न करा.',
    asOf: (date) => `शेताचा डेटा ${date} चा आहे. ताजा करण्यासाठी IOTREX अ‍ॅप उघडा.`,
    zone: 'झोन',
  },
};

const indianDate = (time: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(time);

/** The app may have sent the data days ago, so the date is set to today and an old forecast is marked as old. */
function farmNow(link: Link) {
  if (!link.farm) return null;
  const { weather } = link.farm;
  const old = weather !== null && !(Date.now() - Date.parse(weather.retrieved_at) < DAY_MS);
  return { ...link.farm, today: indianDate(Date.now()), weather: old ? { ...weather, is_stale: true } : weather };
}

export function createChat(links: LinkStore, send: SendText, model: AgentModel | null, questionsPerDay: number) {
  const seen = new Set<string>();
  const history = new Map<string, AskRequest['history']>();
  const queue = new Map<string, Promise<void>>();
  const allowed = dailyCounter(questionsPerDay);

  const isNew = (message: IncomingMessage) => {
    if (seen.has(message.id) || Date.now() - message.sentAt > TOO_OLD_MS) return false;
    seen.add(message.id);
    if (seen.size > REMEMBERED_IDS) seen.delete(seen.values().next().value!);
    return true;
  };

  async function replyTo({ from, text }: IncomingMessage): Promise<string> {
    const code = /^LINK\s+([A-Z0-9]{8})$/i.exec(text ?? '')?.[1];
    if (code) {
      const linked = links.useCode(code.toUpperCase(), from);
      history.delete(from);
      return linked ? TEXT[linked.language].linked : TEXT[links.byPhone(from)?.language ?? 'en'].badCode;
    }

    const link = links.byPhone(from);
    if (!link) return `${TEXT.en.howToLink}\n\n${TEXT.hi.howToLink}\n\n${TEXT.mr.howToLink}`;
    const own = TEXT[link.language];
    if (/^stop$/i.test(text ?? '')) {
      links.remove(link);
      history.delete(from);
      return own.stopped;
    }
    if (!text) return own.textOnly;
    if (text.length > MAX_QUESTION) return own.tooLong;
    if (!model) return own.failed;
    if (!allowed()) return own.limit;

    const earlier = history.get(from) ?? [];
    const answer = await askAssistant(
      { message: text, language: link.language, history: earlier, farm: farmNow(link) }, model, AbortSignal.timeout(ANSWER_TIMEOUT_MS), WRITING
    );
    history.set(from, [...earlier, { role: 'user' as const, text }, { role: 'assistant' as const, text: answer.reply }].slice(-HISTORY_KEPT));
    const reply = answer.reply.replace(/\bZ(\d{1,2})\b/g, `${TEXT[answer.language].zone} $1`);
    const isOld = link.farm && Date.now() - link.updatedAt > DAY_MS;
    return isOld ? `${reply}\n\n${TEXT[answer.language].asOf(indianDate(link.updatedAt))}` : reply;
  }

  async function handle(message: IncomingMessage) {
    try {
      const reply = await replyTo(message).catch((err: unknown) => {
        console.error('[IOTREX whatsapp] No answer:', err instanceof Error ? err.message : err);
        return TEXT[links.byPhone(message.from)?.language ?? 'en'].failed;
      });
      await send(message.from, reply);
    } catch (err) {
      console.error('[IOTREX whatsapp] Could not send:', err instanceof Error ? err.message : err);
    }
  }

  /** Answers one after the other for each number, so a second question knows the first answer. */
  return (message: IncomingMessage): Promise<void> => {
    if (!isNew(message)) return Promise.resolve();
    const done = (queue.get(message.from) ?? Promise.resolve()).then(() => handle(message));
    queue.set(message.from, done);
    return done.finally(() => {
      if (queue.get(message.from) === done) queue.delete(message.from);
    });
  };
}
