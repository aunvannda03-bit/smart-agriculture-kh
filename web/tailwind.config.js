/** @type {import('tailwindcss').Config} */
// Smart Agriculture design tokens. Keep colors here; components reference tokens only.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        leaf: {
          50: '#F2FAF5', 100: '#E3F4E9', 200: '#BFE5CD', 300: '#8FD0A9', 400: '#5DBB87',
          500: '#2E9E64', 600: '#1F8352', 700: '#1A6A45', 800: '#145236', 900: '#0F3D2A',
        },
        cream: { DEFAULT: '#FAF8F3', 100: '#F4F0E6', 200: '#EAE3D2' },
        ink: { DEFAULT: '#1C2620', soft: '#3B4840', muted: '#647068', faint: '#94A09A' },
        line: '#E8E4DA',
        harvest: { 50: '#FDF6E3', 100: '#FAEBC2', 500: '#E0A526', 700: '#9A6B0C' },
        soil: { 50: '#F7F0EA', 500: '#8A5A35', 700: '#6B4426' },
        sky: { 50: '#EAF4FB', 100: '#D4E9F7', 500: '#2B84C6', 700: '#1C5E8F', 800: '#154A72' },
        alert: { 50: '#FDEEEB', 100: '#F9D6CF', 500: '#C8402F', 600: '#B23A2A', 700: '#962A1D' },
      },
      fontFamily: {
        sans: ['"Kantumruy Pro"', '"Noto Sans Khmer"', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        // Khmer script needs taller line-heights for stacked subscripts and vowels.
        xs: ['0.78rem', { lineHeight: '1.6' }],
        sm: ['0.875rem', { lineHeight: '1.65' }],
        base: ['1rem', { lineHeight: '1.7' }],
        lg: ['1.125rem', { lineHeight: '1.6' }],
        xl: ['1.3rem', { lineHeight: '1.5' }],
        '2xl': ['1.6rem', { lineHeight: '1.45' }],
        '3xl': ['2rem', { lineHeight: '1.35' }],
      },
      borderRadius: { '4xl': '2rem' },
      boxShadow: {
        card: '0 1px 2px rgba(28,38,32,0.04), 0 4px 16px -6px rgba(28,38,32,0.08)',
        lift: '0 10px 30px -10px rgba(15,61,42,0.35)',
        nav: '0 -4px 24px -8px rgba(28,38,32,0.12)',
      },
      keyframes: {
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        rise: { from: { opacity: '0', transform: 'translateY(8px)' }, to: { opacity: '1', transform: 'none' } },
      },
      animation: { rise: 'rise .35s ease-out both', shimmer: 'shimmer 1.4s infinite' },
    },
  },
  plugins: [],
};
