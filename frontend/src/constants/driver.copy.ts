import type {
  DriverAction,
  DriverErrorKind,
  DriverEventType,
  DriverLang,
  ProblemKind,
} from '@/types/driver-chat.types';

/**
 * Every word on the driver's page, in short spoken phrases. {carrier} is the transporter's name.
 * LR, pickup, drop and location stay as drivers say them. Not yet checked by native speakers.
 */
export interface DriverCopy {
  title: string;
  language: string;
  loading: string;
  truck: string;
  goods: string;
  pickup: string;
  drop: string;
  call: string;
  viewLr: string;
  lrFailed: string;
  /** What is shared, why, with whom, how long, and whom to ask (DPDP). Two short sentences. */
  privacy: string;
  /** Used when the carrier's name is missing. */
  transporter: string;
  ask: Record<DriverAction, string>;
  button: Record<DriverAction, string>;
  sent: Record<DriverEventType, string>;
  expected: string;
  eta: {
    title: string;
    day: string;
    time: string;
    pickTime: string;
    today: string;
    tomorrow: string;
    /** Midnight to 4 am. */
    lateNight: string;
    night: string;
    morning: string;
    afternoon: string;
    evening: string;
    missing: string;
  };
  quantity: { good: string; damaged: string; remarks: string; missing: string; zero: string };
  photo: { choose: string; change: string };
  location: { share: string; finding: string; failed: string; place: string; missing: string };
  problem: {
    open: string;
    ask: string;
    kinds: Record<ProblemKind, string>;
    kindMissing: string;
    what: string;
    whatMissing: string;
    send: string;
  };
  wait: string;
  done: string;
  doneNote: string;
  ended: string;
  send: string;
  sending: string;
  back: string;
  retry: string;
  errors: Record<DriverErrorKind, string>;
}

/** Each language by its own name, for the language list. */
export const DRIVER_LANG_NAMES: Record<DriverLang, string> = {
  en: 'English',
  hi: 'हिन्दी',
  ta: 'தமிழ்',
  te: 'తెలుగు',
  kn: 'ಕನ್ನಡ',
  ml: 'മലയാളം',
  mr: 'मराठी',
};

const en: DriverCopy = {
  title: 'Trip updates',
  language: 'Language',
  loading: 'Opening…',
  truck: 'Truck',
  goods: 'Goods',
  pickup: 'Pickup',
  drop: 'Drop',
  call: 'Call',
  viewLr: 'View LR',
  lrFailed: 'The LR did not open. Try again.',
  privacy:
    'Your trip updates, LR photo and location (when you share it) go to {carrier} and the shipper to track this delivery, and are kept with the shipment record. For questions about your data, contact {carrier}.',
  transporter: 'your transporter',
  ask: {
    REACHED_PICKUP: 'Tap when you reach the pickup.',
    LOADED: 'Tap when the truck is loaded.',
    REACHED_DROP: 'Tap when you reach the drop.',
    DELIVERED: 'How many pieces did you deliver?',
    POD: 'Take a clear photo of the signed LR.',
  },
  button: {
    REACHED_PICKUP: 'Reached pickup',
    LOADED: 'Loaded',
    REACHED_DROP: 'Reached drop',
    DELIVERED: 'Send quantity',
    POD: 'Send photo',
  },
  sent: {
    REACHED_PICKUP: 'Reached pickup',
    LOADED: 'Loaded',
    LOCATION: 'Location shared',
    REACHED_DROP: 'Reached drop',
    DELIVERED: 'Goods delivered',
    PROBLEM_BREAKDOWN: 'Breakdown reported',
    PROBLEM_ACCIDENT: 'Accident reported',
    PROBLEM_DELAY: 'Delay reported',
    PROBLEM_OTHER: 'Problem reported',
  },
  expected: 'Expected at drop',
  eta: {
    title: 'When will you reach the drop?',
    day: 'Day',
    time: 'Time',
    pickTime: 'Choose time',
    today: 'Today',
    tomorrow: 'Tomorrow',
    lateNight: 'Late night',
    night: 'Night',
    morning: 'Morning',
    afternoon: 'Afternoon',
    evening: 'Evening',
    missing: 'Choose the day and time.',
  },
  quantity: {
    good: 'Good pieces',
    damaged: 'Damaged or short',
    remarks: 'Remarks (if any)',
    missing: 'Enter a number. If there are none, enter 0.',
    zero: 'Both cannot be 0.',
  },
  photo: { choose: 'Take or choose photo', change: 'Change photo' },
  location: {
    share: 'Share location',
    finding: 'Finding your location…',
    failed: 'We could not get your location. Type the name of the place.',
    place: 'Place name',
    missing: 'Type the place name.',
  },
  problem: {
    open: 'Report a problem',
    ask: 'What is the problem?',
    kinds: { BREAKDOWN: 'Breakdown', ACCIDENT: 'Accident', DELAY: 'Delay', OTHER: 'Other' },
    kindMissing: 'Choose the problem.',
    what: 'What happened?',
    whatMissing: 'Write what happened.',
    send: 'Send problem',
  },
  wait: 'Please wait. {carrier} is working on it.',
  done: 'All done. Thank you.',
  doneNote: 'You can close this page.',
  ended: 'This link has ended. Call your transporter for a new one.',
  send: 'Send',
  sending: 'Sending…',
  back: 'Back',
  retry: 'Try again',
  errors: {
    offline: 'No connection. Try again.',
    busy: 'Wait one minute, then try again.',
    changed: 'This could not be saved now. Call your transporter.',
    fileType: 'Use a photo or a PDF.',
    fileTooBig: 'This file is too big. Take a new photo.',
    general: 'It did not work. Try again.',
  },
};

