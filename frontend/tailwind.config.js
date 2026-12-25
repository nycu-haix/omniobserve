import tailwindcssAnimate from "tailwindcss-animate";
import plugin from "tailwindcss/plugin.js";

/** @type {import('tailwindcss').Config} */
export default {
	darkMode: ["class"],
	content: ["./index.html", "./src/**/*.{ts,tsx}"],
	theme: {
		extend: {
			colors: {
				border: "hsl(var(--border))",
				input: "hsl(var(--input))",
				ring: "hsl(var(--ring))",
				background: "hsl(var(--background))",
				foreground: "hsl(var(--foreground))",
				primary: {
					DEFAULT: "hsl(var(--primary))",
					foreground: "hsl(var(--primary-foreground))"
				},
				secondary: {
					DEFAULT: "hsl(var(--secondary))",
					foreground: "hsl(var(--secondary-foreground))"
				},
				destructive: {
					DEFAULT: "hsl(var(--destructive))",
					foreground: "hsl(var(--destructive-foreground))"
				},
				muted: {
					DEFAULT: "hsl(var(--muted))",
					foreground: "hsl(var(--muted-foreground))"
				},
				accent: {
					DEFAULT: "hsl(var(--accent))",
					foreground: "hsl(var(--accent-foreground))"
				},
				popover: {
					DEFAULT: "hsl(var(--popover))",
					foreground: "hsl(var(--popover-foreground))"
				},
				card: {
					DEFAULT: "hsl(var(--card))",
					foreground: "hsl(var(--card-foreground))"
				}
			},
			borderRadius: {
				lg: "var(--radius)",
				md: "calc(var(--radius) - 2px)",
				sm: "calc(var(--radius) - 4px)"
			}
		}
	},
	plugins: [
		tailwindcssAnimate,
		plugin(({ addVariant }) => {
			// Large screens such as 2560×1440, usually seen from further away.
			addVariant("huge", "@media (min-width: 1920px) and (min-height: 1200px) { :root & }");
			addVariant("touch", "@media (pointer: coarse)");
			addVariant("short", "@media (max-height: 500px)");
			// Phones held sideways: navigation and speech controls move beside the task.
			// `:root` lets these win over the `sm:` and `md:` styles that also match there.
			addVariant("rail", "@media (max-height: 500px) and (min-width: 640px) and (max-width: 1279px) { :root & }");
			// Tablets held sideways: the host sees the controls next to the ideas or the records.
			addVariant("split", "@media (min-width: 1000px) and (max-width: 1279px) and (min-height: 501px) { :root & }");
		})
	]
};
