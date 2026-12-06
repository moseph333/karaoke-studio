/** @type {import('tailwindcss').Config} */
import containerQueries from '@tailwindcss/container-queries';

// Theme colors resolve through space-separated RGB channel variables so Tailwind
// opacity modifiers (e.g. `bg-theme-accent/20`) generate valid CSS.
const channel = (name) => `rgb(var(--theme-${name}-rgb) / <alpha-value>)`;

const THEME_COLOR_TOKENS = [
  'bg',
  'surface',
  'surface-subtle',
  'surface-raised',
  'border',
  'border-subtle',
  'text',
  'text-muted',
  'text-inverse',
  'accent',
  'accent-hover',
  'accent-text',
  'sung',
  'unsung',
  'success',
  'warning',
  'danger',
  'focus',
  'overlay',
];

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      screens: {
        // Desktop viewports tall enough for the single-screen studio layout
        studio: { raw: '(min-width: 768px) and (min-height: 640px)' },
        // A phone held sideways: too little height to keep bars pinned over the page
        short: { raw: '(max-height: 500px)' },
        // A desktop-width screen that is not touched: a mouse or trackpad (`fine`), or no
        // pointer at all (a headless browser taking the app's screenshots). Controls are
        // 44 px for fingers and shrink only here: a tablet, or a phone held sideways, is as
        // wide as a desktop and still touched (`coarse`). Only `pointer` is asked: some
        // phone browsers claim `hover: hover`.
        mouse: {
          raw: '(min-width: 768px) and (pointer: fine), (min-width: 768px) and (pointer: none)',
        },
      },
      colors: {
        theme: Object.fromEntries(THEME_COLOR_TOKENS.map((token) => [token, channel(token)])),
      },
      borderWidth: {
        // Plain `border` / `border-t` / `divide-y` follow the active theme's stroke weight.
        DEFAULT: 'var(--theme-border-width, 1px)',
        theme: 'var(--theme-border-width)',
        'theme-thick': 'var(--theme-border-width-thick)',
      },
      // The smallest text in the app is 13px
      fontSize: {
        xs: ['0.8125rem', { lineHeight: '1.125rem' }],
      },
      fontFamily: {
        display: ['var(--theme-font-display)', 'sans-serif'],
        heading: ['var(--theme-font-heading)', 'sans-serif'],
        body: ['var(--theme-font-body)', 'sans-serif'],
        mono: ['var(--theme-font-mono)', 'monospace'],
        'theme-heading': ['var(--theme-font-heading)', 'sans-serif'],
        'theme-body': ['var(--theme-font-body)', 'sans-serif'],
      },
      keyframes: {
        'dialog-in': {
          from: { opacity: '0', transform: 'translateY(8px) scale(0.985)' },
          to: { opacity: '1', transform: 'none' },
        },
        'sheet-in': {
          from: { opacity: '0', transform: 'translateY(24px)' },
          to: { opacity: '1', transform: 'none' },
        },
        'fade-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        'slide-down': {
          from: { opacity: '0', transform: 'translateY(-6px)' },
          to: { opacity: '1', transform: 'none' },
        },
        // Content arriving on a screen (hero, library cards)
        'rise-in': {
          from: { opacity: '0', transform: 'translateY(12px)' },
          to: { opacity: '1', transform: 'none' },
        },
        // Home screen headline: a word filling with the lit colour, left to right
        'word-sweep': {
          from: { clipPath: 'inset(0 100% 0 0)' },
          to: { clipPath: 'inset(0 0 0 0)' },
        },
        // Stage window: a shout-out's confetti, flat pieces falling the height of the screen
        'confetti-fall': {
          from: { transform: 'translateY(-10vh) rotate(0deg)' },
          to: { transform: 'translateY(110vh) rotate(540deg)' },
        },
        // Stage window: the night's credits, up from under the screen and out over its top
        'credits-roll': {
          from: { transform: 'translateY(100vh)' },
          to: { transform: 'translateY(-100%)' },
        },
        // Stage window: a cheer from a guest's phone, up one edge of the screen and out
        'cheer-rise': {
          '0%': { transform: 'translateY(12vh) scale(0.5)', opacity: '0' },
          '15%': { transform: 'translateY(-6vh) scale(1)', opacity: '1' },
          '75%': { opacity: '1' },
          '100%': { transform: 'translateY(-84vh) scale(1)', opacity: '0' },
        },
        // A show's roulette: the wheel's rows running up to the one it stops on. The element
        // says how far that is (--reel-end) and how long it takes
        'reel-spin': {
          from: { transform: 'translateY(0)' },
          to: { transform: 'translateY(var(--reel-end))' },
        },
      },
      animation: {
        'dialog-in': 'dialog-in 180ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        'sheet-in': 'sheet-in 240ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        'fade-in': 'fade-in 160ms ease-out',
        'slide-down': 'slide-down 160ms ease-out',
        'rise-in': 'rise-in 480ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards',
        'word-sweep': 'word-sweep 400ms linear both',
        // Each piece and each roll sets its own duration
        'confetti-fall': 'confetti-fall 6s linear infinite',
        'credits-roll': 'credits-roll 30s linear both',
        // Each cheer sets its own duration and delay
        'cheer-rise': 'cheer-rise 4s ease-out both',
        'reel-spin': 'reel-spin 6000ms cubic-bezier(0.3, 0.5, 0.45, 1) both',
      },
    },
  },
  plugins: [containerQueries],
};
