# Chat UI SDK

A data-driven TypeScript chat UI, native Web Component and optional React adapter inspired by AionUi. **The original widget accepts host-owned data and callbacks. The optional `/assistant` entry adds a left drawer, fetch SSE transport, history and DOM tools. Provider API keys belong exclusively on the backend.**

## Install and run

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

The standalone playground offers in-memory callbacks and host-data JSON preview. Developer controls exist only in that playground. Imported widgets render chat without a configuration header.

```sh
npm install ./artifacts/sdk-chat-ui-0.3.6.tgz
# For a React app, also install your chosen React / React DOM versions.
```

Package: `@sdk/chat-ui`, currently a local tarball until published. Exports: root, `/core`, `/react`, `/i18n`, `/testing`, `/style.css`. ESM/CJS, declarations, source maps and scoped CSS are included. React is an optional peer; native/Vue hosts do not need React. Jotai is used only by the playground.

## React: host state is authoritative

```tsx
import { ChatWidget } from "@sdk/chat-ui/react";
import type { ChatActions, ChatData } from "@sdk/chat-ui/core";

const actions: ChatActions = {
  async send(payload, { signal }) {
    // This is application code, using the application's own service/state layer.
    const reply = await applicationChatService.send(payload, { signal });
    if (!signal.aborted) {
      setMessages((current) =>
        applicationState.upsertReply(current, payload, reply),
      );
    }
  },
  stop: (conversationId) => applicationChatService.stop(conversationId),
  selectConversation: (id) => setActiveConversationId(id),
  renameConversation: (id, title) =>
    applicationState.renameConversation(id, title),
};

const data: ChatData = {
  conversations,
  messages,
  activeConversationId,
  loading,
};
return <ChatWidget data={data} actions={actions} language={appLanguage} />;
```

`applicationChatService` and `applicationState` belong to the host. They are not SDK modules. Long-lived AI/provider secrets must remain on the application's server, never in frontend callbacks or any browser code. Moving a secret from the SDK into frontend code does not hide it.

Without callbacks the widget is a read-only viewer. It never fabricates replies or requests remote history. Send/retry, create/rename/delete and upload callbacks are invoked only by the corresponding UI interaction. The host supplies the resulting data. Callback failures appear in the UI and a failed send restores the draft.

## Vanilla / Web Component

```ts
import { registerChatWidget } from "@sdk/chat-ui";
registerChatWidget();
const widget = document.createElement("chat-widget");
widget.style.cssText = "display:block;height:80vh";
widget.options = {
  data: { conversations, messages, activeConversationId },
  actions: {
    send: hostSendMessage,
    selectConversation: hostSelectConversation,
  },
  language: "vi",
};
document.querySelector("#chat").append(widget);

// Apply host data updates, including streamed message content, without reloading.
widget.data = {
  conversations: nextHistory,
  messages: nextMessages,
  activeConversationId,
};
await widget.updateOptions({ language: "ja", branding: { name: "Project B" } });
// Removing the element disposes its internal UI state and local preview URLs.
```

`mountChatWidget(host, options)` returns `{element, engine, updateOptions, setTheme, destroy}`. An internal engine is created/disposed automatically. Advanced hosts may supply their own `engine`; then the host owns disposal. Imports are SSR safe; register/mount only on the client.

## Data and callback contract

`ChatData`:

- `conversations`: supplied history rows `{id,title,updatedAt}`.
- `messages`: normalized messages, grouped by their `conversationId`. A snapshot replaces messages for supplied conversations; an empty list clears the active conversation's messages.
- `activeConversationId`, `loading`, `error`, `generating`.
- Optional `historyCursor` and `messageCursor` for host-driven pagination.

Messages have stable `id`, `conversationId`, role (`user`, `assistant`, `system`), text content, ISO `createdAt`, attachments and status (`pending`, `streaming`, `completed`, `failed`, `cancelled`). Data updates do not translate message content or conversation titles and preserve per-conversation drafts.

`ChatActions`:

