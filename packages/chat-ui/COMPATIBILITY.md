# Compatibility evidence

Current API: 0.3 data/callback integration. Chromium is the automated browser target; other browser engines remain unverified.

| Integration                 | Version                            | Check                                                               |
| --------------------------- | ---------------------------------- | ------------------------------------------------------------------- |
| Vanilla                     | Custom Elements / native DOM       | Browser data updates, callbacks, 20 locales, clipboard and previews |
| React                       | 16.14.0 / 17.0.2 / 18.3.1 / 19.0.0 | Tarball ESM/CJS SSR import and mount/send/unmount fixture           |
| Vue 2 / Nuxt 2              | 2.7.16 / 2.15.6, Webpack 4.47.0    | Direct package installation, route and reactive state fixture       |
| Vue 3                       | 3.5.13                             | Tarball native-widget mount/send/unmount fixture                    |
| Nuxt 3 / Next App and Pages | Unspecified                        | Source recipes; complete framework builds not verified              |

React 16.8 is an API target, not a claim that every minor was tested. The Nuxt host is ssr:false; SDK SSR imports are checked separately. No React is required in Vue/native hosts. Modern dialog, streams, AbortController, object URLs and secure-context clipboard/crypto are expected. Development recommends Node 20.19+; Nuxt/Webpack 4 may need NODE_OPTIONS=--openssl-legacy-provider.

```sh
npm run typecheck
npm run lint
npm test
npm run test:e2e
npm run build
npm run pack:sdk
node scripts/verify-tarball.mjs
node scripts/verify-vue3.mjs
node scripts/verify-nuxt-host.mjs
```

The Nuxt check needs the host running at localhost:3100. Browser scripts use /usr/bin/google-chrome. Framework fixtures install pinned versions in temporary directories and remove them afterwards. Evidence and screenshots are saved in artifacts/; historical 0.2 transport test evidence does not establish a 0.3 connection API because that API was removed.
