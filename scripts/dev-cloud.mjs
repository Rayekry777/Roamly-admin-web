import { createServer } from "vite";
import { cloud, gateway } from "./targets.mjs";
import vue from "@vitejs/plugin-vue";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";
import { cloudPlugin } from "./cloud-monitor.mjs";

process.env.VITE_ROAMLY_HOST = cloud.host;
process.env.VITE_CLOUD_DIRECT = "true";
process.env.VITE_LOCAL_ENVIRONMENTS = "true";
process.env.VITE_API_BASE_URL = "/api";
// 仅本机开发可用。两个代理使用不同前缀，客户端不能指定任意上游。
const server = await createServer({
  configFile: false,
  envFile: false,
  plugins: [vue(), cloudPlugin()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
  },
  cacheDir: "node_modules/.vite-cloud",
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
    cors: false,
    fs: {
      deny: [
        "**/.env",
        "**/.env.*",
        "**/*.{crt,pem}",
        "**/.git/**",
        "**/.roamly-local.json",
      ],
    },
    proxy: {
      "^/mono/v1/": {
        target: "http://127.0.0.1:8081",
        changeOrigin: true,
        rewrite: (path) => path.slice(5),
        configure(proxy) {
          proxy.on("proxyReq", (upstream, request) => {
            if (request.headers.origin === "http://127.0.0.1:5174")
              upstream.removeHeader("origin");
          });
        },
      },
      "^/api/v1/": {
        target: gateway,
        changeOrigin: true,
        configure(proxy) {
          // cloudPlugin 已校验本机 Host 与来源。仅对同源开发请求做服务端反向代理。
          proxy.on("proxyReq", (upstream, request) => {
            if (request.headers.origin === "http://127.0.0.1:5174") {
              upstream.removeHeader("origin");
            }
          });
        },
      },
    },
  },
});
await server.listen();
server.printUrls();
