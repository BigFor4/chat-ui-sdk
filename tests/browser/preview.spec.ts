import { test, expect } from "@playwright/test";
import { resolve } from "node:path";
for (const mobile of [false, true])
  test(`attachment viewer ${mobile ? "mobile" : "desktop"}`, async ({
    page,
  }) => {
    await page.setViewportSize(
      mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    );
    await page.goto("/");
    await expect(
      page.getByRole("textbox", { name: "Message", exact: true }),
    ).toBeEnabled();
    await page
      .locator(".chat-composer input[type=file]")
      .setInputFiles(
        ["sample.docx", "sample.xlsx", "sample.pdf"].map((file) =>
          resolve("tests/fixtures", file),
        ),
      );
    await page
      .getByRole("button", { name: "Preview sample.docx", exact: true })
      .click();
    let dialog = page.getByRole("dialog", {
      name: "Preview sample.docx",
      exact: true,
    });
    await expect(dialog).toContainText("Esti-mate document preview");
    await expect(
      dialog.getByRole("link", { name: "Download sample.docx" }),
    ).toBeVisible();
    await page.screenshot({
      path: `artifacts/docx-${mobile ? "mobile" : "desktop"}.png`,
    });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await page
      .getByRole("button", { name: "Preview sample.xlsx", exact: true })
      .click();
    dialog = page.getByRole("dialog", {
      name: "Preview sample.xlsx",
      exact: true,
    });
    await expect(
      dialog.getByRole("cell", { name: "Cable", exact: true }),
    ).toBeVisible();
    await dialog
      .getByRole("combobox", { name: "Worksheet" })
      .selectOption("Labour");
    await expect(
      dialog.getByRole("cell", { name: "Installation", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: `artifacts/excel-${mobile ? "mobile" : "desktop"}.png`,
    });
    await page
      .getByRole("button", { name: "Close preview", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Preview sample.pdf", exact: true })
      .click();
    await expect(
      page.getByRole("img", { name: /PDF page 1: Esti-mate PDF preview/ }),
    ).toBeVisible();
    await page.screenshot({
      path: `artifacts/pdf-${mobile ? "mobile" : "desktop"}.png`,
    });
    await page
      .getByRole("button", { name: "Close preview", exact: true })
      .click();
    await page.locator(".chat-composer input[type=file]").setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "<script>window.previewXss=true</script> Plain text preview",
      ),
    });
    await page
      .getByRole("button", { name: "Preview notes.txt", exact: true })
      .click();
    await expect(page.locator(".chat-preview-text")).toContainText("<script>");
    expect(
      await page.evaluate(() => Reflect.get(window, "previewXss")),
    ).toBeUndefined();
    await page
      .getByRole("button", { name: "Close preview", exact: true })
      .click();
    const input = page.getByRole("textbox", { name: "Message", exact: true });
    await input.fill("Files to inspect");
    await input.press("Enter");
    await expect(page.locator(".chat-message--user")).toContainText(
      "sample.docx",
    );
    await page
      .locator(".chat-message--user")
      .getByRole("button", { name: "Preview sample.docx", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      "Esti-mate document preview",
    );
    await page
      .getByRole("button", { name: "Close preview", exact: true })
      .click();
  });
test("image paste, unsupported and broken file previews", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(input).toBeEnabled();
  await input.evaluate(async (el) => {
    const canvas = document.createElement("canvas");
    canvas.width = 300;
    canvas.height = 150;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#5965dc";
    context.fillRect(0, 0, 300, 150);
    context.fillStyle = "white";
    context.font = "24px sans-serif";
    context.fillText("Pasted image", 50, 80);
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((blob) => resolve(blob!), "image/png"),
    );
    const data = new DataTransfer();
    data.items.add(new File([blob], "clipboard.png", { type: "image/png" }));
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page
    .getByRole("button", { name: "Preview clipboard.png", exact: true })
    .click();
  const imageChip = page
    .locator(".chat-attachment")
    .filter({ hasText: "clipboard.png" });
  await expect(imageChip.getByText("clipboard.png", { exact: true })).toHaveCSS(
    "text-overflow",
    "ellipsis",
  );
  await expect(
    imageChip.getByRole("button", { name: "Remove clipboard.png" }),
  ).toBeVisible();
  expect(
    await imageChip
      .getByRole("button", { name: "Remove clipboard.png" })
      .evaluate((button) => {
        const parent = button.closest(".chat-attachment");
        return !!parent && parent.contains(button);
      }),
  ).toBe(true);
  await expect(imageChip).not.toContainText("Ready to upload");
  const longName = "Connecting_Esti_Mate_to_Claude_API_Proposal.pdf";
  await page.locator(".chat-composer input[type=file]").setInputFiles({
    name: longName,
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  const longChip = page
    .locator(".chat-attachment")
    .filter({ hasText: longName });
  const filename = longChip.locator(".chat-attachment-name");
  await expect(filename).toHaveAttribute("title", longName);
  await expect(filename).toHaveCSS("text-overflow", "ellipsis");
  const removeButton = longChip.getByRole("button", {
    name: `Remove ${longName}`,
  });
  await expect(removeButton).toBeVisible();
  const [chipBox, removeBox] = await Promise.all([
    longChip.boundingBox(),
    removeButton.boundingBox(),
  ]);
  expect(chipBox && removeBox).toBeTruthy();
  expect(removeBox!.x + removeBox!.width).toBeLessThanOrEqual(
    chipBox!.x + chipBox!.width,
  );
  await expect(
    page.getByRole("dialog").getByRole("img", { name: "clipboard.png" }),
  ).toBeVisible();
  await page.screenshot({ path: "artifacts/image-preview.png" });
  await page
    .getByRole("button", { name: "Close preview", exact: true })
    .click();
  await page.locator(".chat-composer input[type=file]").setInputFiles({
    name: "legacy.xls",
    mimeType: "application/vnd.ms-excel",
    buffer: Buffer.from("legacy"),
  });
  await page
    .getByRole("button", { name: "Preview legacy.xls", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "built-in preview is not available",
  );
  await page
    .getByRole("button", { name: "Close preview", exact: true })
    .click();
  await page.locator(".chat-composer input[type=file]").setInputFiles({
    name: "broken.docx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: Buffer.from("invalid"),
  });
  await page
    .getByRole("button", { name: "Preview broken.docx", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("Unable to preview");
  await page
    .getByRole("button", { name: "Close preview", exact: true })
    .click();
});
