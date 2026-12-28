<script setup lang="ts">
import { ArrowDown, Fold, SwitchButton, Bell } from "@element-plus/icons-vue";
import {
  ElBreadcrumb,
  ElBreadcrumbItem,
  ElButton,
  ElDropdown,
  ElDropdownItem,
  ElDropdownMenu,
  ElIcon,
} from "element-plus";
import { useRoute, useRouter } from "vue-router";
import { cloudDirect, multiEnv, envName, type Environment } from "@/api/scope";
import { useAuthStore } from "@/stores/auth";
const auth = useAuthStore();
const router = useRouter();

defineProps<{
  realtimeState: "connected" | "fallback";
  displayName?: string;
  roleLabel?: string;
  alertCount?: number;
  canAlert?: boolean;
}>();

const emit = defineEmits<{
  openMenu: [];
  signOut: [];
  choose: [code: Environment];
}>();
const route = useRoute();
</script>

<template>
  <header class="admin-topbar">
    <button
      class="admin-topbar__mobile-menu"
      title="打开导航"
      @click="emit('openMenu')"
    >
      <Fold />
    </button>
    <div class="admin-topbar__heading">
      <p class="admin-topbar__context">Roamly 平台管理</p>
      <ElBreadcrumb separator="/" aria-label="面包屑">
        <ElBreadcrumbItem>平台管理</ElBreadcrumbItem>
        <ElBreadcrumbItem>{{ route.meta.title }}</ElBreadcrumbItem>
      </ElBreadcrumb>
    </div>
    <span v-if="cloudDirect && !multiEnv" class="env-switch direct-env">{{
      envName()
    }}</span>
    <ElDropdown
      v-else-if="multiEnv"
      trigger="click"
      @visible-change="(open: boolean) => open && auth.initialize(false)"
      @command="emit('choose', $event)"
    >
      <button
        class="env-switch"
        :disabled="auth.loading"
        aria-label="切换工作环境"
      >
        {{ envName(auth.environment) }} <ArrowDown />
      </button>
      <template #dropdown
        ><ElDropdownMenu>
          <ElDropdownItem
            v-for="env in auth.environments"
            :key="env.code"
            :command="env.code"
            :disabled="
              auth.loading || (auth.environment === env.code && !auth.offline)
            "
            >{{ env.name }} ·
            {{
              env.code === auth.environment
                ? "当前环境"
                : env.online
                  ? "可连接"
                  : "查看离线状态"
            }}</ElDropdownItem
          >
        </ElDropdownMenu></template
      >
    </ElDropdown>
    <span
      class="admin-realtime-state"
      :class="`admin-realtime-state--${realtimeState}`"
    >
      <i aria-hidden="true" />
      {{
        auth.offline
          ? "离线查看"
          : realtimeState === "connected"
            ? "通知已连接"
            : "通知重连中"
      }}
    </span>
    <button
      v-if="canAlert"
      class="alert-button"
      :aria-label="
        '告警中心，' +
        (alertCount == null
          ? '未获取'
          : alertCount + (cloudDirect && !multiEnv ? ' 条活跃告警' : ' 条未读'))
      "
      @click="router.push('/alerts')"
    >
      <Bell /><span v-if="cloudDirect && !multiEnv">{{
        alertCount ?? "—"
      }}</span
      ><strong v-else-if="alertCount">{{
        alertCount > 99 ? "99+" : alertCount
      }}</strong>
    </button>
    <ElDropdown trigger="click">
      <ElButton class="admin-user-menu" aria-label="打开管理员菜单">
        <span class="admin-user-menu__avatar">{{
          displayName?.slice(0, 1)
        }}</span>
        <span class="admin-user-menu__copy">
          <strong>{{ displayName }}</strong>
          <small>{{ roleLabel }}</small>
        </span>
        <ElIcon><ArrowDown /></ElIcon>
      </ElButton>
      <template #dropdown>
        <ElDropdownMenu
          ><ElDropdownItem disabled
            >{{ displayName }} · {{ roleLabel }}</ElDropdownItem
          >
          <ElDropdownItem :icon="SwitchButton" @click="emit('signOut')">
            退出登录
          </ElDropdownItem>
        </ElDropdownMenu>
      </template>
    </ElDropdown>
  </header>
</template>

<style scoped>
.admin-topbar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 68px;
  padding: 0 28px;
  background: rgb(255 255 255 / 94%);
  border-bottom: 1px solid var(--roamly-border);
  backdrop-filter: blur(10px);
}

.admin-topbar__heading {
  min-width: 0;
}

.admin-topbar__context {
  margin: 0 0 2px;
  color: var(--roamly-muted);
  font-size: 12px;
}

.admin-topbar__heading :deep(.el-breadcrumb__inner) {
  color: var(--roamly-text);
  font-size: 13px;
  font-weight: 600;
}

