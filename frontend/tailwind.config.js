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
          cream: "#FAF3E3",
          canvas: "#FAF3E3",
          surface: "#FFFFFF",
          border: "rgba(54, 65, 90, 0.14)",
          navy: "#36415A",
          aqua: "#9ED3DC",
          emerald: "#2A835F",
          velour: "#2A835F",
        },
      },
    },
  },
  plugins: [],
};
