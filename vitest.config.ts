import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // A handful of tests cold-import the whole server (api.server.js pulls in
    // every route module and the six guide content files); on a loaded CI
    // runner that import alone can approach the 5s default and the test times
    // out with no assertion failure. Give the suite enough headroom that a
    // slow machine is never reported as a real failure.
    testTimeout: 20000,
    hookTimeout: 20000,
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
