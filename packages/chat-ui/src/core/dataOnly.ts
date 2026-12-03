const forbidden = new Set([
  "api",
  "apikey",
  "key",
  "token",
  "accesstoken",
  "authorization",
  "baseurl",
  "url",
  "headers",
  "tokenprovider",
  "endpoints",
  "transport",
  "backend",
  "websocketurl",
  "webhookurl",
  "apiurl",
]);
export function assertDataOnly(value: object): void {
  for (const key of Object.keys(value))
    if (forbidden.has(key.toLowerCase()))
      throw new Error(
        "Connection configuration is not supported. Pass chat data and host callbacks.",
      );
}
