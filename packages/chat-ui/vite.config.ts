import { defineConfig } from "vite";
import dts from "vite-plugin-dts";
import { resolve } from "node:path";
export default defineConfig({
  plugins: [
    dts({
      tsconfigPath: resolve("../../tsconfig.json"),
      include: ["src"],
      entryRoot: "src",
    }),
  ],
  // The PDF.js Node-only adapter is never used by this browser UI.
  define:{"import.meta.url":JSON.stringify("")},
  build: {
    target: "es2019",
    sourcemap: true,
    lib: {
      entry: {
        index: resolve("src/index.ts"),
        core: resolve("src/core/index.ts"),
        assistant: resolve("src/assistant/index.ts"),
        react: resolve("src/react/index.ts"),
        testing:resolve("src/testing/index.ts"),
        i18n:resolve("src/i18n/index.ts"),
      },
      formats: ["es", "cjs"],
      fileName: (format, name) => `${name}.${format === "es" ? "js" : "cjs"}`,
    },
    rollupOptions: { external: ["react", "react/jsx-runtime"] },
  },
});
