import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { Infinity as HandsFree, Loader2, Mic, Send, Sparkles, Square, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useFarmContext } from '@/context/FarmContext';
import { useOperations } from '@/context/OperationsContext';
import {
  askAssistant, listen, PAGE_PATHS, sayZoneRefs, simpleCommand, speak, unlockAudio,
  type ChatMessage, type LangCode, type ListenProblem,
} from '@/lib/assistant';
import { translateNow } from '@/lib/autoTranslate';
import { isLangCode } from '@/lib/languages';
import { buildFarmSnapshot, withZoneNames, zoneNamesOf } from '@/lib/farmAgents';
import { newId } from '@/lib/storage';
import { cn } from '@/lib/utils';
import { fetchFarmWeather } from '@/services/weatherService';

type Status = 'idle' | 'listening' | 'thinking' | 'preparing' | 'speaking';

const MAX_MESSAGES = 20;

/** Written by hand for these; every other language is translated from English. */
type WrittenLang = 'en' | 'hi' | 'mr';
const QUICK_PROMPTS: Record<WrittenLang, string[]> = {
  en: ['Should I water today?', 'Will it rain this week?', 'How much profit so far?', "What is today's mandi price?", 'Open Crop Doctor'],
  hi: ['क्या आज पानी देना चाहिए?', 'इस हफ़्ते बारिश होगी?', 'अब तक कितना मुनाफ़ा हुआ?', 'आज का मंडी भाव क्या है?', 'क्रॉप डॉक्टर खोलें'],
  mr: ['आज पाणी द्यावे का?', 'या आठवड्यात पाऊस पडेल का?', 'आतापर्यंत किती नफा झाला?', 'आजचा बाजारभाव काय आहे?', 'क्रॉप डॉक्टर उघडा'],
};

