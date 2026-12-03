# Architecture: host-owned data, network-free UI

Version 0.3 changes the earlier connector architecture at the user's request. The SDK accepts data and callbacks. It contains no backend client, credential configuration, fetch-based file downloader, HTTP/SSE/WebSocket connector or webhook receiver.

## Layers

- types: ChatData, ChatActions, messages/conversations/attachments and UI options.
- core: framework-free display state, event data application, drafts, cancellation, upload callback progress, clipboard and local topic suggestions. Host data is authoritative by default.
- components: browser-native renderer, sanitized markdown and File/Blob viewers. Asset URLs can be displayed by normal browser elements; private attachment bytes come from the host.
- Web Component / React adapter: update data/actions/language/branding without page reload. No engine is required in the public widget options; an internal controller is managed automatically.
- testing/playground: explicitly opt-in in-memory callbacks and developer controls. They are not production service adapters.

Send/stop/switch/rename/delete/upload are UI intents. Application callbacks implement persistence and service calls and return/push resulting data. Replaced callbacks abort obsolete contexts; stable IDs and generation guards reject late event data. File previews never fetch private URLs; the host returns bytes. Owned object URLs are tracked until disposal without revoking host-owned URLs.

Runtime guards reject credential and connection fields even from untyped JavaScript. TypeScript exports omit BackendConfig/BackendClient/transports/updateBackend. Callback closures belong to the host; a secret placed in frontend host code is still inspectable. Long-lived provider keys stay server-side.

## AionUi investigation and attribution

Reference commit e108b6b56b1a6eb99a00904878d0582f657b2908. Inspected SendBox/index.tsx and sendbox.css, file upload/paste hooks and PasteService, utils/ui/clipboard.ts, utils/chat/messageHistory.ts, Messages/MessageList.tsx and MessageText.tsx, ChatHistory and responsive layout. Arco, IPC, filesystem paths, agent internals, backend protocols and internal contexts were excluded. All SDK code, styles and vector/text marks were written independently; no AionUi implementation or CSS was copied. NOTICE lists reference paths and LICENSE retains Apache-2.0.

## Packaging and host

ES2019 ESM/CJS, declarations, maps, scoped SCSS and optional React peer. Rendering libraries are bundled in lazy chunks; only React is external for its adapter. Physical subpaths support Webpack 4. PDF.js Node-only import.meta is normalized for older parser compatibility. The Nuxt 2 host imports the installed package in mounted; config controls are confined to the standalone playground. No SDK artifacts are copied into host static/.
