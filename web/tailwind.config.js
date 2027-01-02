/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Nunito Variable"', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['ui-monospace', '"SF Mono"', '"Cascadia Mono"', 'Consolas', 'monospace'],
      },
      colors: {
        // Brand is overridable per city via the --brand CSS variable.
        // LazeePH: sunset orange on warm cream, with the logo's coffee brown for text.
        // DEFAULT/700 is the deeper orange that keeps white button text readable (4.9:1); 500 is the logo orange for
        // big fills, map markers and art, never for small text on white.
        brand: { DEFAULT: 'rgb(var(--brand) / <alpha-value>)', 50: 'rgb(var(--brand-50) / <alpha-value>)', 100: 'rgb(var(--brand-100) / <alpha-value>)', 300: '#FFB27A', 400: '#F58A3D', 500: '#EE6A12', 600: '#D9590A', 700: '#C24B06', 800: '#8F3604', 900: '#5E2403' },
        // Sunshine yellow from the logo's sparks. On light backgrounds use accent-700 for text.
        accent: { DEFAULT: '#FFB627', 50: 'rgb(var(--accent-50) / <alpha-value>)', 700: '#8C5E00' },
        cocoa: { DEFAULT: '#4A2511', 50: '#FFF4E2' }, // the logo brown and cream
        // Warm neutrals: cream canvas, coffee ink, soft sand hairlines.
        // Light screens. Values in index.css; .theme-dark turns them dark (the light/dark switch, lib/theme.ts).
        paper: 'rgb(var(--paper) / <alpha-value>)',
        line: { DEFAULT: 'rgb(var(--line) / <alpha-value>)', 2: 'rgb(var(--line-2) / <alpha-value>)' },
        ink: { DEFAULT: 'rgb(var(--ink) / <alpha-value>)', 2: 'rgb(var(--ink-2) / <alpha-value>)', 3: 'rgb(var(--ink-3) / <alpha-value>)', 4: 'rgb(var(--ink-4) / <alpha-value>)' },
        sos: { DEFAULT: '#D92D20', dark: '#B42318', soft: '#FEE4E2' },
        trip: '#2563EB', // a tricycle that is on a trip (map + legends)
        // Calm dark-roast surfaces for the partner apps (drivers, riders) and the city console.
        // Values in index.css; .theme-light turns them light.
        night: { DEFAULT: 'rgb(var(--night) / <alpha-value>)', 1: 'rgb(var(--night-1) / <alpha-value>)', 2: 'rgb(var(--night-2) / <alpha-value>)', 3: 'rgb(var(--night-3) / <alpha-value>)', line: 'rgb(var(--night-line) / <alpha-value>)', text: 'rgb(var(--night-text) / <alpha-value>)', mute: 'rgb(var(--night-mute) / <alpha-value>)' },
        console: { bg: 'rgb(var(--c-bg) / <alpha-value>)', panel: 'rgb(var(--c-panel) / <alpha-value>)', panel2: 'rgb(var(--c-panel2) / <alpha-value>)', line: 'rgb(var(--c-line) / <alpha-value>)', text: 'rgb(var(--c-text) / <alpha-value>)', mute: 'rgb(var(--c-mute) / <alpha-value>)', link: 'rgb(var(--c-link) / <alpha-value>)' },
      },
      borderRadius: { xl: '14px', '2xl': '18px', '3xl': '28px' },
      boxShadow: {
        sheet: '0 -1px 0 rgba(43,23,12,0.04), 0 -16px 40px rgba(43,23,12,0.12)',
        card: 'inset 0 0 0 1px rgb(var(--line))', // a hairline, not a drop shadow: content cards sit flat (the Liquid Glass rule)
        float: '0 2px 6px rgba(43,23,12,0.10), 0 12px 32px rgba(43,23,12,0.14)',
      },
      letterSpacing: { tightish: '-0.012em', eyebrow: '0.08em' },
    },
  },
  plugins: [],
}
