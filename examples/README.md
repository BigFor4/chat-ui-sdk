# Integration recipes

These are source recipes for your existing framework app, not prebuilt standalone apps. Install the SDK tarball and copy the relevant component plus shared/config.ts. Configure your real URL, authentication and parsers; placeholder URLs intentionally do not connect to any service. The examples use normalized JSON contracts; validate data from untrusted backends with your schema library.

- Vanilla example needs a Vite-like bundler because it imports npm modules and shared TypeScript.
- Vue examples mount native elements imperatively, so no Vue custom-element compiler configuration is needed.
- Nuxt 2 registers only after mounted; Nuxt 3 uses ClientOnly.
- Next App Router wraps a client component; Pages uses dynamic SSR disabled.
- Host owns ChatEngine and must dispose it at teardown. Widget destruction only detaches UI so an engine can survive UI remounts.
- React example creates/disposes its engine inside an effect. Pass language/backend/branding/appearance props from project state; Vue examples include watchers for the equivalent properties.