const TEXT = {
  en: {
    ask: 'Ask IOTREX', title: 'IOTREX Voice Assistant', ready: 'Ready to assist', placeholder: 'Ask or speak...',
    intro: 'Tap the mic and ask about your farm: watering, weather, crops, money or mandi prices.',
    privacy: 'Your question, a recording of it in some languages, and farm figures go to Google Gemini. Farm and zone names stay on this device, so please do not say private details.',
    idle: '', listening: 'Listening… speak now', thinking: 'Checking your farm…', preparing: 'Preparing the voice…', speaking: 'Speaking… tap to stop',
    mic: 'Start speaking', stop: 'Stop', mute: 'Turn voice off', unmute: 'Turn voice on', close: 'Close assistant', clear: 'Clear chat',
    send: 'Send', handsFree: 'Hands-free: listen again after each answer', login: 'Log in',
    needLogin: 'Log in to ask the AI assistant.', limit: 'The AI question limit for today is used up. Please try again tomorrow.', busy: 'The AI is very busy. Please wait a minute and ask again.',
    notSetUp: 'The AI assistant is not set up on the server yet.', failed: 'I could not reach the AI just now. Please try again.',
    opening: 'I could not reach the AI, but I am opening that page for you.',
    unsupported: 'This browser cannot listen. Type your question, or use Chrome, Edge or Safari.',
    blocked: 'The microphone is blocked. Allow it in your browser settings, or type your question.',
    silent: 'I did not hear anything. Tap the mic and try again.',
    offline: 'Speech recognition could not connect. Check your internet, or type your question.',
    micFailed: 'The microphone did not start. Please try again.',
    noVoice: 'The voice is not available right now, so please read the answer.',
  },
  hi: {
    ask: 'IOTREX से पूछें', title: 'IOTREX वॉइस सहायक', ready: 'मदद के लिए तैयार', placeholder: 'पूछें या बोलें...',
    intro: 'माइक दबाएँ और अपने खेत के बारे में पूछें: सिंचाई, मौसम, फसल, पैसा या मंडी भाव।',
    privacy: 'आपका सवाल, कभी-कभी उसकी रिकॉर्डिंग, और खेत के आँकड़े Google Gemini को जाते हैं। खेत और ज़ोन के नाम इसी डिवाइस पर रहते हैं, इसलिए निजी जानकारी न बोलें।',
    idle: '', listening: 'सुन रही हूँ… अब बोलें', thinking: 'आपका खेत देख रही हूँ…', preparing: 'आवाज़ तैयार हो रही है…', speaking: 'बोल रही हूँ… रोकने के लिए दबाएँ',
    mic: 'बोलना शुरू करें', stop: 'रोकें', mute: 'आवाज़ बंद करें', unmute: 'आवाज़ चालू करें', close: 'सहायक बंद करें', clear: 'बातचीत मिटाएँ',
    send: 'भेजें', handsFree: 'हैंड्स-फ़्री: हर जवाब के बाद फिर सुनें', login: 'लॉगिन',
    needLogin: 'AI सहायक से पूछने के लिए लॉगिन करें।', limit: 'आज के AI सवालों की सीमा पूरी हो गई है। कल फिर कोशिश करें।', busy: 'AI अभी बहुत व्यस्त है। एक मिनट रुककर फिर पूछें।',
    notSetUp: 'सर्वर पर AI सहायक अभी सेट नहीं है।', failed: 'अभी AI से संपर्क नहीं हुआ। फिर कोशिश करें।',
    opening: 'AI से संपर्क नहीं हुआ, पर मैं वह पेज खोल रही हूँ।',
    unsupported: 'यह ब्राउज़र सुन नहीं सकता। सवाल टाइप करें, या Chrome, Edge या Safari इस्तेमाल करें।',
    blocked: 'माइक बंद है। ब्राउज़र सेटिंग में अनुमति दें, या सवाल टाइप करें।',
    silent: 'कुछ सुनाई नहीं दिया। माइक दबाकर फिर बोलें।',
    offline: 'आवाज़ पहचान सेवा से संपर्क नहीं हुआ। इंटरनेट जाँचें, या सवाल टाइप करें।',
    micFailed: 'माइक शुरू नहीं हुआ। फिर कोशिश करें।',
    noVoice: 'आवाज़ अभी उपलब्ध नहीं है, कृपया जवाब पढ़ें।',
  },
  mr: {
    ask: 'IOTREX ला विचारा', title: 'IOTREX व्हॉइस सहाय्यक', ready: 'मदतीसाठी तयार', placeholder: 'विचारा किंवा बोला...',
    intro: 'माइक दाबा आणि तुमच्या शेताबद्दल विचारा: सिंचन, हवामान, पीक, पैसे किंवा बाजारभाव.',
    privacy: 'तुमचा प्रश्न, कधीकधी त्याचे रेकॉर्डिंग, आणि शेताचे आकडे Google Gemini ला जातात. शेत आणि झोनची नावे याच डिव्हाइसवर राहतात, म्हणून खाजगी माहिती बोलू नका.',
    idle: '', listening: 'ऐकत आहे… आता बोला', thinking: 'तुमचे शेत तपासत आहे…', preparing: 'आवाज तयार होत आहे…', speaking: 'बोलत आहे… थांबवण्यासाठी दाबा',
    mic: 'बोलायला सुरुवात करा', stop: 'थांबवा', mute: 'आवाज बंद करा', unmute: 'आवाज सुरू करा', close: 'सहाय्यक बंद करा', clear: 'संभाषण पुसा',
    send: 'पाठवा', handsFree: 'हँड्स-फ्री: प्रत्येक उत्तरानंतर पुन्हा ऐका', login: 'लॉगिन',
    needLogin: 'AI सहाय्यकाला विचारण्यासाठी लॉगिन करा.', limit: 'आजच्या AI प्रश्नांची मर्यादा संपली आहे. उद्या पुन्हा प्रयत्न करा.', busy: 'AI सध्या खूप व्यस्त आहे. एक मिनिट थांबून पुन्हा विचारा.',
    notSetUp: 'सर्व्हरवर AI सहाय्यक अजून सेट केलेला नाही.', failed: 'आत्ता AI शी संपर्क झाला नाही. पुन्हा प्रयत्न करा.',
    opening: 'AI शी संपर्क झाला नाही, पण मी ते पेज उघडत आहे.',
    unsupported: 'हा ब्राउझर ऐकू शकत नाही. प्रश्न टाइप करा, किंवा Chrome, Edge किंवा Safari वापरा.',
    blocked: 'माइक बंद आहे. ब्राउझर सेटिंगमध्ये परवानगी द्या, किंवा प्रश्न टाइप करा.',
    silent: 'काही ऐकू आले नाही. माइक दाबून पुन्हा बोला.',
    offline: 'आवाज ओळख सेवेशी संपर्क झाला नाही. इंटरनेट तपासा, किंवा प्रश्न टाइप करा.',
    micFailed: 'माइक सुरू झाला नाही. पुन्हा प्रयत्न करा.',
    noVoice: 'आवाज सध्या उपलब्ध नाही, कृपया उत्तर वाचा.',
  },
} as const;

