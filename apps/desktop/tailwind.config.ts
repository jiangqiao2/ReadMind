import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#171923",
        muted: "#667085",
        line: "#d8dde8",
        panel: "#f7f8fb",
        brand: "#5b5cf6",
        accent: "#10a37f"
      },
      boxShadow: {
        soft: "0 18px 50px rgba(24, 33, 53, 0.12)"
      }
    }
  },
  plugins: []
} satisfies Config;