const hi: DriverCopy = {
  title: 'ट्रिप अपडेट',
  language: 'भाषा',
  loading: 'खुल रहा है…',
  truck: 'गाड़ी',
  goods: 'माल',
  pickup: 'पिकअप',
  drop: 'ड्रॉप',
  call: 'कॉल करें',
  viewLr: 'LR देखें',
  lrFailed: 'LR नहीं खुली। फिर कोशिश करें।',
  privacy:
    'आपके ट्रिप अपडेट, LR की फोटो और लोकेशन (जब आप भेजें) इस डिलीवरी को ट्रैक करने के लिए {carrier} और माल भेजने वाली कंपनी को जाते हैं, और शिपमेंट रिकॉर्ड के साथ रखे जाते हैं। अपने डेटा के बारे में पूछना हो तो {carrier} से बात करें।',
  transporter: 'ट्रांसपोर्टर',
  ask: {
    REACHED_PICKUP: 'पिकअप पर पहुँचकर बटन दबाएँ।',
    LOADED: 'माल लोड होने पर बटन दबाएँ।',
    REACHED_DROP: 'ड्रॉप पर पहुँचकर बटन दबाएँ।',
    DELIVERED: 'कितने नग उतारे?',
    POD: 'साइन की हुई LR की साफ़ फोटो लें।',
  },
  button: {
    REACHED_PICKUP: 'पिकअप पर पहुँच गए',
    LOADED: 'माल लोड हो गया',
    REACHED_DROP: 'ड्रॉप पर पहुँच गए',
    DELIVERED: 'गिनती भेजें',
    POD: 'फोटो भेजें',
  },
  sent: {
    REACHED_PICKUP: 'पिकअप पर पहुँच गए',
    LOADED: 'माल लोड हो गया',
    LOCATION: 'लोकेशन भेजी',
    REACHED_DROP: 'ड्रॉप पर पहुँच गए',
    DELIVERED: 'माल उतर गया',
    PROBLEM_BREAKDOWN: 'गाड़ी खराब होने की खबर दी',
    PROBLEM_ACCIDENT: 'एक्सीडेंट की खबर दी',
    PROBLEM_DELAY: 'देरी की खबर दी',
    PROBLEM_OTHER: 'दिक्कत की खबर दी',
  },
  expected: 'ड्रॉप पर पहुँचेंगे',
  eta: {
    title: 'ड्रॉप पर कब पहुँचेंगे?',
    day: 'दिन',
    time: 'समय',
    pickTime: 'समय चुनें',
    today: 'आज',
    tomorrow: 'कल',
    lateNight: 'देर रात',
    night: 'रात',
    morning: 'सुबह',
    afternoon: 'दोपहर',
    evening: 'शाम',
    missing: 'दिन और समय चुनें।',
  },
  quantity: {
    good: 'सही नग',
    damaged: 'टूटे या कम नग',
    remarks: 'कुछ और बताना हो तो',
    missing: 'गिनती लिखें। एक भी नहीं है तो 0 लिखें।',
    zero: 'दोनों जगह 0 नहीं हो सकता।',
  },
  photo: { choose: 'फोटो लें या चुनें', change: 'फोटो बदलें' },
  location: {
    share: 'लोकेशन भेजें',
    finding: 'लोकेशन ढूँढ रहे हैं…',
    failed: 'लोकेशन नहीं मिली। जगह का नाम लिखें।',
    place: 'जगह का नाम',
    missing: 'जगह का नाम लिखें।',
  },
  problem: {
    open: 'दिक्कत बताएँ',
    ask: 'क्या दिक्कत है?',
    kinds: { BREAKDOWN: 'गाड़ी खराब', ACCIDENT: 'एक्सीडेंट', DELAY: 'देरी', OTHER: 'कुछ और' },
    kindMissing: 'दिक्कत चुनें।',
    what: 'क्या हुआ?',
    whatMissing: 'क्या हुआ, लिखें।',
    send: 'दिक्कत भेजें',
  },
  wait: 'थोड़ा रुकें। {carrier} इस पर काम कर रहे हैं।',
  done: 'काम पूरा हुआ। धन्यवाद।',
  doneNote: 'अब यह पेज बंद कर सकते हैं।',
  ended: 'यह लिंक बंद हो गया है। नए लिंक के लिए अपने ट्रांसपोर्टर को कॉल करें।',
  send: 'भेजें',
  sending: 'भेज रहे हैं…',
  back: 'वापस',
  retry: 'फिर कोशिश करें',
  errors: {
    offline: 'नेटवर्क नहीं है। फिर कोशिश करें।',
    busy: 'एक मिनट रुकें, फिर कोशिश करें।',
    changed: 'अभी सेव नहीं हुआ। अपने ट्रांसपोर्टर को कॉल करें।',
    fileType: 'फोटो या PDF भेजें।',
    fileTooBig: 'फाइल बहुत बड़ी है। नई फोटो लें।',
    general: 'नहीं हुआ। फिर कोशिश करें।',
  },
};

