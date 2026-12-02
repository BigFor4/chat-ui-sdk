<template><div ref="host" style="height: 90vh" /></template>
<script>
import { makeEngine } from "../../shared/config";
export default {
  props: {
    language: { type: String, default: "en" },
    backend: { type: Object, default: undefined },
    branding: { type: Object, default: undefined },
    appearance: { type: Object, default: undefined },
  },
  async mounted() {
    const { registerChatWidget } = await import("@your-scope/chat-ui");
    registerChatWidget();
    this.chatEngine = makeEngine(window.location.origin, async () => "");
    const widget = document.createElement("chat-widget");
    widget.style.cssText = "display:block;height:100%";
    widget.options = {
      engine: this.chatEngine,
      language: this.language,
      backend: this.backend,
      branding: this.branding,
      appearance: this.appearance,
    };
    this.chatWidget = widget;
    this.$refs.host.appendChild(widget);
    await this.chatEngine.initialize();
  },
  watch: {
    language(value) {
      if (this.chatWidget) this.chatWidget.language = value;
    },
    backend: {
      deep: true,
      handler(value) {
        if (this.chatWidget && value) this.chatWidget.backend = value;
      },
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
  beforeDestroy() {
    this.chatEngine?.dispose();
  },
};
</script>
