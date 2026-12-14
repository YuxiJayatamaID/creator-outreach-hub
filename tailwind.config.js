/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Nunito', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
      },
      colors: {
        // Cekat-style blue accent — the primary action, links, focus and data
        // marks. Neutral chrome stays.
        primary: {
          25: '#F5F8FF',
          50: '#EAF1FF',
          100: '#DCE6FA',
          200: '#B8CCF0',
          300: '#7EA3E3',
          400: '#4C82DD',
          500: '#2E6BD8',
          600: '#1352BF',
          700: '#0F4299',
          800: '#0C356E',
          900: '#0A2A6B',
        },
        // Soft off-white page ground (calmer than pure #f9fafb).
        ground: '#F8FAFC',
        ai: {
          50: '#F5F3FF',
          100: '#EDE9FE',
          600: '#7C3AED',
          700: '#5B21B6',
        },
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.03)',
        lift: '0 12px 32px rgba(15, 23, 42, 0.08)',
      },
    },
  },
  plugins: [],
}
