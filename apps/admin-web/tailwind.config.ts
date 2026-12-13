import type { Config } from 'tailwindcss';

const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

/**
 * Opurnota "Serene Mint & Deep Ocean Teal" theme.
 * Brand: Deep Ocean #062C30, Teal #0F766E, Mint #10B981, Foam #EDF7F6.
 * Semantic tokens switch between light and dark through CSS variables in app/globals.css.
 */
const config: Config = {
  darkMode: 'class',
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          ocean: '#062C30',
          teal: '#0F766E',
          mint: '#10B981',
          foam: '#EDF7F6',
        },
        canvas: token('canvas'),
        surface: {
          DEFAULT: token('surface'),
          2: token('surface-2'),
          3: token('surface-3'),
        },
        ink: {
          DEFAULT: token('ink'),
          soft: token('ink-soft'),
        },
        line: token('line'),
        primary: {
          DEFAULT: token('primary'),
          ink: token('primary-ink'),
        },
        'on-primary': token('on-primary'),
        mint: {
          soft: token('mint-soft'),
          line: token('mint-line'),
          ink: token('mint-ink'),
        },
        warn: {
          soft: token('warn-soft'),
          line: token('warn-line'),
          ink: token('warn-ink'),
        },
        danger: {
          DEFAULT: token('danger'),
          soft: token('danger-soft'),
          line: token('danger-line'),
          ink: token('danger-ink'),
        },
      },
      fontFamily: {
        sans: ['"Hind Siliguri"', '"Noto Sans Bengali"', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgb(6 44 48 / 0.06), 0 8px 24px -12px rgb(6 44 48 / 0.18)',
      },
    },
  },
  plugins: [],
};

export default config;
