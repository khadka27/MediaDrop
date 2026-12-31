import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class'],
  content: [
    './src/**/*.{ts,tsx}',
    '../packages/ui/src/**/*.{ts,tsx}',
  ],
  theme: {
    container: {
      center: true,
      padding: '1rem',
      screens: {
        '2xl': '1200px',
      },
    },
    extend: {
      fontFamily: {
        sans: ['var(--font-inter)', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        background: 'var(--bg)',
        surface: 'var(--surface)',
        'surface-muted': 'var(--surface-muted)',
        primary: {
          DEFAULT: 'var(--primary)',
          hover: 'var(--primary-hover)',
          foreground: 'var(--primary-fg)',
        },
        heading: 'var(--heading)',
        body: 'var(--body)',
        muted: {
          DEFAULT: 'var(--surface-muted)',
          foreground: 'var(--muted)',
        },
        border: 'var(--border)',
        success: 'var(--success)',
        warning: 'var(--warning)',
        destructive: {
          DEFAULT: 'var(--error)',
          foreground: '#FFFFFF',
        },
      },
      borderRadius: {
        lg: '10px',
        md: '8px',
        sm: '6px',
      },
      boxShadow: {
        subtle: '0 1px 2px 0 rgba(23, 33, 43, 0.04), 0 1px 3px 0 rgba(23, 33, 43, 0.03)',
        card: '0 1px 3px 0 rgba(23, 33, 43, 0.06), 0 1px 2px -1px rgba(23, 33, 43, 0.04)',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};

export default config;
