/**
 * Indian city names people say or type differently from how an address is saved: renamed cities (Bangalore,
 * Bombay), common spellings (Bangaluru, Banglore) and short forms (BLR, Vizag). Both the user's words and the saved
 * address go through canonCities, so "Bangalore" matches "Whitefield DC, Bengaluru". Lower-case input expected.
 */
const CITY_VARIANTS: Record<string, string[]> = {
  bengaluru: ['bangalore', 'bangaluru', 'banglore', 'bengalooru', 'bangaloru', 'bengalore', 'blr'],
  mumbai: ['bombay', 'bambai', 'mumbay'],
  chennai: ['madras', 'chenai'],
  kolkata: ['calcutta', 'kolkatta', 'culcutta'],
  pune: ['poona'],
  gurugram: ['gurgaon', 'gurgoan', 'ggn'],
  thiruvananthapuram: ['trivandrum', 'tvm'],
  kochi: ['cochin', 'kochin'],
  kozhikode: ['calicut'],
  thrissur: ['trichur'],
  mysuru: ['mysore'],
  mangaluru: ['mangalore'],
  belagavi: ['belgaum'],
  hubballi: ['hubli'],
  kalaburagi: ['gulbarga'],
  vadodara: ['baroda'],
  varanasi: ['benares', 'banaras'],
  prayagraj: ['allahabad'],
  puducherry: ['pondicherry', 'pondy'],
  visakhapatnam: ['vizag', 'vishakhapatnam', 'vishakapatnam'],
  tiruchirappalli: ['trichy', 'tiruchi'],
  thoothukudi: ['tuticorin'],
  kanpur: ['cawnpore'],
  shimla: ['simla'],
  bhubaneswar: ['bhubaneshwar'],
  vijayawada: ['bezawada'],
  hyderabad: ['hyd', 'hydrabad'],
  ahmedabad: ['amdavad', 'ahmadabad'],
  delhi: ['new delhi', 'dilli'],
};

const VARIANT_TO_CITY = new Map<string, string>();
for (const [city, variants] of Object.entries(CITY_VARIANTS)) for (const v of variants) VARIANT_TO_CITY.set(v, city);

// Longest variants first so "new delhi" is replaced before any shorter overlap.
const VARIANT_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(${[...VARIANT_TO_CITY.keys()]
    .sort((a, b) => b.length - a.length)
    .map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'))
    .join('|')})(?![\\p{L}\\p{N}])`,
  'gu',
);

/** Replaces every known city variant in lower-case text with the city's current name. */
export const canonCities = (text: string) =>
  text.replace(VARIANT_RE, (m) => VARIANT_TO_CITY.get(m.replace(/\s+/g, ' ')) ?? m);
