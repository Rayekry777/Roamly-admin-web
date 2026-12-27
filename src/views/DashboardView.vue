<script setup lang="ts">
import { computed } from "vue";
import { ElButton } from "element-plus";
import { Tickets, Refresh, Shop, ChatDotRound } from "@element-plus/icons-vue";
import { useAuthStore } from "@/stores/auth";
import PageHeader from "@/components/admin/PageHeader.vue";
import StatusTag from "@/components/admin/StatusTag.vue";
import { visibleMenu } from "@/navigation/menu";
import { monitoringEnabled, envName } from "@/api/scope";
import {
  listAdminOrders,
  listAdminRefunds,
  listCustomerServiceTickets,
} from "@/api/operations";
import { listMerchantApplications } from "@/api/governance";
import {
  dailyLimitLabel,
  remainingCallsLabel,
  remainingTokensLabel,
} from "@/utils/ai-quota";
import { readConfig, readUsage } from "@/api/ai";
import { getHealth } from "@/api/monitor";
import { useSnapshot, stamp, tone, label } from "@/utils/operations";
const auth = useAuthStore();
const menu = computed(() => visibleMenu(auth.current?.permissions || []));
const work = [
  {
    path: "/orders",
    title: "全部订单",
    icon: Tickets,
    fetch: () => listAdminOrders(undefined, 1, 1),
  },
  {
    path: "/refunds",
    title: "待审核退款",
    icon: Refresh,
    fetch: () => listAdminRefunds("PENDING_REVIEW", 1, 1),
  },
  {
    path: "/merchant-applications",
    title: "待审商户",
    icon: Shop,
    fetch: () =>
      listMerchantApplications({ status: "PENDING", page: 1, size: 1 }),
  },
  {
    path: "/customer-service",
    title: "我的工单",
    icon: ChatDotRound,
    fetch: () => listCustomerServiceTickets({ queue: "MINE" }, 1, 1),
  },
].filter((item) => menu.value.some((m) => m.path === item.path));
const mayCheck = monitoringEnabled && auth.hasPermission("admin:monitor:read");
const mayConfigure = auth.hasPermission("admin:ai:read");
const { data, busy, refresh } = useSnapshot(async () => {
  const [counts, health, config, usage] = await Promise.all([
    Promise.all(
      work.map((item) =>
        item
          .fetch()
          .then((response) => response.total)
          .catch(() => undefined),
      ),
    ),
    mayCheck ? getHealth().catch(() => undefined) : undefined,
    mayConfigure ? readConfig().catch(() => undefined) : undefined,
    mayConfigure ? readUsage().catch(() => undefined) : undefined,
  ]);
  return { counts, health, config, usage };
});
const availability = computed(() => {
  const config = data.value?.config;
  if (!config) return "暂无配置数据";
  if (!config.config.enabled) return "助手已停用";
  if (!config.config.main.enabled && !config.config.light.enabled)
    return "模型已关闭";
  if (!config.credentialConfigured) return "未配置模型凭据";
  if (!data.value?.usage?.quotaVerified) return "免费额度未核验";
  if (config.config.quota.dailyLimit === 0) return "已停用模型请求";
  if (data.value.usage.remainingCalls === 0) return "共享池今日请求次数已用完";
  if (data.value.usage.remainingTokens === 0) return "免费 Token 余额已用完";
  return "已配置 · 以实际诊断为准";
});
</script>
<template>
  <section class="operations dashboard-page">
    <PageHeader
      eyebrow="今日工作台"
      :title="(auth.current?.displayName || '') + '，欢迎回来'"
      :meta="envName(auth.environment)"
    >
      <template #actions
        ><ElButton :loading="busy" @click="refresh"
          >刷新摘要</ElButton
        ></template
      >
    </PageHeader>
    <div class="op-stack">
      <div v-if="work.length" class="op-tiles">
        <RouterLink
          v-for="(metric, i) in work"
          :key="metric.path"
          :to="metric.path"
          class="panel metric"
        >
          <span class="metric-logo"><component :is="metric.icon" /></span>
          <span
            >{{ metric.title
            }}<b>{{ busy ? "…" : (data?.counts[i] ?? "暂无数据") }}</b></span
          >
          <span class="op-link">→</span>
        </RouterLink>
      </div>
      <div class="dashboard-grid">
        <div class="op-stack">
          <section v-if="mayCheck" class="panel">
            <div class="op-row">
              <h2>运行健康</h2>
              <StatusTag
                :label="label(data?.health?.status)"
                :tone="tone(data?.health?.status)"
              />
            </div>
            <p class="op-muted">
              {{
                data?.health?.checkedAt
                  ? "采集于 " + stamp(data.health.checkedAt) + " 北京时间"
                  : "暂无采样"
              }}
            </p>
            <div class="op-actions">
              <RouterLink class="op-link" to="/monitor">查看服务 →</RouterLink
              ><RouterLink class="op-link" to="/alerts">查看告警 →</RouterLink>
            </div>
          </section>
          <section v-if="mayConfigure" class="panel">
            <div class="op-row">
              <h2>AI 助手</h2>
              <RouterLink class="op-link" to="/ai/config">配置 →</RouterLink>
            </div>
            <p>{{ availability }}</p>
            <p class="op-muted">
              目标版本 {{ data?.config?.activeRevision || "—" }} · 累计
              {{ data?.usage?.tokens ?? "—" }} Token
            </p>
            <p v-if="data?.config" class="op-muted">
              每日请求上限 ·
              {{ dailyLimitLabel(data.config.config.quota.dailyLimit) }}<br />
              共享池今日剩余 ·
              {{ remainingCallsLabel(data.usage?.remainingCalls) }}<br />
              免费 Token 余额 ·
              {{ remainingTokensLabel(data.usage?.remainingTokens) }}
            </p>
          </section>
          <section class="panel">
            <h2>常用入口</h2>
            <div class="shortcuts">
              <RouterLink
                v-for="m in menu
                  .filter((m) => m.path !== '/dashboard')
                  .slice(0, 8)"
                :key="m.path"
                :to="m.path"
                ><component :is="m.icon" /> {{ m.label }}</RouterLink
              >
            </div>
            <p v-if="menu.length <= 1" class="op-muted">
              当前账号只获授权查看运营摘要。
            </p>
          </section>
        </div>
        <section class="panel account-card">
          <h2>当前账号</h2>
          <div class="avatar">{{ auth.current?.displayName.slice(0, 1) }}</div>
          <b>{{ auth.current?.displayName }}</b>
          <div class="metric-item account-line">
            <span>当前角色</span><strong>{{ auth.current?.roleLabel }}</strong>
          </div>
          <div class="account-line">
            <span>账号状态</span
            ><strong>{{ auth.current?.statusLabel }}</strong>
          </div>
          <div class="account-line">
            <span>已授权能力</span
            ><strong>{{ auth.current?.permissions.length }} 项</strong>
          </div>
        </section>
      </div>
    </div>
  </section>