const ta: DriverCopy = {
  title: 'ட்ரிப் அப்டேட்',
  language: 'மொழி',
  loading: 'திறக்கிறது…',
  truck: 'வண்டி',
  goods: 'சரக்கு',
  pickup: 'பிக்கப்',
  drop: 'டிராப்',
  call: 'கால் செய்க',
  viewLr: 'LR பார்க்க',
  lrFailed: 'LR திறக்கவில்லை. மறுபடி முயலவும்.',
  privacy:
    'உங்கள் ட்ரிப் அப்டேட், LR போட்டோ, லொகேஷன் (நீங்கள் அனுப்பினால்) இந்த டெலிவரியைக் கண்காணிக்க {carrier} மற்றும் சரக்கு அனுப்பும் கம்பெனிக்குப் போகும்; இவை ஷிப்மென்ட் பதிவுடன் வைக்கப்படும். உங்கள் தகவல் பற்றி கேள்வி இருந்தால் {carrier}-ஐ தொடர்பு கொள்ளுங்கள்.',
  transporter: 'டிரான்ஸ்போர்ட்டர்',
  ask: {
    REACHED_PICKUP: 'பிக்கப் இடம் வந்ததும் பட்டனை அழுத்தவும்.',
    LOADED: 'லோடு ஏற்றியதும் பட்டனை அழுத்தவும்.',
    REACHED_DROP: 'டிராப் இடம் வந்ததும் பட்டனை அழுத்தவும்.',
    DELIVERED: 'எத்தனை பீஸ் இறக்கினீர்கள்?',
    POD: 'கையெழுத்து போட்ட LR-ஐ தெளிவாக போட்டோ எடுக்கவும்.',
  },
  button: {
    REACHED_PICKUP: 'பிக்கப் வந்துவிட்டேன்',
    LOADED: 'லோடு ஏற்றியாச்சு',
    REACHED_DROP: 'டிராப் வந்துவிட்டேன்',
    DELIVERED: 'எண்ணிக்கை அனுப்பு',
    POD: 'போட்டோ அனுப்பு',
  },
  sent: {
    REACHED_PICKUP: 'பிக்கப் வந்துவிட்டேன்',
    LOADED: 'லோடு ஏற்றியாச்சு',
    LOCATION: 'லொகேஷன் அனுப்பியாச்சு',
    REACHED_DROP: 'டிராப் வந்துவிட்டேன்',
    DELIVERED: 'சரக்கு இறக்கியாச்சு',
    PROBLEM_BREAKDOWN: 'வண்டி பழுது என்று சொல்லியாச்சு',
    PROBLEM_ACCIDENT: 'விபத்து என்று சொல்லியாச்சு',
    PROBLEM_DELAY: 'தாமதம் என்று சொல்லியாச்சு',
    PROBLEM_OTHER: 'பிரச்சனை சொல்லியாச்சு',
  },
  expected: 'டிராப் சேரும் நேரம்',
  eta: {
    title: 'டிராப் இடத்துக்கு எப்போது போய் சேருவீர்கள்?',
    day: 'நாள்',
    time: 'நேரம்',
    pickTime: 'நேரம் தேர்வு செய்க',
    today: 'இன்று',
    tomorrow: 'நாளை',
    lateNight: 'நள்ளிரவு',
    night: 'இரவு',
    morning: 'காலை',
    afternoon: 'மதியம்',
    evening: 'மாலை',
    missing: 'நாளும் நேரமும் தேர்வு செய்யவும்.',
  },
  quantity: {
    good: 'நல்ல பீஸ்',
    damaged: 'சேதம் அல்லது குறைவு',
    remarks: 'வேறு ஏதாவது இருந்தால்',
    missing: 'எண்ணிக்கை போடவும். ஒன்றும் இல்லை என்றால் 0 போடவும்.',
    zero: 'இரண்டும் 0 ஆக இருக்க முடியாது.',
  },
  photo: { choose: 'போட்டோ எடு / தேர்வு செய்', change: 'போட்டோ மாற்று' },
  location: {
    share: 'லொகேஷன் அனுப்பு',
    finding: 'லொகேஷன் தேடுகிறது…',
    failed: 'லொகேஷன் கிடைக்கவில்லை. இடத்தின் பெயரை எழுதவும்.',
    place: 'இடத்தின் பெயர்',
    missing: 'இடத்தின் பெயரை எழுதவும்.',
  },
  problem: {
    open: 'பிரச்சனை சொல்ல',
    ask: 'என்ன பிரச்சனை?',
    kinds: { BREAKDOWN: 'வண்டி பழுது', ACCIDENT: 'விபத்து', DELAY: 'தாமதம்', OTHER: 'வேறு' },
    kindMissing: 'என்ன பிரச்சனை என்று தேர்வு செய்யவும்.',
    what: 'என்ன நடந்தது?',
    whatMissing: 'என்ன நடந்தது என்று எழுதவும்.',
    send: 'பிரச்சனையை அனுப்பு',
  },
  wait: 'கொஞ்சம் காத்திருக்கவும். {carrier} இதைப் பார்த்துக்கொண்டிருக்கிறார்கள்.',
  done: 'வேலை முடிந்தது. நன்றி.',
  doneNote: 'இந்தப் பக்கத்தை மூடலாம்.',
  ended: 'இந்த லிங்க் முடிந்துவிட்டது. புதிய லிங்க் வாங்க உங்கள் டிரான்ஸ்போர்ட்டருக்கு கால் செய்யவும்.',
  send: 'அனுப்பு',
  sending: 'அனுப்புகிறது…',
  back: 'பின்னால்',
  retry: 'மறுபடி முயல்க',
  errors: {
    offline: 'நெட்வொர்க் இல்லை. மறுபடி முயலவும்.',
    busy: 'ஒரு நிமிடம் கழித்து மறுபடி முயலவும்.',
    changed: 'இப்போது சேவ் ஆகவில்லை. டிரான்ஸ்போர்ட்டருக்கு கால் செய்யவும்.',
    fileType: 'போட்டோ அல்லது PDF அனுப்பவும்.',
    fileTooBig: 'ஃபைல் ரொம்ப பெரியது. புது போட்டோ எடுக்கவும்.',
    general: 'சரியாக நடக்கவில்லை. மறுபடி முயலவும்.',
  },
};

