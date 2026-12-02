# Chat UI SDK

A TypeScript chat engine, native browser UI, Web Component and optional React adapter inspired by AionUi. No Electron, Arco, AI provider or backend engine dependency. Apache-2.0. All implementation is newly written; see [NOTICE](NOTICE) and [ARCHITECTURE.md](ARCHITECTURE.md).

## Develop

```sh
npm ci
npm run dev -- --port 5184
npm run typecheck
npm run lint
npm test
npm run test:e2e
npm run build
npm run pack:sdk
```

Playground: http://localhost:5184. Default mode is a dedicated in-memory mock backend with streaming and upload simulation. Backend configuration supports HTTP/SSE/WebSocket, token and endpoint selection. Tokens remain in component memory and are never logged or stored. The transport selector changes only after Apply configuration.

## Install

```sh
npm install ./your-scope-chat-ui-0.2.0.tgz
# React hosts also install their own React / React DOM.
```

Temporary package name: `@your-scope/chat-ui`. Not published. Exports: root (UI + core), `/core` (framework independent), `/react` (optional React peer) and `/style.css`. ESM/CJS, declarations and source maps are packed. React is externalized. Jotai 2.10.3 is only a playground dependency.

## Quick start and configuration

```ts
import {
  ChatEngine,
  BackendClient,
  HttpTransport,
} from "@your-scope/chat-ui/core";
import { registerChatWidget } from "@your-scope/chat-ui";
const client = new BackendClient({
  api: {
    baseUrl: location.origin,
    tokenProvider: () => hostAuth.getAccessToken(),
    headers: { "X-App-ID": "my-app" },
  },
  endpoints: {
    sendMessage: "/chat/send",
    upload: "/files/upload",
    history: "/chat/history",
    conversations: "/chat/conversations",
    sse: "/chat/stream",
  },
  timeout: 30000,
  retry: { attempts: 2, delayMs: 500 },
  parseEvents: mapBackendEvents,
  parseUpload: mapUploadedFile,
  parseHistory: mapHistoryPage,
  parseConversations: mapConversationPage,
  parseConversation: mapConversation,
});
const engine = new ChatEngine({
  transport: new HttpTransport(client),
  history: client.history(),
  upload: client.upload,
  maxFileSize: 20 * 1024 * 1024,
  allowedMimeTypes: ["image/*", "application/pdf", "text/plain"],
});
registerChatWidget();
const widget = document.createElement("chat-widget");
widget.style.cssText = "display:block;height:80vh";
widget.options = { engine, theme: "light" };
document.querySelector("#chat").append(widget);
await engine.initialize();
// On teardown: widget.remove(); engine.dispose();
```

`hostAuth` and mapping functions belong to your application. Parsers accept unknown data and must return the documented types; validate with your backend schema. No default response parser assumes an AI provider format. See `packages/chat-ui/src/types/index.ts` for complete typed API and `examples/shared/config.ts` for normalized-contract mappings.

## Architecture and API

Core → transport contracts → native UI → Web Component/React adapter. UI uses native HTML and scoped SCSS. Core import is SSR safe and has no framework dependency. Browser modules defer DOM access until mount/registration.

`ChatEngine`: initialize, create, select(id), send, stop, retry(messageId), delete(id), addFiles(files), removeAttachment(id), uploadAttachment(id), moreMessages, dispose. `draft` holds text and attachments for activeId. `messages.list(id)` returns normalized messages. `changes.subscribe` observes state; `events.subscribe` observes transport and upload events. Subscriptions return unsubscribe callbacks. `notify()` updates the UI after host draft changes. History rename/list methods require notify after completion if called directly.

Messages have stable IDs, conversationId, role (user/assistant/system), content, createdAt (ISO), attachments, optional metadata/error and status (pending/streaming/completed/failed/cancelled). Events: message.created/delta/completed/failed/cancelled, conversation.updated, attachment.uploaded/failed, connection.status. Streaming delta names both conversationId and messageId. Transport completion must terminate sendMessage; HTTP resolves after its response, SSE at stream end, WebSocket on the completion event. Server must use the reserved assistantMessageId or map its ID in a parser.

## HTTP / history