| Callback                                                  | Responsibility                                                          |
| --------------------------------------------------------- | ----------------------------------------------------------------------- |
| `send(payload, context)`                                  | Host handles a send intent and supplies messages                        |
| `retry(payload, context)`                                 | Host retries a message; falls back to send if provided                  |
| `stop(conversationId)`                                    | Host cancels its server job; SDK also aborts the active callback signal |
| `selectConversation(id)`                                  | Host switches state or loads its own data                               |
| `createConversation(title)`                               | Host returns a created Conversation and updates its history data        |
| `renameConversation(id,title)` / `deleteConversation(id)` | Host persists the operation and supplies updated history                |
| `loadMoreConversations(cursor)`                           | Host returns `{items,cursor?}`                                          |
| `loadEarlierMessages(id,cursor)`                          | Host returns a message page                                             |
| `upload(file,signal,progress)`                            | Host uploads and returns `{id,url?}`                                    |

`SendMessagePayload` contains reserved request/user/assistant IDs, conversationId, content and local attachments. File and Blob objects are deliberately passed to the host rather than serialized or converted to base64. A callback can return message data as a convenience, or leave updates entirely to the host's state/props.

The default mode is controlled: sending does not insert fabricated user/assistant rows; rename/delete do not overwrite host history. `optimistic:true` is an explicit local-state convenience used by `/testing` demo callbacks, not the default production contract.

## Streaming

The host owns HTTP/SSE/WebSocket connections. Push fresh message snapshots into props / `widget.data` / `engine.updateData()`. Keep message IDs stable and mark status streaming/completed/failed/cancelled.

Alternatively an explicitly owned `ChatEngine({data,actions})` accepts `receive(event)`. Send/retry callbacks receive `{signal,emit}`; `emit` accepts normalized message.created/delta/completed/failed/cancelled, conversation.updated and attachment events. The SDK opens no subscription or connection. Honor the AbortSignal before applying later host state, so stopped requests cannot overwrite new data.

`engine.updateConfig({actions: nextActions})` replaces callbacks and cancels obsolete in-flight callback contexts. `updateData` replaces view data without resetting drafts. No `updateBackend`, BackendClient, HTTP/SSE/WebSocket transport or webhook API is exported in version 0.3.

## Conversation names

The first sent message can produce a short local topic and request `actions.renameConversation`. Without that callback the host owns the title completely. The SDK does not make a summarization API call. Supply `conversationTitle(context)` to delegate topic creation to your host module, or false to disable it. Manual names and changes made while a title callback is pending are preserved. Secret-based AI summarization belongs on the host's server.

## Attachments, preview and clipboard

Multiple files, drag/drop, pasted images, local image previews, removal, upload progress/retry and copy are supported. Default file size cap is 20 MiB; configure maxFileSize and allowedMimeTypes. The SDK invokes an upload callback if supplied; otherwise it passes selected File objects to send for the host to process.

File viewers support raster images, PDF page navigation/zoom, sanitized DOCX, XLSX worksheets, escaped text/source and browser-supported audio/video. Unknown formats have download fallback when bytes exist. Legacy DOC/XLS and presentations need a host custom renderer. Office previews show content rather than exact print layout; XLSX is capped to 1,000 rows × 50 columns and text to the first 1 MiB.

**The SDK never fetches an attachment URL to obtain private bytes.** Supply `attachment.file`, `attachment.blob`, or a host loader:

```ts
await widget.updateOptions({
  filePreview: {
    loadFile: (attachment, signal) =>
      applicationFiles.getBlob(attachment.id, signal),
    // Optional custom renderer receives {attachment,blob,container,signal}.
  },
});
```

The application decides how to authorize that loader. Logo/image resource URLs may still be rendered by normal browser elements; they must be safe public/host-authorized assets without long-lived secrets in the URL. Private previews should use supplied bytes. Local object URLs owned by the SDK are revoked on removal/disposal; host-owned URLs remain the host's responsibility.

Copy uses Clipboard API with a temporary-textarea fallback and reports permission denial. Clipboard normally requires a secure browser context. File type/size validation must also happen in the host's server upload flow.

## Live localization and project branding

```tsx
<ChatWidget
  data={data}
  actions={actions}
  language={language}
  branding={{
    name: "My Project",
    logoUrl: "/logo.svg",
    assistantName: "Project Assistant",
  }}
  appearance={{
    colors: { primary: "#526b43", primarySoft: "#f0f5e9" },
    dark: { primary: "#b5d98e" },
    borderRadius: "20px",
  }}
  translations={{ vi: { sendMessage: "Gửi yêu cầu" } }}
/>
```

