import type { LanguageCode, TranslationOverrides } from "../i18n";
export type MessageStatus =
  | "pending"
  | "streaming"
  | "completed"
  | "failed"
  | "cancelled";
export interface Attachment {
  id: string;
  name: string;
  type: string;
  size: number;
  url?: string;
  previewUrl?: string;
  file?: File;
  status: "pending" | "uploading" | "uploaded" | "failed";
  progress: number;
  error?: string;
}
export interface ChatMessage {
  id: string;
  conversationId: string;
  role: "user" | "assistant" | "system";
  content: string;
  status: MessageStatus;
  createdAt: string;
  attachments: Attachment[];
  metadata?: Record<string, unknown>;
  error?: string;
}
export interface Conversation {
  id: string;
  title: string;
  updatedAt: string;
}
export interface Page<T> {
  items: T[];
  cursor?: string;
}
export interface HistoryProvider {
  list(cursor?: string): Promise<Page<Conversation>>;
  load(id: string, cursor?: string): Promise<Page<ChatMessage>>;
  create(title: string): Promise<Conversation>;
  rename(id: string, title: string): Promise<void>;
  delete(id: string): Promise<void>;
}
export interface SendMessagePayload {
  requestId: string;
  conversationId: string;
  userMessageId: string;
  assistantMessageId: string;
  content: string;
  attachments: Attachment[];
}
export type ChatEvent =
  | { type: "message.created"; message: ChatMessage }
  | {
      type: "message.delta";
      conversationId: string;
      messageId: string;
      delta: string;
    }
  | {
      type: "message.completed" | "message.cancelled";
      conversationId: string;
      messageId: string;
    }
  | {
      type: "message.failed";
      conversationId: string;
      messageId: string;
      error: string;
    }
  | { type: "conversation.updated"; conversation: Conversation }
  | {
      type: "attachment.uploaded" | "attachment.failed";
      attachment: Attachment;
    }
  | {
      type: "connection.status";
      status: "connecting" | "connected" | "disconnected";
    };
export interface ChatTransport {
  connect(): Promise<void>;
  disconnect(): void;
  sendMessage(payload: SendMessagePayload, signal: AbortSignal): Promise<void>;
  stopMessage?(conversationId: string): Promise<void>;
  subscribe(listener: (event: ChatEvent) => void): () => void;
}
export interface BackendConfig {
  api: {
    baseUrl: string;
    apiKey?: string;
    tokenProvider?: () => string | Promise<string>;
    headers?: Record<string, string>;
  };
  endpoints: {
    sendMessage: string;
    upload?: string;
    history?: string;
    conversations?: string;
    sse?: string;
    /** Backend event bridge, never a browser webhook receiver. */
    webhookEvents?: string;
  };
  timeout?: number;
  retry?: { attempts: number; delayMs: number };
  parseEvents?: (data: unknown, payload: SendMessagePayload) => ChatEvent[];
  parseUpload?: (data: unknown, file: File) => Pick<Attachment, "id" | "url">;
  parseHistory?: (data: unknown) => Page<ChatMessage>;
  parseConversations?: (data: unknown) => Page<Conversation>;
  parseConversation?: (data: unknown) => Conversation;
}
export type UploadHandler = (
  file: File,
  signal: AbortSignal,
  progress: (percent: number) => void,
) => Promise<Pick<Attachment, "id" | "url">>;
export interface ChatConfig {
  /** Defaults to a local extractive topic. Set false to disable or supply a backend summarizer. */
  conversationTitle?:
    | false
    | ((context: {
        conversation: Conversation;
        firstMessage: ChatMessage;
        signal: AbortSignal;
      }) => string | Promise<string>);
  transport: ChatTransport;
  history: HistoryProvider;
  upload?: UploadHandler;
  maxFileSize?: number;
  allowedMimeTypes?: string[];
}
export type BackendConnectionConfig = BackendConfig & {
  transport?:
    | { type: "http" | "sse" }
    | ({
        type: "websocket";
      } & import("../transport/WebSocketTransport").WebSocketOptions);
};
export interface ChatColors {
  background: string;
  surface: string;
  text: string;
  muted: string;
  border: string;
  primary: string;
  primarySoft: string;
  error: string;
}
export interface AppearanceConfig {
  colors?: Partial<ChatColors>;
  light?: Partial<ChatColors>;
  dark?: Partial<ChatColors>;
  fontFamily?: string;
  borderRadius?: string;
  sidebarWidth?: string;
}
export interface BrandingConfig {
  name?: string;
  logoUrl?: string;
  logoAlt?: string;
  assistantName?: string;
  assistantAvatarUrl?: string;
  userName?: string;
  welcomeTitle?: string;
  welcomeDescription?: string;
  footerText?: string;
  sidebarText?: string;
  showFooter?: boolean;
}
export interface WidgetOptions {
  appearance?: AppearanceConfig;
  branding?: BrandingConfig;
  language?: LanguageCode;
  translations?: TranslationOverrides;
  backend?: BackendConnectionConfig;
  filePreview?: FilePreviewOptions;
  engine: import("../core/ChatEngine").ChatEngine;
  shadow?: boolean;
  theme?: "light" | "dark";
  title?: string;
  disabled?: boolean;
  toolbar?: (
    container: HTMLElement,
    engine: import("../core/ChatEngine").ChatEngine,
  ) => void;
  onError?: (error: Error) => void;
}

export interface FilePreviewOptions {
  maxBytes?: number;
  /** Host callback for authenticated downloads. No chat token is forwarded automatically. */
  loadFile?: (attachment: Attachment, signal: AbortSignal) => Promise<Blob>;
  /** Return true if the custom renderer handled this format; false uses built-in viewers. */
  render?: (context: {
    attachment: Attachment;
    blob: Blob;
    container: HTMLElement;
    signal: AbortSignal;
  }) => Promise<boolean> | boolean;
}
