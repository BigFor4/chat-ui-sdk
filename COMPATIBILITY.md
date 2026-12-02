# Compatibility evidence

Verified on 2026-12-02 with local Google Chrome, Node 24.16.0, TypeScript 5.7.3 and the npm tarball. These results cover the tested integration paths, not every framework feature/version.

| Integration      | Version                             | Verified evidence                                                                                                                                                                                                                            |
| ---------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vanilla          | Native ES modules / Custom Elements | Playwright: registration, send, streaming, reconnect UI lifecycle, clipboard denial                                                                                                                                                          |
| React            | 16.14.0, 17.0.2, 18.3.1, 19.0.0     | Isolated tarball npm install, ESM/CJS SSR import without DOM, browser mount/send/unmount                                                                                                                                                     |
| Vue 2            | 2.7.16                              | Real Nuxt host route with native custom element; desktop and mobile                                                                                                                                                                          |
| Nuxt 2           | 2.15.6, Webpack 4.47.0              | Real dev compiler and `/chat-sdk` browser route; streaming, themes, DOCX/XLSX/PDF modals. Direct installed-package integration verified on desktop/mobile, including reactive language/branding state and the absence of playground controls |
| Vue 3            | 3.5.13                              | Isolated tarball install and browser mount/send/unmount                                                                                                                                                                                      |
| Nuxt 3           | Unspecified                         | ClientOnly recipe supplied; framework build not verified                                                                                                                                                                                     |
| Next Pages / App | Unspecified                         | Client-only recipes supplied; framework builds not verified                                                                                                                                                                                  |

Nuxt host is configured `ssr:false`; that is not evidence of a Nuxt SSR deployment. SSR package imports were verified separately in Node for root/core/react ESM and CJS. React 16.8 is an API target; only the listed patch versions were exercised. Development uses React 18.3.1 and Jotai 2.10.3. Jotai is not part of the SDK's dependency or peer graph.

Default UI requires modern Custom Elements, Shadow DOM, fetch, streams, AbortController, dialog, object URLs and crypto.randomUUID (secure context). PDF.js 4 requires a modern browser; older browsers and non-Chromium engines remain unverified. No IE support. Nuxt/Webpack 4 on modern Node needs `NODE_OPTIONS=--openssl-legacy-provider` in this environment.

## Reproduce

```sh
npm run typecheck
npm run lint
npm test
npm run test:e2e
npm run build
npm run pack:sdk
node scripts/verify-tarball.mjs
node scripts/verify-vue3.mjs
# Host must be running at 127.0.0.1:3100 with the latest installed assets:
node scripts/verify-nuxt-host.mjs
```

Screenshots and JSON evidence are in artifacts/. The React/Vue matrix scripts install temporary fixture apps from the packed tarball and remove them after checking; they use network access for pinned framework versions. Playwright uses `/usr/bin/google-chrome`; change executablePath for other environments.
