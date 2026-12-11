import { bindings, defineConfig } from "cf/config";

// Deploy with the Cloudflare CLI: `npm run build && cf deploy --secrets-file <file>`.
// worker.js is the esbuild bundle produced by `npm run build` (scripts/build.mjs);
// Vite only passes it through. PASSWORD and HOME_SITES stay optional and are
// set as secrets or variables outside this file.
export default defineConfig({
	worker: {
		name: "fusionproxy",
		compatibilityDate: "2026-11-20",
		entrypoint: "worker.js",
		workersDev: false,
		// Custom domains are left alone unless FP_DOMAIN is set. With an empty
		// list, cf deploy keeps every domain already attached (for example in the
		// dashboard). With FP_DOMAIN set, the attached domains become exactly
		// that one and any other is detached.
		domains: process.env.FP_DOMAIN ? [process.env.FP_DOMAIN] : [],
		observability: {
			enabled: false,
		},
		env: {
			token_prefix: bindings.secret(),
		},
	},
});
