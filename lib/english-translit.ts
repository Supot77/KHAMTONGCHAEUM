import { validateSyllables } from './game.ts';

/**
 * Unambiguous common English nouns and loanwords used in Thai conversation and word-chain games.
 * Standalone color adjectives (e.g. red, blue, green) and verb/noun-ambiguous words (e.g. orange, run)
 * are intentionally excluded so Tier-1 local analysis never violates game noun/color rules.
 */
export const ENGLISH_NOUN_LEXICON: Record<string, string[]> = {
  // Food & drinks
  apple: ['แอป', 'เปิล'],
  banana: ['บา', 'นา', 'น่า'],
  mango: ['แมง', 'โก้'],
  melon: ['เม', 'ลอน'],
  watermelon: ['วอ', 'เตอร์', 'เม', 'ลอน'],
  strawberry: ['สตรอว์', 'เบอร์', 'รี่'],
  blueberry: ['บลู', 'เบอร์', 'รี่'],
  grape: ['เกรป'],
  pineapple: ['ไพน์', 'แอป', 'เปิล'],
  coconut: ['โค', 'โค', 'นัต'],
  avocado: ['อะ', 'โว', 'คา', 'โด'],
  tomato: ['โท', 'เม', 'โท'],
  potato: ['โป', 'เต', 'โต้'],
  carrot: ['แค', 'รอต'],
  broccoli: ['บรอก', 'โค', 'ลี'],
  onion: ['อัน', 'เยียน'],
  garlic: ['การ์', 'ลิก'],
  lemon: ['เล', 'มอน'],
  lime: ['ไลม์'],
  peach: ['พีช'],
  cherry: ['เชอร์', 'รี่'],
  kiwi: ['กี', 'วี'],
  papaya: ['ปา', 'ปา', 'ย่า'],
  durian: ['ดู', 'เรียน'],
  coffee: ['คอฟ', 'ฟี่'],
  latte: ['ลา', 'เต้'],
  espresso: ['เอส', 'เพรส', 'โซ'],
  cappuccino: ['คา', 'ปู', 'ชิ', 'โน'],
  americano: ['อะ', 'เม', 'ริ', 'กา', 'โน'],
  mocha: ['มอค', 'ค่า'],
  matcha: ['มัท', 'ฉะ'],
  boba: ['โบ', 'บา'],
  tea: ['ที'],
  milk: ['มิลค์'],
  juice: ['จูซ'],
  soda: ['โซ', 'ดา'],
  cola: ['โค', 'ล่า'],
  water: ['วอ', 'เตอร์'],
  smoothie: ['สมูท', 'ตี้'],
  beer: ['เบียร์'],
  wine: ['ไวน์'],
  pizza: ['พิซ', 'ซ่า'],
  burger: ['เบอร์', 'เกอร์'],
  hamburger: ['แฮม', 'เบอร์', 'เกอร์'],
  cheeseburger: ['ชีส', 'เบอร์', 'เกอร์'],
  sandwich: ['แซนด์', 'วิช'],
  hotdog: ['ฮอต', 'ดอก'],
  steak: ['สเต็ก'],
  pasta: ['พาส', 'ต้า'],
  spaghetti: ['สปา', 'เกต', 'ตี'],
  lasagna: ['ลา', 'ซาน', 'ญ่า'],
  sushi: ['ซู', 'ชิ'],
  sashimi: ['ซา', 'ชิ', 'มิ'],
  ramen: ['รา', 'เมง'],
  udon: ['อุ', 'ด้ง'],
  tempura: ['เทม', 'ปุ', 'ระ'],
  curry: ['เคอร์', 'รี่'],
  salad: ['สลัด'],
  soup: ['ซุป'],
  bread: ['เบรด'],
  toast: ['โทสต์'],
  croissant: ['ครัว', 'ซองต์'],
  bagel: ['เบ', 'เกิล'],
  donut: ['โด', 'นัท'],
  doughnut: ['โด', 'นัท'],
  pancake: ['แพน', 'เค้ก'],
  waffle: ['วัฟ', 'เฟิล'],
  cake: ['เค้ก'],
  cheesecake: ['ชีส', 'เค้ก'],
  brownie: ['บราว', 'นี่'],
  cookie: ['คุก', 'กี้'],
  biscuit: ['บิส', 'กิต'],
  chocolate: ['ช็อก', 'โก', 'แลต'],
  candy: ['แคน', 'ดี้'],
  caramel: ['คา', 'รา', 'เมล'],
  vanilla: ['วะ', 'นิ', 'ลา'],
  butter: ['บัต', 'เตอร์'],
  cheese: ['ชีส'],
  yogurt: ['โย', 'เกิร์ต'],
  pudding: ['พุด', 'ดิ้ง'],
  'ice cream': ['ไอซ์', 'ครีม'],
  icecream: ['ไอซ์', 'ครีม'],
  tiramisu: ['ทิ', 'รา', 'มิ', 'สุ'],
  macaron: ['มา', 'กา', 'รอง'],
  honey: ['ฮัน', 'นี่'],
  sugar: ['ซู', 'การ์'],
  salmon: ['แซล', 'มอน'],
  tuna: ['ทู', 'น่า'],
  bacon: ['เบ', 'คอน'],
  sausage: ['ซอส', 'เซจ'],
  omelet: ['ออม', 'เล็ต'],
  noodle: ['นูด', 'เดิล'],
  popcorn: ['ป๊อป', 'คอร์น'],

  // Tech & media
  computer: ['คอม', 'พิว', 'เตอร์'],
  laptop: ['แล็ป', 'ท็อป'],
  desktop: ['เดสก์', 'ท็อป'],
  tablet: ['แท็บ', 'เล็ต'],
  ipad: ['ไอ', 'แพด'],
  iphone: ['ไอ', 'โฟน'],
  smartphone: ['สมาร์ต', 'โฟน'],
  phone: ['โฟน'],
  telephone: ['เท', 'เล', 'โฟน'],
  keyboard: ['คีย์', 'บอร์ด'],
  mouse: ['เมาส์'],
  monitor: ['มอ', 'นิ', 'เตอร์'],
  screen: ['สกรีน'],
  printer: ['พริน', 'เตอร์'],
  scanner: ['สแกน', 'เนอร์'],
  speaker: ['สปีก', 'เกอร์'],
  headphone: ['เฮด', 'โฟน'],
  headphones: ['เฮด', 'โฟนส์'],
  earphone: ['เอียร์', 'โฟน'],
  microphone: ['ไม', 'โคร', 'โฟน'],
  camera: ['คา', 'เม', 'ร่า'],
  webcam: ['เว็บ', 'แคม'],
  charger: ['ชาร์จ', 'เจอร์'],
  battery: ['แบต', 'เตอ', 'รี่'],
  cable: ['เค', 'เบิล'],
  router: ['เรา', 'เตอร์'],
  modem: ['โม', 'เด็ม'],
  wifi: ['ไว', 'ไฟ'],
  internet: ['อิน', 'เทอร์', 'เน็ต'],
  website: ['เว็บ', 'ไซต์'],
  browser: ['เบราว์', 'เซอร์'],
  server: ['เซิร์ฟ', 'เวอร์'],
  database: ['ดา', 'ตา', 'เบส'],
  software: ['ซอฟต์', 'แวร์'],
  hardware: ['ฮาร์ด', 'แวร์'],
  program: ['โปร', 'แกรม'],
  algorithm: ['อัล', 'กอ', 'ริ', 'ทึม'],
  robot: ['โร', 'บอต'],
  drone: ['โดรน'],
  bluetooth: ['บลู', 'ทูธ'],
  usb: ['ยู', 'เอส', 'บี'],
  cpu: ['ซี', 'พี', 'ยู'],
  gpu: ['จี', 'พี', 'ยู'],
  pixel: ['พิก', 'เซล'],
  email: ['อี', 'เมล'],
  podcast: ['พอด', 'แคสต์'],
  video: ['วิ', 'ดี', 'โอ'],
  cartoon: ['การ์', 'ตูน'],
  anime: ['อะ', 'นิ', 'เมะ'],
  manga: ['มัง', 'งะ'],
  game: ['เกม'],

  // Places & transport
  hotel: ['โฮ', 'เทล'],
  hostel: ['ฮอส', 'เทล'],
  resort: ['รี', 'สอร์ต'],
  hospital: ['ฮอส', 'ปิ', 'ทัล'],
  clinic: ['คลิ', 'นิก'],
  pharmacy: ['ฟาร์', 'มา', 'ซี'],
  school: ['สกูล'],
  college: ['คอล', 'เลจ'],
  university: ['ยู', 'นิ', 'เวอร์', 'ซิ', 'ตี้'],
  library: ['ไล', 'บรา', 'รี่'],
  museum: ['มิว', 'เซียม'],
  theater: ['เธีย', 'เตอร์'],
  cinema: ['ซิ', 'เน', 'มา'],
  stadium: ['สเต', 'เดียม'],
  airport: ['แอร์', 'พอร์ต'],
  station: ['สเต', 'ชัน'],
  subway: ['ซับ', 'เวย์'],
  metro: ['เม', 'โทร'],
  taxi: ['แท็ก', 'ซี่'],
  bus: ['บัส'],
  train: ['เทรน'],
  tram: ['แทรม'],
  airplane: ['แอร์', 'เพลน'],
  helicopter: ['เฮ', 'ลิ', 'คอป', 'เตอร์'],
  rocket: ['ร็อก', 'เก็ต'],
  spaceship: ['สเปซ', 'ชิป'],
  satellite: ['แซท', 'เทิล', 'ไลต์'],
  bicycle: ['ไบ', 'ซิ', 'เคิล'],
  motorcycle: ['มอ', 'เตอร์', 'ไซ', 'เคิล'],
  scooter: ['สกู๊ต', 'เตอร์'],
  truck: ['ทรัก'],
  ferry: ['เฟอร์', 'รี่'],
  yacht: ['ยอชต์'],
  submarine: ['ซับ', 'มา', 'รีน'],
  supermarket: ['ซู', 'เปอร์', 'มาร์', 'เก็ต'],
  mall: ['มอลล์'],
  market: ['มาร์', 'เก็ต'],
  cafe: ['คา', 'เฟ่'],
  restaurant: ['เรส', 'เตอ', 'รองต์'],
  bakery: ['เบ', 'เกอ', 'รี่'],
  office: ['ออฟ', 'ฟิศ'],
  factory: ['แฟก', 'ทอ', 'รี่'],
  studio: ['สตู', 'ดิ', 'โอ'],
  gallery: ['แก', 'ลอ', 'รี่'],
  temple: ['เทม', 'เปิล'],
  castle: ['แคส', 'เซิล'],
  palace: ['พา', 'เลซ'],
  bridge: ['บริดจ์'],
  tower: ['ทาว', 'เวอร์'],
  pyramid: ['พี', 'ระ', 'มิด'],
  island: ['ไอส์', 'แลนด์'],
  beach: ['บีช'],
  ocean: ['โอ', 'เชียน'],
  mountain: ['เมา', 'เทน'],
  volcano: ['วอล', 'เค', 'โน'],
  desert: ['เดส', 'เสิร์ต'],
  forest: ['ฟอ', 'เรสต์'],
  jungle: ['จัง', 'เกิล'],
  river: ['ริ', 'เวอร์'],
  waterfall: ['วอ', 'เตอร์', 'ฟอลล์'],
  glacier: ['เกล', 'เชียร์'],
  planet: ['แพล', 'เน็ต'],
  galaxy: ['กา', 'แล็ก', 'ซี่'],
  star: ['สตาร์'],
  moon: ['มูน'],
  comet: ['คอ', 'เม็ต'],
  asteroid: ['แอส', 'เทอ', 'รอยด์'],

  // Animals, nature, music, sports & objects
  cat: ['แคท'],
  dog: ['ด็อก'],
  tiger: ['ไท', 'เกอร์'],
  lion: ['ไล', 'ออน'],
  elephant: ['เอ', 'เล', 'แฟนต์'],
  panda: ['แพน', 'ด้า'],
  koala: ['โค', 'อา', 'ล่า'],
  kangaroo: ['แคง', 'กา', 'รู'],
  penguin: ['เพน', 'กวิน'],
  dolphin: ['ดอล', 'ฟิน'],
  whale: ['เวล'],
  shark: ['ชาร์ก'],
  octopus: ['ออก', 'โต', 'ปุส'],
  turtle: ['เทอร์', 'เทิล'],
  crocodile: ['ครอก', 'โค', 'ไดล์'],
  giraffe: ['จิ', 'ราฟ'],
  zebra: ['ซี', 'บรา'],
  monkey: ['มัง', 'กี้'],
  gorilla: ['กอ', 'ริล', 'ลา'],
  rabbit: ['แรบ', 'บิต'],
  hamster: ['แฮม', 'สเตอร์'],
  parrot: ['แพ', 'รอต'],
  eagle: ['อี', 'เกิล'],
  owl: ['อาวล์'],
  flamingo: ['ฟลา', 'มิง', 'โก้'],
  peacock: ['พี', 'ค็อก'],
  dragon: ['ดรา', 'กอน'],
  unicorn: ['ยู', 'นิ', 'คอร์น'],
  dinosaur: ['ได', 'โน', 'ซอร์'],
  phoenix: ['ฟี', 'นิกซ์'],
  lotus: ['โล', 'ตัส'],
  tulip: ['ทิว', 'ลิป'],
  sunflower: ['ซัน', 'ฟลาว', 'เวอร์'],
  orchid: ['ออร์', 'คิด'],
  cactus: ['แคก', 'ตัส'],
  bamboo: ['แบม', 'บู'],
  mushroom: ['มัช', 'รูม'],
  diamond: ['ได', 'มอนด์'],
  crystal: ['คริส', 'ตัล'],
  pearl: ['เพิร์ล'],
  emerald: ['เอม', 'เมอ', 'รัลด์'],
  ruby: ['รู', 'บี้'],
  sapphire: ['แซฟ', 'ไฟร์'],
  guitar: ['กี', 'ตาร์'],
  piano: ['เปีย', 'โน'],
  violin: ['ไว', 'โอ', 'ลิน'],
  cello: ['เชล', 'โล'],
  drum: ['ดรัม'],
  flute: ['ฟลุต'],
  saxophone: ['แซก', 'โซ', 'โฟน'],
  trumpet: ['ทรัม', 'เป็ต'],
  ukulele: ['ยู', 'คู', 'เล', 'เล่'],
  football: ['ฟุต', 'บอล'],
  soccer: ['ซอก', 'เกอร์'],
  basketball: ['บาส', 'เกต', 'บอล'],
  volleyball: ['วอล', 'เลย์', 'บอล'],
  badminton: ['แบด', 'มิน', 'ตัน'],
  tennis: ['เทน', 'นิส'],
  baseball: ['เบส', 'บอล'],
  golf: ['กอล์ฟ'],
  bowling: ['โบว์', 'ลิ่ง'],
  sofa: ['โซ', 'ฟา'],
  table: ['เท', 'เบิล'],
  desk: ['เดสก์'],
  chair: ['แชร์'],
  bed: ['เบด'],
  pillow: ['พิล', 'โลว์'],
  blanket: ['แบลง', 'เก็ต'],
  curtain: ['เคอร์', 'เทน'],
  carpet: ['คาร์', 'เป็ต'],
  mirror: ['มิร์', 'เรอร์'],
  lamp: ['แลมป์'],
  pipe: ['ไปป์'],
  clock: ['คล็อก'],
  wallet: ['วอล', 'เล็ต'],
  backpack: ['แบ็ก', 'แพ็ก'],
  suitcase: ['ซูต', 'เคส'],
  umbrella: ['อัม', 'เบรล', 'ล่า'],
  glasses: ['กลาส', 'เซส'],
  sunglasses: ['ซัน', 'กลาส', 'เซส'],
  helmet: ['เฮล', 'เม็ต'],
  jacket: ['แจ็ก', 'เก็ต'],
  sweater: ['สเวต', 'เตอร์'],
  hoodie: ['ฮูด', 'ดี้'],
  tshirt: ['ที', 'เชิร์ต'],
  shirt: ['เชิร์ต'],
  jeans: ['ยีนส์'],
  sneakers: ['สนีก', 'เกอร์ส'],
  boots: ['บูตส์'],
  sandals: ['แซน', 'ดัลส์'],
  hat: ['แฮต'],
  cap: ['แคป'],
  crown: ['คราวน์'],
};