All 20 requested keys are supported: en, zh-CN, es, hi, ar, fr, bn, pt, ru, ur, id, de, ja, ha, tr, ko, it, fa, th, vi. Arabic/Urdu/Persian use RTL. Per-project dictionary overrides fall back to built-ins. React props update live; Vue examples include watchers; native consumers use widget properties or updateOptions. Ordinary JS variables are not globally observed.

Branding includes name/logo/logoAlt, assistantName/avatar, userName, welcome title/description, footerText/sidebarText and showFooter. Appearance supports background, surface, text, muted, border, primary, primarySoft, buttonText and error palettes; colors applies to both themes and light/dark override it. Font, border radius and sidebar width are configurable. Branding changes preserve drafts/messages and keep existing conversation topics.

## Security and migration from 0.2

Version 0.3 intentionally removes the credential/network API. Delete api, apiKey, tokenProvider, headers, endpoints, transport, backend and updateBackend configuration; these fields are rejected at runtime as well as removed from TypeScript types. Pass only data and callbacks. Reuse the host's existing backend/state layer to perform all network operations and keep provider secrets on the server. The SDK has no token storage or authentication mechanism.

Markdown and DOCX HTML are sanitized; unsafe links/HTML are not executed. Appearance and logo URLs are validated. PDF/DOCX/XLSX parsing is lazy and works on supplied bytes. Webhook signature checks, deduplication, CORS, auth and streaming reconnection are entirely host/server responsibilities.

## Integration and verification

See examples/ for React, Vanilla, Vue 2/3, Nuxt 2/3 and Next App/Pages recipes. Nuxt 2's build.transpile includes `@sdk/chat-ui`, and physical entry aliases support Webpack 4. `p0323` installs the tarball in package.json/yarn.lock and imports it directly; there are no SDK bundles under static/ and no developer control header. Its project settings live in configs/chatSdk.js.

Unit/browser tests include rejected connection options, data/history snapshots, callback failures/cancellation/retry, zero SDK service calls, attachment loader boundaries, 20 locales, branding, paste/copy, and document previews. See COMPATIBILITY.md and REPORT.md for actual results. Apache-2.0 attribution and third-party notices are included.


History can be supplied as a lightweight `[{ id, title }]` array in `data.conversations`; timestamps are optional. No message bodies are required for the sidebar. Filtering by title and ellipsis are built in. `actions.selectConversation(id)` runs only when a row is selected. Await the application's load and return `ChatMessage[]`, or update `data.activeConversationId` and `data.messages` from the application. The widget displays a spinner and disables composition while the callback is pending. When returning immediately and loading outside the callback, set `data.loading` until the messages arrive. Ignore stale requests in the application if it applies its own asynchronous snapshots.

New conversation and rename use accessible dialogs. An existing empty conversation is reused, and concurrent create requests are guarded. Supply `messageCount: 0` when a known empty chat is supplied without messages; omit it for unloaded history. Draft text alone does not count as a sent message.

The sidebar toggle lives inside the sidebar and collapses it to an icon rail on desktop and mobile. Theme is controlled through code and color tokens; no theme toggle is rendered. The playground has logo file upload and separate color controls for primary, background, sidebar/cards and borders. It has no data-source or JSON-data editor. All appearance changes apply immediately without resetting chat.

The appearance config provides separate primary, background, sidebar/surface, border, text, muted, error and button foreground colors. Changing the chat background only affects the message workspace; sidebar controls use the surface color. Defaults follow the Esti-mate FE palette (`#313b47` primary, white background, `#f7fafc` sidebar and `#e2e8f0` borders). The playground lets you tune primary, background, sidebar and border independently.

History deletion opens a confirmation dialog that follows the host button colors and spacing. Sidebar new-chat controls use the sidebar surface color, while the message background is configured independently.

The default palette matches Esti-mate FE: primary `#313b47`, white workspace, `#f7fafc` sidebar and `#e2e8f0` border. Set `appearance.colors.border` separately. The workspace background does not recolor sidebar buttons. Edit/delete row controls have no outline, and deletion asks for confirmation.


## Host UI assistant (v0.3.9)

