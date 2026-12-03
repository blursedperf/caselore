import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		alias: {
			"@obiterism/api": fileURLToPath(new URL("./test/obiterism-stub.ts", import.meta.url)),
			"@quire/api": fileURLToPath(new URL("./test/obiterism-stub.ts", import.meta.url)),
		},
	},
	test: {
		include: ["test/**/*.test.ts"],
	},
});