/**
 * Additional frequent English words/names used solely for fallback syllable transliteration
 * (NOT treated as standalone guaranteed common nouns in Tier-1 analysis).
 */
const EXTRA_TRANSLIT_DICT: Record<string, string[]> = {
  red: ['เรด'],
  blue: ['บลู'],
  green: ['กรีน'],
  yellow: ['เยล', 'โลว์'],
  black: ['แบล็ก'],
  white: ['ไวต์'],
  pink: ['พิงก์'],
  purple: ['เพอร์', 'เพิล'],
  brown: ['บราวน์'],
  orange: ['ออ', 'เรนจ์'],
  rose: ['โรส'],
  gold: ['โกลด์'],
  silver: ['ซิล', 'เวอร์'],
  ice: ['ไอซ์'],
  cream: ['ครีม'],
  tilly: ['ทิล', 'ลี่'],
  birds: ['เบิร์ดส์'],
  super: ['ซู', 'เปอร์'],
  man: ['แมน'],
  spider: ['สไป', 'เดอร์'],
  youtube: ['ยู', 'ทูบ'],
  google: ['กู', 'เกิล'],
  spotify: ['สปอ', 'ติ', 'ฟาย'],
  minecraft: ['ไมน์', 'คราฟต์'],
  starbucks: ['สตาร์', 'บักส์'],
  pokemon: ['โป', 'เก', 'มอน'],
  pikachu: ['พิ', 'คา', 'ชู'],
  nintendo: ['นิน', 'เทน', 'โด'],
  thai: ['ไทย'],
  thailand: ['ไทย', 'แลนด์'],
  bangkok: ['แบง', 'คอก'],
  tokyo: ['โต', 'เกียว'],
  london: ['ลอน', 'ดอน'],
  paris: ['ปา', 'รีส'],
};

