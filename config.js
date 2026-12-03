// Configurația proiectului Supabase Zbor Hub Politehnica (xboyfuplumthklkplxja)
export const SUPABASE_URL = 'https://xboyfuplumthklkplxja.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_K-X38lwu2gbdgvpdtDPKNg_cGncFdCM';
export const PHOTO_BUCKET = 'zbor-inventory';

export const CAT_COLORS = {
  blue:   { label: 'Albastru', bg: '#E4F0FD', text: '#2A6DE8', darkBg: 'rgba(79,134,240,0.18)', darkText: '#78A9FF' },
  pink:   { label: 'Roz',      bg: '#FCE6EC', text: '#E84C7A', darkBg: 'rgba(232,76,122,0.18)', darkText: '#FF7DA3' },
  teal:   { label: 'Teal',     bg: '#E2F6F6', text: '#009E9E', darkBg: 'rgba(0,158,158,0.18)',  darkText: '#3ED4D4' },
  sky:    { label: 'Bleu',     bg: '#D6EEFC', text: '#0284C7', darkBg: 'rgba(2,132,199,0.18)',  darkText: '#5CC0F5' },
  amber:  { label: 'Portocaliu', bg: '#FEF3C7', text: '#D97706', darkBg: 'rgba(217,119,6,0.18)', darkText: '#FBBF24' },
  violet: { label: 'Mov',      bg: '#EDE9FE', text: '#7C3AED', darkBg: 'rgba(124,58,237,0.18)', darkText: '#B794F4' },
  green:  { label: 'Verde',    bg: '#DCFCE7', text: '#16A34A', darkBg: 'rgba(22,163,74,0.18)',  darkText: '#4ADE80' },
  grey:   { label: 'Gri',      bg: '#F1F5F9', text: '#475569', darkBg: 'rgba(148,163,184,0.18)', darkText: '#94A3B8' },
};

export const CAT_ICONS = {
  devices: { label: 'Electronice', emoji: '💻' },
  chair:   { label: 'Mobilier',    emoji: '🪑' },
  game:    { label: 'Jocuri',      emoji: '🎲' },
  pencil:  { label: 'Papetărie',   emoji: '✏️' },
  shirt:   { label: 'Merch',       emoji: '👕' },
  coffee:  { label: 'Bucătărie',   emoji: '☕' },
  party:   { label: 'Evenimente',  emoji: '🎉' },
  box:     { label: 'Altele',      emoji: '📦' },
};

export const CONDITIONS = {
  new:    { label: 'Nou',    bg: '#DCFCE7', text: '#16A34A' },
  good:   { label: 'Bun',    bg: '#E4F0FD', text: '#2A6DE8' },
  worn:   { label: 'Uzat',   bg: '#FEF3C7', text: '#D97706' },
  broken: { label: 'Defect', bg: '#FEE2E2', text: '#DC2626' },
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