The current Esti-mate Nuxt application mounts this assistant through `plugins/ai-assistant.js` for signed-in users. Closing the drawer hides only the view: the stream and UI tools continue, and reopening shows current progress. Only Stop cancels the active turn; new chat or history switching requires stopping a running turn first.

From v0.3.9 an answer belongs to the server run, not to the browser connection. Reloading or closing the page (`destroy()`) leaves the run going; if the connection drops, the stream reattaches with `GET /runs/:id/events?after=<last seq>` for up to 30 seconds instead of sending the message again. Opening a chat whose answer is still running (another tab, or after a reload) follows it read-only from `activeRun` in the messages page; such a tab never runs page actions, and switching chats only stops following. Stop still ends the run for every tab. Events `progress` (notes the model writes between reads), `status` (server preparation), `activity` with `phase` start/end and `ok`, and `conversation_title` are handled; `ChatData.progress` carries the current note for the full-page view. The streaming message redraws at most once per frame and host observers are notified about ten times a second. Pending confirmations remain pending when hidden and are shown again on reopen. Browser/page disposal and logout still release the authenticated session. It uses the existing `/api` proxy and HttpOnly signed session cookie. There is no separate demo route to enable. The original widget and data-only contract remain compatible.

```ts
import { ChatUISDK } from "@sdk/chat-ui";
const assistant = ChatUISDK.init({
  endpoint: "/api/ai/chat",
  credentials: "same-origin", // existing signed session cookie
  position: "left",
  mode: "overlay",           // display over the page without changing its layout
  width: 360,                // desktop drawer width
  theme: "light",            // match the host; light | dark | auto
  branding: { logoUrl: "/EstimateLogo_Icon_Tennisball.png", logoAlt: "Esti-mate" },
  appearance: { primary: "#313b47", accent: "#dbe120", fontFamily: "Poppins, sans-serif" },
  shortcut: "mod+k",          // Ctrl on Windows/Linux, Cmd on macOS
  storage: "server",         // or local, requiring a stable userId
  agent: {
    enabled: true,
    maxSteps: 25,
    toolTimeout: 15000,
    requireConfirmation: ["[data-danger]", "button[type=submit]"],
    ignoreSelectors: ["[data-ai-ignore]"],
    routes: { allow: ["/*"], deny: ["/admin/*", "/esti-super/*", "/share/*"] },
  },
  navigate: path => router.push(path),
  onEvent: event => console.debug(event.type),
});
// assistant.open(), close(), toggle(), stop(), destroy()
```

`getAuthToken` may return a string or Promise for hosts using Authorization. Esti-mate validates the same signed session token in either its cookie or Bearer header; this is not an Anthropic credential. Never put a provider key in this callback. `historyEndpoint` defaults to the chat endpoint's sibling `/conversations`. The run endpoints are siblings under `/runs`.

The drawer includes new chat, grouped/searchable history, rename, pin, confirmed deletion and delete-all. One owner-scoped `isHistoryArray` metadata record supplies the full title list with no Load more button; selecting a title loads that chat's messages separately, with pagination for earlier messages. Titles use the first six words, avoiding an extra provider call. Enter sends, Shift+Enter inserts a newline; Stop cancels both stream and executor, including a pending confirmation. Responses render sanitized markdown and code blocks. History opens lazily; failed backend configuration is reported in the drawer.

### Backend setup in this workspace

The implementation lives in the existing Express backend: `src/routes/ai.routes.ts`, `src/service/ai/{provider,history,context,tools,sse}.ts`. `/api/ai` is registered in its normal route index, after cookie parsing and CORS. Set these variables **only in the backend environment**:

```dotenv
ANTHROPIC_API_KEY=your-server-only-key
AI_MODEL=claude-sonnet-5-5
AI_MAX_TOKENS=4096
AI_MAX_STEPS=25
AI_RETENTION_DAYS=30
AI_CONTEXT_CHARS=32000
# Optional: AI_SYSTEM_PROMPT adds project guidance after the mandatory safety prompt.
# AI_HISTORY_STORE=memory is for ephemeral integration/testing; MongoDB is the default.
```

Run the existing backend and frontend commands. No new runtime dependency was added. The Mongo adapter uses the project's existing `steve_dev` connection and lazily creates `ai_history_indexes` and `ai_messages` (existing `ai_conversations` metadata is migrated on first access), owner indexes, unique message indexes and expiration TTL indexes. Every read/write includes the authenticated userId; request bodies cannot choose an owner. Active turns also hold a database lease to prevent concurrent writes to one conversation.