POST send receives SendMessagePayload with requestId, conversationId, userMessageId, assistantMessageId, content and wire attachments. Automatic send retries retain Idempotency-Key; server must deduplicate it. GET conversations/history use cursor and conversationId query parameters. Conversation create is POST, rename PATCH /:id, delete DELETE /:id. Custom HistoryProvider can replace this URL convention entirely. Pages return `{items,cursor?}`; undefined cursor means done. Drafts stay in memory per conversation; refresh persistence belongs to the host.

## Automatic conversation titles

On the first user message in an untitled conversation, the engine extracts a short topic and persists it through `HistoryProvider.rename`. Header and sidebar update together. File-only messages use attachment names. Later messages and retries leave the title unchanged; manual names are preserved, including when a slow title operation is in flight. Saving a title can fail independently of sending the message.

Default naming is local and extractive, with no AI service call. For semantic summarization, let your backend supply a short title:

```ts
const engine = new ChatEngine({
  transport,
  history,
  conversationTitle: async ({ conversation, firstMessage, signal }) => {
    return hostBackend.summarizeConversationTitle({
      conversationId: conversation.id,
      content: firstMessage.content,
      signal,
    });
  },
});
// conversationTitle: false disables automatic naming.
```

The callback receives the first message and conversation plus an AbortSignal (cancelled on deletion/disposal). A failed or blank summarizer falls back to the local topic. Generated titles are normalized to a single line and capped at 64 characters. The SDK sends no content to an external AI provider by default.

## SSE

Use `new SseTransport(client)` in place of HTTP. The configurable SSE endpoint receives an HTTP POST and returns `text/event-stream`. The fetch stream parser handles UTF-8 chunks, CRLF, comments and multiline data. Each JSON data record goes through parseEvents. Transport is unidirectional on the response; it does not treat EventSource as a sending channel. AbortController cancels generation; configure backend cancellation propagation too. No automatic stream replay after partial tokens.

## WebSocket

```ts
const transport = new WebSocketTransport({
  url: hostConfig.webSocketUrl,
  parse: mapSocketEvents,
  serialize: (payload) => ({ type: "message.send", ...payload }),
  reconnect: { attempts: 3, delayMs: 1000 },
  timeout: 120000,
  authenticate: (socket) => hostAuth.authenticateSocket(socket),
});
```

Browsers cannot set arbitrary WebSocket Authorization headers. Prefer secure same-site HttpOnly cookies or short-lived authentication messages. Do not put long-lived tokens in query strings or protocols. URL must use ws/wss; no API token is forwarded automatically. Disconnect rejects in-flight requests; reconnect restores the connection but does not replay a partially received answer. stopMessage sends `{type:'message.stop',conversationId}`. Backend must implement the stop protocol.

## Custom transport

`CustomTransport(async (payload, signal, emit)=>{ ... })` accepts optional lifecycle callbacks. Or implement ChatTransport with connect, disconnect, sendMessage(payload,signal), stopMessage and subscribe. Honor abort, emit normalized events and resolve only after completion. Upload/history callbacks are independent of chat transport.

## Upload and clipboard

Multiple files, paste image, mixed text/image paste, drag/drop, previews, removal and retry are supported. Selected files remain local until Send; File and previewUrl fields are stripped before sending JSON. Multipart upload uses the configurable endpoint and parseUpload. Fetch upload progress reports start/completion (0/100); provide UploadHandler to report measured byte progress if needed. Failed files remain in the draft and have a retry action. Default limit 20 MiB; MIME validation is client convenience and must also run server-side. Previews use object URLs for raster images, never base64, and are revoked on removal/disposal. Files are not rendered as executable HTML/SVG.

Copy uses navigator.clipboard then a temporary textarea fallback; denial is surfaced in the widget with manual-copy guidance. Plain text paste preserves native textarea selection; mixed clipboard files are processed in the composer only. Clipboard requires browser permissions and usually a secure context.

## Live project configuration, branding and language

