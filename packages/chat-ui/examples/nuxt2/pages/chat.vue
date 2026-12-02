<template><div ref="host" style="height: 90vh" /></template>
<script>
import { makeEngine } from "../../shared/config";
export default {
  async mounted() {
    const { registerChatWidget } = await import("@your-scope/chat-ui");
    registerChatWidget();
    this.chatEngine = makeEngine(window.location.origin, async () => "");
    const widget = document.createElement("chat-widget");
    widget.style.cssText = "display:block;height:100%";
    widget.options = { engine: this.chatEngine };
    this.$refs.host.appendChild(widget);
    await this.chatEngine.initialize();
  },
  beforeDestroy() {
    this.chatEngine?.dispose();
  },
};
</script>
