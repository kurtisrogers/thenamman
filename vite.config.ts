import { defineConfig } from "vite";

// Project is served from GitHub Pages at https://<user>.github.io/thenamman/
// so the base path must match the repository name for correct asset URLs.
export default defineConfig({
  base: "/thenamman/",
  build: {
    target: "es2020",
    outDir: "dist",
  },
});