const ONSETS: [string, string][] = [
  ['str', 'สตร'],
  ['spr', 'สปร'],
  ['scr', 'สคร'],
  ['spl', 'สปล'],
  ['squ', 'สคว'],
  ['thr', 'ทร'],
  ['shr', 'ชร'],
  ['chr', 'คร'],
  ['sch', 'สค'],
  ['phl', 'ฟล'],
  ['phr', 'ฟร'],
  ['ch', 'ช'],
  ['sh', 'ช'],
  ['th', 'ท'],
  ['ph', 'ฟ'],
  ['wh', 'ว'],
  ['qu', 'คว'],
  ['kn', 'น'],
  ['wr', 'ร'],
  ['gh', 'ก'],
  ['rh', 'ร'],
  ['st', 'สต'],
  ['sp', 'สป'],
  ['sk', 'สก'],
  ['sm', 'สม'],
  ['sn', 'สน'],
  ['sl', 'สล'],
  ['sw', 'สว'],
  ['sc', 'สก'],
  ['bl', 'บล'],
  ['br', 'บร'],
  ['cl', 'คล'],
  ['cr', 'คร'],
  ['dr', 'ดร'],
  ['fl', 'ฟล'],
  ['fr', 'ฟร'],
  ['gl', 'กล'],
  ['gr', 'กร'],
  ['pl', 'ปล'],
  ['pr', 'ปร'],
  ['tr', 'ตร'],
  ['tw', 'ทว'],
];

