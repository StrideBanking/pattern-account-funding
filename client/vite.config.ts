import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [tailwindcss(), react()],
    server: {
      port: 3003,
      proxy: {
        "/api": {
          target: env.API_HOST || "http://127.0.0.1:5002",
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: "build",
    },
  };
});
