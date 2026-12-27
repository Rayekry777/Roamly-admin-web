import { shallowRef } from "vue";
import type { CurrentAdmin } from "@/types/admin";

export const controlEnabled = import.meta.env.VITE_CONTROL_ENABLED === "true";
export const cloudDirect =
  !controlEnabled && import.meta.env.VITE_CLOUD_DIRECT === "true";
export const monitoringEnabled = controlEnabled || cloudDirect;
export const apiBase = cloudDirect
  ? "/api"
  : (import.meta.env.VITE_API_BASE_URL ?? "/api");
export type Environment = "mono" | "cloud";
export type EnvironmentInfo = {
  code: Environment;
  name: string;
  online: boolean;
};
export interface ControlSession {
  displayName: string;
  environments: EnvironmentInfo[];
  csrfToken: string;
}
export interface EnvironmentContext {
  contextId: string;
  envCode: Environment;
  admin: CurrentAdmin;
  offline?: boolean;
}

// 每个标签页只在内存保有当前上下文。切换时旧的请求、下载和 SSE 一并失效。
export const transitioning = shallowRef(false);
export const context = shallowRef<EnvironmentContext>();
let controller = new AbortController();
let csrf = "";
export const setCsrf = (value: string) => {
  csrf = value;
};
export const writeHeaders = (): Record<string, string> =>
  csrf ? { "X-CSRF-TOKEN": csrf } : {};
export function changeContext(next?: EnvironmentContext) {
  const old = controller;
  controller = new AbortController();
  context.value = next;
  old.abort();
}
export function currentScope() {
  const current = context.value;
  return {
    signal: controller.signal,
    baseURL: current ? "/control/e/" + current.envCode : "",
    contextId: current?.contextId,
  };
}
export const envName = (code?: string) =>
  code === "mono"
    ? "单体"
    : cloudDirect
      ? "微服务 · 192.168.126.129"
      : code === "cloud"
        ? "微服务"
        : "本地环境";

export function requestScope(method: string, baseURL: string) {
  if (!controlEnabled) return;
  const scope = currentScope();
  if (!scope.contextId) throw new Error("请选择已授权的环境");
  const write = !["get", "head", "options"].includes(method.toLowerCase());
  if (write && !csrf) throw new Error("登录已失效，请重新登录");
  return {
    baseURL: scope.baseURL || baseURL,
    headers: {
      "X-Control-Context": scope.contextId,
      ...(write ? writeHeaders() : {}),
    },
    signal: scope.signal,
  };
}

const permissions: Record<string, string> = {
  DASHBOARD_READ: "dashboard:read",
  ADMIN_USER_MANAGE: "user:manage",
  MERCHANT_APPLICATION_REVIEW: "merchant-application:review",
  SHOP_GOVERN: "shop:govern",
  VOUCHER_REVIEW: "voucher:review",
  TRADE_READ: "trade:read",
  REFUND_MANAGE: "refund:manage",
  COMMISSION_MANAGE: "commission:manage",
  SETTLEMENT_MANAGE: "settlement:manage",
  AUDIT_READ: "audit:read",
  CUSTOMER_SERVICE_READ: "customer-service:read",
  CUSTOMER_SERVICE_MANAGE: "customer-service:manage",
  AI_READ: "ai:read",
  AI_EDIT: "ai:edit",
  AI_PUBLISH: "ai:publish",
  AI_ROLLBACK: "ai:rollback",
  MONITOR_READ: "monitor:read",
  DIAGNOSTIC_READ: "diagnostic:read",
  ALERT_ACK: "alert:ack",
  ALERT_MANAGE: "alert:manage",
};
export function normalizeAdmin(admin: CurrentAdmin): CurrentAdmin {
  const accepted = new Set(Object.values(permissions).map((v) => "admin:" + v));
  const list = admin.permissions.map((p) =>
    Object.hasOwn(permissions, p) ? "admin:" + permissions[p] : p,
  );
  if (cloudDirect) {
    // 直连只提供值班查询，后端每次重新校验当前业务身份。AI 仍使用真实权限。
    accepted.delete("admin:alert:ack");
    accepted.delete("admin:alert:manage");
    if (
      admin.role === "PLATFORM_ADMIN" &&
      admin.status === "ACTIVE" &&
      !admin.forcePasswordChange
    ) {
      list.push("admin:monitor:read", "admin:diagnostic:read");
    } else {
      accepted.delete("admin:monitor:read");
      accepted.delete("admin:diagnostic:read");
    }
  }
  return {
    ...admin,
    permissions: [...new Set(list.filter((p) => accepted.has(p)))],
  };
}
