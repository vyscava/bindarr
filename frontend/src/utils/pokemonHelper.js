import { langCode } from './languages.js';

const PREFIXES = {
  ja: {
    'Mega ': 'M',
    'M ': 'M',
    'Dark ': 'わるい',
    'Light ': 'やさしい',
    'Shining ': 'ひかる',
    'Radiant ': 'かがやく',
    'Hisuian ': 'ヒスイ ',
    'Galarian ': 'ガラル ',
    'Alolan ': 'アローラ ',
    'Paldean ': 'パルデア ',
    "Lt. Surge's ": 'マチスの',
    "Surge's ": 'マチスの',
    "Rocket's ": 'ロケット団の',
    "Team Rocket's ": 'ロケット団の',
    "Brock's ": 'タケシの',
    "Misty's ": 'カスミの',
    "Sabrina's ": 'ナツメの',
    "Erika's ": 'エリカの',
    "Koga's ": 'キョウの',
    "Blaine's ": 'カツラの',
    "Giovanni's ": 'サカキの'
  },
  de: {
    'Dark ': 'Dunkles ',
    'Light ': 'Helles ',
    'Shining ': 'Schimmerndes ',
    'Radiant ': 'Strahlendes ',
    'Hisuian ': 'Hisui-',
    'Galarian ': 'Galar-',
    'Alolan ': 'Alola-',
    'Paldean ': 'Paldea-'
  },
  fr: {
    'Dark ': '',
    'Light ': '',
    'Shining ': '',
    'Radiant ': '',
    'Hisuian ': ' de Hisui',
    'Galarian ': ' de Galar',
    'Alolan ': " d'Alola",
    'Paldean ': ' de Paldea'
  },
  'zh-hant': {
    "Team Rocket's ": '火箭隊的',
    'Mega ': '超級',
    'Radiant ': '光輝',
    'Hisuian ': '洗翠 ',
    'Galarian ': '伽勒爾 ',
    'Alolan ': '阿羅拉 ',
    'Paldean ': '帕底亞 '
  },
  'zh-hans': {
    "Team Rocket's ": '火箭队的',
    'Mega ': '超级',
    'Radiant ': '光辉',
    'Hisuian ': '洗翠 ',
    'Galarian ': '伽勒尔 ',
    'Alolan ': '阿罗拉 ',
    'Paldean ': '帕底亚 '
  }
};

// The names are kept by script, the cards' languages by region.
const SCRIPT = { 'zh-tw': 'zh-hant', 'zh-cn': 'zh-hans' };

const SUFFIX_PATTERNS = [
  /^(.*?)( ex)$/i,
  /^(.*?)( EX)$/i,
  /^(.*?)( GX)$/i,
  /^(.*?)( VMAX)$/i,
  /^(.*?)( VSTAR)$/i,
  /^(.*?)( V-UNION)$/i,
  /^(.*?)( V)$/i,
  /^(.*?)( BREAK)$/i,
  /^(.*?)( Prime)$/i,
  /^(.*?)( LV\.X)$/i,
  /^(.*?)( Lv\.X)$/i,
  /^(.*?)( Tag Team)$/i,
  /^(.*?)( Prism Star)$/i,
  /^(.*?)( ◇)$/i,
  /^(.*?)( ★)$/i,
  /^(.*?)( Star)$/i,
  /^(.*?)( δ Delta Species)$/i,
  /^(.*?)( δ)$/i,
  /^(.*?)(-EX)$/i,
  /^(.*?)(-ex)$/i,
  /^(.*?)(-GX)$/i,
];

// POKEMON_TRANSLATIONS is passed in rather than imported: it is fetched on first
// use (see langHelper.js), so a caller without it gets the English name back.
export function translatePokemonName(name, language, POKEMON_TRANSLATIONS) {
  if (!name) return '';
  const code = SCRIPT[langCode(language)] || langCode(language);
  if (!code || code === 'en' || !POKEMON_TRANSLATIONS) return name;

  // Direct hit in dictionary
  if (POKEMON_TRANSLATIONS[name]?.[code]) {
    return POKEMON_TRANSLATIONS[name][code];
  }

  // Check suffix
  let base = name;
  let suffix = '';
  for (const pattern of SUFFIX_PATTERNS) {
    const match = name.match(pattern);
    if (match) {
      base = match[1];
      suffix = match[2];
      break;
    }
  }

  // Check prefix
  let prefixKey = '';
  const candidatePrefixes = [
    'Mega ', 'M ', 'Dark ', 'Light ', 'Shining ', 'Radiant ',
    'Hisuian ', 'Galarian ', 'Alolan ', 'Paldean ',
    "Lt. Surge's ", "Surge's ", "Rocket's ", "Team Rocket's ",
    "Brock's ", "Misty's ", "Sabrina's ", "Erika's ", "Koga's ", "Blaine's ", "Giovanni's "
  ];
  for (const enPre of candidatePrefixes) {
    if (base.startsWith(enPre)) {
      prefixKey = enPre;
      base = base.slice(enPre.length);
      break;
    }
  }

  const translatedBase = POKEMON_TRANSLATIONS[base]?.[code];
  if (!translatedBase) {
    return name;
  }

  let finalPrefix = (PREFIXES[code] && PREFIXES[code][prefixKey] !== undefined) ? PREFIXES[code][prefixKey] : prefixKey;
  let finalSuffix = suffix;

  if (code === 'ja') {
    const cleanSuff = finalSuffix.trim() ? (finalSuffix.startsWith('-') ? finalSuffix.slice(1) : finalSuffix.trim()) : '';
    return `${finalPrefix}${translatedBase}${cleanSuff ? ' ' + cleanSuff : ''}`;
  }

  if (code.startsWith('zh') && prefixKey && !PREFIXES[code][prefixKey]) return name; // whole or not at all
  if (code.startsWith('zh')) return `${finalPrefix}${translatedBase}${finalSuffix.replace(/^[\s-]+/, '')}`; // 超級路卡利歐ex

  if (code === 'fr') {
    if (prefixKey === 'Dark ') finalSuffix = ` obscur${finalSuffix}`;
    else if (prefixKey === 'Light ') finalSuffix = ` lumineux${finalSuffix}`;
    else if (prefixKey === 'Shining ') finalSuffix = ` brillant${finalSuffix}`;
    else if (prefixKey === 'Radiant ') finalSuffix = ` Radieux${finalSuffix}`;
    else if (['Hisuian ', 'Galarian ', 'Alolan ', 'Paldean '].includes(prefixKey)) {
      finalSuffix = `${PREFIXES.fr[prefixKey]}${finalSuffix}`;
      finalPrefix = '';
    }
    return `${finalPrefix}${translatedBase}${finalSuffix}`;
  }

  return `${finalPrefix}${translatedBase}${finalSuffix}`;
}
