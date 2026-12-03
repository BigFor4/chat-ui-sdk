import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    entries: ["index.html", "tests/fixtures/vanilla.html"],
    include: ["mammoth/mammoth.browser", "read-excel-file", "pdfjs-dist"],
  },
  build: { outDir: "playground-dist" },
});
