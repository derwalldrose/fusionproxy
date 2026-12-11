import { bindings, defineConfig } from "cf/config";

// Deploy with the Cloudflare CLI: `npm run build && FP_DOMAIN=<domain> cf deploy --secrets-file <file>`.
// worker.js is the esbuild bundle produced by `npm run build` (scripts/build.mjs);
// Vite only passes it through. PASSWORD and HOME_SITES stay optional and are
// set as secrets or variables outside this file.
export default defineConfig({
	worker: {
		name: "fusionproxy",
		compatibilityDate: "2026-11-20",
		entrypoint: "worker.js",
		workersDev: false,
		// Custom domain to attach, e.g. FP_DOMAIN=proxy.example.com cf deploy ...
		domains: process.env.FP_DOMAIN ? [process.env.FP_DOMAIN] : [],
		observability: {
			enabled: false,
		},
		env: {
			token_prefix: bindings.secret(),
		},
	},
});