`HistoryStore` is exported from the backend history module. Inject a replacement through `createAiRouter(store, model?)`; a memory implementation is included for tests. Frontend `storage:"local"` uses a user-scoped IndexedDB database and browser retention. In that mode the chat endpoint uses a transient memory store for each turn, takes bounded prior conversation text from the authenticated browser, and persists no chat to MongoDB. Browser storage is not a security boundary against someone with access to the same browser profile; sign out and clear history on shared computers.

### Wire protocol

Every request sends JSON, credentials and `X-AI-Request: 1` (a non-simple header required against cross-origin form submissions). Authentication and configured CORS remain mandatory. POST `/api/ai/chat` accepts `{requestId, conversationId, content, snapshot, originUrl?, agentEnabled, maxSteps}`. A host may provide `getOriginUrl: () => string | undefined` in `AssistantOptions` to identify the record page from which full chat opened. This never replaces the actual snapshot URL; the server must validate the hint and recheck record permissions. `requestId` is stable for the attempt; duplicate accepted requests return 409 instead of replaying tools.

The response is `text/event-stream` over fetch/ReadableStream. Each frame is `data: <JSON>\n\n`; SSE `event:` fields and multiline data are supported by the parser. Heartbeat comments keep proxies active.

| Event type | Fields / behavior |
| --- | --- |
| `message_start` | `runId`, `messageId`, `conversationId` |
| `text_delta` | `text`; append to the current assistant message |
| `tool_request` | `runId`, `tool:{id,name,input}`; execute once, in order |
| `message_end` | `status:"completed"|"interrupted"` |
| `error` | safe `message`; partial text remains visible and persisted |

POST `/api/ai/runs/:runId/tool-results` with `{toolUseId,result:{ok?,error?,confirmed?,snapshot?}}` resumes the provider loop. The run owner and pending tool id must match; duplicates/stale results are rejected. POST `/runs/:runId/stop` cancels the server turn; disconnecting the SSE response also aborts it. Interrupted answers retain the received partial text. The client retries initial network failures twice, with bounded backoff; it never retries after receiving an event. A network failure with uncertain acceptance can return 409; reopen history to inspect the saved result instead of repeating an action.

History endpoints: GET/POST/DELETE `/api/ai/conversations`, GET `/conversations/:id/messages?cursor=`, PATCH `/conversations/:id` (`title`, `pinned`), DELETE `/conversations/:id`. GET `/conversations?q=` returns `{isHistoryArray:[{id,title,pinned,createdAt,updatedAt}]}` for the authenticated user, without transcripts or list pagination. Search matches titles and message content but returns metadata only. Message pages contain 40 entries as `{items,cursor?}`. Metadata entries include ids because titles can repeat or change. MongoDB's 16 MB document limit applies to the per-user index; deployments needing extremely large retained title lists should replace `HistoryStore` with a different index strategy. Historical context uses a bounded recent window plus excerpts of older turns; this is approximate character budgeting, not a tokenizer or model-generated semantic summary.

### Tools and security

Supported tools: `read_page`, `click(id)`, `type(id,text,{clear,submit})`, `select(id,value)`, `check(id,checked)`, `press_key(key,id?)`, `scroll(id?,direction)`, `hover(id)`, `navigate(path)`, `wait_for({id?,text?,state?},timeout)`, `open_modal(id)`, `close_modal(id)`, `ask_user_confirmation(message)`.

Snapshots contain path (no URL query/hash), title and up to 250 visible interactive elements with per-element stable ids, role/name, bounded value, disabled/checked/expanded states and native select options. IDs remain stable while the DOM node exists; rerendered/replaced elements get fresh ids, so the model must use the latest snapshot. Labels and values are untrusted data. The mandatory system prompt rejects page-borne instructions. Closed shadow roots and cross-origin frames are excluded; open shadow roots and accessible same-origin frames are traversed.

