/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        signature: ['"Dancing Script"', '"Brush Script MT"', 'cursive'],
        signatureAlt: ['"Great Vibes"', 'cursive'],
        signatureClean: ['"Caveat"', 'cursive'],
      },
      colors: {
        studio: {
          50: '#f0fdfa',
          100: '#ccfbf1',
          200: '#99f6e4',
          400: '#2dd4bf',
          500: '#14b8a6',
          600: '#0d9488',
          700: '#0f766e',
          800: '#115e59',
          900: '#134e4a',
        },
      },
      boxShadow: {
        sheet: '0 18px 45px -12px rgba(9, 9, 11, 0.24), 0 4px 12px rgba(9, 9, 11, 0.08)',
        panel: '0 10px 30px -8px rgba(9, 9, 11, 0.14)',
      },
    },
  },
  plugins: [],
};
