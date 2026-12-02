# Implementation report

Delivered in `/media/dangnh/dev4/dwg-vue/chat-ui-sdk`; integrated preview route in sibling `p0323-esti-mate-maintenance-frontend` at `/chat-sdk/`.

## AionUi attribution

Inspected SendBox/CSS, upload and paste hooks/service, clipboard, message history, MessageList/MessageText, ChatHistory and responsive layout. No implementation, SVG or CSS copied. Core, transports, renderer, adapters and styles were written independently. Apache-2.0 LICENSE and NOTICE list exact reference paths and local source commit. Bundled third-party licenses are included separately.

## Structure

- packages/chat-ui/src/core: engine, events, messages, drafts/history, uploads, clipboard.
- packages/chat-ui/src/transport: backend client, HTTP, SSE, WebSocket and callback transport.
- packages/chat-ui/src/components: native renderer, sanitized markdown, attachment modal and lazy PDF/DOCX/XLSX viewers.
- packages/chat-ui/src/web-component and react: browser registration and optional React adapter.
- playground: React/Vite/Jotai mock and configurable backend demo.
- examples: Vanilla, React, Vue 2/3, Nuxt 2/3 and Next App/Pages source recipes.
- tests: unit, browser integration and small synthetic document fixtures.
- scripts: tarball framework matrix, host verification, demo asset bridge and license collection.

## Commands

```sh
cd /media/dangnh/dev4/dwg-vue/chat-ui-sdk
npm ci
npm run dev -- --port 5184
npm test
npm run test:e2e
npm run typecheck
npm run lint
npm run build
npm run pack:sdk
```

Tarball: artifacts/your-scope-chat-ui-0.2.0.tgz. Package not published to a registry.

```sh
cd /media/dangnh/dev4/dwg-vue/p0323-esti-mate-maintenance-frontend
yarn add @your-scope/chat-ui@file:../chat-ui-sdk/artifacts/your-scope-chat-ui-0.2.0.tgz
NODE_OPTIONS=--openssl-legacy-provider yarn dev
```

Open http://localhost:3100/chat-sdk/. It is an explicit mock preview and does not call the application's production backend. SDK is installed as a direct package.json dependency with yarn.lock. The route imports the installed package and its explicit /testing entry; Nuxt transpiles this dependency for Webpack 4. The earlier static asset bridge and isolated runtime are superseded and removed. No changes to Nuxt/Vue versions are required.

## Validation

- TypeScript strict and ESLint passed.
- 31 unit tests passed: state/drafts/history, streaming, late cancellation, retries, upload limits/failure/retry, preserving edits during upload, clipboard file extraction, HTTP authentication/origin/retry, SSE fragmented UTF-8/CRLF/error, WebSocket completion/stop and preview format selection.
- 14 Playwright integration cases passed: desktop/mobile composer/history/drafts/streaming/stop/copy/paste/drop/theme, sanitization, Vanilla lifecycle/clipboard denial, file modal for DOCX/XLSX/PDF/text/pasted image, unsupported file and malformed document handling.
- SDK ESM/CJS/declarations/maps/CSS and playground production builds passed; npm pack passed.
- Packed package installed and tested against React 16.14/17.0.2/18.3.1/19.0.0 with SSR ESM/CJS imports and real browser mount/send/unmount. Vue 3.5.13 fixture passed.
- Real Nuxt 2.15.6 / Vue 2.7.16 / Webpack 4.47.0 route passed desktop/mobile checks, including lazy document viewers from installed package assets. No browser page errors during those checks.
- Screenshots inspected for desktop/mobile light/dark and file modal layouts. PDF iframe rendering initially failed visually; replaced with PDF.js canvas and verified actual page content in screenshots/tests.

## Limits and remaining verification

- No production chat backend contract or credentials were supplied. HTTP/SSE/WebSocket adapters have unit coverage and mock UI integration; production backend interoperability needs the host's real parsers/endpoints. Mock data is in memory and resets on reload.
- Nuxt 3 and Next.js framework builds are not verified; examples are integration recipes. Full existing Esti-mate production build was not run; its development compiler and affected route were verified. Browser coverage is local Chromium only.
- `.xlsx` shows worksheet values, not Excel styling/charts. DOCX shows semantic content, not pixel-identical pagination. Legacy `.doc`/`.xls`, presentations and unsupported binaries have download fallback and custom renderer extension, not a built-in converter.
- Default fetch upload progress is start/completion; real byte progress is available via the custom UploadHandler callback contract.
- Preview cap is 20 MiB, text cap 1 MiB, sheet rendering cap 1,000 rows × 50 columns. Office/PDF parsing is lazy; document libraries increase packed size (~4.6 MB compressed with ESM/CJS and source maps). PDFs requiring unsupported fonts/encryption or media requiring unsupported codecs may report an error.
- CSP deployments must allow the PDF worker's blob/data module loading or supply an alternative custom renderer. Signed attachment URLs require valid CORS; authenticated downloads can use filePreview.loadFile without automatically forwarding chat tokens.

## First-message title update

Automatic topic naming now saves via HistoryProvider.rename on the first user message, updates header/history, supports a host summarization callback, and preserves manual names. Added seven unit cases covering extraction, persistence, later messages, callback fallback/failure/disable and rename races; browser coverage verifies visible title updates and manual rename preservation.

## Project customization and live configuration

Twenty locale catalogs, RTL for ar/ur/fa, per-project translation overrides, dynamic React props, Web Component properties and updateOptions are implemented. Project branding supports name/logo/assistant identity/welcome/footer; appearance supports theme palettes, font, rounding and sidebar width. Core updateBackend/updateConfig replace endpoints/auth/transports and isolate stale requests. Browser tests cover all locale keys, open modal translation, streaming language switches, project branding changes, API/auth/upload/history URL replacement, SSE webhook bridge replacement and WebSocket A→B replacement.

## Final host integration verification

SDK 0.2.0 is installed directly in the frontend package.json and yarn.lock; only the SDK dependency was added. The static/chat-sdk folder, tools/chat-sdk-runtime folder and copy script were removed. Nuxt dev compiled successfully with the installed package. Desktop/mobile browser verification passed for streaming, automatic conversation topic naming, DOCX/XLSX/PDF viewers, reactive language/RTL/branding changes from Vue state, and a host route containing no developer configuration header. Project options live in frontend/configs/chatSdk.js; developer controls are confined to the SDK playground. Final typecheck/lint, 31 unit tests, 14 browser cases and SDK/playground builds passed. Packed SDK 0.2.0 also passed React 16/17/18/19 and Vue 3 fixture checks.
