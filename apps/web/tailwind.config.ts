import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#18213a',
        brand: '#635bff',
        mint: '#25b78f',
        mist: '#f6f7fb',
      },
    },
  },
  plugins: [],
} satisfies Config;
