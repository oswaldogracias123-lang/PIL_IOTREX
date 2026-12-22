import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { Mic, MicOff, Send, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import { useFarmContext } from '@/context/FarmContext';

type LangCode = 'en' | 'hi' | 'mr';

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const QUICK_PROMPTS: Record<LangCode, string[]> = {
  en: [
    'Farm summary & zones',
    'Open satellite map',
    'Scan leaf with Crop Doctor',
    'Check crops & stages',
    'Open finance & expenses',
    'Register a new farm',
  ],
  hi: [
    'खेत की पूरी जानकारी बताएं',
    'सैटेलाइट मैप खोलें',
    'क्रॉप डॉक्टर से पत्ती जाँचें',
    'फसल और चरण देखें',
    'खर्च और कमाई खोलें',
    'नया खेत पंजीकृत करें',
  ],
  mr: [
    'शेताचा संपूर्ण अहवाल सांगा',
    'सॅटेलाइट नकाशा उघडा',
    'क्रॉप डॉक्टरने पान तपासा',
    'पिके व टप्पे पहा',
    'खर्च आणि उत्पन्न उघडा',
    'नवीन शेत नोंदणी करा',
  ],
};

function getSpeechLang(lang: LangCode): string {
  if (lang === 'hi') return 'hi-IN';
  if (lang === 'mr') return 'mr-IN';
  return 'en-IN';
}

function speakText(text: string, lang: LangCode) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = getSpeechLang(lang);
    utter.rate = 0.98;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors on unsupported browsers
  }
}

