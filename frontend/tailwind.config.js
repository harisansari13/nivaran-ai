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
        mist: {
          canvas: "#EBF1EE",
          surface: "#FFFFFF",
          nested: "#F4F7F6",
          border: "#CBD8D2",
          track: "#E3ECE8",
          emerald: "#047857",
        },
      },
    },
  },
  plugins: [],
};
