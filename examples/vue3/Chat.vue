<template><div ref="host" style="height: 90vh" /></template>
<script>
export default {
  props: {
    data: { type: Object, required: true },
    actions: { type: Object, default: undefined },
    language: { type: String, default: "en" },
    branding: { type: Object, default: undefined },
    appearance: { type: Object, default: undefined },
  },
  async mounted() {
    const { registerChatWidget } = await import("@sdk/chat-ui");
    if (this.chatDisposed) return;
    registerChatWidget();
    const widget = document.createElement("chat-widget");
    widget.style.cssText = "display:block;height:100%";
    widget.options = {
      data: this.data,
      actions: this.actions,
      language: this.language,
      branding: this.branding,
      appearance: this.appearance,
    };
    this.chatWidget = widget;
    this.$refs.host.appendChild(widget);
  },
  watch: {
    data: {
      deep: true,
      handler(value) {
        if (this.chatWidget) this.chatWidget.data = value;
      },
    },
    actions: {
      deep: true,
      handler(value) {
        if (this.chatWidget) this.chatWidget.actions = value;
      },
    },
    language(value) {
      if (this.chatWidget) this.chatWidget.language = value;
    },
    branding: {
      deep: true,
      handler(value) {
        if (this.chatWidget) this.chatWidget.branding = value;
      },
    },
    appearance: {
      deep: true,
      handler(value) {
        if (this.chatWidget) this.chatWidget.appearance = value;
      },
    },
  },
  beforeUnmount() {
    this.chatDisposed = true;
    this.chatWidget?.remove();
  },
};
</script>
