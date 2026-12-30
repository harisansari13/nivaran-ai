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
          navy: "#102B43",
          "navy-hover": "#163A59",
          green: "#10866B",
          "green-hover": "#0C6B55",
          canvas: "#F5F8FA",
          surface: "#FFFFFF",
          text: "#172B3A",
          muted: "#667786",
          border: "#E2E8EE",
          aqua: "#DCEBF3",
          warning: "#D97706",
          danger: "#C6284B",
          success: "#13866B",
        },
      },
      maxWidth: {
        app: "1440px",
      },
    },
  },
  plugins: [],
};