const PROBLEM_TEXT: Record<ListenProblem, 'unsupported' | 'blocked' | 'silent' | 'offline' | 'micFailed' | 'needLogin' | 'limit'> = {
  unsupported: 'unsupported', blocked: 'blocked', silent: 'silent', offline: 'offline', failed: 'micFailed', login: 'needLogin', limit: 'limit',
};

export function AskIotrexVoice() {
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const { accessToken } = useAuth();
  const { activeFarm, currency } = useFarmContext();
  const records = useOperations();
  const lang: LangCode = isLangCode(i18n.language) ? i18n.language : 'en';
  const written: WrittenLang = lang === 'hi' || lang === 'mr' ? lang : 'en';
  const text = TEXT[written];

  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [muted, setMuted] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [inputText, setInputText] = useState('');
  const [heard, setHeard] = useState('');
  const [noVoice, setNoVoice] = useState(false);
  const [needLogin, setNeedLogin] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  /** Stops whatever is running now: the microphone, the request or the voice. */
  const stopRef = useRef<() => void>(() => undefined);
  const endRef = useRef<HTMLDivElement | null>(null);
  // Callbacks from the microphone and voice arrive later, so they read the newest settings here.
  const settings = useRef({ muted, handsFree, open });
  settings.current = { muted, handsFree, open };

  const stop = useCallback(() => {
    stopRef.current();
    stopRef.current = () => undefined;
    setHeard('');
    setStatus('idle');
  }, []);

  useEffect(() => () => stopRef.current(), []);
  useEffect(() => {
    // Chrome only fills the voice list after it has been asked once.
    if ('speechSynthesis' in window) window.speechSynthesis.getVoices();
  }, []);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, which React would take for a cleanup function.
    void endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [messages, status, heard]);

  const say = (role: ChatMessage['role'], content: string) =>
    setMessages((prev) => [...prev, { id: newId('msg'), role, text: content }].slice(-MAX_MESSAGES));

  const close = () => {
    stop();
    setOpen(false);
  };

  /** A text of the app itself. When its translation is not there yet, it is spoken in English. */
  const sayAppText = (content: string) => {
    const spoken = written === 'en' ? translateNow(content) : { text: content, language: lang };
    // Never keep a hands-free conversation going on errors; it would repeat them forever.
    reply(content, spoken.language, false, spoken.text, spoken.text);
  };

  const startListening = () => {
    stop();
    unlockAudio();
    setStatus('listening');
    stopRef.current = listen(lang, {
      partial: setHeard,
      processing: () => setStatus('thinking'),
      text: (spoken) => void latest.current.ask(spoken, true),
      problem: (problem) => {
        stop();
        if (problem === 'login') setNeedLogin(true);
        say('assistant', text[PROBLEM_TEXT[problem]]);
      },
    }, accessToken);
  };

  const reply = (content: string, replyLang: LangCode, bySpeech: boolean, spoken: string, cloudText: string) => {
    say('assistant', content);
    // Hands-free listens again only while the panel is open and the farmer is really talking.
    const done = () => {
      setStatus('idle');
      if (bySpeech && settings.current.handsFree && settings.current.open) latest.current.startListening();
    };
    if (settings.current.muted) {
      done();
      return;
    }
    setStatus('preparing');
    setNoVoice(false);
    stopRef.current = speak(spoken, replyLang, (wasHeard) => {
      if (!wasHeard) setNoVoice(true);
      done();
    }, { cloudText, accessToken, onStart: () => setStatus('speaking') });
  };

  const ask = async (raw: string, bySpeech: boolean) => {
    const message = raw.trim().slice(0, 500);
    if (!message) return;
    stop();
    setNeedLogin(false);
    say('user', message);
    setStatus('thinking');
    const request = new AbortController();
    stopRef.current = () => request.abort();

    const zones = activeFarm ? zoneNamesOf(activeFarm) : {};
    let farm = null;
    if (activeFarm && activeFarm.sections.length > 0) {
      const [lng, lat] = activeFarm.centroid;
      const weather = await fetchFarmWeather(activeFarm.id, lat, lng).catch(() => null);
      farm = buildFarmSnapshot(activeFarm, records, weather, currency);
    }
    if (request.signal.aborted) return;
    const res = await askAssistant({ message, language: lang, history: messages, farm, zones }, accessToken, request.signal);
    if (request.signal.aborted) return;

    if (res.success && res.data) {
      const { reply: answer, language, open_page: page } = res.data;
      if (page && page in PAGE_PATHS) navigate(PAGE_PATHS[page]);
      const shown = withZoneNames(answer, zones);
      // The cloud voice gets the answer with Z1, Z2… so that zone names stay on this device.
      reply(shown, language, bySpeech, shown, sayZoneRefs(answer, language));
      return;
    }

    const code = res.error?.code ?? '';
    const page = simpleCommand(message);
    if (page) navigate(PAGE_PATHS[page]);
    const loginProblem = code === 'UNAUTHORIZED' || code === 'INVALID_TOKEN';
    setNeedLogin(loginProblem);
    const problem = loginProblem
      ? text.needLogin
      : code === 'DAILY_LIMIT'
        ? text.limit
        : code === 'QUOTA_EXCEEDED'
          ? text.busy
          : code === 'ASSISTANT_NOT_CONFIGURED'
            ? text.notSetUp
            : page
              ? text.opening
              : text.failed;
    sayAppText(problem);
  };

  // A hands-free conversation goes on for many turns. Without this, every turn would use the chat,
  // farm records and login from the moment it started.
  const latest = useRef({ ask, startListening });
  latest.current = { ask, startListening };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    unlockAudio();
    void ask(inputText, false);
    setInputText('');
  };

  const iconButton = 'rounded-full p-1.5 text-emerald-100 hover:bg-white/15';

  return (
    <>
      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-label={text.title}
        aria-expanded={open}
        className="fixed bottom-20 right-4 z-40 inline-flex h-12 items-center gap-2 rounded-full bg-[#14532D] px-4 text-xs font-bold text-white shadow-[0_10px_28px_-6px_rgba(20,83,45,0.5)] transition-all hover:bg-[#166534] active:scale-95 md:bottom-6 md:right-6"
      >
        <Mic className="h-4 w-4 text-emerald-300" />
        <span className="hidden sm:inline">{text.ask}</span>
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            role="dialog"
            aria-label={text.title}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close();
            }}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            className="fixed bottom-36 right-4 z-50 flex max-h-[70dvh] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-3xl border border-[#EAEBE6] bg-white shadow-2xl md:bottom-20 md:right-6"
          >
            <div className="flex items-center justify-between bg-[#14532D] px-4 py-3 text-white">
              <div className="flex min-w-0 items-center gap-2">
                <Sparkles className="h-4 w-4 shrink-0 text-emerald-300" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold">{text.title}</p>
                  <p className="truncate text-[10px] text-emerald-200">{activeFarm ? activeFarm.name : text.ready}</p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setHandsFree((v) => !v)}
                  aria-pressed={handsFree}
                  aria-label={text.handsFree}
                  title={text.handsFree}
                  className={cn(iconButton, handsFree && 'bg-white/25 text-white')}
                >
                  <HandsFree className="h-4 w-4" />
                </button>
                {messages.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      stop();
                      setMessages([]);
                      setNeedLogin(false);
                    }}
                    aria-label={text.clear}
                    title={text.clear}
                    className={iconButton}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    if (!muted && (status === 'speaking' || status === 'preparing')) stop();
                    setMuted((m) => !m);
                  }}
                  aria-pressed={muted}
                  aria-label={muted ? text.unmute : text.mute}
                  title={muted ? text.unmute : text.mute}
                  className={iconButton}
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <button type="button" onClick={close} aria-label={text.close} title={text.close} className={iconButton}>
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="min-h-24 flex-1 space-y-2.5 overflow-y-auto p-3.5 text-sm" aria-live="polite">
              {messages.length === 0 ? <p className="rounded-2xl bg-[#F4F5F2] p-3 text-[#4b534d]">{text.intro}</p> : null}
              {messages.map((m) => (
                <div
                  key={m.id}
                  dir="auto"
                  className={cn(
                    'whitespace-pre-line rounded-2xl px-3 py-2 leading-relaxed',
                    m.role === 'user' ? 'ml-8 bg-[#14532D] text-white' : 'mr-6 border border-[#EAEBE6] bg-[#F7F8F5] text-[#141715]'
                  )}
                >
                  {m.text}
                </div>
              ))}
              {heard ? <p className="ml-8 rounded-2xl bg-[#14532D]/70 px-3 py-2 italic text-white">{heard}</p> : null}
              {needLogin ? (
                <Link to="/login" onClick={close} className="inline-block font-semibold text-[#14532D] underline">{text.login}</Link>
              ) : null}
              {noVoice && status === 'idle' ? <p className="text-xs text-muted-foreground">{text.noVoice}</p> : null}
              {status !== 'idle' ? (
                <p className="flex items-center gap-2 text-xs font-medium text-[#14532D]">
                  {status === 'thinking' || status === 'preparing' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : status === 'listening' ? <Mic className="h-3.5 w-3.5 animate-pulse text-red-600" /> : <Volume2 className="h-3.5 w-3.5" />}
                  {text[status]}
                </p>
              ) : null}
              <div ref={endRef} />
            </div>

            <div className="flex gap-1.5 overflow-x-auto border-t border-[#EAEBE6] bg-[#FAFAF8] px-3 py-2">
              {QUICK_PROMPTS[written].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={status === 'thinking'}
                  onClick={() => {
                    unlockAudio();
                    void ask(translateNow(prompt).text, false);
                  }}
                  className="shrink-0 rounded-full border border-[#DCE4DD] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#14532D] transition-colors hover:bg-[#EDF4EE] disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="flex items-center gap-1.5 border-t border-[#EAEBE6] p-2.5">
              <button
                type="button"
                onClick={() => (status === 'idle' ? startListening() : stop())}
                aria-label={status === 'idle' ? text.mic : text.stop}
                title={status === 'idle' ? text.mic : text.stop}
                className={cn(
                  'flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors',
                  status === 'listening' ? 'animate-pulse bg-red-600 text-white' : status === 'idle' ? 'bg-[#14532D] text-white hover:bg-[#166534]' : 'bg-[#F4F5F2] text-[#14532D] hover:bg-[#E4EAE4]'
                )}
              >
                {status === 'idle' ? <Mic className="h-5 w-5" /> : <Square className="h-4 w-4" />}
              </button>
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                maxLength={500}
                aria-label={text.placeholder}
                placeholder={text.placeholder}
                className="h-10 min-w-0 flex-1 rounded-full border border-[#EAEBE6] bg-[#F4F5F2]/70 px-3 text-sm text-[#141715] outline-none focus:border-[#14532D] focus:bg-white"
              />
              <button
                type="submit"
                disabled={!inputText.trim() || status === 'thinking'}
                aria-label={text.send}
                title={text.send}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#14532D] text-white hover:bg-[#166534] disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
            <p className="px-3.5 pb-2.5 text-[10px] leading-snug text-muted-foreground">{text.privacy}</p>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
