import type { Translate } from "../../i18n";
import { element } from "../dom";
/** Values are text-only. Formulas/macros never execute. Rendering is capped to keep large sheets usable. */
export async function renderSpreadsheet(
  blob: Blob,
  container: HTMLElement,
  signal: AbortSignal,
  t: Translate,
): Promise<void> {
  const { default: readXlsxFile, readSheetNames } = await import(
    "read-excel-file"
  );
  const names = await readSheetNames(blob);
  if (signal.aborted) return;
  const bar = element("div", "chat-sheet-toolbar"),
    select = element("select"),
    content = element("div", "chat-sheet-content");
  select.setAttribute("aria-label", t("worksheet"));
  names.forEach((name) => {
    const option = element("option", "", name);
    option.value = name;
    select.append(option);
  });
  bar.append(element("span", "", t("worksheet")), select);
  container.replaceChildren(bar, content);
  let version = 0;
  const render = async () => {
    const current = ++version;
    content.textContent = t("readingWorksheet");
    try {
      const rows = await readXlsxFile(blob, { sheet: select.value });
      if (signal.aborted || version !== current) return;
      const table = element("table", "chat-sheet-table"),
        head = element("tr");
      head.append(element("th", "", "#"));
      const columns = Math.min(
        50,
        rows.slice(0, 1000).reduce((max, row) => Math.max(max, row.length), 0),
      );
      for (let i = 0; i < columns; i++)
        head.append(element("th", "", String(i + 1)));
      table.append(head);
      rows.slice(0, 1000).forEach((row, index) => {
        const tr = element("tr");
        tr.append(element("th", "", String(index + 1)));
        for (let col = 0; col < columns; col++) {
          const value = row[col];
          tr.append(
            element(
              "td",
              "",
              value instanceof Date
                ? value.toISOString().slice(0, 10)
                : String(value ?? ""),
            ),
          );
        }
        table.append(tr);
      });
      content.replaceChildren(
        element(
          "p",
          "chat-preview-hint",
          t("sheetSummary", { rows: rows.length }),
        ),
        table,
      );
    } catch (error) {
      if (!signal.aborted && version === current)
        content.textContent =
          error instanceof Error ? error.message : t("sheetError");
    }
  };
  select.onchange = () => {
    void render();
  };
  await render();
}
