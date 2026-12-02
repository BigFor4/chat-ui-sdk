import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { build } from "esbuild";
import { chromium } from "@playwright/test";
const dir = mkdtempSync(join(tmpdir(), "chat-ui-vue3-"));
let server;
let browser;
try {
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  execFileSync(
    "npm",
    [
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      resolve("artifacts/your-scope-chat-ui-0.1.0.tgz"),
      "vue@3.5.13",
    ],
    { cwd: dir, stdio: "pipe" },
  );
  const code = `import {createApp,h,onMounted,onBeforeUnmount,ref} from 'vue';import {registerChatWidget,ChatEngine,CustomTransport} from '@your-scope/chat-ui';
 const engine=new ChatEngine({transport:new CustomTransport(async(p,s,emit)=>emit({type:'message.delta',conversationId:p.conversationId,messageId:p.assistantMessageId,delta:'Vue 3 native widget works'})),history:{list:async()=>({items:[]}),load:async()=>({items:[]}),create:async title=>({id:'c',title,updatedAt:new Date().toISOString()}),rename:async()=>{},delete:async()=>{}}});
 const app=createApp({setup(){const host=ref();onMounted(async()=>{registerChatWidget();const el=document.createElement('chat-widget');el.style.cssText='display:block;height:100%';el.options={engine};host.value.append(el);await engine.initialize();});onBeforeUnmount(()=>engine.dispose());return ()=>h('div',{ref:host,style:{height:'90vh'}});}});app.mount('#root');window.cleanup=()=>app.unmount();`;
  writeFileSync(join(dir, "entry.js"), code);
  await build({
    entryPoints: [join(dir, "entry.js")],
    outfile: join(dir, "bundle.js"),
    bundle: true,
    format: "esm",
    target: "es2022",
    define: {
      __VUE_OPTIONS_API__: "true",
      __VUE_PROD_DEVTOOLS__: "false",
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
    },
  });
  server = createServer((req, res) => {
    res.setHeader(
      "Content-Type",
      req.url === "/bundle.js" ? "text/javascript" : "text/html",
    );
    res.end(
      req.url === "/bundle.js"
        ? readFileSync(join(dir, "bundle.js"))
        : '<div id="root"></div><script type="module" src="/bundle.js"></script>',
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("test Vue");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .press("Enter");
  await page.getByText("Vue 3 native widget works", { exact: true }).waitFor();
  await page.evaluate(() => window.cleanup());
  if (errors.length) throw new Error(errors.join("\n"));
  writeFileSync(
    "artifacts/vue3.json",
    JSON.stringify({
      version: "3.5.13",
      tarball: true,
      mountSendUnmount: true,
    }),
  );
  console.log("Vue 3.5.13: tarball mount/send/unmount passed");
} finally {
  await browser?.close();
  await new Promise((r) => (server ? server.close(r) : r()));
  rmSync(dir, { recursive: true, force: true });
}