const SINGLE_ONSET: Record<string, string> = {
  b: 'บ',
  c: 'ค',
  d: 'ด',
  f: 'ฟ',
  g: 'ก',
  h: 'ฮ',
  j: 'จ',
  k: 'ค',
  l: 'ล',
  m: 'ม',
  n: 'น',
  p: 'พ',
  q: 'คว',
  r: 'ร',
  s: 'ซ',
  t: 'ท',
  v: 'ว',
  w: 'ว',
  x: 'ซ',
  y: 'ย',
  z: 'ซ',
};

const CODAS: [string, string][] = [
  ['tion', 'ชัน'],
  ['sion', 'ชัน'],
  ['nch', 'นช์'],
  ['tch', 'ตช์'],
  ['ng', 'ง'],
  ['nk', 'งก์'],
  ['nt', 'นต์'],
  ['nd', 'นด์'],
  ['mp', 'มป์'],
  ['st', 'สต์'],
  ['sk', 'สก์'],
  ['sp', 'สป์'],
  ['ft', 'ฟต์'],
  ['lt', 'ลต์'],
  ['ld', 'ลด์'],
  ['rd', 'ร์ด'],
  ['rt', 'ร์ต'],
  ['rk', 'ร์ก'],
  ['rm', 'ร์ม'],
  ['rn', 'ร์น'],
  ['rp', 'ร์ป'],
  ['rs', 'ร์ส'],
  ['th', 'ท'],
  ['sh', 'ช'],
  ['ch', 'ช'],
  ['ck', 'ก'],
  ['ss', 'ส'],
  ['ll', 'ล'],
  ['ff', 'ฟ'],
  ['zz', 'ซ'],
  ['tt', 'ต'],
  ['pp', 'ป'],
  ['dd', 'ด'],
  ['bb', 'บ'],
  ['gg', 'ก'],
  ['mm', 'ม'],
  ['nn', 'น'],
];

