# Host data integration recipes

Examples render messages and conversation history supplied by your application. SDK components accept data, actions, language, branding and appearance. They have no API-key, endpoint, transport or authentication configuration.

The host implements send/stop/upload/history callbacks using its existing service/state layer, then supplies updated data. Stream tokens by updating messages props or passing normalized data events to an explicitly owned ChatEngine.receive. Long-lived provider secrets must stay on your server; putting them into any browser code still exposes them.

Vue 2/3 recipes watch data and callback props. Nuxt registers only after mounted. Next App uses a client component; Pages dynamically disables SSR. Use immutable React state. Vue 2 needs $set for new object properties or replace the containing object. No app requires React for native custom-element usage.

These are source recipes for existing apps, not standalone framework projects. Vanilla uses a bundler for the shared TypeScript helper. Compatibility evidence is in COMPATIBILITY.md.
