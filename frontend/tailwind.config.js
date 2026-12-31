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
          navy: "#0F1023",
          "navy-hover": "#171834",
          green: "#10B981",
          "green-hover": "#059669",
          canvas: "#060611",
          surface: "#0E0F21",
          text: "#F8FAFC",
          muted: "#94A3B8",
          border: "rgba(255, 255, 255, 0.08)",
          aqua: "#A855F7",
          warning: "#F59E0B",
          danger: "#F43F5E",
          success: "#10B981",
        },
        cosmic: {
          canvas: "#060611",
          deep: "#0A0A1A",
          surface: "#0E0F21",
          panel: "#111226",
          violet: "#A855F7",
          pink: "#EC4899",
          peach: "#FDBA74",
        },
      },
      maxWidth: {
        app: "1440px",
      },
    },
  },
  plugins: [],
};
