import { restoreAppearance } from './appearance-preference';
import { Appearance } from 'react-native';

void restoreAppearance();

/**
 * Opurnota official brand palette (GK's brand UI/UX file): deep midnight navy #0B1926, deep teal #103542 / #174859,
 * glowing cyan #2DD4BF, warm gold #F2C96B and soft coral #F4937A, with light and dark variants. The app root remounts when the system scheme changes,
 * so reading `colors` during render always gives the current scheme.
 */
const light = {
  bg: '#F4F8FA',
  card: '#FFFFFF',
  border: '#D5E4EA',
  deep: '#0B1926',
  deep2: '#103542',
  brand: '#0D9488',
  brandDark: '#0B6B63',
  mint: '#2DD4BF',
  mintSoft: '#99F6E4',
  tealSoft: '#E3F3F2',
  text: '#0F172A',
  textSoft: '#475569',
  muted: '#64748B',
  danger: '#9F1239',
  dangerBg: '#FFE4E6',
  red: '#B91C1C',
  green: '#15803D',
  amber: '#B45309',
  white: '#FFFFFF',
  onDeep: '#CFEFEA',
  header: 'rgba(255,255,255,0.94)',
  input: '#F8FAFC',
  /** Heading ink (dark teal in light mode, pale mint in dark mode). */
  ink: '#0D2735',
  /** Deep Ocean canopy behind the home header, menu panel and hero cards. */
  canopy: '#0D2735',
  canopy2: '#174859',
  scrim: 'rgba(11,25,38,0.6)',
  shadow: '#0B1926',
  gold: '#F2C96B',
  coral: '#F4937A',
};

type Palette = typeof light;

const dark: Palette = {
  bg: '#0B1926',
  card: '#0E2A38',
  border: '#174859',
  deep: '#06121C',
  deep2: '#103542',
  brand: '#0F9E92',
  brandDark: '#5EEAD4',
  mint: '#2DD4BF',
  mintSoft: '#99F6E4',
  tealSoft: '#113A48',
  text: '#F8FAFC',
  textSoft: '#B6CBD3',
  muted: '#9DB4BE',
  danger: '#FDA4AF',
  dangerBg: '#4C0519',
  red: '#DC2626',
  green: '#22C55E',
  amber: '#F59E0B',
  white: '#FFFFFF',
  onDeep: '#CFEFEA',
  header: 'rgba(11,25,38,0.96)',
  input: '#0B1D2A',
  ink: '#F8FAFC',
  canopy: '#0F3343',
  canopy2: '#174859',
  scrim: 'rgba(0,0,0,0.6)',
  shadow: '#000000',
  gold: '#F2C96B',
  coral: '#F4937A',
};

export type Scheme = 'light' | 'dark';
export const currentScheme = (): Scheme => (Appearance.getColorScheme() === 'dark' ? 'dark' : 'light');

export const colors: Palette = new Proxy(light, {
  get: (_target, key: string) => (currentScheme() === 'dark' ? dark : light)[key as keyof Palette],
});

export const radius = { sm: 12, md: 18, lg: 26 } as const;

