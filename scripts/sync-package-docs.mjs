import { copyFileSync, cpSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const root = resolve(import.meta.dirname, "..");
const target = resolve(root, "packages/chat-ui");
for (const file of [
  "README.md",
  "ARCHITECTURE.md",
  "COMPATIBILITY.md",
  "REPORT.md",
  "LICENSE",
  "NOTICE",
])
  copyFileSync(resolve(root, file), resolve(target, file));
cpSync(resolve(root, "examples"), resolve(target, "examples"), {
  recursive: true,
});

// Physical subpaths also work with Webpack 4, which predates package exports maps.
for (const entry of ["core", "react", "testing", "i18n"]) {
  writeFileSync(
    resolve(target, `${entry}.js`),
    `export * from './dist/${entry}.js';\n`,
  );
  writeFileSync(
    resolve(target, `${entry}.d.ts`),
    `export * from './dist/${entry}/index';\n`,
  );
}
