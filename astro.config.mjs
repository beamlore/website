import { defineConfig } from "astro/config";

export default defineConfig({
  // Set SITE to the public address when building, so the preview picture gets a full link
  site: process.env.SITE || undefined,
  build: { inlineStylesheets: "always" },
  devToolbar: { enabled: false },
});
