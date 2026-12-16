import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "../backend/static",   // Flask serves the built files from here
    emptyOutDir: true,
    assetsInlineLimit: 0,          // Our security policy does not allow inlined fonts
    chunkSizeWarningLimit: 1500,
  },
  server: { proxy: { "/api": "http://localhost:8000", "/auth": "http://localhost:8000" } },
});