const SINGLE_CODA: Record<string, string> = {
  b: 'บ',
  c: 'ก',
  d: 'ด',
  f: 'ฟ',
  g: 'ก',
  h: '',
  k: 'ก',
  l: 'ล',
  m: 'ม',
  n: 'น',
  p: 'ป',
  q: 'ก',
  r: 'ร์',
  s: 'ส์',
  t: 'ต',
  v: 'ฟ',
  w: 'ว',
  x: 'กซ์',
  y: 'ย',
  z: 'ซ',
};

type VowelSpec = {
  lead?: string;
  mark?: string;
  trail?: string;
};

function assembleThai(onset: string, vowel: VowelSpec, coda = ''): string {
  const lead = vowel.lead ?? '';
  const mark = vowel.mark ?? '';
  const trail = vowel.trail ?? '';

  // Leading Thai vowel sits after 'ส' in s-clusters like สเต็ก, สไป, สโตร์.
  if (lead && onset.length >= 2 && onset.startsWith('ส')) {
    return 'ส' + lead + onset.slice(1) + mark + trail + coda;
  }
  return lead + onset + mark + trail + coda;
}

const VOWELS = 'aeiouy';

function isVowelChar(ch: string | undefined): boolean {
  return Boolean(ch && VOWELS.includes(ch));
}