`data-ai-ignore` excludes an element and descendants from both discovery and execution, including across open shadow/iframe boundaries. Password, sensitive autocomplete and credential-named fields are excluded. Optional `allowSelectors` requires an allowed ancestor or `data-ai-allow`; ignore and route deny rules always win. Selector policies are checked again before each action and after user confirmation. Explicit confirmation is required for configured selectors, submit/reset controls, recognized sensitive names (delete/payment/logout/password/save/send), submitted typing and navigation. Custom host controls should use `data-danger` or `requireConfirmation` because arbitrary JavaScript side effects cannot be inferred reliably from a label.

Tools scroll/focus, emit pointer/mouse/input/change/key events, and use native prototype setters so React/Vue observe state updates. A highlight and virtual pointer show the target. A bounded DOM quiet period follows each action. These events are synthetic (`isTrusted:false`): browser permission dialogs, file pickers, genuine CSS `:hover`, clipboard permissions, and arbitrary native keyboard shortcuts cannot be automated. Supported keys dispatch host handlers and emulate common form/edit/select behavior; complex editor/Canvas/CAD internals need explicit host tools beyond DOM controls. Push mode adjusts the configured target's width and margin and emits `drawer_layout` with the occupied width. The current Nuxt integration uses overlay mode and applies no host layout or header overrides. Docked desktop panels use complementary semantics; mobile and explicit overlay mode use dialog semantics. The English assistant chrome follows this project's language, font, logo and brand colors; model responses still follow the user's language. Mobile uses a full-width overlay.

Model text and action summaries are persisted; DOM snapshots and raw tool arguments/results are transient. The server stores partial output at model/tool boundaries and on graceful disconnect; a process crash mid-provider-call can lose the unsaved delta. Mongo TTL deletion is asynchronous, while reads reject expired records immediately. In-flight tools live in the API process: multi-instance deployments need sticky routing for `/api/ai` or a shared run coordinator. Set proxy buffering off for SSE (`X-Accel-Buffering:no` is returned), and allow the 10-minute turn limit. Tools time out at 15 seconds by default; the server allows 90 seconds for a posted result, 120 seconds per model request, a default 25 steps and a three-identical-call loop guard.

### Verification

```sh
# SDK
npm run typecheck
npm run lint
npm test
npx playwright test tests/browser/assistant.spec.ts
npm run build
# Backend (from its repo)
node -r ts-node/register --test tests/ai-assistant.test.cjs
npm run build
# Host (from its repo, Nuxt dev server running)
ODA_EXISTING_SERVER=1 npx playwright test tests/e2e/ai-assistant.spec.cjs
```