```tsx
<ChatWidget
  engine={engine}
  language={appLanguage} // en, vi, zh-CN, etc. Updates on every prop change.
  backend={backendConfig} // Replace the config object when the app changes endpoints/auth.
  branding={{
    name: "Esti-mate Chat",
    logoUrl: "/assets/company-logo.svg",
    logoAlt: "Esti-mate",
    assistantName: "Esti-mate Assistant",
    welcomeTitle: "How can we help?",
    welcomeDescription: "Ask about your project or share a drawing.",
    footerText: "Review estimates before use.",
  }}
  appearance={{
    colors: { primary: "#526b43", primarySoft: "#f0f5e9" },
    dark: { primary: "#b5d98e", background: "#152019", text: "#eff6ec" },
    fontFamily: "Arial, sans-serif",
    borderRadius: "20px",
    sidebarWidth: "270px",
  }}
/>
```

React props update the existing engine without a page reload. Chat/drafts/selected files survive UI changes. In plain JavaScript use the mounted handle or custom-element properties:

```ts
await widget.updateOptions({ language: "vi", branding: { name: "Project B" } });
widget.language = "ja";
widget.branding = { name: "Support Desk", logoUrl: "/support-logo.svg" };
widget.appearance = { colors: { primary: "#6c45c9" } };
widget.backend = nextBackendConfig;
// For a direct mount: await handle.updateOptions({...});
// For Core only: await engine.updateBackend(nextBackendConfig);
```

For Vue 2/3, watch the host's language/config props and assign these widget properties; `examples/vue2/Chat.vue` and `examples/vue3/Chat.vue` include watchers. JavaScript variables are not globally observed: React rerenders, Vue watchers, property assignment, or updateOptions explicitly apply changes. For React use immutable config/branding/appearance objects, not in-place nested mutation.

`languages` and `catalogs` are exported from the root and `/i18n`. Supported language keys: en, zh-CN, es, hi, ar, fr, bn, pt, ru, ur, id, de, ja, ha, tr, ko, it, fa, th, vi. Arabic, Urdu and Persian use RTL. Labels, placeholders, timestamps, message actions, SDK-owned errors and preview modal controls follow the selected language. User messages, backend diagnostics, conversation topics and custom brand text remain application data and are not automatically translated.

Override individual labels per project, with built-in translations as fallback:

```ts
await widget.updateOptions({
  language: "vi",
  translations: {
    vi: { sendMessage: "Gửi yêu cầu", emptyTitle: "Bạn cần hỗ trợ gì?" },
  },
});
```

Appearance tokens: background, surface, text, muted, border, primary, primarySoft and error. `colors` applies to both themes; `light` and `dark` override it per theme. Logo URLs use relative assets or http(s); raw HTML/SVG markup is not inserted. `branding` also supports userName, assistantAvatarUrl, sidebarText and showFooter. Project identity changes do not rename conversations that already have their own topic.

`BackendConnectionConfig` extends BackendConfig with `transport:{type:'http'}`, `{type:'sse'}` or `{type:'websocket',url,parse,...WebSocketOptions}`. Pass a complete replacement, including your parsers and current authentication; old credentials are not silently carried to a different domain. SDK validates a replacement before disconnecting the current connection. It cancels active generations, ignores stale responses, reconnects, reloads history and retains drafts keyed by conversation ID. Switching to a different project/account should use its own engine to keep data isolated. Low-level `engine.updateConfig` accepts replacement transport/history/upload callbacks too.

For webhook-driven systems use a backend receiver and event bridge. With SSE, `endpoints.webhookEvents` configures a backend bridge accepting the chat POST and returning normalized forwarded events. WebSocket bridges use transport.url. These URLs update live just like the API endpoints; the SDK does not expose a browser webhook receiver. Backend signature verification and deduplication remain server responsibilities.

Developer controls (language/transport/project appearance) belong only to the standalone playground. Imported widgets and the Nuxt integration route render chat only; project configuration is supplied in code.

## Nuxt 2 direct package installation

The sample host uses a normal package.json dependency and yarn.lock entry, not copied SDK assets:

```sh
yarn add @your-scope/chat-ui@file:../chat-ui-sdk/artifacts/your-scope-chat-ui-0.2.0.tgz
```

Add `@your-scope/chat-ui` to build.transpile, then import it after mounted. Physical subpath entry files support Webpack 4 in addition to the modern exports map. `/testing` exports createMockEngine as an explicit opt-in demo backend. Third-party rendering libraries are bundled into lazy chunks, so consumers do not install them separately; their licenses ship with the SDK.

## File preview modal