.admin-topbar__heading
  :deep(.el-breadcrumb__item:first-child .el-breadcrumb__inner) {
  color: var(--roamly-muted);
  font-weight: 400;
}

.admin-realtime-state {
  display: inline-flex;
  align-items: center;
  margin-left: auto;
  margin-right: 16px;
  padding: 5px 10px;
  border-radius: 999px;
  color: var(--roamly-muted);
  font-size: 12px;
  white-space: nowrap;
}

.admin-realtime-state i {
  width: 6px;
  height: 6px;
  margin-right: 6px;
  background: currentColor;
  border-radius: 50%;
}

.admin-realtime-state--connected {
  color: var(--roamly-success);
  background: var(--roamly-success-soft);
}

.admin-realtime-state--fallback {
  color: var(--roamly-warning);
  background: var(--roamly-warning-soft);
}

.admin-user-menu {
  height: 46px;
  padding: 4px 10px 4px 5px;
  border-color: var(--roamly-border);
}

.admin-user-menu__avatar {
  display: grid;
  width: 34px;
  height: 34px;
  color: #fff;
  background: var(--roamly-accent);
  border-radius: 8px;
  place-items: center;
}

.admin-user-menu__copy {
  display: grid;
  min-width: 96px;
  text-align: left;
}

.admin-user-menu__copy strong {
  overflow: hidden;
  font-size: 13px;
  text-overflow: ellipsis;
}

.admin-user-menu__copy small {
  color: var(--roamly-muted);
  font-size: 11px;
}

.admin-topbar__mobile-menu {
  display: none;
}

@media (max-width: 760px) {
  .admin-topbar {
    height: 62px;
    padding: 0 16px;
  }

  .admin-topbar__mobile-menu {
    display: grid;
    width: 38px;
    height: 38px;
    padding: 9px;
    color: var(--roamly-text);
    background: var(--roamly-bg);
    border: 0;
    border-radius: 8px;
    place-items: center;
    cursor: pointer;
  }

  .admin-topbar__mobile-menu svg {
    width: 18px;
  }

  .admin-topbar__context,
  .admin-topbar__heading :deep(.el-breadcrumb__item:first-child),
  .admin-user-menu__copy,
  .admin-user-menu > .el-icon {
    display: none;
  }

  .admin-user-menu {
    width: 42px;
    padding: 3px;
  }

  .admin-realtime-state {
    margin-right: 8px;
    padding: 4px 8px;
    font-size: 11px;
  }
}
.env-switch,
.alert-button {
  display: inline-flex;
  align-items: center;
  border: 1px solid #e3defd;
  background: #f6f4ff;
  color: #584ea6;
  gap: 8px;
  cursor: pointer;
  border-radius: 6px;
  padding: 9px 12px;
  font-size: 13px;
  margin: 0 10px 0 auto;
  white-space: nowrap;
}
.env-switch svg {
  width: 12px;
}
.direct-env {
  cursor: default;
}
@media (max-width: 580px) {
  .env-switch.direct-env {
    font-size: 11px;
    padding: 6px 4px;
  }
}
.env-switch + .admin-realtime-state {
  margin-left: 0;
}
.alert-button {
  position: relative;
  margin: 0 12px 0 0;
  background: none;
  color: var(--roamly-text);
  border: 0;
  padding: 8px;
}
.alert-button svg {
  width: 20px;
}
.alert-button strong {
  position: absolute;
  right: -3px;
  top: 0;
  padding: 0 4px;
  min-width: 16px;
  line-height: 16px;
  border-radius: 9px;
  background: var(--roamly-danger);
  color: white;
  font-size: 10px;
}
@media (max-width: 950px) {
  .admin-topbar {
    padding-inline: 12px;
    gap: 6px;
  }
  .admin-realtime-state {
    margin-right: 1px;
    white-space: nowrap;
  }
  .env-switch,
  .alert-button {
    margin-right: 0;
  }
  .admin-user-menu__copy {
    display: none;
  }
}
@media (max-width: 580px) {
  .admin-topbar:has(.env-switch) .admin-realtime-state {
    display: none;
  }
  .admin-topbar__heading {
    overflow: hidden;
  }
  .admin-topbar__heading :deep(.el-breadcrumb__inner) {
    font-size: 12px;
    white-space: nowrap;
  }
  .env-switch {
    padding: 8px;
  }
  .admin-topbar__mobile-menu {
    flex-shrink: 0;
  }
}
.admin-topbar__heading {
  margin-right: 18px;
}
.admin-user-menu__copy {
  gap: 4px;
  margin-left: 9px;
}
.admin-user-menu__copy strong,
.admin-user-menu__copy small {
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
}
@media (max-width: 760px) {
  .admin-user-menu :deep(.el-icon) {
    display: none;
  }
  .admin-topbar__heading {
    margin-right: 0;
  }
}
</style>