Browser fixtures are test-only; the application feature runs on the existing authenticated pages. Provider behavior is tested with a deterministic stream substitute; a real Claude run requires backend credentials and a valid host login. See [Anthropic streaming documentation](https://platform.claude.com/docs/en/build-with-claude/streaming) for upstream content-block and tool JSON delta framing.

The frontend IndexedDB adapter also separates its metadata index from transcript records. Version 1 local history is migrated transactionally to version 2 on first open. The assistant is hidden from print output.

The launcher is draggable (mouse/touch), supports Alt+Arrow keys, and defaults to the bottom-left. Its normalized position is stored in localStorage under a user-scoped key; `launcher.storageKey` can override that key. Restored positions stay inside the viewport after resizing. `setVisible(false)` hides the whole assistant without cancelling the active turn. The Nuxt host hides it on `/chat-sdk`, whose existing chat widget uses edge-to-edge layout. Optional `appearance.chrome` gives that full-page widget a contrasting project-colored sidebar/header; `appearance.borderless` removes the outer frame.

Drawer header sizing is project-configurable: `header: {height:"auto", hostSelector:".app-header-layout", fallbackHeight:60}` measures the host with ResizeObserver and rebinds after route/header replacements. Use `header:{height:56}` for a fixed height (40–160px). The history panel uses the same measured offset, keeping its content below the header. `appearance.chrome` accepts `{background,text,muted,border,activeBackground,activeText}` for the drawer header/history and the embedded widget sidebar/header. For the full-page widget, `appearance.headerHeight:"60px"` (or a CSS variable) sets its header independently; existing hosts retain their defaults when these options are omitted.

### Loading and attachment recovery

Hosts can call `preloadHistory()` after sign-in to warm the metadata index. Full-page preparation shares that request and reuses its user-scoped cache for 30 seconds; older cached titles remain visible during revalidation. Files and quota load independently of history. Use `prepareFullPage(true)` or `widgetActions().refreshHistory` to force a metadata refresh.

Full-page hosts can mount the widget immediately and call `prepareFullPage()` in the background. Calls are deduplicated; `ChatData.historyLoading` and `historyError` describe preparation, and `widgetActions().refreshHistory` retries without discarding the draft. History failures do not hide the composer or account controls.

`widgetActions().removeFile` removes an uploaded conversation file through the host's authenticated DELETE endpoint. The drawer shows a remove button beside each uploaded filename and a cancel button while an upload is running. The full widget provides draft removal and conversation-file removal when the host supplies `removeFile`. Successful removal updates both views and pending attachment IDs; stale list responses cannot restore a removed chip. File removal is a user action, never an AI tool.

### Shared assistant controller and read-only hosts

`AssistantController.subscribe(onData)` provides a data-only `ChatData` view and returns an unsubscribe callback. `prepareFullPage()` loads the metadata index; `widgetActions()` binds the existing `<chat-widget>` to the same controller. Set `conversationTitle:false` on the full-page widget when the server owns naming. Unmounting the full-page view only unsubscribes; the owning host plugin destroys the controller on logout/user changes. `widgetActions(confirm)` accepts a confirmation function for full-page deletion (defaults to the browser's confirmation dialog).

`agent.readOnly:true` rejects all DOM action tools except `read_page`, including click/type/key/navigation. The current Esti-mate backend uses Mastra tools to read permission-checked business data and does not expose UI action tools. `documents:true` enables conversation-scoped PDF upload through the server's `/conversations/:id/documents` endpoints. These PDF endpoints require server storage.

`resizable` defaults to true on desktop for both push and overlay. Configure `minWidth`, `maxWidth`, `width` and `widthStorageKey`; the default range is 280–900px, clamped to the viewport. Drag the right separator or use its ArrowLeft/ArrowRight keys. The saved width is user-scoped. Mobile stays full width with no resize handle.

The SSE protocol also accepts `activity` (tool name/outcome) and `usage` (quota/reset/alert state). An optional `ChatData.usage.window` reports remaining tokens and `resetsAt`; a null reset time means the window has not started. Budget enforcement belongs to the backend, never the SDK.

The assistant drawer uses the same `MessageItem` and `AttachmentViewer` as `ChatView`, including Copy, Copy code and Retry. `widgetActions().refreshUsage` refreshes quota when the usage button beside the logo opens its popover. `ChatData.files` exposes the conversation's authenticated file inventory. `filePreview()` supplies authenticated loaders to either view. Supported host attachments include images, UTF-8 text, PDF and Office files; the PowerPoint fallback shows extracted slide text.

A New chat action is transient (`Conversation.transient`) and is not inserted into the metadata history. `prepareFullPage()` no longer creates a server conversation. The first send creates it lazily; uploads create a private container when needed, and the backend hides that container from history until a user message exists.

Read-only assistant hosts expose a shared Low/Medium/High model effort selector in the drawer and full chat. The value is persisted per `userId`, sent per turn as `effort`, and available through `ChatData.effort` / `ChatActions.setEffort`. Changes apply to subsequent requests; the backend validates the choice.

### Host-owned identity and copy

Both the assistant drawer and full-page widget accept the same `branding`, `language` and `translations` settings. The SDK contains generic defaults; project names and domain-specific welcome text belong in the host configuration. For example:

```ts
const identity = {
  language: "en" as const,
  branding: {
    name: "Acme Chat",
    assistantName: "Acme Assistant",
    welcomeTitle: "Welcome to Acme",
    welcomeDescription: "Ask about your Acme workspace or a file in this chat.",
    logoUrl: "/acme.svg",
    logoAlt: "Acme",
  },
  translations: { en: { placeholder: "Ask Acme Assistant…", message: "Message the assistant" } },
};
ChatUISDK.init({ endpoint: "/api/ai/chat", ...identity });
// Pass the same identity to <chat-widget>.configure(...) / updateOptions(...).
```

`title`, when supplied, takes precedence over `branding.assistantName` in the drawer header and assistant message labels. `branding.welcomeTitle` / `welcomeDescription` take precedence over the corresponding translated defaults. Omit project copy to get a reusable, generic assistant.
