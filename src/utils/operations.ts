import { onMounted, onBeforeUnmount, ref, shallowRef } from "vue";
import { errorMessage } from "@/api/client";
import { currentScope } from "@/api/scope";
export const labels: Record<string, string> = {
  UP: "正常",
  HEALTHY: "正常",
  OK: "正常",
  DOWN: "不可用",
  CRITICAL: "严重",
  ERROR: "异常",
  DEGRADED: "降级",
  STALE: "已过期",
  WARNING: "警告",
  WARN: "警告",
  UNKNOWN: "暂无数据",
  OFFLINE: "离线",
  ONLINE: "在线",
  ACTIVE: "生效",
  FIRING: "告警中",
  RESOLVED: "已恢复",
  ACKNOWLEDGED: "已确认",
  ACK: "已确认",
  INFO: "提示",
  FAILED: "失败",
  PARTIAL: "部分生效",
  PENDING: "待生效",
  SUPERSEDED: "已被替代",
  EMAIL: "邮件",
  IN_APP: "站内",
  WEBHOOK: "Webhook",
  DRAFT: "草稿",
  RELEASE: "发布",
  ROLLBACK: "回滚",
};
export function label(value?: string) {
  return value ? labels[value.toUpperCase()] || value : "暂无数据";
}
export function tone(value?: string) {
  const v = value?.toUpperCase() || "";
  if (
    [
      "UP",
      "HEALTHY",
      "OK",
      "ACTIVE",
      "RESOLVED",
      "ONLINE",
      "APPLIED",
      "SUCCESS",
    ].includes(v)
  )
    return "success";
  if (["CRITICAL", "DOWN", "ERROR", "FAILED", "OFFLINE", "FIRING"].includes(v))
    return "danger";
  if (
    ["WARNING", "WARN", "PARTIAL", "DEGRADED", "PENDING", "STALE"].includes(v)
  )
    return "warning";
  return "info";
}
const formatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});
export function stamp(value?: string) {
  return value && Number.isFinite(Date.parse(value))
    ? formatter.format(new Date(value))
    : "暂无数据";
}
export function useSnapshot<T>(
  loader: () => Promise<T>,
  seconds = 0,
  immediate = true,
) {
  const data = shallowRef<T>();
  const busy = ref(false),
    error = ref("");
  let timer: number | undefined;
  let disposed = false;
  const scope = currentScope();
  async function refresh() {
    if (busy.value || disposed || scope.signal.aborted) return;
    busy.value = true;
    try {
      const result = await loader();
      if (!disposed && !scope.signal.aborted) {
        data.value = result;
        error.value = "";
      }
    } catch (e) {
      if (!disposed && !scope.signal.aborted) error.value = errorMessage(e);
    } finally {
      busy.value = false;
    }
  }
  function tick() {
    if (document.visibilityState !== "hidden") void refresh();
  }
  onMounted(() => {
    if (immediate) void refresh();
    if (seconds) {
      timer = window.setInterval(tick, seconds * 1000);
      document.addEventListener("visibilitychange", tick);
    }
  });
  onBeforeUnmount(() => {
    disposed = true;
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", tick);
  });
  return { data, busy, error, refresh };
}
