import type { ActionView } from './assistant.types';

/**
 * Fixed lines the server writes itself (no model call) in the user's language: the "booking ready" line and
 * the change suggestions under a booking card. The language is guessed from the latest message: first by
 * script, then, for Latin text, by common Hindi words. Names and amounts never go into these lines.
 */
export type Lang = 'en' | 'hi' | 'hinglish' | 'mr' | 'ta' | 'ml' | 'te' | 'kn' | 'bn' | 'gu' | 'pa';

const SCRIPTS: [Lang, RegExp][] = [
  ['ta', /\p{Script=Tamil}/u],
  ['ml', /\p{Script=Malayalam}/u],
  ['te', /\p{Script=Telugu}/u],
  ['kn', /\p{Script=Kannada}/u],
  ['bn', /\p{Script=Bengali}/u],
  ['gu', /\p{Script=Gujarati}/u],
  ['pa', /\p{Script=Gurmukhi}/u],
];
const DEVANAGARI = /\p{Script=Devanagari}/u;
const MARATHI_WORDS = /(आहे|पाहिजे|नको|मला)/u;
const HINGLISH_WORDS =
  /\b(se|chahiye|chahie|kal|parso|ka|ki|ke|hai|hain|karna|karo|kar|bhejo|gaadi|gadi|mujhe|hum|baje|subah|aaj|ek|aur|nahi|haan)\b/gi;

export function detectLang(text: string): Lang {
  for (const [lang, re] of SCRIPTS) if (re.test(text)) return lang;
  if (DEVANAGARI.test(text)) return MARATHI_WORDS.test(text) ? 'mr' : 'hi';
  return (text.match(HINGLISH_WORDS)?.length ?? 0) >= 2 ? 'hinglish' : 'en';
}

const READY: Record<Lang, string> = {
  en: 'Booking ready. Check the card and press Confirm.',
  hinglish: 'Booking ready hai. Card check karein aur Confirm dabayein.',
  hi: 'बुकिंग तैयार है। कार्ड देखें और Confirm दबाएं।',
  mr: 'बुकिंग तयार आहे. कार्ड तपासा आणि Confirm दाबा.',
  ta: 'முன்பதிவு தயாராக உள்ளது. கார்டைச் சரிபார்த்து Confirm அழுத்தவும்.',
  ml: 'ബുക്കിംഗ് തയ്യാറാണ്. കാർഡ് പരിശോധിച്ച് Confirm അമർത്തുക.',
  te: 'బుకింగ్ సిద్ధంగా ఉంది. కార్డ్‌ను చూసి Confirm నొక్కండి.',
  kn: 'ಬುಕಿಂಗ್ ಸಿದ್ಧವಾಗಿದೆ. ಕಾರ್ಡ್ ಪರಿಶೀಲಿಸಿ Confirm ಒತ್ತಿ.',
  bn: 'বুকিং প্রস্তুত। কার্ডটি দেখে Confirm চাপুন।',
  gu: 'બુકિંગ તૈયાર છે. કાર્ડ તપાસો અને Confirm દબાવો.',
  pa: 'ਬੁਕਿੰਗ ਤਿਆਰ ਹੈ। ਕਾਰਡ ਦੇਖੋ ਅਤੇ Confirm ਦਬਾਓ।',
};

export const bookingReadyLine = (lang: Lang) => READY[lang];

