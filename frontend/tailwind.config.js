const plugin = require('tailwindcss/plugin');

/** @type {import('tailwindcss').Config} */
// Tokens from docs/design/modernization/DESIGN.md. Screens use these names, never hex values.
const tone = (bg, fg, line, ink) => ({ bg, fg, line, ink });
const tones = {
  neutral: tone('#EDF1F5', '#334155', '#D5DDE5', '#1F2937'),
  action: tone('#FDF0DF', '#8A3B0B', '#F1D2A6', '#6B2E08'),
  progress: tone('#E1F0FA', '#0B4F78', '#B9D9EE', '#0B3F60'),
  success: tone('#E4F4E9', '#166534', '#B7E0C3', '#14532D'),
  danger: tone('#FCE9E9', '#9F1D1D', '#E9B8B8', '#7A1616'),
  billing: tone('#ECE9FB', '#4C2B9A', '#D2CCF2', '#33206B'),
};

module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: '#0E6B7A', dark: '#0A5360', tint: '#E6F2F3', soft: '#F3F8F7' },
        ink: { DEFAULT: '#17212B', soft: '#2A3642', muted: '#52606D' },
        canvas: '#F5F7F6',
        surface: '#FFFFFF',
        subtle: '#F8FAF9',
        hover: '#F1F5F4',
        line: { DEFAULT: '#E1E7E5', strong: '#CBD5D1', faint: '#EEF2F1' },
        attention: '#B45309',
        // bg-tone-success-bg, text-tone-success, border-tone-success-line, text-tone-success-ink
        tone: Object.fromEntries(
          Object.entries(tones).flatMap(([k, t]) => [
            [`${k}-bg`, t.bg],
            [k, t.fg],
            [`${k}-line`, t.line],
            [`${k}-ink`, t.ink],
          ]),
        ),
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'Inter', 'system-ui', 'sans-serif'],
        display: ['var(--font-inter)', 'Inter', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        '2xs': ['11px', '16px'],
        xs: ['12px', '16px'],
        sm: ['13px', '20px'],
        base: ['14px', '20px'],
        lg: ['16px', '24px'],
        xl: ['20px', '28px'],
        '2xl': ['24px', '32px'],
      },
      borderRadius: { btn: '8px', card: '12px', dialog: '14px' },
      boxShadow: {
        card: '0 1px 2px rgba(23,33,43,.05)',
        float: '0 4px 8px rgba(23,33,43,.06), 0 16px 40px rgba(23,33,43,.14)',
      },
    },
  },
  plugins: [
    // touch:  finger-sized controls on coarse pointers and phone widths (36px with a mouse, 44px here).
    plugin(({ addVariant }) => addVariant('touch', '@media (pointer: coarse), (max-width: 767px)')),
  ],
};