</template>
<style scoped>
.dashboard-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(230px, 29%);
  gap: 16px;
  align-items: start;
}
.metric {
  display: flex;
  gap: 14px;
  align-items: center;
  color: inherit;
  text-decoration: none;
}
.metric b {
  display: block;
  font-size: 22px;
  margin-top: 4px;
}
.metric-logo,
.avatar {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  border-radius: 10px;
  background: #fff0ee;
  color: #e7554f;
}
.metric-logo svg {
  width: 22px;
}
.metric:nth-child(even) .metric-logo {
  color: #6759cf;
  background: #efedff;
}
.metric .op-link {
  margin-left: auto;
}
.account-card {
  background: linear-gradient(160deg, #eeebff 0%, white 42%);
}
.account-card .avatar {
  margin: 23px 0 12px;
  font-size: 21px;
  background: #7569d7;
  color: #fff;
}
.account-card b {
  display: block;
  margin-bottom: 22px;
}
.account-line {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 13px 0;
  border-top: 1px solid var(--roamly-border);
  font-size: 13px;
}
.account-line span {
  color: #716d80;
}
.shortcuts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 12px;
  margin-top: 22px;
}
.shortcuts a {
  padding: 16px;
  border: 1px solid var(--roamly-border);
  border-radius: 8px;
  display: flex;
  gap: 8px;
  align-items: center;
  text-decoration: none;
  color: inherit;
}
.shortcuts svg {
  width: 18px;
  color: #6559c0;
}
.shortcuts a:hover,
.metric:hover {
  border-color: #c4baff;
  background: #fbfaff;
}
@media (max-width: 960px) {
  .dashboard-grid {
    grid-template-columns: 1fr;
  }
}
</style>
