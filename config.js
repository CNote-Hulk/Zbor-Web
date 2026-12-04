// Configurația proiectului Supabase Zbor Hub Politehnica (xboyfuplumthklkplxja)
export const SUPABASE_URL = 'https://xboyfuplumthklkplxja.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_K-X38lwu2gbdgvpdtDPKNg_cGncFdCM';
export const PHOTO_BUCKET = 'zbor-inventory';

// Culorile categoriilor sincronizate cu ui/theme/Color.kt & ui/inventory/InventoryComponents.kt
export const CAT_COLORS = {
  blue:   { label: 'Albastru',   bg: '#E4F0FD', text: '#2A6DE8', darkBg: 'rgba(42,109,232,0.16)',  darkText: '#6EA0F7' },
  pink:   { label: 'Roz',        bg: '#FCE6EC', text: '#E84C7A', darkBg: 'rgba(232,76,122,0.16)',  darkText: '#F0759A' },
  teal:   { label: 'Teal',       bg: '#E2F6F6', text: '#009E9E', darkBg: 'rgba(0,158,158,0.16)',   darkText: '#38CACA' },
  sky:    { label: 'Bleu',       bg: '#D6EEFC', text: '#1C8FD6', darkBg: 'rgba(28,143,214,0.16)',  darkText: '#58B6EF' },
  amber:  { label: 'Portocaliu', bg: '#FEF3C7', text: '#E09A12', darkBg: 'rgba(255,197,61,0.18)',  darkText: '#F5BC42' },
  violet: { label: 'Mov',        bg: '#EDE9FE', text: '#7C5CE0', darkBg: 'rgba(124,92,224,0.16)',  darkText: '#A88FF0' },
  green:  { label: 'Verde',      bg: '#DCFCE7', text: '#1E9E5A', darkBg: 'rgba(30,158,90,0.16)',   darkText: '#49C783' },
  grey:   { label: 'Gri',        bg: '#F0F2F5', text: '#6E7377', darkBg: 'rgba(163,169,176,0.16)', darkText: '#A3A9B0' },
};

// Toate cele 16 iconițe de categorie din InventoryComponents.kt
export const CAT_ICONS = {
  devices: { label: 'Electronice' },
  chair:   { label: 'Mobilier' },
  game:    { label: 'Jocuri' },
  pencil:  { label: 'Papetărie' },
  shirt:   { label: 'Merch' },
  coffee:  { label: 'Bucătărie' },
  party:   { label: 'Evenimente' },
  tool:    { label: 'Unelte' },
  cable:   { label: 'Cabluri' },
  camera:  { label: 'Foto / Video' },
  speaker: { label: 'Audio' },
  book:    { label: 'Cărți' },
  sport:   { label: 'Sport' },
  clean:   { label: 'Curățenie' },
  flag:    { label: 'Bannere' },
  box:     { label: 'Altele' },
};

export const CONDITIONS = {
  new:    { label: 'Nou',    color: '#1E9E5A', bg: 'rgba(30,158,90,0.14)' },
  good:   { label: 'Bun',    color: '#2A6DE8', bg: 'rgba(42,109,232,0.14)' },
  worn:   { label: 'Uzat',   color: '#E09A12', bg: 'rgba(224,154,18,0.16)' },
  broken: { label: 'Defect', color: '#DA3209', bg: 'rgba(218,50,9,0.12)' },
};

export const KINDS = {
  asset:      'Echipament',
  consumable: 'Consumabil',
};

export const REASONS = {
  initial:    'Stoc inițial',
  purchase:   'Achiziție',
  donation:   'Donație / sponsor',
  consumed:   'Consumat',
  lost:       'Pierdut',
  broken:     'Defect / aruncat',
  correction: 'Corecție',
  count:      'Numărare',
};
