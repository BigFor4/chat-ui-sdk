export interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: "streaming" | "completed" | "interrupted" | "failed";
  createdAt: string;
  actions?: string[];
  attachments?: import("../types").Attachment[];
}
export interface AssistantConversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  pinned?: boolean;
}
export interface AgentOptions {
  enabled?: boolean;
  readOnly?: boolean;
  maxSteps?: number;
  toolTimeout?: number;
  requireConfirmation?: string[];
  ignoreSelectors?: string[];
  allowSelectors?: string[];
  routes?: { allow?: string[]; deny?: string[] };
}
export interface AssistantOptions {
  endpoint: string;
  historyEndpoint?: string;
  getAuthToken?: () => string | Promise<string>;
  /** Record page the host opened full chat from. A hint only; the server rechecks permissions. */
  getOriginUrl?: () => string | undefined;
  credentials?: RequestCredentials;
  position?: "left";
  launcher?: { storageKey?: string };
  /** Width of the dock on desktop. Drag its separator to resize. */
  width?: number;
  resizable?: boolean;
  minWidth?: number;
  maxWidth?: number;
  widthStorageKey?: string;
  documents?: boolean;
  header?: {
    height?: number | "auto";
    hostSelector?: string;
    fallbackHeight?: number;
  };
  /** App-owned names, welcome copy and avatars, shared with the full-page widget. */
  branding?: import("../types").BrandingConfig;
  language?: import("../i18n").LanguageCode;
  translations?: import("../i18n").TranslationOverrides;
  appearance?: {
    primary?: string;
    accent?: string;
    fontFamily?: string;
    colors?: Partial<import("../types").ChatColors>;
    chrome?: import("../types").AppearanceConfig["chrome"];
  };
  mode?: "push" | "overlay";
  /** Element moved in push mode; defaults to #__nuxt or #app. */
  pushTarget?: HTMLElement;
  theme?: "light" | "dark" | "auto";
  shortcut?: string;
  title?: string;
  storage?: "server" | "local";
  /** Required in local mode; isolates IndexedDB records between signed-in users. */
  userId?: string;
  retentionDays?: number;
  agent?: AgentOptions;
  navigate?: (path: string) => void | Promise<unknown>;
  onEvent?: (event: { type: string; [key: string]: unknown }) => void;
}
