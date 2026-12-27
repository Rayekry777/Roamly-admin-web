<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import { context, controlEnabled, transitioning } from "@/api/scope";
import { useAuthStore } from "@/stores/auth";
const route = useRoute();
const auth = useAuthStore();
// 先卸载旧页面（含传送到 body 的确认框），禁止旧路由在新环境自动加载。
const visible = computed(
  () =>
    !controlEnabled ||
    (!transitioning.value &&
      (route.meta.public ||
        (auth.isAuthenticated &&
          auth.hasPermission(route.meta.permission) &&
          (!auth.forcePasswordChange || route.name === "force-password")))),
);
</script>
<template>
  <RouterView v-if="visible" :key="context?.contextId" />
  <main v-else class="loading-session" role="status">正在核对环境和权限…</main>
</template>
<style scoped>
.loading-session {
  min-height: 100vh;
  display: grid;
  place-items: center;
  color: #595472;
  font-size: 15px;
}
</style>