function mapOnset(w: string, i: number): { onset: string; next: number } {
  // Handle single-syllable or syllable-initial 'y' as consonant, not vowel.
  for (const [pat, thai] of ONSETS) {
    if (w.startsWith(pat, i)) {
      if (pat === 'sc' && 'eiy'.includes(w[i + 2] ?? '')) {
        return { onset: 'ซ', next: i + 2 };
      }
      return { onset: thai, next: i + pat.length };
    }
  }
  const ch = w[i];
  if (!ch || (ch !== 'y' && isVowelChar(ch))) {
    return { onset: 'อ', next: i };
  }
  if (ch === 'y' && i > 0 && isVowelChar(w[i - 1]) === false) {
    // At start of syllable after consonant only treat as vowel nucleus, not onset.
    return { onset: 'อ', next: i };
  }
  const nextCh = w[i + 1] ?? '';
  if (ch === 'c' && 'eiy'.includes(nextCh)) {
    return { onset: 'ซ', next: i + 1 };
  }
  if (ch === 'g' && 'ei'.includes(nextCh)) {
    return { onset: 'จ', next: i + 1 };
  }
  return { onset: SINGLE_ONSET[ch] ?? 'อ', next: i + 1 };
}

function mapCoda(chunk: string): string {
  if (!chunk) return '';
  let pos = 0;
  let out = '';
  while (pos < chunk.length) {
    let matched = false;
    for (const [pat, thai] of CODAS) {
      if (chunk.startsWith(pat, pos)) {
        out += thai;
        pos += pat.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      out += SINGLE_CODA[chunk[pos]] ?? '';
      pos++;
    }
  }
  return out;
}

function pickVowelSpec(
  pat: string,
  hasCoda: boolean,
  isLongVCe: boolean,
  isWordEnd: boolean
): VowelSpec {
  if (isLongVCe) {
    switch (pat) {
      case 'a':
        return { lead: 'เ' };
      case 'e':
        return { mark: 'ี' };
      case 'i':
      case 'y':
        return { lead: 'ไ' };
      case 'o':
        return { lead: 'โ' };
      case 'u':
        return { mark: 'ู' };
    }
  }

  switch (pat) {
    case 'ee':
    case 'ea':
      return { mark: 'ี' };
    case 'oo':
      return { mark: 'ู' };
    case 'ai':
    case 'ay':
      return hasCoda ? { lead: 'เ' } : { lead: 'เ', trail: 'ย์' };
    case 'au':
    case 'aw':
      return { trail: 'อ' };
    case 'oa':
      return { lead: 'โ' };
    case 'oi':
    case 'oy':
      return { trail: 'อย' };
    case 'ou':
    case 'ow':
      if (pat === 'ow' && isWordEnd && !hasCoda) {
        return { lead: 'โ', trail: 'ว์' };
      }
      return { lead: 'เ', trail: 'า' };
    case 'ie':
    case 'ei':
      return { mark: 'ี' };
    case 'eu':
    case 'ew':
      return { mark: 'ิ', trail: 'ว' };
    case 'igh':
      return { lead: 'ไ' };
    case 'ar':
      return { trail: 'าร์' };
    case 'or':
      return { trail: 'อร์' };
    case 'er':
    case 'ir':
    case 'ur':
      return hasCoda ? { lead: 'เ', mark: 'ิ', trail: 'ร์' } : { lead: 'เ', trail: 'อร์' };
    case 'a':
      return hasCoda ? { lead: 'แ' } : { trail: 'า' };
    case 'e':
      return hasCoda ? { lead: 'เ' } : { lead: 'เ' };
    case 'i':
      return { mark: 'ิ' };
    case 'o':
      return hasCoda ? { trail: 'อ' } : { lead: 'โ' };
    case 'u':
      return hasCoda ? { mark: 'ั' } : { mark: 'ู' };
    case 'y':
      return isWordEnd ? { mark: 'ี่' } : { mark: 'ิ' };
    default:
      return { trail: 'า' };
  }
}

function transliterateAlphaToken(raw: string): string[] {
  const clean = raw.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return [];
  if (ENGLISH_NOUN_LEXICON[clean]) return [...ENGLISH_NOUN_LEXICON[clean]];
  if (EXTRA_TRANSLIT_DICT[clean]) return [...EXTRA_TRANSLIT_DICT[clean]];

  const out: string[] = [];
  let i = 0;

  while (i < clean.length) {
    // 1) Terminal/trailing multi-letter suffixes cleanly emitted as one unit.
    const rest = clean.slice(i);
    if (rest === 'tion' || rest === 'sion') {
      out.push('ชัน');
      break;
    }
    if (rest === 'tions' || rest === 'sions') {
      out.push('ชันส์');
      break;
    }
    if (rest === 'ment' || rest === 'ments') {
      out.push(rest === 'ment' ? 'เมนต์' : 'เมนต์ส');
      break;
    }
    if (rest === 'ness') {
      out.push('เนส');
      break;
    }
    if (i > 0 && rest === 'ing') {
      out.push('อิง');
      break;
    }
    if (i > 0 && (rest === 'able' || rest === 'ible')) {
      out.push(rest === 'able' ? 'เอ' : 'อิ');
      out.push('เบิล');
      break;
    }
    const leMatch = /^([bcdfgkpstz])le$/.exec(rest);
    if (i > 0 && leMatch) {
      const leMap: Record<string, string> = {
        b: 'เบิล',
        c: 'เคิล',
        d: 'เดิล',
        f: 'เฟิล',
        g: 'เกิล',
        k: 'เคิล',
        p: 'เปิล',
        s: 'เซิล',
        t: 'เทิล',
        z: 'เซิล',
      };
      out.push(leMap[leMatch[1]] ?? 'เอิล');
      break;
    }
    if (i > 0 && /^[tdpbkgvmnlsz]er$/.test(rest)) {
      const erMap: Record<string, string> = {
        t: 'เตอร์',
        p: 'เปอร์',
        d: 'เดอร์',
        b: 'เบอร์',
        k: 'เคอร์',
        g: 'เกอร์',
        v: 'เวอร์',
        m: 'เมอร์',
        n: 'เนอร์',
        l: 'เลอร์',
        s: 'เซอร์',
        z: 'เซอร์',
      };
      out.push(erMap[rest[0]] ?? 'เออร์');
      break;
    }
    if (i > 0 && rest === 'fy') {
      out.push('ฟาย');
      break;
    }

    // 2) Onset extraction
    const { onset, next: afterOnset } = mapOnset(clean, i);
    i = afterOnset;

    if (i >= clean.length) {
      // Bare trailing consonant(s) only: attach or emit safe Thai beat.
      if (out.length > 0 && onset !== 'อ') {
        const lastIdx = out.length - 1;
        out[lastIdx] += mapCoda(clean.slice(i - 1));
      }
      break;
    }

    // 3) Vowel nucleus extraction (digraphs/r-colored vowels first)
    let vowelPat = '';
    const vSlice = clean.slice(i);
    for (const pat of [
      'igh',
      'ee',
      'ea',
      'oo',
      'ai',
      'ay',
      'au',
      'aw',
      'oi',
      'oy',
      'oa',
      'ou',
      'ow',
      'ie',
      'ei',
      'eu',
      'ew',
      'ar',
      'or',
      'er',
      'ir',
      'ur',
    ]) {
      if (vSlice.startsWith(pat)) {
        // Keep trailing r as onset if another vowel follows directly (e.g., ti-ra-mi-su).
        if (pat.length === 2 && pat[1] === 'r' && isVowelChar(vSlice[2])) {
          continue;
        }
        vowelPat = pat;
        break;
      }
    }
    if (!vowelPat) {
      vowelPat = clean[i];
    }
    i += vowelPat.length;

    // 4) Find consonant span until next vowel
    let cEnd = i;
    while (cEnd < clean.length && !isVowelChar(clean[cEnd])) {
      cEnd++;
    }

    const consSpan = clean.slice(i, cEnd);
    const endsAtWord = cEnd === clean.length;

    // Detect VCe silent final -e (e.g., cake, bike, phone, line) when syllable isn't terminal -le or suffix.
    const isSilentVCe =
      vowelPat.length === 1 &&
      'aeiou'.includes(vowelPat) &&
      consSpan.length === 1 &&
      cEnd === clean.length - 1 &&
      clean[cEnd] === 'e' &&
      !(out.length === 0 && clean.length <= 3); // keep short 'he','me','we','be' if any

    let codaRaw = '';
    if (isSilentVCe) {
      codaRaw = consSpan;
      i = clean.length; // consume silent final 'e'
    } else if (endsAtWord) {
      codaRaw = consSpan;
      i = cEnd;
    } else if (consSpan.length === 0) {
      codaRaw = '';
    } else if (consSpan.length === 1) {
      // VCV -> attach single consonant as onset of next syllable.
      codaRaw = '';
    } else {
      // VCC+V: keep first consonant as coda unless whole span starts an indivisible digraph/cluster after open syllable.
      const keepDigraphOnset = ['ch', 'sh', 'th', 'ph'].includes(consSpan);
      if (keepDigraphOnset) {
        codaRaw = '';
      } else {
        codaRaw = consSpan[0];
        i += 1;
      }
    }

    const codaThai = mapCoda(codaRaw);
    const vowelSpec = pickVowelSpec(
      vowelPat,
      Boolean(codaThai),
      isSilentVCe,
      i >= clean.length
    );
    const syl = assembleThai(onset, vowelSpec, codaThai);
    if (syl) out.push(syl);
  }

  return out;
}

/**
 * Look up an unambiguous common English noun/loanword in our vetted lexicon.
 * Returns normalized Thai syllables or null if not guaranteed to be a noun.
 */
export function lookupEnglishNounSyllables(input: string): string[] | null {
  const clean = input
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!clean) return null;
  const hit = ENGLISH_NOUN_LEXICON[clean];
  return hit ? [...hit] : null;
}

