# Chat UI SDK

A data-driven TypeScript chat UI, native Web Component and optional React adapter inspired by AionUi. **The application supplies messages/history and handles every service call. The SDK accepts no API keys, authentication headers, backend URLs, endpoints, sockets or webhook configuration.**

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
