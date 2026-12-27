import { defineStore } from "pinia";
import { computed, ref } from "vue";

import { getControlSession, exchange, endControlSession } from "@/api/identity";
import {
  changeContext,
  cloudDirect,
  controlEnabled,
  context,
  normalizeAdmin,
  setCsrf,
  transitioning,
  type Environment,
  type EnvironmentInfo,
} from "@/api/scope";
import { mapHttpError } from "@/api/client";
import { getCurrentAdmin, loginAdmin, logoutAdmin } from "@/api/admin";
import type { CurrentAdmin } from "@/types/admin";
import {
  clearAdminToken,
  readAdminToken,
  writeAdminToken,
} from "@/utils/session";

export const useAuthStore = defineStore("admin-auth", () => {
  if (controlEnabled) clearAdminToken();
  const token = ref<string | null>(controlEnabled ? null : readAdminToken());
  const principal = ref("");
  const environments = ref<EnvironmentInfo[]>([]);
  const environment = computed(() =>
    cloudDirect ? "cloud" : context.value?.envCode,
  );
  const offline = computed(() => !!context.value?.offline);
  const issue = ref("");
  const initialized = ref(false);
  let serial = 0;
  const remembered = "roamly.control.environment";
  const selectedKey = "roamly.control.operator";
  const current = ref<CurrentAdmin | null>(null);
  const loading = ref(false);
  const isAuthenticated = computed(() =>
    controlEnabled ? !!context.value && !!current.value : Boolean(token.value),
  );
  const forcePasswordChange = computed(
    () => current.value?.forcePasswordChange === true,
  );

  function clearSession(): void {
    serial++;
    if (controlEnabled) {
      changeContext();
      transitioning.value = false;
      setCsrf("");
      principal.value = "";
      environments.value = [];
      sessionStorage.removeItem(remembered);
      sessionStorage.removeItem(selectedKey);
    }
    clearAdminToken();
    token.value = null;
    current.value = null;
  }

  async function choose(envCode: Environment, switching = false) {
    if (
      !controlEnabled ||
      !environments.value.some((env) => env.code === envCode)
    )
      return false;
    const request = ++serial;
    loading.value = true;
    issue.value = "";
    try {
      const next = await exchange(envCode);
      if (request !== serial) return false;
      if (
        !next.contextId ||
        next.envCode !== envCode ||
        next.admin?.status !== "ACTIVE"
      ) {
        issue.value = "当前环境未授权或账号已停用";
        return false;
      }
      const profile = normalizeAdmin(next.admin);
      if (next.offline)
        profile.permissions = profile.permissions.filter(
          (p) => p === "admin:dashboard:read" || p === "admin:monitor:read",
        );
      if (switching) transitioning.value = true;
      changeContext({ ...next, admin: profile });
      current.value = profile;
      sessionStorage.setItem(remembered, envCode);
      sessionStorage.setItem(selectedKey, principal.value);
      return true;
    } catch (e) {
      if (request === serial) {
        const error = mapHttpError(e);
        issue.value =
          error.status === 403
            ? "此账号未获目标环境授权"
            : error.status === 503
              ? "目标环境暂时不可用，请选择其他环境"
              : error.message;
      }
      return false;
    } finally {
      if (request === serial) loading.value = false;
    }
  }

  let restoring: Promise<void> | undefined;
  async function initialize(restore = true) {
    if (!controlEnabled) return;
    if (restoring) return restoring;
    const request = ++serial;
    issue.value = "";
    loading.value = true;
    restoring = (async () => {
      try {
        const data = await getControlSession();
        if (request !== serial) return;
        setCsrf(data.csrfToken);
        principal.value = data.displayName;
        environments.value = data.environments.filter(
          (e) => e.code === "mono" || e.code === "cloud",
        );
        const saved = sessionStorage.getItem(remembered);
        if (
          restore &&
          sessionStorage.getItem(selectedKey) === principal.value &&
          (saved === "mono" || saved === "cloud")
        )
          await choose(saved);
      } catch (e) {
        if (request !== serial) return;
        const problem = mapHttpError(e);
        if (problem.status !== 401)
          issue.value =
            problem.status === 403
              ? "当前身份尚未关联可用环境，请联系平台管理员。"
              : "统一认证暂不可用，请稍后重试。";
      } finally {
        initialized.value = true;
        loading.value = false;
        restoring = undefined;
      }
    })();
    return restoring;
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
    if (controlEnabled) throw new Error("请使用统一登录");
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
      if (controlEnabled) {
        const result = await endControlSession();
        if (result?.logoutUrl) {
          const target = new URL(result.logoutUrl, location.origin);
          if (target.protocol === "https:" || target.origin === location.origin)
            location.assign(target.href);
        }
      } else if (token.value) await logoutAdmin();
    } finally {
      clearSession();
      if (controlEnabled && typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel("roamly-control-auth");
        channel.postMessage("logout");
        channel.close();
      }
    }
  }

  function hasPermission(permission?: string): boolean {
    return (
      !permission || current.value?.permissions.includes(permission) === true
    );
  }

  return {
    principal,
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
