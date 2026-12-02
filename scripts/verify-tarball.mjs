import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { build } from "esbuild";
import { chromium } from "@playwright/test";
const tarball = resolve("artifacts/your-scope-chat-ui-0.1.0.tgz");
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox"],
});
const results = [];
try {
  for (const version of ["16.14.0", "17.0.2", "18.3.1", "19.0.0"]) {
    const dir = mkdtempSync(join(tmpdir(), "chat-ui-react-"));
    let server;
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
          tarball,
          `react@${version}`,
          `react-dom@${version}`,
        ],
        { cwd: dir, stdio: "pipe" },
      );
      const ssr = execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          "await import('@your-scope/chat-ui');await import('@your-scope/chat-ui/core');await import('@your-scope/chat-ui/react');console.log('SSR ESM OK')",
        ],
        { cwd: dir, encoding: "utf8" },
      ).trim();
      execFileSync(
        process.execPath,
        [
          "-e",
          "require('@your-scope/chat-ui');require('@your-scope/chat-ui/core');require('@your-scope/chat-ui/react')",
        ],
        { cwd: dir },
      );
      const modern = Number(version.split(".")[0]) >= 18;
      const code = `import React from 'react';import * as Renderer from '${modern ? "react-dom/client" : "react-dom"}';import {ChatWidget} from '@your-scope/chat-ui/react';import {ChatEngine,CustomTransport} from '@your-scope/chat-ui/core';
 const engine=new ChatEngine({transport:new CustomTransport(async(p,s,emit)=>{emit({type:'message.delta',conversationId:p.conversationId,messageId:p.assistantMessageId,delta:'React ${version} works'});}),history:{list:async()=>({items:[]}),load:async()=>({items:[]}),create:async title=>({id:'c',title,updatedAt:new Date().toISOString()}),rename:async()=>{},delete:async()=>{}}});
 await engine.initialize();const host=document.querySelector('#root');const element=React.createElement(ChatWidget,{engine});${modern ? "const root=Renderer.createRoot(host);root.render(element);window.cleanup=()=>root.unmount();" : "Renderer.render(element,host);window.cleanup=()=>Renderer.unmountComponentAtNode(host);"}window.engine=engine;`;
      writeFileSync(join(dir, "entry.js"), code);
      await build({
        entryPoints: [join(dir, "entry.js")],
        outfile: join(dir, "bundle.js"),
        bundle: true,
        format: "esm",
        target: "es2022",
      });
      server = createServer((req, res) => {
        res.setHeader(
          "Content-Type",
          req.url === "/bundle.js" ? "text/javascript" : "text/html",
        );
        res.end(
          req.url === "/bundle.js"
            ? readFileSync(join(dir, "bundle.js"))
            : '<div id="root" style="height:90vh"></div><script type="module" src="/bundle.js"></script>',
        );
      });
      await new Promise((r) => server.listen(0, "127.0.0.1", r));
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`http://127.0.0.1:${server.address().port}`);
      await page
        .getByRole("textbox", { name: "Message", exact: true })
        .fill("test");
      await page
        .getByRole("textbox", { name: "Message", exact: true })
        .press("Enter");
      await page.getByText(`React ${version} works`, { exact: true }).waitFor();
      await page.evaluate(() => {
        window.cleanup();
        window.engine.dispose();
      });
      if (errors.length) throw new Error(errors.join("\n"));
      await page.close();
      results.push({
        react: version,
        ssr,
        esm: true,
        cjs: true,
        mountSendUnmount: true,
      });
      console.log(
        `React ${version}: SSR ESM/CJS + browser mount/send/unmount passed`,
      );
    } finally {
      await new Promise((r) => (server ? server.close(r) : r()));
      rmSync(dir, { recursive: true, force: true });
    }
  }
  writeFileSync(
    "artifacts/react-matrix.json",
    JSON.stringify(results, null, 2),
  );
} finally {
  await browser.close();
}
