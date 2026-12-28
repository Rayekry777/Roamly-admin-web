import { http } from "./client";

export interface Container {
  id: string;
  name: string;
  project: string;
  service: string;
  state: string;
  health: string;
  group?: string;
  restarts: number | null;
  exitCode: number | null;
  cpu: string | null;
  memory: string | null;
  started: string | null;
  finished: string | null;
  ports: string[];
}
export interface Host {
  host: string;
  local: boolean;
  online: boolean;
  stats: boolean;
  checkedAt: string | null;
  rows: Container[];
}
export interface NacosSnapshot {
  namespace: string;
  checkedAt: string;
  services: Array<{
    name: string;
    groupName: string;
    ipCount: number;
    healthyInstanceCount: number;
    clusterCount: number;
  }> | null;
  configs: Array<{
    groupName: string;
    dataId: string;
    type: string;
    appName: string;
  }> | null;
}
export interface ConsoleAccess {
  url: string;
  expiresAt: string;
}
export const readFleet = (): Promise<Host[]> => http.get("/containers");
export const readNacos = (): Promise<NacosSnapshot> => http.get("/nacos");
export const startConsole = (name: string): Promise<ConsoleAccess> =>
  http.post("/" + name + "/console", {}, { timeout: 15000 });
export const stateLabels: Record<string, string> = {
  missing: "缺失",
  running: "运行中",
  created: "已创建",
  dead: "已失效",
  exited: "已退出",
  paused: "已暂停",
  removing: "移除中",
  restarting: "重启中",
};
export const healthLabels: Record<string, string> = {
  healthy: "健康",
  unhealthy: "不健康",
  starting: "启动中",
  none: "未配置",
};
export const retired = (row: Container) =>
  row.service === "roamly-quota" && row.state === "exited";
export function attention(row: Container) {
  if (retired(row)) return false;
  return (
    row.service === "roamly-quota" ||
    row.state !== "running" ||
    row.health === "unhealthy" ||
    row.health === "starting"
  );
}
export function group(row: Container) {
  if (retired(row)) return "历史组件";
  const labels: Record<string, string> = {
    core: "数据服务",
    monitor: "可观测性",
    apps: "业务服务",
    middleware: "中间件",
  };
  return labels[row.group ?? ""] ?? "其他";
}
export const closeConsole = () => http.post("/close/console", {});
