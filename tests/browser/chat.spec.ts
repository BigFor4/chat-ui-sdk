import { test, expect } from "@playwright/test";
for (const mobile of [false, true])
  test(`chat interactions ${mobile ? "mobile" : "desktop"}`, async ({
    page,
  }) => {
    await page.setViewportSize(
      mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    );
    await page.goto("/");
    const shell = page.locator(".chat-sdk");
    const input = page.getByRole("textbox", { name: "Message", exact: true });
    await expect(input).toBeEnabled();
    await input.fill("Draft one");
    if (mobile)
      await page.getByRole("button", { name: "Toggle history" }).click();
    await page
      .getByRole("button", { name: "New conversation", exact: true })
      .first()
      .click();
    await expect(input).toHaveValue("");
    if (mobile)
      await page.getByRole("button", { name: "Toggle history" }).click();
    await page
      .getByRole("navigation", { name: "Conversations" })
      .getByRole("button", { name: "New conversation", exact: true })
      .last()
      .click();
    await expect(input).toHaveValue("Draft one");
    await input.fill("Hello SDK");
    await input.press("Enter");
    await expect(page.getByLabel("Stop generation")).toBeVisible();
    await expect(page.locator(".chat-message--assistant")).toContainText(
      "Try attaching",
      { timeout: 15000 },
    );
    await expect(
      page.getByRole("button", { name: "Send message", exact: true }),
    ).toBeVisible();
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("button", { name: "Copy code", exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
      "ChatEngine",
    );
    await page
      .getByRole("button", { name: "Copy message", exact: true })
      .last()
      .click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
      "Message received",
    );
    await page.locator("input[type=file]").setInputFiles([
      {
        name: "notes.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("notes"),
      },
      {
        name: "image.png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRz0AAAAASUVORK5CYII=",
          "base64",
        ),
      },
    ]);
    await expect(page.locator(".chat-attachment")).toHaveCount(2);
    await page.getByLabel("Remove notes.txt", { exact: true }).click();
    await expect(page.locator(".chat-attachment")).toHaveCount(1);
    await input.evaluate((el) => {
      const data = new DataTransfer();
      data.items.add(
        new File(
          [
            Uint8Array.from(
              atob(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRz0AAAAASUVORK5CYII=",
              ),
              (c) => c.charCodeAt(0),
            ),
          ],
          "pasted.png",
          { type: "image/png" },
        ),
      );
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await expect(page.locator(".chat-attachment")).toHaveCount(2);
    await page.locator(".chat-composer").evaluate((el) => {
      const data = new DataTransfer();
      data.items.add(new File(["drop"], "dropped.txt", { type: "text/plain" }));
      el.dispatchEvent(
        new DragEvent("drop", {
          dataTransfer: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await expect(page.locator(".chat-attachment")).toHaveCount(3);
    await page.getByRole("button", { name: "Toggle theme" }).click();
    await expect(shell).toHaveAttribute("data-theme", "dark");
    await page.screenshot({
      path: `artifacts/chat-${mobile ? "mobile" : "desktop"}-dark.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "Toggle theme" }).click();
    await page.screenshot({
      path: `artifacts/chat-${mobile ? "mobile" : "desktop"}-light.png`,
      fullPage: true,
    });
    await input.fill("Long generation");
    await input.press("Enter");
    await expect(page.locator(".chat-message--assistant")).toHaveCount(2);
    await page.getByLabel("Stop generation").click();
    await expect(page.locator(".chat-message--assistant").last()).toContainText(
      "cancelled",
    );
    expect(await shell.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
  });
test("sanitizes backend markdown", async ({ page }) => {
  await page.goto("/");
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(input).toBeEnabled();
  await input.fill(
    '<img src=x onerror="window.pwned=true"><script>window.pwned=true</script>[evil](javascript:alert(1))',
  );
  await input.press("Enter");
  await expect(page.locator(".chat-message--assistant")).toContainText(
    "Try attaching",
    { timeout: 15000 },
  );
  expect(
    await page.evaluate(() => Reflect.get(window, "pwned")),
  ).toBeUndefined();
  await expect(
    page.locator(
      '.chat-markdown script,.chat-markdown img,.chat-markdown a[href^="javascript:"]',
    ),
  ).toHaveCount(0);
});
test("vanilla custom element lifecycle and clipboard denial", async ({
  page,
}) => {
  await page.goto("/tests/fixtures/vanilla.html");
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(input).toBeEnabled();
  await input.fill("Native widget");
  await input.press("Enter");
  await expect(page.locator(".chat-message--assistant")).toContainText(
    "Try attaching",
    { timeout: 15000 },
  );
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => {
          throw new DOMException("Denied", "NotAllowedError");
        },
      },
    });
    document.execCommand = () => false;
  });
  await page
    .getByRole("button", { name: "Copy message", exact: true })
    .first()
    .click();
  await expect(page.locator(".chat-notice")).toContainText(
    "Clipboard permission denied",
  );
  await page.evaluate(() => {
    const widget = document.querySelector("chat-widget")!;
    widget.remove();
    document.querySelector("#host")!.append(widget);
  });
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toBeEnabled();
  await expect(page.locator(".chat-message--user")).toContainText(
    "Native widget",
  );
});
test("first chat gets a topic title and preserves manual renaming", async ({
  page,
}) => {
  await page.goto("/");
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(input).toBeEnabled();
  await input.fill("Hãy giúp tôi lập dự toán điện cho nhà ở");
  await input.press("Enter");
  const history = page.getByRole("navigation", { name: "Conversations" });
  await expect(
    history.getByRole("button", {
      name: "Lập dự toán điện cho nhà ở",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".chat-header strong")).toHaveText(
    "Lập dự toán điện cho nhà ở",
  );
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept("Dự toán nhà của tôi"));
  await page
    .getByRole("button", {
      name: "Rename Lập dự toán điện cho nhà ở",
      exact: true,
    })
    .click();
  await expect(
    history.getByRole("button", { name: "Dự toán nhà của tôi", exact: true }),
  ).toBeVisible();
  await input.fill("Bổ sung phần chiếu sáng");
  await input.press("Enter");
  await expect(page.locator(".chat-message--user")).toHaveCount(2);
  await expect(page.locator(".chat-header strong")).toHaveText(
    "Dự toán nhà của tôi",
  );
  await page.screenshot({
    path: "artifacts/conversation-topic-title.png",
    fullPage: true,
  });
});
