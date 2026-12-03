import { element, button } from "./dom";
import type { Translate } from "../i18n";

/** Native, keyboard-accessible dialog scoped to the widget's shadow root. */
export function conversationDialog(
  shell: HTMLElement,
  t: Translate,
  title: string,
  value: string,
  submit: (value: string) => Promise<void>,
): void {
  if (shell.querySelector(".chat-conversation-dialog")) return;
  const previous =
    shell.getRootNode() instanceof ShadowRoot
      ? (shell.getRootNode() as ShadowRoot).activeElement
      : document.activeElement;
  const dialog = element("dialog", "chat-conversation-dialog");
  dialog.setAttribute("aria-label", title);
  const form = element("form"),
    heading = element("h2", "", title);
  const label = element("label", "", t("conversationTitle"));
  const input = element("input");
  input.value = value;
  input.required = true;
  input.maxLength = 160;
  input.setAttribute("aria-label", t("conversationTitle"));
  label.append(input);
  const error = element("p", "chat-error");
  error.setAttribute("role", "alert");
  const actions = element("div", "chat-dialog-actions");
  const close = () => {
    dialog.close();
    dialog.remove();
    if (previous instanceof HTMLElement && previous.isConnected)
      previous.focus();
  };
  const cancel = button(t("cancel"), close);
  const save = element("button", "chat-button chat-primary", t("save"));
  save.type = "submit";
  actions.append(cancel, save);
  form.append(heading, label, error, actions);
  dialog.append(form);
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!input.value.trim()) {
      input.setCustomValidity(t("titleRequired"));
      input.reportValidity();
      return;
    }
    save.disabled = true;
    cancel.disabled = true;
    void submit(input.value.trim())
      .then(close)
      .catch((e) => {
        error.textContent = e instanceof Error ? e.message : t("unknownError");
      })
      .finally(() => {
        save.disabled = false;
        cancel.disabled = false;
      });
  };
  input.oninput = () => input.setCustomValidity("");
  shell.append(dialog);
  dialog.showModal();
  input.focus();
  input.select();
}

/** Match the host application's confirmation dialogs and keep destructive actions explicit. */
export function confirmDialog(
  shell: HTMLElement,
  t: Translate,
  title: string,
  message: string,
  confirmLabel: string,
  submit: () => Promise<void>,
): void {
  if (shell.querySelector(".chat-conversation-dialog")) return;
  const root = shell.getRootNode();
  const previous =
    root instanceof ShadowRoot ? root.activeElement : document.activeElement;
  const dialog = element(
    "dialog",
    "chat-conversation-dialog chat-confirm-dialog",
  );
  dialog.setAttribute("aria-label", title);
  const form = element("form");
  form.append(
    element("h2", "", title),
    element("p", "chat-confirm-message", message),
  );
  const error = element("p", "chat-error");
  error.setAttribute("role", "alert");
  const actions = element("div", "chat-dialog-actions");
  const cancel = button(t("cancel"), () => close());
  const confirm = element("button", "chat-button chat-danger", confirmLabel);
  confirm.type = "submit";
  actions.append(cancel, confirm);
  form.append(error, actions);
  dialog.append(form);
  function close() {
    dialog.close();
    dialog.remove();
    if (previous instanceof HTMLElement && previous.isConnected)
      previous.focus();
  }
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  form.onsubmit = (event) => {
    event.preventDefault();
    confirm.disabled = true;
    cancel.disabled = true;
    void submit()
      .then(close)
      .catch((reason) => {
        error.textContent =
          reason instanceof Error ? reason.message : t("unknownError");
      })
      .finally(() => {
        confirm.disabled = false;
        cancel.disabled = false;
      });
  };
  shell.append(dialog);
  dialog.showModal();
  cancel.focus();
}
