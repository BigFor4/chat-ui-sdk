# Architecture and AionUi investigation

Reference: local AionUi commit e108b6b56b1a6eb99a00904878d0582f657b2908.

Inspected SendBox/index.tsx and sendbox.css: rounded bordered composer, circular send/stop control, flexible toolbar, multiline input, mobile compact mode. Its implementation depends on Arco, layout/conversation/preview contexts, SWR, internal event bus, agent-specific commands and export services; none belongs in the SDK.

Inspected hooks/file/useDragUpload.ts, usePasteService.ts, useUploadState.ts and services/PasteService.ts: drag nesting, clipboard files, progress and conversation-scoped cancellation. PasteService writes through internal filesystem endpoints and handles Electron file paths; replace with browser File, FormData, object URLs and configurable upload callbacks.

Inspected utils/ui/clipboard.ts: async clipboard and legacy textarea fallback; implement a permission-aware browser utility without global initialization. utils/chat/messageHistory.ts is composer recall, not backend conversation history; the SDK separately manages per-conversation drafts and paginated history.

Inspected Messages/MessageList.tsx and components/MessageText.tsx: stable anchors, role alignment, markdown, copy and deferred streaming actions. Agent tools/artifacts, IPC, fork services and message VO transformations are excluded. Inspected components/ChatHistory.tsx: selected rows, rename/delete and mobile closing; database IPC is replaced by HistoryProvider.

AionUi/chatUI is an existing React-only demo, not reused. All SDK TypeScript, SVG and SCSS are newly written; no AionUi source or CSS is copied. Visual inspiration is recorded in NOTICE.

## Boundaries

- core: typed contracts, events, message/history/draft/upload state, cancellation. No React, Jotai or import-time DOM access.
- transport: HTTP, fetch SSE, reconnecting WebSocket and callback transport; configurable parsers normalize backend protocols.
- components: native DOM renderer, sanitized markdown, attachment previews, keyboard interactions. Shared by browser and React consumers.
- web-component: lazy class definition and registration inside registerChatWidget only. Shadow DOM by default; scoped light DOM optional.
- react: effect-based mount/unmount adapter (React hooks available since 16.8). Jotai stays in the playground so its version does not restrict adapter compatibility.
- playground: React 18 + Jotai 2 + Vite 5. Mock backend is explicitly opt-in, separate from production configuration.

A send reserves user and assistant IDs before transport starts. Abort and generation guards reject late events. Drafts/attachments are keyed by conversation. Browser widget disposal aborts work and revokes previews. Transport receives wire attachments without File/object URL fields. Automatic HTTP retries retain the request ID for backend idempotency. Manual regeneration keeps message IDs and creates a fresh request ID; backends must upsert the reserved message IDs.

## Host integration

p0323 frontend declares Nuxt 2.15.6; installed Vue is 2.7.16, Webpack 4. SDK is packaged as ES2019 ESM/CJS with an optional React peer. The browser-only PDF.js Node adapter expression is normalized at library build time for Webpack 4 parsing. Tiny physical entry files complement the exports map for older bundlers. The Nuxt route imports the installed package, uses build.transpile, and registers only in mounted. No built SDK files are copied into host static/.

I18n is scoped to each mounted widget, with twenty complete catalogs, typed overrides and RTL metadata. Live UI configuration replaces DOM while retaining engine state, selection, scroll, theme and any open attachment. Appearance tokens and logos are validated before applying changes. Backend replacement builds/validates new dependencies first, stops old generations, removes subscriptions, swaps provider callbacks and reloads history with version guards against stale responses.

Webhook receivers live on the backend: signature verification → deduplication → event bridge → SSE/WebSocket → SDK. Browser has no webhook receiver.
