import { describe, it, expect } from "vitest";
import {
  previewKind,
  formatBytes,
} from "../../packages/chat-ui/src/components/preview/fileTypes";
describe("attachment viewer format selection", () => {
  it("handles missing MIME, modern office files, media and unknown formats", () => {
    for (const [name, type, kind] of [
      ["picture.PNG", "", "image"],
      ["book.pdf", "", "pdf"],
      ["document.DOCX", "", "docx"],
      ["costs.xlsx", "", "spreadsheet"],
      ["unsafe.html", "text/html", "text"],
      ["vector.svg", "image/svg+xml", "text"],
      ["recording.wav", "audio/wav", "audio"],
      ["clip.mp4", "video/mp4", "video"],
      ["legacy.xls", "application/vnd.ms-excel", "unsupported"],
      ["archive.zip", "", "unsupported"],
    ])
      expect(previewKind({ name, type })).toBe(kind);
  });
  it("formats size limits", () => {
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1024 * 1024)).toBe("1.0 MB");
  });
});
