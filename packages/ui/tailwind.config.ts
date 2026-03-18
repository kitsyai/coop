import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#111318",
        paper: "#f7f4eb",
        accent: "#d96b2b",
        moss: "#29594a",
        steel: "#44505f",
        sand: "#d6c4a8"
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', '"Segoe UI"', 'sans-serif'],
        mono: ['"IBM Plex Mono"', '"Cascadia Code"', 'monospace']
      },
      boxShadow: {
        panel: "0 18px 45px rgba(17, 19, 24, 0.12)"
      }
    }
  },
  plugins: []
} satisfies Config;
