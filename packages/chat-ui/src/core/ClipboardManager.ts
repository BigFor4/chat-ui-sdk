export class ClipboardManager {
  static files(data: DataTransfer): File[] {
    return Array.from(data.files);
  }
  static async copy(text: string): Promise<void> {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
    } catch {
      /* Try the browser's legacy copy permission next. */
    }
    const previous = document.activeElement;
    const input = document.createElement("textarea");
    input.value = text;
    input.style.cssText = "position:fixed;left:-9999px";
    document.body.append(input);
    try {
      input.select();
      if (!document.execCommand("copy"))
        throw new Error(
          "Clipboard permission denied. Select the text and copy manually.",
        );
    } finally {
      input.remove();
      if (previous instanceof HTMLElement) previous.focus();
    }
  }
}