export function AskIotrexVoice() {
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const { farms, activeFarm, formatArea } = useFarmContext();

  const lang: LangCode = i18n.language === 'hi' || i18n.language === 'mr' ? i18n.language : 'en';

  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [muted, setMuted] = useState(false);
  const [inputText, setInputText] = useState('');
  const [messages, setMessages] = useState<Array<{ id: string; role: 'user' | 'assistant'; text: string }>>([]);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const L = (en: string, hi: string, mr: string) => (lang === 'hi' ? hi : lang === 'mr' ? mr : en);

  const handleQuery = (raw: string) => {
    const query = raw.trim();
    if (!query) return;

    const q = query.toLowerCase();
    let reply = '';

    if (q.includes('map') || q.includes('satellite') || q.includes('मैप') || q.includes('नकाशा') || q.includes('सॅटेलाइट')) {
      navigate('/farms');
      reply = L(
        'Opening My Farms satellite map where you can inspect your boundaries, zones, and vegetation/thermal heatmaps.',
        'माई फ़ार्म्स सैटेलाइट मैप खोल रहे हैं, जहाँ आप खेत की सीमा, ज़ोन और हीटमैप देख सकते हैं।',
        'माय फार्म्स सॅटेलाइट नकाशा उघडत आहे, जिथे तुम्ही शेताची सीमा, झोन आणि हीटमॅप पाहू शकता.'
      );
    } else if (q.includes('doctor') || q.includes('scan') || q.includes('leaf') || q.includes('disease') || q.includes('डॉक्टर') || q.includes('पत्ती') || q.includes('पान')) {
      navigate('/intelligence');
      reply = L(
        'Opening Farm Intelligence & AI Crop Doctor. Upload a leaf photo to detect crop species, diseases, pests, or endangered flora.',
        'फ़ार्म इंटेलिजेंस और AI क्रॉप डॉक्टर खोल रहे हैं। रोग या कीट पहचानने के लिए पत्ती की फ़ोटो अपलोड करें।',
        'फार्म इंटेलिजन्स आणि AI क्रॉप डॉक्टर उघडत आहे. रोग किंवा कीड ओळखण्यासाठी पानाचा फोटो अपलोड करा.'
      );
    } else if (q.includes('crop') || q.includes('stage') || q.includes('फसल') || q.includes('पिक')) {
      navigate('/crops');
      reply = L(
        'Opening Crop Management so you can track sowing dates, varieties, and growth stages across your zones.',
        'फ़सल प्रबंधन खोल रहे हैं, जहाँ आप बुवाई, किस्म और विकास चरण देख सकते हैं।',
        'पीक व्यवस्थापन उघडत आहे, जिथे तुम्ही पेरणी, वाण आणि वाढीचे टप्पे पाहू शकता.'
      );
    } else if (q.includes('finance') || q.includes('expense') || q.includes('money') || q.includes('profit') || q.includes('खर्च') || q.includes('कमाई') || q.includes('उत्पन्न')) {
      navigate('/finance');
      reply = L(
        'Opening Finance & Expenses to review your seed, fertilizer, labor costs, harvests, and sales revenue.',
        'खर्च और कमाई पेज खोल रहे हैं, जहाँ आप लागत, उपज और बिक्री देख सकते हैं।',
        'खर्च आणि उत्पन्न पेज उघडत आहे, जिथे तुम्ही खर्च, कापणी आणि विक्री पाहू शकता.'
      );
    } else if (q.includes('register') || q.includes('new farm') || q.includes('पंजीकृत') || q.includes('नोंदणी') || q.includes('नया खेत')) {
      navigate('/register-farm');
      reply = L(
        'Opening Farm Registration. Search your village and tap your plot on the satellite map for AI boundary detection.',
        'नया खेत पंजीकरण खोल रहे हैं। अपना गाँव खोजें और सैटेलाइट मैप पर खेत चुनें।',
        'नवीन शेत नोंदणी उघडत आहे. तुमचे गाव शोधा आणि सॅटेलाइट नकाशावर शेत निवडा.'
      );
    } else if (['sensor', 'pump', 'सेंसर', 'सेन्सर', 'पंप'].some((word) => q.includes(word))) {
      navigate('/settings');
      reply = L(
        'Opening Settings, where you can connect your field sensors.',
        'सेटिंग्स खोल रहे हैं, जहाँ आप खेत के सेंसर जोड़ सकते हैं।',
        'सेटिंग्ज उघडत आहे, जिथे तुम्ही शेतातील सेन्सर जोडू शकता.'
      );
    } else {
      if (!activeFarm) {
        reply = L(
          `You currently have ${farms.length} registered farms. Tap "Register Farm" or say "Register a new farm" to map your first plot from satellite imagery.`,
          `अभी आपके पास ${farms.length} पंजीकृत खेत हैं। पहला खेत जोड़ने के लिए "नया खेत पंजीकृत करें" बोलें।`,
          `सध्या तुमच्याकडे ${farms.length} नोंदणीकृत शेते आहेत. नवीन शेत जोडण्यासाठी "नवीन शेत नोंदणी करा" बोला.`
        );
      } else {
        const zoneCount = activeFarm.sections.length;
        const crops = activeFarm.sections.map((s) => s.cropName).filter(Boolean).join(', ');
        reply = L(
          `Active farm is ${activeFarm.name} (${formatArea(activeFarm.areaAcres)}), located in ${activeFarm.district || activeFarm.state || activeFarm.country}, with ${zoneCount} mapped zone${zoneCount === 1 ? '' : 's'}${crops ? ` growing ${crops}` : ''}. Say "Open satellite map" or "Scan leaf" anytime.`,
          `सक्रिय खेत ${activeFarm.name} (${formatArea(activeFarm.areaAcres)}) है, जिसमें ${zoneCount} ज़ोन हैं${crops ? ` (${crops})` : ''}। आप "सैटेलाइट मैप खोलें" या "क्रॉप डॉक्टर" बोल सकते हैं।`,
          `सक्रिय शेत ${activeFarm.name} (${formatArea(activeFarm.areaAcres)}) आहे, ज्यामध्ये ${zoneCount} झोन आहेत${crops ? ` (${crops})` : ''}. तुम्ही "सॅटेलाइट नकाशा उघडा" किंवा "क्रॉप डॉक्टर" बोलू शकता.`
        );
      }
    }

    setMessages((prev) => [
      ...prev.slice(-8),
      { id: `${Date.now()}-u`, role: 'user', text: query },
      { id: `${Date.now()}-a`, role: 'assistant', text: reply },
    ]);

    if (!muted) {
      speakText(reply, lang);
    }
  };

  const toggleMic = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setMessages((prev) => [
        ...prev.slice(-8),
        {
          id: `${Date.now()}-err`,
          role: 'assistant',
          text: L(
            'Voice microphone is not supported in this browser. Type your question or tap a quick prompt below.',
            'इस ब्राउज़र में माइक्रोफ़ोन समर्थित नहीं है। कृपया नीचे टाइप करें या त्वरित विकल्प चुनें।',
            'या ब्राउझरमध्ये मायक्रोफोन उपलब्ध नाही. खाली टाइप करा किंवा झटपट पर्याय निवडा.'
          ),
        },
      ]);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = getSpeechLang(lang);
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) handleQuery(transcript);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      // Thrown when the previous session is still closing.
      setListening(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;
    handleQuery(inputText);
    setInputText('');
  };

  return (
    <>
      {/* Floating Voice Trigger Button */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Ask IOTREX Voice Assistant"
        className="fixed bottom-20 right-4 z-40 inline-flex h-12 items-center gap-2 rounded-full bg-[#14532D] px-4 text-xs font-bold text-white shadow-[0_10px_28px_-6px_rgba(20,83,45,0.5)] transition-all hover:bg-[#166534] active:scale-95 md:bottom-6 md:right-6"
      >
        <Mic className="h-4 w-4 text-emerald-300" />
        <span className="hidden sm:inline">{L('Ask IOTREX', 'IOTREX से पूछें', 'IOTREX ला विचारा')}</span>
      </button>

      {/* Voice Assistant Drawer */}
      <AnimatePresence>
        {open ? (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            className="fixed bottom-36 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-3xl border border-[#EAEBE6] bg-white shadow-2xl md:bottom-20 md:right-6"
          >
            {/* Header */}
            <div className="flex items-center justify-between bg-[#14532D] px-4 py-3 text-white">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-emerald-300" />
                <div>
                  <p className="text-xs font-bold">{L('IOTREX Voice Assistant', 'IOTREX वॉइस सहायक', 'IOTREX व्हॉइस सहाय्यक')}</p>
                  <p className="text-[10px] text-emerald-200">
                    {activeFarm ? activeFarm.name : L('Ready to assist', 'मदद के लिए तैयार', 'मदतीसाठी तयार')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setMuted((m) => !m);
                    if (!muted && 'speechSynthesis' in window) window.speechSynthesis.cancel();
                  }}
                  aria-label="Toggle speech output"
                  className="rounded-full p-1.5 text-emerald-100 hover:bg-white/15"
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close voice assistant"
                  className="rounded-full p-1.5 text-emerald-100 hover:bg-white/15"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div className="max-h-60 space-y-2.5 overflow-y-auto p-3.5 text-xs">
              {messages.length === 0 ? (
                <p className="rounded-2xl bg-[#F4F5F2] p-3 text-[#4b534d]">
                  {L(
                    'Tap the mic or choose a quick command below to inspect your farm, open maps, run Crop Doctor, or check finances.',
                    'माइक दबाएँ या नीचे से कोई भी कमांड चुनें — मैप, क्रॉप डॉक्टर, फसल या खर्च देखने के लिए।',
                    'माइक दाबा किंवा खालीलपैकी एक कमांड निवडा — नकाशा, क्रॉप डॉक्टर, पिके किंवा खर्च पाहण्यासाठी.'
                  )}
                </p>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-2xl px-3 py-2 leading-relaxed ${
                      m.role === 'user'
                        ? 'ml-8 bg-[#14532D] text-white'
                        : 'mr-6 border border-[#EAEBE6] bg-[#F7F8F5] text-[#141715]'
                    }`}
                  >
                    {m.text}
                  </div>
                ))
              )}
            </div>

            {/* Quick Prompts */}
            <div className="flex flex-wrap gap-1.5 border-t border-[#EAEBE6] bg-[#FAFAF8] px-3 py-2">
              {QUICK_PROMPTS[lang].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => handleQuery(prompt)}
                  className="rounded-full border border-[#DCE4DD] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#14532D] transition-colors hover:bg-[#EDF4EE]"
                >
                  {prompt}
                </button>
              ))}
            </div>

            {/* Input + Mic */}
            <form onSubmit={handleSubmit} className="flex items-center gap-1.5 border-t border-[#EAEBE6] p-2.5">
              <button
                type="button"
                onClick={toggleMic}
                aria-label="Toggle microphone"
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                  listening ? 'animate-pulse bg-red-600 text-white' : 'bg-[#F4F5F2] text-[#14532D] hover:bg-[#E4EAE4]'
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={L('Ask or speak...', 'पूछें या बोलें...', 'विचारा किंवा बोला...')}
                className="h-9 flex-1 rounded-full border border-[#EAEBE6] bg-[#F4F5F2]/70 px-3 text-xs text-[#141715] outline-none focus:border-[#14532D] focus:bg-white"
              />
              <button
                type="submit"
                aria-label="Send query"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#14532D] text-white hover:bg-[#166534]"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
