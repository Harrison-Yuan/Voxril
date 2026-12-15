/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    container: {
      center: true,
      padding: '2rem',
      screens: {
        '2xl': '1320px',
      },
    },
    extend: {
      colors: {
        /* ==================== Apple 深色设计体系语义色（与桌面端/官网家族同源） ==================== */
        brand: {
          300: '#a5b4fc',
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          cyan: '#22d3ee',
          blue: '#60a5fa',
          purple: '#c084fc',
        },
        ink: {
          primary: '#f5f5f7',
          secondary: '#86868b',
          tertiary: '#6e6e73',
          inverse: '#000000',
        },
        surface: {
          1: 'rgba(255, 255, 255, 0.02)',
          2: 'rgba(255, 255, 255, 0.05)',
          3: 'rgba(255, 255, 255, 0.08)',
          overlay: 'rgba(0, 0, 0, 0.6)',
        },
        line: {
          1: 'rgba(255, 255, 255, 0.05)',
          2: 'rgba(255, 255, 255, 0.1)',
          3: 'rgba(255, 255, 255, 0.16)',
        },
      },
      fontSize: {
        display: ['5.25rem', { lineHeight: '1.05', letterSpacing: '-0.02em' }],
        hero: ['3.5rem', { lineHeight: '1.1', letterSpacing: '-0.02em' }],
        section: ['3.75rem', { lineHeight: '1.1', letterSpacing: '-0.02em' }],
        cardTitle: ['1.75rem', { lineHeight: '1.25', letterSpacing: '-0.01em' }],
        eyebrow: ['0.75rem', { lineHeight: '1', letterSpacing: '0.28em' }],
      },
      borderRadius: {
        apple: '1.75rem',
        appleLg: '2rem',
        appleXl: '2.5rem',
      },
      boxShadow: {
        apple: '0 1px 2px rgba(0,0,0,0.3), 0 4px 12px rgba(0,0,0,0.25)',
        appleLg: '0 8px 24px rgba(0,0,0,0.4), 0 2px 8px rgba(0,0,0,0.3)',
        glow: '0 0 40px rgba(99,102,241,0.15)',
      },
      transitionTimingFunction: {
        'apple-out': 'cubic-bezier(0.22, 1, 0.36, 1)',
        'apple-in': 'cubic-bezier(0.4, 0, 0.2, 1)',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        'pulse-slow': {
          '0%, 100%': { opacity: 1 },
          '50%': { opacity: 0.6 },
        },
        'fade-in': {
          '0%': { opacity: '0', transform: 'translateY(20px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { transform: 'translateX(-100%) skewX(-12deg)' },
          '100%': { transform: 'translateX(200%) skewX(-12deg)' },
        },
      },
      animation: {
        float: 'float 6s ease-in-out infinite',
        'pulse-slow': 'pulse-slow 4s ease-in-out infinite',
        'fade-in': 'fade-in 0.5s ease-out',
        shimmer: 'shimmer 2s ease-in-out infinite',
      },
      backgroundImage: {
        'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
        'brand-gradient': 'linear-gradient(to right, #818cf8, #60a5fa, #c084fc)',
        'vox-gradient': 'linear-gradient(135deg, #7c3aed 0%, #6366f1 55%, #22d3ee 100%)',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
}
