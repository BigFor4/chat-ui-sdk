declare module "mammoth/mammoth.browser" {
  export function convertToHtml(
    input: { arrayBuffer: ArrayBuffer },
    options?: {
      includeEmbeddedStyleMap?: boolean;
      externalFileAccess?: boolean;
    },
  ): Promise<{ value: string; messages: unknown[] }>;
}