const te: DriverCopy = {
  title: 'ట్రిప్ అప్‌డేట్',
  language: 'భాష',
  loading: 'తెరుస్తోంది…',
  truck: 'బండి',
  goods: 'సరుకు',
  pickup: 'పికప్',
  drop: 'డ్రాప్',
  call: 'కాల్ చేయండి',
  viewLr: 'LR చూడండి',
  lrFailed: 'LR తెరుచుకోలేదు. మళ్ళీ ప్రయత్నించండి.',
  privacy:
    'మీ ట్రిప్ అప్‌డేట్లు, LR ఫోటో, లొకేషన్ (మీరు పంపితే) ఈ డెలివరీని ట్రాక్ చేయడానికి {carrier} కి, సరుకు పంపే కంపెనీకి వెళ్తాయి, షిప్‌మెంట్ రికార్డుతో పాటు ఉంచబడతాయి. మీ డేటా గురించి అడగాలంటే {carrier} ని సంప్రదించండి.',
  transporter: 'ట్రాన్స్‌పోర్టర్',
  ask: {
    REACHED_PICKUP: 'పికప్ దగ్గరికి చేరాక బటన్ నొక్కండి.',
    LOADED: 'లోడ్ అయ్యాక బటన్ నొక్కండి.',
    REACHED_DROP: 'డ్రాప్ దగ్గరికి చేరాక బటన్ నొక్కండి.',
    DELIVERED: 'ఎన్ని పీసులు దించారు?',
    POD: 'సంతకం చేసిన LR ని స్పష్టంగా ఫోటో తీయండి.',
  },
  button: {
    REACHED_PICKUP: 'పికప్‌కి చేరాను',
    LOADED: 'లోడ్ అయింది',
    REACHED_DROP: 'డ్రాప్‌కి చేరాను',
    DELIVERED: 'లెక్క పంపండి',
    POD: 'ఫోటో పంపండి',
  },
  sent: {
    REACHED_PICKUP: 'పికప్‌కి చేరాను',
    LOADED: 'లోడ్ అయింది',
    LOCATION: 'లొకేషన్ పంపాను',
    REACHED_DROP: 'డ్రాప్‌కి చేరాను',
    DELIVERED: 'సరుకు దించాను',
    PROBLEM_BREAKDOWN: 'బండి చెడిపోయిందని చెప్పాను',
    PROBLEM_ACCIDENT: 'యాక్సిడెంట్ అని చెప్పాను',
    PROBLEM_DELAY: 'ఆలస్యం అని చెప్పాను',
    PROBLEM_OTHER: 'సమస్య చెప్పాను',
  },
  expected: 'డ్రాప్‌కి చేరే సమయం',
  eta: {
    title: 'డ్రాప్‌కి ఎప్పుడు చేరతారు?',
    day: 'రోజు',
    time: 'సమయం',
    pickTime: 'సమయం ఎంచుకోండి',
    today: 'ఈరోజు',
    tomorrow: 'రేపు',
    lateNight: 'అర్ధరాత్రి',
    night: 'రాత్రి',
    morning: 'ఉదయం',
    afternoon: 'మధ్యాహ్నం',
    evening: 'సాయంత్రం',
    missing: 'రోజు, సమయం ఎంచుకోండి.',
  },
  quantity: {
    good: 'బాగున్న పీసులు',
    damaged: 'పాడైనవి లేదా తక్కువైనవి',
    remarks: 'ఇంకేమైనా ఉంటే',
    missing: 'సంఖ్య వేయండి. ఏమీ లేకపోతే 0 వేయండి.',
    zero: 'రెండూ 0 ఉండకూడదు.',
  },
  photo: { choose: 'ఫోటో తీయండి / ఎంచుకోండి', change: 'ఫోటో మార్చండి' },
  location: {
    share: 'లొకేషన్ పంపండి',
    finding: 'లొకేషన్ వెతుకుతోంది…',
    failed: 'లొకేషన్ దొరకలేదు. ఊరు లేదా చోటు పేరు రాయండి.',
    place: 'చోటు పేరు',
    missing: 'చోటు పేరు రాయండి.',
  },
  problem: {
    open: 'సమస్య చెప్పండి',
    ask: 'ఏం సమస్య?',
    kinds: { BREAKDOWN: 'బండి చెడిపోయింది', ACCIDENT: 'యాక్సిడెంట్', DELAY: 'ఆలస్యం', OTHER: 'వేరే' },
    kindMissing: 'సమస్య ఎంచుకోండి.',
    what: 'ఏం జరిగింది?',
    whatMissing: 'ఏం జరిగిందో రాయండి.',
    send: 'సమస్య పంపండి',
  },
  wait: 'కొంచెం ఆగండి. {carrier} వాళ్ళు చూస్తున్నారు.',
  done: 'పని అయిపోయింది. ధన్యవాదాలు.',
  doneNote: 'ఇక ఈ పేజీ మూసేయవచ్చు.',
  ended: 'ఈ లింక్ అయిపోయింది. కొత్త లింక్ కోసం మీ ట్రాన్స్‌పోర్టర్‌కి కాల్ చేయండి.',
  send: 'పంపండి',
  sending: 'పంపుతోంది…',
  back: 'వెనక్కి',
  retry: 'మళ్ళీ ప్రయత్నించండి',
  errors: {
    offline: 'నెట్‌వర్క్ లేదు. మళ్ళీ ప్రయత్నించండి.',
    busy: 'ఒక నిమిషం ఆగి మళ్ళీ ప్రయత్నించండి.',
    changed: 'ఇప్పుడు సేవ్ కాలేదు. మీ ట్రాన్స్‌పోర్టర్‌కి కాల్ చేయండి.',
    fileType: 'ఫోటో లేదా PDF పంపండి.',
    fileTooBig: 'ఫైల్ చాలా పెద్దది. కొత్త ఫోటో తీయండి.',
    general: 'పని కాలేదు. మళ్ళీ ప్రయత్నించండి.',
  },
};

