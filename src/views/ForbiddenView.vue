<script setup lang="ts">
import { WarningFilled } from "@element-plus/icons-vue";
import { ElButton } from "element-plus";
import { useRouter } from "vue-router";

import { useAuthStore } from "@/stores/auth";
import { envName } from "@/api/scope";
const auth = useAuthStore();
const router = useRouter();
</script>

<template>
  <section class="forbidden">
    <WarningFilled />
    <h1>无权访问此页面</h1>
    <p>
      {{ envName(auth.environment) }} ·
      {{ auth.current?.roleLabel }} 未获得访问权限。
    </p>
    <ElButton type="primary" @click="router.push('/dashboard')"
      >返回运营摘要</ElButton
    >
  </section>
</template>

<style scoped>
.forbidden {
  display: grid;
  min-height: 56vh;
  padding: 24px;
  border-radius: 8px;
  background: white;
  border: 1px solid var(--roamly-border);
  text-align: center;
  place-content: center;
  justify-items: center;
}
.forbidden svg {
  width: 42px;
  color: var(--roamly-accent);
}
.forbidden h1 {
  margin: 18px 0 6px;
  font-size: 22px;
}
.forbidden p {
  margin: 0 0 22px;
  color: var(--roamly-muted);
  font-size: 14px;
}
</style>
