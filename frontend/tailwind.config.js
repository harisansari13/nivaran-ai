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
        porcelain: {
          canvas: "#F7F6F2",
          surface: "#FFFFFF",
          nested: "#F2F1EC",
          border: "#E7E5E0",
          ink: "#182230",
          muted: "#57534E",
          teal: "#0F766E",
        },
      },
    },
  },
  plugins: [],
};
