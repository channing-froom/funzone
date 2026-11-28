import { defineConfig } from "vite";

// Works behind VS Code port forwarding, Cloudflare/ngrok tunnels and on the LAN.
// The camera needs HTTPS (or localhost): open the forwarded https:// URL on the phone.
export default defineConfig({
  base: "./",
  server: {
    host: true,          // listen on 0.0.0.0 so forwarded/LAN traffic reaches Vite
    port: 5173,
    strictPort: true,
    allowedHosts: true,  // accept *.devtunnels.ms, *.trycloudflare.com, LAN IPs, etc.
  },
  preview: { host: true, port: 4173, allowedHosts: true },
  build: { target: "es2022", chunkSizeWarningLimit: 1500 },
});
