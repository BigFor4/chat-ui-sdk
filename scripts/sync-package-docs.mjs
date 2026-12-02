import { copyFileSync, cpSync } from "node:fs";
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
