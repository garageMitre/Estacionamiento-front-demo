import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";

export default {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans:    ["var(--font-sans)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "system-ui", "sans-serif"],
        mono:    ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      colors: {
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        chart: {
          "1": "hsl(var(--chart-1))",
          "2": "hsl(var(--chart-2))",
          "3": "hsl(var(--chart-3))",
          "4": "hsl(var(--chart-4))",
          "5": "hsl(var(--chart-5))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
        gm: {
          yellow:        "hsl(var(--gm-yellow))",
          "yellow-deep": "hsl(var(--gm-yellow-deep))",
          orange:        "hsl(var(--gm-orange))",
          "orange-deep": "hsl(var(--gm-orange-deep))",
          ink:           "hsl(var(--gm-ink))",
          surface:       "hsl(var(--gm-surface))",
          "surface-2":   "hsl(var(--gm-surface-2))",
          "surface-3":   "hsl(var(--gm-surface-3))",
          line:          "hsl(var(--gm-line))",
          "line-strong": "hsl(var(--gm-line-strong))",
          // Colores de estado (ver globals.css). Con <alpha-value> para usar /10, /40, etc.
          aviso:         "hsl(var(--gm-aviso) / <alpha-value>)",
          falta:         "hsl(var(--gm-falta) / <alpha-value>)",
          atencion:      "hsl(var(--gm-atencion) / <alpha-value>)",
          ok:            "hsl(var(--gm-ok) / <alpha-value>)",
          "texto-tenue": "hsl(var(--gm-texto-tenue) / <alpha-value>)",
          peligro:       "hsl(var(--gm-peligro) / <alpha-value>)",
          "texto-2":     "hsl(var(--gm-texto-2) / <alpha-value>)",
          hondo:         "hsl(var(--gm-hondo) / <alpha-value>)",
          "medio-mp":       "hsl(var(--gm-medio-mp) / <alpha-value>)",
          "medio-transfer": "hsl(var(--gm-medio-transfer) / <alpha-value>)",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to:   { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to:   { height: "0" },
        },
        shimmer: {
          "0%":   { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(100%)" },
        },
        // El brillo del Skeleton de SmoothUI: cruza en 1,2 s con su curva ease-in-out
        // (0.645, 0.045, 0.355, 1) y descansa 0,3 s antes de repetir (1,5 s por vuelta).
        "skeleton-brillo": {
          "0%":       { transform: "translateX(-100%)", animationTimingFunction: "cubic-bezier(0.645, 0.045, 0.355, 1)" },
          "80%, 100%": { transform: "translateX(100%)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up":   "accordion-up 0.2s ease-out",
        "skeleton-brillo": "skeleton-brillo 1.5s infinite",
      },
    },
  },
  plugins: [
    require("tailwindcss-animate"),
    // `short:` — celulares bajos (iPhone SE, Safari con sus barras): los diálogos del mostrador se
    // compactan para entrar sin desplazar. Es una variante y no un `screen` a propósito: un screen
    // con `raw` desactiva las variantes `min-[…]`/`max-*` de Tailwind en todo el proyecto.
    plugin(({ addVariant }) => {
      addVariant("short", "@media (max-height: 720px)");
    }),
  ],
} satisfies Config;