Click an attachment in the composer or sent message to open the same accessible modal. Escape, close button and backdrop dismiss it; focus returns to the opener. Download always uses the original file.

| Format                                                   | Viewer                                                                     |
| -------------------------------------------------------- | -------------------------------------------------------------------------- |
| PNG/JPEG/GIF/WebP/AVIF/BMP/ICO                           | Contained image                                                            |
| PDF                                                      | PDF.js canvas, page navigation and zoom; works without browser PDF plugin  |
| DOCX                                                     | Local Mammoth conversion with sanitized text, headings, lists and tables   |
| XLSX                                                     | Local worksheet selector and text-only table (max 1,000 rows × 50 columns) |
| TXT/Markdown/JSON/CSV/TSV/XML/HTML/SVG/source code       | Escaped text (first 1 MiB), no script execution                            |
| Audio/video                                              | Native player when the browser supports the codec                          |
| Legacy DOC/XLS, PPT/PPTX, archives, other binary formats | File info and Download; custom renderer hook available                     |

Preview libraries load only when their format is opened. Office viewers show document contents rather than exact printed layouts. Default preview size limit is 20 MiB. Closing aborts downloads and revokes temporary URLs. Remote attachments need CORS or a same-origin endpoint. No chat credentials are automatically forwarded to attachment URLs.

```ts
mountChatWidget(host, {
  engine,
  filePreview: {
    maxBytes: 20 * 1024 * 1024,
    loadFile: (attachment, signal) => hostFiles.download(attachment.id, signal),
    render: async ({ attachment, blob, container, signal }) => {
      // Optional: implement your own viewer; return false to use the built-in one.
      return false;
    },
  },
});
```

PDF.js (Apache-2.0), Mammoth (BSD-2-Clause), read-excel-file (MIT) and their notices are included in THIRD_PARTY_LICENSES.txt. The DOCX converter's output is explicitly sanitized because [Mammoth does not sanitize documents itself](https://github.com/mwilliamson/mammoth.js#security).

## Framework integration

See [examples](examples/README.md): React, Vue 2/3, Nuxt 2/3, Next App/Pages, Vanilla. React adapter uses effect/ref APIs and does not require Jotai. Registration is explicit: importing the package has no global custom-element registration side effect. Native mounted widget options are JS properties (not JSON attributes). Next and Nuxt DOM mounting happens only on the client.

## Styling and toolbar

Shadow DOM is default. Override `.chat-sdk` CSS variables through widget toolbar setup or use `mountChatWidget(host,{engine,shadow:false})` with separately imported style.css for scoped light DOM overrides. Variables include --chat-bg, --chat-surface, --chat-text, --chat-muted, --chat-border, --chat-accent, --chat-accent-soft and --chat-error. Set `theme:'dark'` or use the built-in theme control. `toolbar(container,engine)` appends custom native controls. `disabled:true` disables composer actions. Provide a container height (e.g. 80vh); widget has a 420px minimum.

## Security

Markdown passes through DOMPurify with raw media/forms/styles removed. Links and attachment URLs are restricted to http/https; local raster previews can use blob URLs. No backend HTML is inserted without sanitization. API URLs must stay on baseUrl origin and fetch rejects redirects, preventing credential forwarding. Token provider executes per request. All browser tokens are inspectable; keep long-lived secrets behind a backend proxy. HTTPS and correct CORS allowlists are backend responsibilities. Same-origin cookies use fetch same-origin credentials; cross-origin cookies are intentionally not enabled by default. Never log authorization values. Webhook signature validation, retries and deduplication happen on the backend before bridging to SSE/WebSocket.

## Troubleshooting

- Empty UI: initialize engine, assign widget.options and provide height.
- History failure: configure all three parsers and history/conversation endpoints or provide callbacks.
- No streaming: check Content-Type and proxy buffering, and keep assistant IDs consistent.
- Upload failure: configure upload parser and validate CORS, MIME, size server limits.
- Nuxt 2: transpile `@your-scope/chat-ui` in nuxt.config.js. Physical entry files support Webpack 4 without copying SDK build files into static/.
- React StrictMode: create/dispose engines inside an effect; do not reuse a disposed engine.

See [COMPATIBILITY.md](COMPATIBILITY.md) and [REPORT.md](REPORT.md) for actual verification and remaining limitations.
