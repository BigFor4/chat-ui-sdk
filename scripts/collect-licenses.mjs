import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
const seen = new Set();
const entries = [];
function visit(name, from) {
  let folder = from;
  let path;
  while (true) {
    const candidate = join(folder, "node_modules", name, "package.json");
    if (existsSync(candidate)) {
      path = candidate;
      break;
    }
    const parent = dirname(folder);
    if (parent === folder) return;
    folder = parent;
  }
  const info = JSON.parse(readFileSync(path));
  const key = `${info.name}@${info.version}`;
  if (seen.has(key)) return;
  seen.add(key);
  const dir = dirname(path);
  const files = readdirSync(dir).filter((file) =>
    /^(license|licence|copying|notice)(\.|$)/i.test(file),
  );
  entries.push(
    `${key} (${info.license ?? "see package"})\n${files.map((file) => `${file}\n${readFileSync(join(dir, file), "utf8")}`).join("\n")}`,
  );
  for (const dep of Object.keys(info.dependencies ?? {})) visit(dep, dir);
}
const pkg = resolve("packages/chat-ui/package.json");
for (const dependency of Object.keys(
  JSON.parse(readFileSync(pkg)).devDependencies,
))
  visit(dependency, dirname(pkg));
writeFileSync(
  "packages/chat-ui/THIRD_PARTY_LICENSES.txt",
  entries.sort().join("\n\n" + "=".repeat(80) + "\n\n"),
);
console.log(`Collected ${seen.size} dependency license notices`);
