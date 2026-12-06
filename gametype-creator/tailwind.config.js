/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        halo: {
          bg: "#090e17",
          panel: "#111827",
          panelAlt: "#151f32",
          border: "#223452",
          blue: "#2896FF",
          cyan: "#38bdf8",
        },
      },
    },
  },
  plugins: [],
};
