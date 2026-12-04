import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [],
	test: {
		pool: "threads",
		setupFiles: [path.join(import.meta.dirname, "setupTests.ts")],
		include: ["./src/**/*.test.ts", "./test/**/*.test.ts"],
		testTimeout: 30_000,
		globals: true,
		coverage: {
			provider: "istanbul",
			thresholds: {
				statements: 87,
				branches: 81,
				functions: 83,
				lines: 87,
			},
			// Glue / non-interpreter modules with no unit-testable logic: the Vite
			// browser UI, the CLI/REPL entry points, dev scratch experiments, and the
			// test helper dirs themselves. Excluded so the gate reflects the core
			// interpreter (lexer / parser / evaluator), not IO wiring.
			exclude: [
				"src/**/*.test.ts",
				"src/**/*.d.ts",
				"src/scratch/**",
				"src/vite/**",
				"src/components/**",
				"src/tests/**",
				"src/services/cli.ts",
				"src/services/test.ts",
				"src/services/repl/**",
				"src/runtimes/**",
				"src/programs/**",
				"src/Program.ts",
			],
		},
	},
	resolve: {
		alias: {
			"@template/basic/test": path.join(import.meta.dirname, "test"),
			"@template/basic": path.join(import.meta.dirname, "src"),
			src: path.resolve(import.meta.dirname, "./src"),
			"@": path.resolve(import.meta.dirname, "./src"),
		},
	},
});
