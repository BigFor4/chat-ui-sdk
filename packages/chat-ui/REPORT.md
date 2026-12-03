# Data-only SDK migration

The user requested that SDK consumers pass chat/history data rather than keys or service URLs. Version 0.3 implements that breaking API change while retaining chat UI, file preview, localization, project branding and direct Nuxt package integration.

- Removed BackendConfig, BackendConnectionConfig, BackendClient, HTTP/SSE/WebSocket transports, backend widget properties and updateBackend. Runtime guards reject their old connection options without retaining/logging supplied values.
- Added optional widget data/actions props and properties; an internal controller is created automatically. Host messages/history are authoritative and can update while streaming without page reload.
- Send/retry/stop/select/create/rename/delete/upload/pagination are host callbacks. No SDK auth, token persistence or service requests remain.
- Removed private-attachment URL fetching. Preview consumes File/Blob or a host loadFile callback; normal logo/image assets remain browser display resources.
- Retained first-message title suggestions via a host rename callback, manual-name protection, draft retention, 20 locales/RTL, theme palettes, project identity and sanitized document previews.
- Replaced connector-specific tests with data-boundary, rejection, callback and no-service-call tests. Existing viewer, clipboard and branding tests remain relevant.
- Updated recipes, playground and Nuxt project config to the new API. Developer controls remain only in the SDK playground. The frontend installs the local tarball via package.json/yarn.lock and contains no copied static SDK bundles.

Run npm ci; npm run dev -- --port 5184 for the playground. Run typecheck, lint, test, test:e2e, build and pack:sdk to validate/package. Current archive: artifacts/sdk-chat-ui-0.3.1.tgz. The package is not published to a registry. Framework examples are source recipes; Nuxt 3 and Next complete builds and non-Chromium browser coverage remain unverified. No real application backend credentials/services were provided; application integration must implement its own callbacks.

AionUi source inspection and attribution are documented in ARCHITECTURE.md, LICENSE and NOTICE. No AionUi implementation or CSS was copied. Third-party renderer licenses are included.


Version 0.3.1 adds guarded empty conversation creation, create/rename dialogs, sidebar icon rail and search, lazy history loading feedback, optional history timestamps, local logo upload in the playground, and separate live interface color controls. The theme button and playground data-source/JSON controls were removed at the user's request.
