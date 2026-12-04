import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig({
	plugins: [tailwindcss()],
	resolve: {
		alias: {
			src: new URL("./src", import.meta.url).pathname,
			"@": new URL("./src", import.meta.url).pathname,
		},
	},
});