const kn: DriverCopy = {
  title: 'ಟ್ರಿಪ್ ಅಪ್‌ಡೇಟ್',
  language: 'ಭಾಷೆ',
  loading: 'ತೆರೆಯುತ್ತಿದೆ…',
  truck: 'ಗಾಡಿ',
  goods: 'ಸರಕು',
  pickup: 'ಪಿಕಪ್',
  drop: 'ಡ್ರಾಪ್',
  call: 'ಕಾಲ್ ಮಾಡಿ',
  viewLr: 'LR ನೋಡಿ',
  lrFailed: 'LR ತೆರೆಯಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  privacy:
    'ನಿಮ್ಮ ಟ್ರಿಪ್ ಅಪ್‌ಡೇಟ್, LR ಫೋಟೋ ಮತ್ತು ಲೊಕೇಶನ್ (ನೀವು ಕಳಿಸಿದರೆ) ಈ ಡೆಲಿವರಿ ಟ್ರ್ಯಾಕ್ ಮಾಡಲು {carrier} ಮತ್ತು ಸರಕು ಕಳಿಸುವ ಕಂಪನಿಗೆ ಹೋಗುತ್ತವೆ, ಮತ್ತು ಶಿಪ್‌ಮೆಂಟ್ ದಾಖಲೆಯ ಜೊತೆ ಇಡಲಾಗುತ್ತದೆ. ನಿಮ್ಮ ಮಾಹಿತಿ ಬಗ್ಗೆ ಪ್ರಶ್ನೆ ಇದ್ದರೆ {carrier} ಅವರನ್ನು ಸಂಪರ್ಕಿಸಿ.',
  transporter: 'ಟ್ರಾನ್ಸ್‌ಪೋರ್ಟರ್',
  ask: {
    REACHED_PICKUP: 'ಪಿಕಪ್ ಜಾಗ ತಲುಪಿದ ಮೇಲೆ ಬಟನ್ ಒತ್ತಿ.',
    LOADED: 'ಲೋಡ್ ಆದ ಮೇಲೆ ಬಟನ್ ಒತ್ತಿ.',
    REACHED_DROP: 'ಡ್ರಾಪ್ ಜಾಗ ತಲುಪಿದ ಮೇಲೆ ಬಟನ್ ಒತ್ತಿ.',
    DELIVERED: 'ಎಷ್ಟು ಪೀಸ್ ಇಳಿಸಿದಿರಿ?',
    POD: 'ಸಹಿ ಮಾಡಿದ LR ನ ಸ್ಪಷ್ಟ ಫೋಟೋ ತೆಗೆಯಿರಿ.',
  },
  button: {
    REACHED_PICKUP: 'ಪಿಕಪ್ ತಲುಪಿದೆ',
    LOADED: 'ಲೋಡ್ ಆಯ್ತು',
    REACHED_DROP: 'ಡ್ರಾಪ್ ತಲುಪಿದೆ',
    DELIVERED: 'ಲೆಕ್ಕ ಕಳಿಸಿ',
    POD: 'ಫೋಟೋ ಕಳಿಸಿ',
  },
  sent: {
    REACHED_PICKUP: 'ಪಿಕಪ್ ತಲುಪಿದೆ',
    LOADED: 'ಲೋಡ್ ಆಯ್ತು',
    LOCATION: 'ಲೊಕೇಶನ್ ಕಳಿಸಿದೆ',
    REACHED_DROP: 'ಡ್ರಾಪ್ ತಲುಪಿದೆ',
    DELIVERED: 'ಸರಕು ಇಳಿಸಿದೆ',
    PROBLEM_BREAKDOWN: 'ಗಾಡಿ ಕೆಟ್ಟಿದೆ ಎಂದು ತಿಳಿಸಿದೆ',
    PROBLEM_ACCIDENT: 'ಅಪಘಾತ ಎಂದು ತಿಳಿಸಿದೆ',
    PROBLEM_DELAY: 'ತಡ ಆಗುತ್ತೆ ಎಂದು ತಿಳಿಸಿದೆ',
    PROBLEM_OTHER: 'ತೊಂದರೆ ತಿಳಿಸಿದೆ',
  },
  expected: 'ಡ್ರಾಪ್ ತಲುಪುವ ಸಮಯ',
  eta: {
    title: 'ಡ್ರಾಪ್ ಯಾವಾಗ ತಲುಪುತ್ತೀರಿ?',
    day: 'ದಿನ',
    time: 'ಸಮಯ',
    pickTime: 'ಸಮಯ ಆರಿಸಿ',
    today: 'ಇವತ್ತು',
    tomorrow: 'ನಾಳೆ',
    lateNight: 'ಮಧ್ಯರಾತ್ರಿ',
    night: 'ರಾತ್ರಿ',
    morning: 'ಬೆಳಿಗ್ಗೆ',
    afternoon: 'ಮಧ್ಯಾಹ್ನ',
    evening: 'ಸಂಜೆ',
    missing: 'ದಿನ ಮತ್ತು ಸಮಯ ಆರಿಸಿ.',
  },
  quantity: {
    good: 'ಸರಿಯಾದ ಪೀಸ್',
    damaged: 'ಹಾಳಾದ ಅಥವಾ ಕಡಿಮೆ ಪೀಸ್',
    remarks: 'ಬೇರೆ ಏನಾದರೂ ಇದ್ದರೆ',
    missing: 'ಸಂಖ್ಯೆ ಹಾಕಿ. ಏನೂ ಇಲ್ಲದಿದ್ದರೆ 0 ಹಾಕಿ.',
    zero: 'ಎರಡೂ 0 ಇರಬಾರದು.',
  },
  photo: { choose: 'ಫೋಟೋ ತೆಗೆಯಿರಿ / ಆರಿಸಿ', change: 'ಫೋಟೋ ಬದಲಿಸಿ' },
  location: {
    share: 'ಲೊಕೇಶನ್ ಕಳಿಸಿ',
    finding: 'ಲೊಕೇಶನ್ ಹುಡುಕುತ್ತಿದೆ…',
    failed: 'ಲೊಕೇಶನ್ ಸಿಗಲಿಲ್ಲ. ಜಾಗದ ಹೆಸರು ಬರೆಯಿರಿ.',
    place: 'ಜಾಗದ ಹೆಸರು',
    missing: 'ಜಾಗದ ಹೆಸರು ಬರೆಯಿರಿ.',
  },
  problem: {
    open: 'ತೊಂದರೆ ತಿಳಿಸಿ',
    ask: 'ಏನು ತೊಂದರೆ?',
    kinds: { BREAKDOWN: 'ಗಾಡಿ ಕೆಟ್ಟಿದೆ', ACCIDENT: 'ಅಪಘಾತ', DELAY: 'ತಡ', OTHER: 'ಬೇರೆ' },
    kindMissing: 'ತೊಂದರೆ ಆರಿಸಿ.',
    what: 'ಏನಾಯ್ತು?',
    whatMissing: 'ಏನಾಯ್ತು ಎಂದು ಬರೆಯಿರಿ.',
    send: 'ತೊಂದರೆ ಕಳಿಸಿ',
  },
  wait: 'ಸ್ವಲ್ಪ ಕಾಯಿರಿ. {carrier} ಅವರು ನೋಡುತ್ತಿದ್ದಾರೆ.',
  done: 'ಕೆಲಸ ಮುಗಿಯಿತು. ಧನ್ಯವಾದ.',
  doneNote: 'ಈ ಪೇಜ್ ಮುಚ್ಚಬಹುದು.',
  ended: 'ಈ ಲಿಂಕ್ ಮುಗಿದಿದೆ. ಹೊಸ ಲಿಂಕ್‌ಗಾಗಿ ನಿಮ್ಮ ಟ್ರಾನ್ಸ್‌ಪೋರ್ಟರ್‌ಗೆ ಕಾಲ್ ಮಾಡಿ.',
  send: 'ಕಳಿಸಿ',
  sending: 'ಕಳಿಸುತ್ತಿದೆ…',
  back: 'ಹಿಂದೆ',
  retry: 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
  errors: {
    offline: 'ನೆಟ್‌ವರ್ಕ್ ಇಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    busy: 'ಒಂದು ನಿಮಿಷ ಕಾದು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    changed: 'ಈಗ ಸೇವ್ ಆಗಲಿಲ್ಲ. ನಿಮ್ಮ ಟ್ರಾನ್ಸ್‌ಪೋರ್ಟರ್‌ಗೆ ಕಾಲ್ ಮಾಡಿ.',
    fileType: 'ಫೋಟೋ ಅಥವಾ PDF ಕಳಿಸಿ.',
    fileTooBig: 'ಫೈಲ್ ತುಂಬಾ ದೊಡ್ಡದು. ಹೊಸ ಫೋಟೋ ತೆಗೆಯಿರಿ.',
    general: 'ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
};

const ml: DriverCopy = {
  title: 'ട്രിപ്പ് അപ്ഡേറ്റ്',
  language: 'ഭാഷ',
  loading: 'തുറക്കുന്നു…',
  truck: 'വണ്ടി',
  goods: 'ചരക്ക്',
  pickup: 'പിക്കപ്പ്',
  drop: 'ഡ്രോപ്പ്',
  call: 'വിളിക്കുക',
  viewLr: 'LR കാണുക',
  lrFailed: 'LR തുറന്നില്ല. വീണ്ടും നോക്കൂ.',
  privacy:
    'നിങ്ങളുടെ ട്രിപ്പ് അപ്ഡേറ്റും LR ഫോട്ടോയും ലൊക്കേഷനും (അയച്ചാൽ) ഈ ഡെലിവറി ട്രാക്ക് ചെയ്യാൻ {carrier} എന്ന കമ്പനിക്കും ചരക്ക് അയയ്ക്കുന്ന കമ്പനിക്കും പോകും, ഷിപ്പ്മെന്റ് രേഖയോടൊപ്പം സൂക്ഷിക്കും. നിങ്ങളുടെ വിവരങ്ങളെക്കുറിച്ച് ചോദിക്കാൻ {carrier} എന്ന കമ്പനിയെ ബന്ധപ്പെടുക.',
  transporter: 'ട്രാൻസ്പോർട്ടർ',
  ask: {
    REACHED_PICKUP: 'പിക്കപ്പ് സ്ഥലത്ത് എത്തിയാൽ ബട്ടൺ അമർത്തുക.',
    LOADED: 'ലോഡ് കയറ്റിക്കഴിഞ്ഞാൽ ബട്ടൺ അമർത്തുക.',
    REACHED_DROP: 'ഡ്രോപ്പ് സ്ഥലത്ത് എത്തിയാൽ ബട്ടൺ അമർത്തുക.',
    DELIVERED: 'എത്ര പീസ് ഇറക്കി?',
    POD: 'ഒപ്പിട്ട LR-ന്റെ വ്യക്തമായ ഫോട്ടോ എടുക്കുക.',
  },
  button: {
    REACHED_PICKUP: 'പിക്കപ്പിൽ എത്തി',
    LOADED: 'ലോഡ് കയറ്റി',
    REACHED_DROP: 'ഡ്രോപ്പിൽ എത്തി',
    DELIVERED: 'എണ്ണം അയയ്ക്കുക',
    POD: 'ഫോട്ടോ അയയ്ക്കുക',
  },
  sent: {
    REACHED_PICKUP: 'പിക്കപ്പിൽ എത്തി',
    LOADED: 'ലോഡ് കയറ്റി',
    LOCATION: 'ലൊക്കേഷൻ അയച്ചു',
    REACHED_DROP: 'ഡ്രോപ്പിൽ എത്തി',
    DELIVERED: 'ചരക്ക് ഇറക്കി',
    PROBLEM_BREAKDOWN: 'വണ്ടി കേടായെന്ന് അറിയിച്ചു',
    PROBLEM_ACCIDENT: 'അപകടം അറിയിച്ചു',
    PROBLEM_DELAY: 'വൈകുമെന്ന് അറിയിച്ചു',
    PROBLEM_OTHER: 'പ്രശ്നം അറിയിച്ചു',
  },
  expected: 'ഡ്രോപ്പിൽ എത്തുന്ന സമയം',
  eta: {
    title: 'ഡ്രോപ്പിൽ എപ്പോൾ എത്തും?',
    day: 'ദിവസം',
    time: 'സമയം',
    pickTime: 'സമയം തിരഞ്ഞെടുക്കുക',
    today: 'ഇന്ന്',
    tomorrow: 'നാളെ',
    lateNight: 'അർദ്ധരാത്രി',
    night: 'രാത്രി',
    morning: 'രാവിലെ',
    afternoon: 'ഉച്ച',
    evening: 'വൈകിട്ട്',
    missing: 'ദിവസവും സമയവും തിരഞ്ഞെടുക്കുക.',
  },
  quantity: {
    good: 'നല്ല പീസ്',
    damaged: 'കേടായത് അല്ലെങ്കിൽ കുറവ്',
    remarks: 'വേറെ എന്തെങ്കിലും ഉണ്ടെങ്കിൽ',
    missing: 'എണ്ണം എഴുതുക. ഒന്നും ഇല്ലെങ്കിൽ 0 എഴുതുക.',
    zero: 'രണ്ടും 0 ആകാൻ പറ്റില്ല.',
  },
  photo: { choose: 'ഫോട്ടോ എടുക്കുക / തിരഞ്ഞെടുക്കുക', change: 'ഫോട്ടോ മാറ്റുക' },
  location: {
    share: 'ലൊക്കേഷൻ അയയ്ക്കുക',
    finding: 'ലൊക്കേഷൻ നോക്കുന്നു…',
    failed: 'ലൊക്കേഷൻ കിട്ടിയില്ല. സ്ഥലപ്പേര് എഴുതുക.',
    place: 'സ്ഥലപ്പേര്',
    missing: 'സ്ഥലപ്പേര് എഴുതണം.',
  },
  problem: {
    open: 'പ്രശ്നം അറിയിക്കുക',
    ask: 'എന്താണ് പ്രശ്നം?',
    kinds: { BREAKDOWN: 'വണ്ടി കേടായി', ACCIDENT: 'അപകടം', DELAY: 'വൈകും', OTHER: 'മറ്റുള്ളവ' },
    kindMissing: 'പ്രശ്നം തിരഞ്ഞെടുക്കുക.',
    what: 'എന്താണ് സംഭവിച്ചത്?',
    whatMissing: 'എന്താണ് സംഭവിച്ചതെന്ന് എഴുതുക.',
    send: 'പ്രശ്നം അയയ്ക്കുക',
  },
  wait: 'കുറച്ച് കാത്തിരിക്കൂ. {carrier} ഇത് നോക്കുന്നുണ്ട്.',
  done: 'എല്ലാം കഴിഞ്ഞു. നന്ദി.',
  doneNote: 'ഇനി ഈ പേജ് അടയ്ക്കാം.',
  ended: 'ഈ ലിങ്ക് തീർന്നു. പുതിയ ലിങ്കിനായി നിങ്ങളുടെ ട്രാൻസ്പോർട്ടറെ വിളിക്കുക.',
  send: 'അയയ്ക്കുക',
  sending: 'അയയ്ക്കുന്നു…',
  back: 'പിന്നോട്ട്',
  retry: 'വീണ്ടും നോക്കൂ',
  errors: {
    offline: 'നെറ്റ്‌വർക്ക് ഇല്ല. വീണ്ടും നോക്കൂ.',
    busy: 'ഒരു മിനിറ്റ് കഴിഞ്ഞ് വീണ്ടും നോക്കൂ.',
    changed: 'ഇപ്പോൾ സേവ് ആയില്ല. നിങ്ങളുടെ ട്രാൻസ്പോർട്ടറെ വിളിക്കുക.',
    fileType: 'ഫോട്ടോ അല്ലെങ്കിൽ PDF അയയ്ക്കുക.',
    fileTooBig: 'ഫയൽ വളരെ വലുതാണ്. പുതിയ ഫോട്ടോ എടുക്കുക.',
    general: 'ശരിയായില്ല. വീണ്ടും നോക്കൂ.',
  },
};

const mr: DriverCopy = {
  title: 'ट्रिप अपडेट',
  language: 'भाषा',
  loading: 'उघडत आहे…',
  truck: 'गाडी',
  goods: 'माल',
  pickup: 'पिकअप',
  drop: 'ड्रॉप',
  call: 'कॉल करा',
  viewLr: 'LR पहा',
  lrFailed: 'LR उघडली नाही. पुन्हा प्रयत्न करा.',
  privacy:
    'तुमचे ट्रिप अपडेट, LR चा फोटो आणि लोकेशन (तुम्ही पाठवल्यास) ही डिलिव्हरी ट्रॅक करण्यासाठी {carrier} आणि माल पाठवणाऱ्या कंपनीला जातात, आणि शिपमेंटच्या रेकॉर्डसोबत ठेवले जातात. तुमच्या माहितीबद्दल काही विचारायचे असेल तर {carrier} शी बोला.',
  transporter: 'ट्रान्सपोर्टर',
  ask: {
    REACHED_PICKUP: 'पिकअपला पोहोचल्यावर बटण दाबा.',
    LOADED: 'माल भरल्यावर बटण दाबा.',
    REACHED_DROP: 'ड्रॉपला पोहोचल्यावर बटण दाबा.',
    DELIVERED: 'किती नग उतरवले?',
    POD: 'सही केलेल्या LR चा स्पष्ट फोटो काढा.',
  },
  button: {
    REACHED_PICKUP: 'पिकअपला पोहोचलो',
    LOADED: 'माल भरला',
    REACHED_DROP: 'ड्रॉपला पोहोचलो',
    DELIVERED: 'संख्या पाठवा',
    POD: 'फोटो पाठवा',
  },
  sent: {
    REACHED_PICKUP: 'पिकअपला पोहोचलो',
    LOADED: 'माल भरला',
    LOCATION: 'लोकेशन पाठवले',
    REACHED_DROP: 'ड्रॉपला पोहोचलो',
    DELIVERED: 'माल उतरवला',
    PROBLEM_BREAKDOWN: 'गाडी बिघडल्याचे कळवले',
    PROBLEM_ACCIDENT: 'अपघात झाल्याचे कळवले',
    PROBLEM_DELAY: 'उशीर होणार असे कळवले',
    PROBLEM_OTHER: 'अडचण कळवली',
  },
  expected: 'ड्रॉपला पोहोचण्याची वेळ',
  eta: {
    title: 'ड्रॉपला कधी पोहोचाल?',
    day: 'दिवस',
    time: 'वेळ',
    pickTime: 'वेळ निवडा',
    today: 'आज',
    tomorrow: 'उद्या',
    lateNight: 'उत्तररात्री',
    night: 'रात्र',
    morning: 'सकाळ',
    afternoon: 'दुपार',
    evening: 'संध्याकाळ',
    missing: 'दिवस आणि वेळ निवडा.',
  },
  quantity: {
    good: 'चांगले नग',
    damaged: 'खराब किंवा कमी नग',
    remarks: 'आणखी काही सांगायचे असेल तर',
    missing: 'संख्या लिहा. एकही नसेल तर 0 लिहा.',
    zero: 'दोन्ही ठिकाणी 0 चालणार नाही.',
  },
  photo: { choose: 'फोटो काढा किंवा निवडा', change: 'फोटो बदला' },
  location: {
    share: 'लोकेशन पाठवा',
    finding: 'लोकेशन शोधत आहे…',
    failed: 'लोकेशन मिळाले नाही. ठिकाणाचे नाव लिहा.',
    place: 'ठिकाणाचे नाव',
    missing: 'ठिकाणाचे नाव लिहा.',
  },
  problem: {
    open: 'अडचण सांगा',
    ask: 'काय अडचण आहे?',
    kinds: { BREAKDOWN: 'गाडी बिघडली', ACCIDENT: 'अपघात', DELAY: 'उशीर', OTHER: 'दुसरे काही' },
    kindMissing: 'अडचण निवडा.',
    what: 'काय झाले?',
    whatMissing: 'काय झाले ते लिहा.',
    send: 'अडचण पाठवा',
  },
  wait: 'थोडे थांबा. {carrier} यावर काम करत आहेत.',
  done: 'काम पूर्ण झाले. धन्यवाद.',
  doneNote: 'आता हे पेज बंद करू शकता.',
  ended: 'ही लिंक संपली आहे. नवीन लिंकसाठी तुमच्या ट्रान्सपोर्टरला कॉल करा.',
  send: 'पाठवा',
  sending: 'पाठवत आहे…',
  back: 'मागे',
  retry: 'पुन्हा प्रयत्न करा',
  errors: {
    offline: 'नेटवर्क नाही. पुन्हा प्रयत्न करा.',
    busy: 'एक मिनिट थांबा, मग पुन्हा प्रयत्न करा.',
    changed: 'आता सेव्ह झाले नाही. तुमच्या ट्रान्सपोर्टरला कॉल करा.',
    fileType: 'फोटो किंवा PDF पाठवा.',
    fileTooBig: 'फाइल खूप मोठी आहे. नवीन फोटो काढा.',
    general: 'झाले नाही. पुन्हा प्रयत्न करा.',
  },
};

export const DRIVER_COPY: Record<DriverLang, DriverCopy> = { en, hi, ta, te, kn, ml, mr };
