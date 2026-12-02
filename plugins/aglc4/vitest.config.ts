import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		// Tests run outside the app: they use a stand-in for the parts of @obiterism/api they touch.
		alias: {
			"@obiterism/api": fileURLToPath(new URL("./test/obiterism-stub.ts", import.meta.url)),
			"@quire/api": fileURLToPath(new URL("./test/obiterism-stub.ts", import.meta.url)),
		},
	},
	test: {
		include: ["test/**/*.test.ts"],
	},
});
