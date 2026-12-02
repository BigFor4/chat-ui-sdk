import type { BackendConfig, HistoryProvider, UploadHandler } from "../types";
export class BackendClient {
  readonly base: URL;
  constructor(readonly config: BackendConfig) {
    this.base = new URL(config.api.baseUrl);
    if (
      !["https:", "http:"].includes(this.base.protocol) ||
      this.base.username ||
      this.base.password
    )
      throw new Error("Invalid API base URL");
  }
  url(endpoint: string): URL {
    const url = new URL(endpoint, this.base);
    if (url.origin !== this.base.origin || url.username || url.password)
      throw new Error("Cross-origin API endpoint refused");
    return url;
  }
  async headers(): Promise<Headers> {
    const headers = new Headers(this.config.api.headers);
    const token =
      (await this.config.api.tokenProvider?.()) ?? this.config.api.apiKey;
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return headers;
  }
  async request(
    endpoint: string,
    init: RequestInit = {},
    retry = false,
  ): Promise<Response> {
    const url = this.url(endpoint);
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (init.signal?.aborted) controller.abort();
    init.signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, this.config.timeout ?? 30000);
    try {
      const headers = await this.headers();
      new Headers(init.headers).forEach((v, k) => headers.set(k, v));
      const attempts = retry ? (this.config.retry?.attempts ?? 0) : 0;
      for (let attempt = 0; ; attempt++) {
        try {
          const response = await fetch(url, {
            ...init,
            headers,
            signal: controller.signal,
            redirect: "error",
            credentials: "same-origin",
          });
          if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            if (response.status < 500 || attempt === attempts) throw error;
          } else return response;
        } catch (e) {
          if (
            controller.signal.aborted ||
            attempt === attempts ||
            (e instanceof Error && /^HTTP 4/.test(e.message))
          )
            throw e;
        }
        await new Promise<void>((resolve, reject) => {
          const onAbort = () => {
            clearTimeout(t);
            reject(new DOMException("Aborted", "AbortError"));
          };
          const t = setTimeout(() => {
            controller.signal.removeEventListener("abort", onAbort);
            resolve();
          }, this.config.retry?.delayMs ?? 400);
          controller.signal.addEventListener("abort", onAbort, { once: true });
        });
      }
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener("abort", abort);
    }
  }
  async json(
    endpoint: string,
    method = "GET",
    body?: unknown,
  ): Promise<unknown> {
    const response = await this.request(
      endpoint,
      {
        method,
        ...(body === undefined
          ? {}
          : {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }),
      },
      method === "GET",
    );
    return response.status === 204 ? undefined : response.json();
  }
  history(): HistoryProvider {
    const { endpoints, parseHistory, parseConversations, parseConversation } =
      this.config;
    const conversations = endpoints.conversations,
      history = endpoints.history;
    if (
      !conversations ||
      !history ||
      !parseHistory ||
      !parseConversations ||
      !parseConversation
    )
      throw new Error("History endpoints and parsers are required");
    const detail = (id: string) =>
      `${conversations.replace(/\/$/, "")}/${encodeURIComponent(id)}`;
    const query = (path: string, key: string, value?: string) => {
      const u = this.url(path);
      if (value) u.searchParams.set(key, value);
      return u.href;
    };
    return {
      list: async (cursor) =>
        parseConversations(
          await this.json(query(conversations, "cursor", cursor)),
        ),
      load: async (id, cursor) => {
        const u = this.url(history);
        u.searchParams.set("conversationId", id);
        if (cursor) u.searchParams.set("cursor", cursor);
        return parseHistory(await this.json(u.href));
      },
      create: async (title) =>
        parseConversation(await this.json(conversations, "POST", { title })),
      rename: async (id, title) => {
        await this.json(detail(id), "PATCH", { title });
      },
      delete: async (id) => {
        await this.json(detail(id), "DELETE");
      },
    };
  }
  upload: UploadHandler = async (file, signal, progress) => {
    const endpoint = this.config.endpoints.upload;
    if (!endpoint || !this.config.parseUpload)
      throw new Error("Upload endpoint and parser are required");
    const form = new FormData();
    form.append("file", file);
    progress(0);
    const response = await this.request(endpoint, {
      method: "POST",
      body: form,
      signal,
    });
    const data: unknown = await response.json();
    progress(100);
    return this.config.parseUpload(data, file);
  };
}