/**
 * Transliterate an English word or multi-word English phrase into Thai syllables
 * using our vetted lexicon first and rule-based English grapheme-to-phoneme fallback.
 */
export function transliterateEnglishPhrase(input: string): string[] {
  const clean = input.normalize('NFC').trim();
  if (!clean) return [];
  const lower = clean.toLowerCase().replace(/\s+/g, ' ');
  if (ENGLISH_NOUN_LEXICON[lower]) return [...ENGLISH_NOUN_LEXICON[lower]];
  if (EXTRA_TRANSLIT_DICT[lower]) return [...EXTRA_TRANSLIT_DICT[lower]];

  const rawTokens = clean
    .split(/[\s\-_./,]+/)
    .map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean);

  const result: string[] = [];
  for (const token of rawTokens) {
    const tLower = token.toLowerCase();
    if (/^\d+$/.test(token)) {
      result.push(token);
      continue;
    }
    if (ENGLISH_NOUN_LEXICON[tLower]) {
      result.push(...ENGLISH_NOUN_LEXICON[tLower]);
      continue;
    }
    if (EXTRA_TRANSLIT_DICT[tLower]) {
      result.push(...EXTRA_TRANSLIT_DICT[tLower]);
      continue;
    }

    // Split camelCase / letter-number boundaries (e.g., iPhone, YouTube, Web3)
    const parts = token
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Za-z])(\d)/g, '$1 $2')
      .replace(/(\d)([A-Za-z])/g, '$1 $2')
      .split(' ')
      .filter(Boolean);

    for (const part of parts) {
      const pLower = part.toLowerCase();
      if (/^\d+$/.test(part)) {
        result.push(part);
      } else if (ENGLISH_NOUN_LEXICON[pLower]) {
        result.push(...ENGLISH_NOUN_LEXICON[pLower]);
      } else if (EXTRA_TRANSLIT_DICT[pLower]) {
        result.push(...EXTRA_TRANSLIT_DICT[pLower]);
      } else {
        result.push(...transliterateAlphaToken(part));
      }
    }
  }

  return result;
}

