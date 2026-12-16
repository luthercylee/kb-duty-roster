/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: { 50: '#eef2f8', 100: '#d7e0ee', 200: '#aebfdc', 500: '#34508a', 600: '#253d6e', 700: '#1c2f57', 800: '#152341', 900: '#0e182d' },
        ember: { 50: '#fff4eb', 100: '#ffe2c8', 500: '#e8711c', 600: '#c95c10', 700: '#a3490c' },
      },
      fontFamily: { sans: ['"Noto Sans TC"', 'Inter', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
