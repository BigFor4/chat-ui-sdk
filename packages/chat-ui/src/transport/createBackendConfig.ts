import type { BackendConnectionConfig, ChatConfig } from "../types";
import { BackendClient } from "./BackendClient";
import { HttpTransport } from "./HttpTransport";
import { SseTransport } from "./SseTransport";
import { WebSocketTransport } from "./WebSocketTransport";
/** Build and validate a complete replacement before touching a running engine. */
export function createBackendConfig(
  config: BackendConnectionConfig,
): Pick<ChatConfig, "transport" | "history" | "upload"> {
  const client = new BackendClient(config);
  for (const endpoint of Object.values(config.endpoints))
    if (endpoint) client.url(endpoint);
  const transport =
    config.transport?.type === "websocket"
      ? new WebSocketTransport(config.transport)
      : config.transport?.type === "sse"
        ? new SseTransport(client)
        : new HttpTransport(client);
  return { transport, history: client.history(), upload: client.upload };
}
