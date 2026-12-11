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
  blob?: Blob;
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
  transient?: boolean;
  id: string;
  title: string;
  updatedAt?: string;
  /** Supply 0 for a known empty chat; omit for unloaded history. */
  messageCount?: number;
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
    };
/** Host-owned view data. Messages are supplied for their conversation IDs. */
export type ModelEffort = "low" | "medium" | "high";
export interface ChatData {
  effort?: ModelEffort;
  historyLoading?: boolean;
  historyError?: string;
  files?: Attachment[];
  usage?: {
    alert: number | null;
    policy?: {
      monthlyTokens: number;
      messagesPerHour: number;
      monthlyUsd?: number | null;
    };
    user?: { tokens: number };
    company?: { usd: number };
    messages?: { used: number; limit: number; resetsAt: string };
    window?: {
      usedTokens: number;
      remainingTokens: number;
      limit: number;
      hours: number;
      resetsAt: string | null;
    };
  };
  conversations?: Conversation[];
  messages?: ChatMessage[];
  activeConversationId?: string;
  loading?: boolean;
  error?: string;
  generating?: boolean;
  /** What the running answer is doing now (reading a file, a short note from the model). */
  progress?: string;
  historyCursor?: string;
  messageCursor?: string;
}
export interface MessageActionContext {
  signal: AbortSignal;
  emit: (event: ChatEvent) => void;
}
export interface ChatActions {
  setEffort?: (effort: ModelEffort) => void;
  refreshHistory?: () => Promise<void>;
  removeFile?: (id: string) => Promise<void>;
  backToHome?: () => void | Promise<void>;
  logout?: () => Promise<void>;
  refreshUsage?: () => Promise<void>;
  send?: (
    payload: SendMessagePayload,
    context: MessageActionContext,
  ) =>
    | void
    | ChatMessage
    | ChatMessage[]
    | Promise<void | ChatMessage | ChatMessage[]>;
  retry?: (
    payload: SendMessagePayload,
    context: MessageActionContext,
  ) =>
    | void
    | ChatMessage
    | ChatMessage[]
    | Promise<void | ChatMessage | ChatMessage[]>;
  stop?: (conversationId: string) => void | Promise<void>;
  selectConversation?: (
    conversationId: string,
  ) => void | ChatMessage[] | Promise<void | ChatMessage[]>;
  createConversation?: (title: string) => Conversation | Promise<Conversation>;
  renameConversation?: (id: string, title: string) => void | Promise<void>;
  deleteConversation?: (id: string) => void | Promise<void>;
  loadMoreConversations?: (
    cursor: string,
  ) => Page<Conversation> | Promise<Page<Conversation>>;
  loadEarlierMessages?: (
    conversationId: string,
    cursor: string,
  ) => Page<ChatMessage> | Promise<Page<ChatMessage>>;
  upload?: UploadHandler;
}
export type UploadHandler = (
  file: File,
  signal: AbortSignal,
  progress: (percent: number) => void,
) => Promise<Pick<Attachment, "id" | "url">>;
export interface ChatConfig {
  data?: ChatData;
  actions?: ChatActions;
  /** Opt-in local optimistic messages for demos. Host data is authoritative by default. */
  optimistic?: boolean;
  conversationTitle?:
    | false
    | ((context: {
        conversation: Conversation;
        firstMessage: ChatMessage;
        signal: AbortSignal;
      }) => string | Promise<string>);
  maxFileSize?: number;
  allowedMimeTypes?: string[];
}
export interface ChatColors {
  background: string;
  surface: string;
  buttonText: string;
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
  borderless?: boolean;
  headerHeight?: string;
  chrome?: {
    background: string;
    text: string;
    muted?: string;
    border?: string;
    activeBackground?: string;
    activeText?: string;
  };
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
export interface WidgetOptions extends ChatConfig {
  appearance?: AppearanceConfig;
  branding?: BrandingConfig;
  language?: LanguageCode;
  translations?: TranslationOverrides;
  filePreview?: FilePreviewOptions;
  engine?: import("../core/ChatEngine").ChatEngine;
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
  /** Host supplies file bytes; SDK never fetches attachment URLs. */
  loadFile?: (attachment: Attachment, signal: AbortSignal) => Promise<Blob>;
  /** Return true if the custom renderer handled this format; false uses built-in viewers. */
  render?: (context: {
    attachment: Attachment;
    blob: Blob;
    container: HTMLElement;
    signal: AbortSignal;
  }) => Promise<boolean> | boolean;
}
