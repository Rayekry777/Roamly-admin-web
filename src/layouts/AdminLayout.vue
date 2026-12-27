<script setup lang="ts">
import { ElNotification, ElMessageBox, ElMessage } from "element-plus";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import {
  controlEnabled,
  cloudDirect,
  monitoringEnabled,
  context,
  envName,
  transitioning,
  type Environment,
} from "@/api/scope";
import { getAlerts } from "@/api/monitor";
import { useSnapshot } from "@/utils/operations";
import { errorMessage } from "@/api/client";
import AdminSidebar from "@/components/admin/AdminSidebar.vue";
import AdminTabs from "@/components/admin/AdminTabs.vue";
import AdminTopbar from "@/components/admin/AdminTopbar.vue";
import PageContainer from "@/components/admin/PageContainer.vue";
import {
  startAlertStream,
  startAdminRealtime,
  type AdminRealtimeEvent,
} from "@/api/realtime";
import { visibleMenu } from "@/navigation/menu";
import { useAuthStore } from "@/stores/auth";

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const collapsed = ref(false);
const mobileMenuOpen = ref(false);
const menu = computed(() => visibleMenu(auth.current?.permissions ?? []));
const tabs = ref<{ path: string; label: string }[]>([]);
const realtimeState = ref<"connected" | "fallback">("fallback");
let stopAlert: (() => void) | undefined;
let stopRealtime: (() => void) | undefined;

watch(
  [() => route.path, menu],
  ([path, items]) => {
    const item = items.find((candidate) => candidate.path === path);
    if (item && !tabs.value.some((tab) => tab.path === item.path)) {
      tabs.value.push({ path: item.path, label: item.label });
    }
  },
  { immediate: true },
);

const canAlert = monitoringEnabled && auth.hasPermission("admin:monitor:read");
const {
  data: alerts,
  refresh: recount,
  error: alertError,
} = useSnapshot(
  () => (canAlert ? getAlerts() : Promise.resolve([])),
  canAlert ? 30 : 0,
  canAlert,
);
const alertCount = computed(() =>
  alertError.value
    ? undefined
    : cloudDirect
      ? alerts.value?.length
      : alerts.value?.filter((a) => !a.read).length,
);
async function choose(env: Environment) {
  if (auth.loading || (env === auth.environment && !auth.offline)) return;
  try {
    await ElMessageBox.confirm(
      "将进入" +
        envName(env) +
        "环境。未保存的输入会丢失，已提交操作继续在原环境处理。",
      "切换工作环境",
      {
        confirmButtonText: "切换环境",
        cancelButtonText: "留在当前环境",
        type: "warning",
      },
    );
  } catch {
    return;
  }
  if (!(await auth.choose(env, true))) {
    if (auth.issue) ElMessage.error(auth.issue);
    return;
  }
  ElNotification.closeAll();
  ElMessage.closeAll();
  try {
    await router.replace(
      auth.forcePasswordChange ? "/force-password" : "/dashboard",
    );
  } finally {
    transitioning.value = false;
  }
}
async function signOut(): Promise<void> {
  try {
    await auth.logout();
  } catch (e) {
    ElMessage.error("退出请求失败，请检查统一会话。" + errorMessage(e));
  }
  await router.replace("/login");
}

function navigate(path: string): void {
  mobileMenuOpen.value = false;
  void router.push(path);
}

function closeTab(path: string): void {
  const index = tabs.value.findIndex((tab) => tab.path === path);
  if (index < 0) return;
  tabs.value.splice(index, 1);
  if (route.path !== path) return;
  const fallback = tabs.value[Math.max(0, index - 1)];
  void router.push(fallback?.path ?? "/dashboard");
}

function onRealtimeEvent(event: AdminRealtimeEvent): void {
  if (event.type === "connected") return;
  if (canAlert && event.type.startsWith("ALERT_")) void recount();
  if (event.type === "FALLBACK_REFRESH") {
    window.dispatchEvent(
      new CustomEvent("roamly-admin-realtime", { detail: event }),
    );
    return;
  }
  const labels: Record<string, string> = {
    ALERT_CREATED: "告警",
    ALERT_RESOLVED: "告警恢复",
    AI_CONFIG_UPDATED: "AI 配置",
    PAYMENT_UPDATED: "支付订单",
    REFUND_UPDATED: "退款记录",
    VOUCHER_REDEEMED: "核销记录",
    REDEMPTION_REVERSED: "撤销记录",
    MERCHANT_REVIEWED: "商户审核",
    SETTLEMENT_UPDATED: "结算批次",
  };
  ElNotification({
    title: "数据已更新",
    message: `${labels[event.type] ?? "业务数据"}发生变化，请刷新当前列表`,
    type: "info",
    duration: 3500,
  });
  window.dispatchEvent(
    new CustomEvent("roamly-admin-realtime", { detail: event }),
  );
}

onMounted(() => {
  window.addEventListener("roamly-alert-count", recount);
  if (controlEnabled && canAlert)
    stopAlert = startAlertStream(() => {
      void recount();
      window.dispatchEvent(new Event("roamly-alert-updated"));
    });
  if (auth.offline) return;
  stopRealtime = startAdminRealtime({
    onEvent: onRealtimeEvent,
    onState: (state) => {
      realtimeState.value = state;
      if (canAlert && state === "connected") void recount();
    },
  });
});

onBeforeUnmount(() => {
  stopAlert?.();
  stopRealtime?.();
  window.removeEventListener("roamly-alert-count", recount);
});
</script>

<template>
  <div class="admin-shell" :class="{ 'admin-shell--collapsed': collapsed }">
    <AdminSidebar
      :menu="menu"
      :active-path="route.path"
      :collapsed="collapsed"
      :mobile-open="mobileMenuOpen"
      @navigate="navigate"
      @toggle="collapsed = !collapsed"
      @close-mobile="mobileMenuOpen = false"
    />
    <div class="admin-main">
      <AdminTopbar
        :realtime-state="realtimeState"
        :alert-count="alertCount"
        :can-alert="canAlert"
        :display-name="auth.current?.displayName"
        :role-label="auth.current?.roleLabel"
        @choose="choose"
        @open-menu="mobileMenuOpen = true"
        @sign-out="signOut"
      />
      <AdminTabs
        :tabs="tabs"
        :active-path="route.path"
        @navigate="navigate"
        @close="closeTab"
      />
      <div v-if="context?.offline" class="offline-notice" role="status">
        当前环境离线，仅可查看监控和告警记录。<button
          @click="choose(context.envCode)"
        >
          重新连接
        </button>
      </div>
      <PageContainer>
        <RouterView v-slot="{ Component, route: viewRoute }">
          <Transition name="route" mode="out-in">
            <component :is="Component" :key="viewRoute.fullPath" />
          </Transition>
        </RouterView>
      </PageContainer>
    </div>
  </div>
</template>

<style scoped>
.admin-shell {
  display: grid;
  grid-template-columns: 214px minmax(0, 1fr);
  min-height: 100vh;
}

.admin-shell--collapsed {
  grid-template-columns: 72px minmax(0, 1fr);
}

.admin-main {
  min-width: 0;
}

@media (max-width: 760px) {
  .admin-shell,
  .admin-shell--collapsed {
    display: block;
  }
}
.offline-notice {
  padding: 12px 20px;
  color: var(--roamly-warning);
  background: var(--roamly-warning-soft);
  font-size: 13px;
}
.offline-notice button {
  border: 0;
  background: none;
  color: inherit;
  text-decoration: underline;
  cursor: pointer;
}
</style>
