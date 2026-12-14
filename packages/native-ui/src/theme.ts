import { Appearance } from 'react-native';

/**
 * Opurnota "Serene Mint & Deep Ocean Teal" palette (#062C30, #0F766E, #10B981, #EDF7F6),
 * with light and dark variants. The app root remounts when the system scheme changes,
 * so reading `colors` during render always gives the current scheme.
 */
const light = {
  bg: '#EDF7F6',
  card: '#FFFFFF',
  border: '#CCEFEA',
  deep: '#062C30',
  deep2: '#0D4A4E',
  brand: '#0F766E',
  brandDark: '#0B5E58',
  mint: '#10B981',
  mintSoft: '#6EE7B7',
  tealSoft: '#E6F6F3',
  text: '#0F172A',
  textSoft: '#475569',
  muted: '#64748B',
  danger: '#9F1239',
  dangerBg: '#FFE4E6',
  red: '#B91C1C',
  green: '#15803D',
  amber: '#B45309',
  white: '#FFFFFF',
  onDeep: '#CCFBF1',
  header: 'rgba(255,255,255,0.94)',
  input: '#F8FEFD',
  /** Heading ink (dark teal in light mode, pale mint in dark mode). */
  ink: '#134E4A',
  /** Deep Ocean canopy behind the home header, menu panel and hero cards. */
  canopy: '#062C30',
  canopy2: '#0F766E',
  scrim: 'rgba(6,44,48,0.55)',
  shadow: '#062C30',
};

type Palette = typeof light;

const dark: Palette = {
  bg: '#031A1D',
  card: '#082A2E',
  border: '#12464A',
  deep: '#041F22',
  deep2: '#0A3A3E',
  brand: '#14A394',
  brandDark: '#5EEAD4',
  mint: '#10B981',
  mintSoft: '#6EE7B7',
  tealSoft: '#0C3A3D',
  text: '#E6F6F3',
  textSoft: '#A7C4C1',
  muted: '#88A5A2',
  danger: '#FDA4AF',
  dangerBg: '#4C0519',
  red: '#DC2626',
  green: '#22C55E',
  amber: '#F59E0B',
  white: '#FFFFFF',
  onDeep: '#CCFBF1',
  header: 'rgba(4,31,34,0.96)',
  input: '#062528',
  ink: '#CCFBF1',
  canopy: '#041F22',
  canopy2: '#0B4F4A',
  scrim: 'rgba(0,0,0,0.6)',
  shadow: '#000000',
};

export type Scheme = 'light' | 'dark';
export const currentScheme = (): Scheme => (Appearance.getColorScheme() === 'dark' ? 'dark' : 'light');

export const colors: Palette = new Proxy(light, {
  get: (_target, key: string) => (currentScheme() === 'dark' ? dark : light)[key as keyof Palette],
});

export const radius = { sm: 12, md: 18, lg: 26 } as const;