/**
 * Fallback helper for Gemini responses on English or mixed Thai-English inputs:
 * keeps Thai segments intact in order while transliterating every English segment into Thai syllables,
 * verifying compatibility with `validateSyllables(word, ...)`.
 */
export function transliterateMixedFallback(
  word: string,
  existingThaiSyllables?: string[]
): string[] | null {
  const clean = word.normalize('NFC').trim();
  if (!clean || !/[A-Za-z]/.test(clean)) return null;

  // Split into alternating Thai, English/ASCII, or numeric chunks.
  const chunks = clean.match(/[\u0E00-\u0E7F]+|[A-Za-z]+(?:'[A-Za-z]+)?|\d+/g);
  if (!chunks?.length) return null;

  const thaiChunks = chunks.filter((c) => /^[\u0E00-\u0E7F]+$/.test(c));
  const useExistingThai =
    Boolean(existingThaiSyllables?.length) &&
    existingThaiSyllables!.join('') === thaiChunks.join('') &&
    existingThaiSyllables!.every((s) => /^[\u0E00-\u0E7F]+$/.test(s));

  let thaiIndex = 0;
  let thaiCharOffset = 0;
  const assembled: string[] = [];

  for (const chunk of chunks) {
    if (/^\d+$/.test(chunk)) {
      assembled.push(chunk);
    } else if (/^[\u0E00-\u0E7F]+$/.test(chunk)) {
      if (useExistingThai && existingThaiSyllables) {
        let consumed = '';
        while (
          thaiIndex < existingThaiSyllables.length &&
          consumed.length < chunk.length
        ) {
          const unit = existingThaiSyllables[thaiIndex];
          assembled.push(unit);
          consumed += unit;
          thaiIndex++;
        }
        if (consumed !== chunk) {
          // Fallback to whole Thai chunk if alignment mismatches chunk boundary.
          assembled.splice(assembled.length - (thaiIndex - thaiCharOffset));
          assembled.push(chunk);
        }
        thaiCharOffset = thaiIndex;
      } else {
        assembled.push(chunk);
      }
    } else {
      const trans = transliterateEnglishPhrase(chunk);
      if (!trans.length) return null;
      assembled.push(...trans);
    }
  }

  try {
    return validateSyllables(clean, assembled);
  } catch {
    return null;
  }
}
