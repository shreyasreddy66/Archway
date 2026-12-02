import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export const viteConfig = defineConfig({
  plugins: [react()],
  resolve: {
    // One React instance, always. On Windows a build started from a shell
    // whose drive letter is lowercase (`c:\…`) otherwise resolves React under
    // two differently cased paths, bundles it twice, and every hook fails with
    // "Cannot read properties of null (reading 'useRef')".
    dedupe: ["react", "react-dom"],
  },
});

export default viteConfig;
