import { http } from "./client";
import { cloudDirect } from "./scope";
const metricNames: Record<string, string> = {
  cpu: "CPU 使用率",
  memory: "内存使用率",
  disk: "根分区使用率",
  networkRx: "网络接收速率",
  networkTx: "网络发送速率",
  containers: "运行容器数",
  containerMemory: "容器工作集内存",
  containerRestarts: "容器重启次数",
  containerAbnormal: "异常容器数",
  heap: "JVM 已用堆内存",
  api: "API 探测延迟",
  rate5xx: "5xx 错误率",
  p95: "接口 P95 延迟",
  model: "模型状态",
  modelErrors: "模型失败次数（5 分钟）",
  modelLatency: "模型平均延迟",
  tokens: "模型用量（1 小时）",
  version: "最低配置版本",
  configErrors: "回执异常（5 分钟）",
  releasePending: "待确认发布",
  dbActive: "数据库活跃连接",
  dbPending: "数据库等待连接",
  modelSuccessRate: "模型成功率（5 分钟）",
};
export function metricName(key: string) {
  return Object.hasOwn(metricNames, key) ? metricNames[key] : key;
}

export interface Metric {
  name: string;
  value: number | null;
  unit: string;
  checkedAt?: string;
}
/** 只缩放展示数值，趋势与读数保留同一份原始采样。 */
export function metricDisplay({ value, unit }: Metric) {
  if (value === null || !Number.isFinite(value))
    return { text: "暂无数据", unit: "" };
  let scaled = value;
  if (unit === "B" || unit === "B/s") {
    const suffix = unit === "B/s" ? "/s" : "";
    for (const label of ["KiB", "MiB", "GiB", "TiB"]) {
      if (Math.abs(scaled) < 1024) break;
      scaled /= 1024;
      unit = label + suffix;
    }
  }
  const text =
    scaled > 0 && scaled < 0.01
      ? "< 0.01"
      : scaled.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
  return { text, unit };
}
export interface Health {
  status: string;
  checkedAt: string;
  services: Array<{
    name: string;
    status: string;
    latencyMs: number | null;
    detail: string;
    checkedAt: string;
  }>;
  metrics: Metric[];
}
export interface AlertItem {
  id: string;
  severity: string;
  title: string;
  detail: string;
  status: string;
  createdAt: string;
  read: boolean;
  ackBy?: string;
}
export interface Channel {
  id: string;
  type: string;
  enabled: boolean;
  recipient: string;
  severity: string;
  configured: boolean;
  pendingCount?: number;
  failedCount?: number;
  sentCount?: number;
}
export interface Rule {
  id: string;
  version: number;
  name: string;
  enabled: boolean;
  threshold: number;
  duration: number;
}
export interface LogLine {
  time: string;
  service: string;
  message: string;
}

export const getHealth = (): Promise<Health> => http.get("/health/summary");
export const getMetrics = (): Promise<Metric[]> => http.get("/metrics");
export const diagnose = (): Promise<Health> => http.post("/diagnostics", {});
export const getLogs = (params: {
  service?: string;
  traceId?: string;
  minutes: number;
  limit: number;
}): Promise<LogLine[]> => http.get("/logs", { params });
export async function getAlerts(): Promise<AlertItem[]> {
  const alerts = await http.get<AlertItem[], AlertItem[]>("/alerts");
  return cloudDirect ? alerts.filter((a) => a.status !== "RESOLVED") : alerts;
}
export const updateAlert = (
  id: string,
  action: "read" | "ack",
  reason: string,
) => http.post("/alerts/" + encodeURIComponent(id) + "/" + action, { reason });
export const getChannels = (): Promise<Channel[]> => http.get("/channels");
export const saveChannel = ({ id, enabled, severity }: Channel) =>
  http.put("/channels/" + encodeURIComponent(id), { enabled, severity });
export const testChannel = (id: string) =>
  http.post("/channels/" + encodeURIComponent(id) + "/test", {});
export const getRules = (): Promise<Rule[]> => http.get("/rules");
export const saveRule = ({ id, enabled, threshold, duration, version }: Rule) =>
  http.put("/rules/" + encodeURIComponent(id), {
    version,
    enabled,
    threshold,
    duration,
  });
export const maintenance = (minutes: number, reason: string) =>
  http.post("/maintenance", { minutes, reason });
/** 网关可能按降序返回同一指标的多条采样。按服务提供的时间排序，保留缺失值。 */
export function groupMetrics(samples: Metric[]) {
  const groups = new Map<string, Metric[]>();
  for (const item of samples) {
    const entries = groups.get(item.name) || [];
    entries.push(item);
    groups.set(item.name, entries);
  }
  const latest: Metric[] = [],
    history = new Map<string, number[]>();
  for (const [name, entries] of groups) {
    entries.sort(
      (a, b) =>
        (Date.parse(a.checkedAt || "") || 0) -
        (Date.parse(b.checkedAt || "") || 0),
    );
    latest.push(entries[entries.length - 1]!);
    history.set(
      name,
      entries.flatMap((item) =>
        item.value != null && Number.isFinite(item.value) ? [item.value] : [],
      ),
    );
  }
  return { latest, history };
}
