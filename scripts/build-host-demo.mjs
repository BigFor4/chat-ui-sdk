import { build } from "esbuild";
import { resolve } from "node:path";
import { copyFileSync } from "node:fs";
const destination = process.argv[2];
await build({
  entryPoints: [resolve(import.meta.dirname, "../playground/src/mock.ts")],
  outfile: resolve(destination, "mock.js"),
  bundle: true,
  format: "esm",
  target: "es2019",
  sourcemap: true,
  plugins: [
    {
      name: "installed-core",
      setup(b) {
        b.onResolve({ filter: /packages\/chat-ui\/src\/core$/ }, () => ({
          path: "./core.js",
          external: true,
        }));
      },
    },
  ],
});
for (const name of ["LICENSE", "NOTICE"])
  copyFileSync(
    resolve(import.meta.dirname, "..", name),
    resolve(destination, name),
  );

copyFileSync(
  resolve(import.meta.dirname, "../packages/chat-ui/THIRD_PARTY_LICENSES.txt"),
  resolve(destination, "THIRD_PARTY_LICENSES.txt"),
);
