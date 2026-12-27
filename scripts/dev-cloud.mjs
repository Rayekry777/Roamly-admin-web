import { createServer } from "vite";
import vue from "@vitejs/plugin-vue";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";
import { cloudPlugin } from "./cloud-monitor.mjs";

process.env.VITE_CLOUD_DIRECT = "true";
process.env.VITE_CONTROL_ENABLED = "false";
process.env.VITE_API_BASE_URL = "/api";
// 单独的本地入口，不复用单体代理、旧令牌、模拟接口或已部署的控制端。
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
    proxy: {
      "^/api/v1/": {
        target: "http://192.168.126.129:18080",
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