type ChangeKey = 'date' | 'truck' | 'weight' | 'sourcing' | 'reporting';
const CHANGE: Record<Lang, Record<ChangeKey, string>> = {
  en: { date: 'Change pickup date', truck: 'Change truck type', weight: 'Change weight', sourcing: 'Change carrier search', reporting: 'Change reporting time' },
  hinglish: { date: 'Pickup date badlein', truck: 'Truck type badlein', weight: 'Weight badlein', sourcing: 'Carrier search badlein', reporting: 'Reporting time badlein' },
  hi: { date: 'पिकअप तारीख बदलें', truck: 'ट्रक का प्रकार बदलें', weight: 'वज़न बदलें', sourcing: 'कैरियर खोज बदलें', reporting: 'रिपोर्टिंग समय बदलें' },
  mr: { date: 'पिकअप तारीख बदला', truck: 'ट्रकचा प्रकार बदला', weight: 'वजन बदला', sourcing: 'कॅरियर शोध बदला', reporting: 'रिपोर्टिंग वेळ बदला' },
  ta: { date: 'பிக்அப் தேதியை மாற்று', truck: 'டிரக் வகையை மாற்று', weight: 'எடையை மாற்று', sourcing: 'கேரியர் தேடலை மாற்று', reporting: 'ரிப்போர்ட்டிங் நேரத்தை மாற்று' },
  ml: { date: 'പിക്കപ്പ് തീയതി മാറ്റുക', truck: 'ട്രക്ക് തരം മാറ്റുക', weight: 'ഭാരം മാറ്റുക', sourcing: 'കാരിയർ തിരയൽ മാറ്റുക', reporting: 'റിപ്പോർട്ടിംഗ് സമയം മാറ്റുക' },
  te: { date: 'పికప్ తేదీ మార్చు', truck: 'ట్రక్ రకం మార్చు', weight: 'బరువు మార్చు', sourcing: 'క్యారియర్ శోధన మార్చు', reporting: 'రిపోర్టింగ్ సమయం మార్చు' },
  kn: { date: 'ಪಿಕಪ್ ದಿನಾಂಕ ಬದಲಿಸಿ', truck: 'ಟ್ರಕ್ ಪ್ರಕಾರ ಬದಲಿಸಿ', weight: 'ತೂಕ ಬದಲಿಸಿ', sourcing: 'ಕ್ಯಾರಿಯರ್ ಹುಡುಕಾಟ ಬದಲಿಸಿ', reporting: 'ವರದಿ ಮಾಡುವ ಸಮಯ ಬದಲಿಸಿ' },
  bn: { date: 'পিকআপের তারিখ বদলান', truck: 'ট্রাকের ধরন বদলান', weight: 'ওজন বদলান', sourcing: 'ক্যারিয়ার খোঁজ বদলান', reporting: 'রিপোর্টিং সময় বদলান' },
  gu: { date: 'પિકઅપ તારીખ બદલો', truck: 'ટ્રકનો પ્રકાર બદલો', weight: 'વજન બદલો', sourcing: 'કેરિયર શોધ બદલો', reporting: 'રિપોર્ટિંગ સમય બદલો' },
  pa: { date: 'ਪਿਕਅੱਪ ਤਾਰੀਖ ਬਦਲੋ', truck: 'ਟਰੱਕ ਦੀ ਕਿਸਮ ਬਦਲੋ', weight: 'ਭਾਰ ਬਦਲੋ', sourcing: 'ਕੈਰੀਅਰ ਖੋਜ ਬਦਲੋ', reporting: 'ਰਿਪੋਰਟਿੰਗ ਸਮਾਂ ਬਦਲੋ' },
};
const LINE_KEY: Record<string, ChangeKey> = {
  'Pickup date': 'date',
  Truck: 'truck',
  Weight: 'weight',
  'Carrier search': 'sourcing',
  'Reporting at': 'reporting',
};

const PRIORITY: ChangeKey[] = ['date', 'weight', 'sourcing', 'reporting', 'truck'];
/** "Change ..." suggestions for a booking card, from the fields the card shows: at most 4, the least useful (truck type) dropped first. Other cards get none. */
export function cardSuggestions(action: ActionView, lang: Lang): string[] {
  if (action.kind !== 'CREATE_BOOKING') return [];
  const keys = action.lines.map((l) => LINE_KEY[l.label]).filter((k): k is ChangeKey => !!k);
  return PRIORITY.filter((k) => keys.includes(k))
    .slice(0, 4)
    .map((k) => CHANGE[lang][k]);
}

/** The language name for the model, so a card sentence follows the user's latest message (never earlier turns). */
const LANG_NAME: Record<Lang, string> = {
  en: 'English',
  hinglish: 'Hinglish (Hindi written in Roman letters)',
  hi: 'Hindi (Devanagari script)',
  mr: 'Marathi',
  ta: 'Tamil',
  ml: 'Malayalam',
  te: 'Telugu',
  kn: 'Kannada',
  bn: 'Bengali',
  gu: 'Gujarati',
  pa: 'Punjabi',
};
export const replyLanguage = (lang: Lang) => LANG_NAME[lang];
