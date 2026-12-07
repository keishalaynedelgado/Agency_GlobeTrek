import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const page = (file) => fileURLToPath(new URL(file, import.meta.url));

// Register every HTML page so `npm run build` includes all of them.
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: page("./index.html"),
        about: page("./about.html"),
        contacts: page("./contacts.html"),
        faq: page("./faq.html"),
      },
    },
  },
});
