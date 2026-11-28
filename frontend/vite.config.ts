import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    // Allow Cloudflare / localtunnel public hostnames while sharing.
    allowedHosts: true,
    // Same-origin /api so a single public tunnel URL can reach the backend.
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
        // Keep the backend's CORS check happy when the UI is opened via the LAN IP.
        headers: { origin: "http://localhost:5173" },
        configure: (proxy) => {
          proxy.on("proxyRes", (proxyRes, req) => {
            const host = req.headers.host;
            if (host) {
              proxyRes.headers["access-control-allow-origin"] = `http://${host}`;
              proxyRes.headers["vary"] = "Origin";
            }
          });
        },
      },
    },
  },
});
