import "element-plus/dist/index.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/governance.css";
import "./styles/workspace.css";

import { ElLoading } from "element-plus";
import { createPinia } from "pinia";
import { createApp } from "vue";

import { controlEnabled, transitioning } from "./api/scope";
import App from "./App.vue";
import { setUnauthorizedHandler } from "./api/client";
import { installPermissionDirective } from "./directives/permission";
import { createAppRouter } from "./router";
import { useAuthStore } from "./stores/auth";

const app = createApp(App);
const pinia = createPinia();
const router = createAppRouter(pinia);
function expired() {
  const currentPath = router.currentRoute.value.fullPath;
  useAuthStore(pinia).clearSession();
  if (router.currentRoute.value.path !== "/login") {
    void router.replace({
      path: "/login",
      query: { redirect: currentPath },
    });
  }
}
let recovering = false,
  lastRecovery = 0;
async function recover() {
  const auth = useAuthStore(pinia);
  if (!controlEnabled) return expired();
  if (recovering) return;
  const env = auth.environment;
  if (!env || Date.now() - lastRecovery < 30000) return expired();
  recovering = true;
  lastRecovery = Date.now();
  try {
    // 先确认统一会话，再只为原目标换票一次。写请求由用户核对结果，不在这里重放。
    auth.clearSession();
    transitioning.value = true;
    await auth.initialize(false);
    const restored = auth.principal && (await auth.choose(env));
    await router.replace(
      restored
        ? auth.forcePasswordChange
          ? "/force-password"
          : "/dashboard"
        : "/login",
    );
  } finally {
    recovering = false;
    transitioning.value = false;
  }
}
setUnauthorizedHandler(() => void recover());
if (controlEnabled && typeof BroadcastChannel !== "undefined") {
  const channel = new BroadcastChannel("roamly-control-auth");
  channel.onmessage = (event) => {
    if (event.data === "logout") expired();
  };
}
app.use(pinia).use(router);
app.use(ElLoading);
installPermissionDirective(app);
app.mount("#app");
