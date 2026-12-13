import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const page = (file) => fileURLToPath(new URL(file, import.meta.url));

// Runs the /api routes (SQLite accounts database) inside `vite` and `vite preview`,
// so `npm run dev` starts the site and the backend together.
const authApi = () => {
  const mount = (server) => {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith("/api/")) return next();
      const { apiMiddleware } = await import("./server/api.js");
      apiMiddleware(req, res, next);
    });
  };
  return { name: "globetrek-auth-api", configureServer: mount, configurePreviewServer: mount };
};

// Register every HTML page so `npm run build` includes all of them.
export default defineConfig({
  plugins: [authApi()],
  build: {
    rollupOptions: {
      input: {
        main: page("./index.html"),
        about: page("./about.html"),
        contacts: page("./contacts.html"),
        faq: page("./faq.html"),
        signup: page("./signup.html"),
        login: page("./login.html"),
        packages: page("./packages.html"),
        destination: page("./destination.html"),
        pay: page("./pay.html"),
      },
    },
  },
});
