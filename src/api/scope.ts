import { shallowRef } from "vue";
import type { CurrentAdmin } from "@/types/admin";

export const multiEnv = import.meta.env.VITE_LOCAL_ENVIRONMENTS === "true";
export const selected: Environment =
  multiEnv && sessionStorage.getItem("roamly.env") === "mono"
    ? "mono"
    : multiEnv || import.meta.env.VITE_CLOUD_DIRECT === "true"
      ? "cloud"
      : "mono";
export const cloudDirect = selected === "cloud";
export const monitoringEnabled = multiEnv || cloudDirect;
export const apiBase = cloudDirect
  ? "/api"
  : multiEnv
    ? "/mono"
    : (import.meta.env.VITE_API_BASE_URL ?? "/api");
export async function detectEnvironments(): Promise<EnvironmentInfo[]> {
  return Promise.all(
    (["cloud", "mono"] as const).map(async (code) => {
      let online = false;
      try {
        const response = await fetch(
          (code === "cloud" ? "/api" : "/mono") + "/v1/cities",
          {
            credentials: "omit",
            redirect: "error",
            cache: "no-store",
            signal: AbortSignal.timeout(2500),
          },
        );
        online = response.ok && (await response.json()).code === "OK";
      } catch {
        online = false;
      }
      return { code, name: envName(code), online };
    }),
  );
}
export type Environment = "mono" | "cloud";
export type EnvironmentInfo = {
  code: Environment;
  name: string;
  online: boolean;
};
// 每个标签页只在内存保有当前上下文。切换时旧的请求、下载和 SSE 一并失效。
export const transitioning = shallowRef(false);
let controller = new AbortController();
export function changeContext() {
  const old = controller;
  controller = new AbortController();
  old.abort();
}
export function currentScope() {
  return {
    signal: controller.signal,
    baseURL: apiBase,
  };
}
export const envName = (code: string = selected) =>
  code === "mono"
    ? "单体"
    : multiEnv || cloudDirect
      ? "微服务 · " + (import.meta.env.VITE_ROAMLY_HOST || "192.168.126.129")
      : "微服务";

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
  SUBSCRIPTION_MANAGE: "subscription:manage",
  STORAGE_READ: "storage:read",
  STORAGE_MANAGE: "storage:manage",
  MONITOR_READ: "monitor:read",
  DIAGNOSTIC_READ: "diagnostic:read",
  ALERT_ACK: "alert:ack",
};
export function normalizeAdmin(admin: CurrentAdmin): CurrentAdmin {
  const accepted = new Set(Object.values(permissions).map((v) => "admin:" + v));
  const list = admin.permissions.map((p) =>
    Object.hasOwn(permissions, p) ? "admin:" + permissions[p] : p,
  );
  if (monitoringEnabled) {
    // 告警处置要求后端明确授权，独立只读模式不开放处置。
    if (!multiEnv) accepted.delete("admin:alert:ack");
    if (
      admin.role === "PLATFORM_ADMIN" &&
      admin.status === "ACTIVE" &&
      !admin.forcePasswordChange
    ) {
      if (!multiEnv) list.push("admin:monitor:read", "admin:diagnostic:read");
    } else {
      accepted.delete("admin:alert:ack");
      accepted.delete("admin:monitor:read");
      accepted.delete("admin:diagnostic:read");
    }
  }
  return {
    ...admin,
    permissions: [...new Set(list.filter((p) => accepted.has(p)))],
  };
}
