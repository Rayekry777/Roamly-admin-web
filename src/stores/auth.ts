import { defineStore } from "pinia";
import { computed, ref } from "vue";

import {
  changeContext,
  multiEnv,
  selected,
  normalizeAdmin,
  detectEnvironments,
  transitioning,
  type Environment,
  type EnvironmentInfo,
} from "@/api/scope";
import { getCurrentAdmin, loginAdmin, logoutAdmin } from "@/api/admin";
import type { CurrentAdmin } from "@/types/admin";
import {
  clearAdminToken,
  readAdminToken,
  writeAdminToken,
} from "@/utils/session";

export const useAuthStore = defineStore("admin-auth", () => {
  const token = ref(readAdminToken());
  const environments = ref<EnvironmentInfo[]>([]);
  const environment = computed(() => selected);
  const offline = computed(
    () => environments.value.find((x) => x.code === selected)?.online === false,
  );
  const issue = ref("");
  const initialized = ref(false);
  const current = ref<CurrentAdmin | null>(null);
  const loading = ref(false);
  const isAuthenticated = computed(() => Boolean(token.value));
  const forcePasswordChange = computed(
    () => current.value?.forcePasswordChange === true,
  );

  function clearSession(): void {
    changeContext();
    clearAdminToken();
    token.value = null;
    current.value = null;
  }

  async function initialize(auto = true) {
    if (!multiEnv) return;
    environments.value = await detectEnvironments();
    initialized.value = true;
    const online = environments.value.filter((e) => e.online);
    issue.value = online.length ? "" : "两个环境均未连接，请检查服务后重新检测";
    if (
      auto &&
      !token.value &&
      online.length === 1 &&
      online[0]!.code !== selected
    )
      await choose(online[0]!.code);
  }

  async function choose(code: Environment, switching = false) {
    if (!multiEnv || transitioning.value || loading.value) return false;
    if (switching) await initialize(false);
    if (!environments.value.some((e) => e.code === code && e.online)) {
      issue.value = "目标服务离线，已保留当前环境";
      return false;
    }
    if (code === selected) return true;
    transitioning.value = true;
    changeContext();
    try {
      if (token.value) await logoutAdmin();
    } catch {
      issue.value = "原环境未确认注销，请检查连接并重试";
      transitioning.value = false;
      return false;
    }
    clearSession();
    sessionStorage.setItem("roamly.env", code);
    window.location.replace("/login");
    return false;
  }
  async function loadCurrent(force = false): Promise<CurrentAdmin> {
    if (current.value && !force) return current.value;
    const profile = normalizeAdmin(await getCurrentAdmin());
    current.value = profile;
    return profile;
  }

  async function login(
    username: string,
    password: string,
  ): Promise<CurrentAdmin> {
    if (
      multiEnv &&
      (!initialized.value || offline.value || transitioning.value)
    )
      throw new Error("请先选择在线环境");
    loading.value = true;
    try {
      const session = await loginAdmin(username, password);
      writeAdminToken(session.token);
      token.value = session.token;
      return await loadCurrent(true);
    } catch (error) {
      clearSession();
      throw error;
    } finally {
      loading.value = false;
    }
  }

  async function logout(): Promise<void> {
    try {
      if (token.value) await logoutAdmin();
    } finally {
      clearSession();
    }
  }

  function hasPermission(permission?: string): boolean {
    return (
      !permission || current.value?.permissions.includes(permission) === true
    );
  }

  return {
    environments,
    environment,
    offline,
    initialized,
    issue,
    initialize,
    choose,
    token,
    current,
    loading,
    isAuthenticated,
    forcePasswordChange,
    clearSession,
    loadCurrent,
    login,
    logout,
    hasPermission,
  };
});
