/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["'Inter'", "system-ui", "sans-serif"],
        display: ["'Plus Jakarta Sans'", "'Inter'", "system-ui", "sans-serif"],
        mono: ["'JetBrains Mono'", "monospace"],
      },
      colors: {
        civic: {
          canvas: "#F6F8F5",
          surface: "#FFFFFF",
          border: "#DCE2E8",
          blue: "#1D4ED8",
          blueSoft: "#EFF6FF",
          velour: "#4B8A10",
        },
      },
    },
  },
  plugins: [],
};
