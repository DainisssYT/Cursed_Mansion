import { defineConfig } from "vite";

export default defineConfig({
  // GitHub Pages publishes this project under /Cursed_Mansion/.
  base: "/Cursed_Mansion/",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true
  }
});
