import { http } from "./client";
import type { Environment } from "./scope";
import type { PageResult } from "@/types/http";
import { dailyLimitLabel } from "@/utils/ai-quota";

export const snapshotModel = "deepseek-v4.1-flash-1214";
export interface AiConfig {
  enabled: boolean;
  actionsEnabled: boolean;
  providerRef: string;
  region: string;
  credentialRef: string;
  main: { enabled: boolean; model: string };
  light: { enabled: boolean; model: string };
  inference: {
    temperature: number;
    maxTokens: number;
    enableThinking: boolean;
    timeoutMs: number;
  };
  prompts: { persona: string; recommendation: string; followUp: string };
  tools: { enabled: string[]; maxCalls: number };
  memory: {
    readEnabled: boolean;
    learningEnabled: boolean;
    retentionDays: number;
  };
  audio: {
    asrEnabled: boolean;
    ttsEnabled: boolean;
    asrModel: string;
    ttsModel: string;
    speaker: string;
    timeoutMs: number;
  };
  /** dailyLimit 为 -1 时不限次数，0 时停用，其余为每日请求上限。 */
  quota: { dailyLimit: number; reserveTokens: number };
}
export interface AiState {
  envCode: Environment;
  activeRevision: string;
  draftId?: string;
  lockVersion: number;
  policyEpoch: number;
  config: AiConfig;
  draft?: AiConfig;
  credentialConfigured: boolean;
  checksum: string;
}
export interface Capabilities {
  models: string[];
  tools: string[];
  credentialConfigured: boolean;
  envCode: Environment;
  quotaVerified: boolean;
}
export interface Validation {
  retentionImpact?: {
    previousDays: number;
    retentionDays: number;
    affectedUsers: number;
    affectedPreferences: number;
    affectedSignals: number;
    available: boolean;
  };
  valid: boolean;
  draftId?: string;
  lockVersion: number;
  errors: Record<string, string>;
  diff: string[];
  checksum: string;
}
export interface Revision {
  id: string;
  kind: "DRAFT" | "RELEASE" | "ROLLBACK";
  operatorId: string;
  reason: string;
  checksum: string;
  createdAt: string;
  baseRevision: string;
  sourceRevision?: string;
  config: AiConfig;
  diff: string[];
}
export interface Release {
  id: string;
  status: "PENDING" | "PARTIAL" | "ACTIVE" | "FAILED" | "SUPERSEDED";
  expected: number;
  applied: number;
  instances: {
    instanceId: string;
    revision: string;
    checksum: string;
    status: string;
    code?: string;
    updatedAt: string;
  }[];
}
export interface PublishInput {
  action: "PUBLISH" | "ROLLBACK";
  draftId?: string;
  sourceRevision?: string;
  expectedActive: string;
  lockVersion: number;
  reason: string;
}
export interface Confirmation {
  confirmationId: string;
  expiresAt: string;
  checksum: string;
  diff: string[];
}
export interface Usage {
  source?: string;
  complete?: boolean;
  todayTokens?: number | null;
  todayRequests?: number;
  missing?: number;
  failures?: number;
  cancelled?: number;
  instances?: {
    instanceId: string;
    reason?: string;
    validUntil?: string;
    pending?: number;
    lost?: number;
  }[];
  quotaVerified: boolean;
  requests: number;
  tokens: number | null;
  credentialConfigured?: boolean;
  items: {
    envCode?: string;
    role?: string;
    avgMs?: number;
    model?: string;
    reason?: string;
    instanceId?: string;
    requests?: number;
    tokens?: number;
  }[];
}
export interface Probe {
  status: string;
  code: string;
  message: string;
  credentialConfigured: boolean;
  elapsedMs: number;
}
export interface DraftInput {
  baseRevision: string;
  lockVersion: number;
  config: AiConfig;
  reason?: string;
}
const root = "/v1/admin/ai";
// 局域网开发站点可能不提供 randomUUID，保留可按原请求回查的唯一编号。
export function aiRequestId(): string {
  return (
    crypto.randomUUID?.() ??
    "ai-" +
      Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("")
  );
}
const keyed = (id = aiRequestId()) => ({
  headers: { "Idempotency-Key": id },
});
export const readConfig = (): Promise<AiState> => http.get(root + "/config");
export const readCapabilities = (): Promise<Capabilities> =>
  http.get(root + "/capabilities");
export const readUsage = (): Promise<Usage> => http.get(root + "/usage");
export const draft = (input: DraftInput, save = false): Promise<Validation> =>
  save
    ? http.put(root + "/draft", input, keyed())
    : http.post(root + "/draft/validate", input, keyed());
export const probe = (): Promise<Probe> =>
  http.post(root + "/probes", { mode: "LOCAL" }, keyed());
export const readRevision = (id: string): Promise<Revision> =>
  http.get(root + "/revisions/" + encodeURIComponent(id));
export const lookupSubmission = (key: string): Promise<Release> =>
  http.get(root + "/releases/by-request/" + encodeURIComponent(key));
export const readRelease = (id: string): Promise<Release> =>
  http.get(root + "/releases/" + encodeURIComponent(id));
export const revisions = (page = 1, size = 20): Promise<PageResult<Revision>> =>
  http.get(root + "/revisions", { params: { page, size } });
export const prepare = (input: PublishInput): Promise<Confirmation> =>
  http.post(root + "/confirmations", input, keyed());
export const publish = (
  input: PublishInput,
  confirmationId: string,
  key: string,
): Promise<Release> =>
  http.post(
    root + (input.action === "PUBLISH" ? "/releases" : "/rollbacks"),
    { ...input, confirmationId },
    keyed(key),
  );

export const tools: Record<string, string> = {
  getWeather: "天气",
  readPreferences: "偏好读取",
  searchShops: "门店检索",
  listProducts: "套餐列表",
  readReviews: "用户评价",
  readPosts: "探店动态",
  compareProducts: "套餐对比",
  planRoute: "地图路线",
  nextPage: "换一批",
  listMyVouchers: "本人券包",
  listMyOrders: "本人订单",
  previewPurchase: "下单预览",
  previewCancel: "取消预览",
};
export const fields: Record<string, string> = {
  enabled: "助手开关",
  actionsEnabled: "交易预览",
  "main.enabled": "主角色",
  "main.model": "主模型",
  "light.enabled": "轻量角色",
  "light.model": "轻量模型",
  "inference.temperature": "随机性",
  "inference.maxTokens": "最大输出 Token",
  "inference.timeoutMs": "推理超时",
  "inference.enableThinking": "深度思考",
  "prompts.persona": "助手人设",
  "prompts.recommendation": "推荐规则",
  "prompts.followUp": "追问模板",
  "tools.enabled": "工具范围",
  "tools.maxCalls": "工具调用上限",
  "memory.readEnabled": "记忆读取",
  "memory.learningEnabled": "偏好学习",
  "memory.retentionDays": "保留天数",
  "audio.asrEnabled": "语音识别",
  "audio.ttsEnabled": "语音播报",
  "audio.asrModel": "识别模型",
  "audio.ttsModel": "播报模型",
  "audio.speaker": "音色",
  "audio.timeoutMs": "语音超时",
  "quota.dailyLimit": "文本调用",
  "quota.reserveTokens": "旧版预留值（不再生效）",
};
export function differences(active: AiConfig, edit: AiConfig) {
  function field(config: AiConfig, key: string): unknown {
    return key
      .split(".")
      .reduce<unknown>(
        (obj, part) => (obj as Record<string, unknown>)?.[part],
        config,
      );
  }
  return Object.entries(fields).flatMap(([key, title]) => {
    const before = field(active, key),
      after = field(edit, key);
    return JSON.stringify(before) === JSON.stringify(after)
      ? []
      : [
          {
            key,
            title,
            before: printValue(key, before),
            after: printValue(key, after),
          },
        ];
  });
}
function printValue(key: string, value: unknown) {
  if (key === "quota.dailyLimit") return dailyLimitLabel(value);
  if (Array.isArray(value))
    return value.map((t) => tools[t] || t).join("、") || "未开启";
  if (typeof value === "boolean") return value ? "开启" : "关闭";
  return String(value ?? "—");
}
export function actionable(state: Release) {
  return (
    state.status === "ACTIVE" &&
    state.expected > 0 &&
    state.expected === state.applied
  );
}
export function releaseStatus(state: Release) {
  if (actionable(state)) return "已生效";
  if (state.status === "SUPERSEDED") return "已被替代";
  if (state.status === "FAILED") return "加载失败";
  return state.applied > 0 ? "部分生效" : "等待回执";
}
export function releaseKey(env: string, operator: string) {
  return "roamly.ai.pending." + env + "." + operator;
}

export type Target = "ACTIVE" | "DRAFT" | "BOTH";
export type EvaluationItem = {
  caseIndex: number;
  side: Exclude<Target, "BOTH">;
  revision: string;
  engine: string;
  caption: string;
  reference?: string;
  trace: { name: string; elapsedMs: number; ok: boolean }[];
  model: string;
  checksum: string;
  warnings?: string[];
  evidence?: string[];
  allowed?: string[];
  checks?: Record<string, boolean>;
  status: string;
  cards?: { kind: string; title: string; detail: string }[];
  requests: number;
  tokens?: number;
  elapsedMs: number;
  firstMs?: number;
};
export type Evaluation = {
  evaluationId: string;
  mandatory?: boolean;
  gatePassed?: boolean;
  lock?: number;
  environment: Environment;
  live: boolean;
  status: string;
  active: string;
  startedAt: number;
  items?: EvaluationItem[];
  count: number;
  target: Target;
  chained: boolean;
  stoppedSides?: string[];
  city: string;
};
type Preview = {
  previewId: string;
  digest: string;
  maxCalls: number;
  count: number;
  environment: Environment;
  live: boolean;
};
export type ExecutionTrace = {
  episode?: string;
  sequence?: number;
  cards?: number;
  traceId: string;
  at: number;
  goal: string;
  outcome: string;
  elapsed: number;
  revision: string;
  steps: { name: string; ms: number; ok: boolean }[];
};
export type Diagnostics = {
  environment: Environment;
  suite: string;
  smoke: boolean;
  quality: { passed: boolean; reasons: string[]; binding?: string };
  traces: ExecutionTrace[];
};
export const readDiagnostics = (): Promise<Diagnostics> =>
  http.get(root + "/diagnostics");
const evaluations = root + "/evaluations";
export const previewEvaluation = (
  state: AiState,
  target: Target,
  cityCode: string,
  questions: string[],
  live: boolean,
  chained = false,
): Promise<Preview> =>
  http.post(evaluations + "/preview", {
    cityCode,
    questions,
    target,
    mode: live ? "LIVE" : "CHECK",
    chained: live && chained,
    activeRevision: state.activeRevision,
    draftId: state.draftId,
    lockVersion: state.lockVersion,
  });
export const startEvaluation = (
  { previewId, digest, live }: Preview,
  key: string,
): Promise<Evaluation> =>
  http.post(evaluations, { previewId, digest, confirmLive: live }, keyed(key));
export const evaluationHistory = (): Promise<Evaluation[]> =>
  http.get(evaluations);
export const readEvaluation = (
  id = "latest",
): Promise<Evaluation | { status: "EMPTY" }> =>
  http.get(evaluations + "/" + encodeURIComponent(id));
export const cancelEvaluation = (
  id: string,
  side?: "ACTIVE" | "DRAFT",
): Promise<Evaluation> =>
  http.post(
    evaluations +
      "/" +
      encodeURIComponent(id) +
      "/cancel" +
      (side ? "?side=" + side : ""),
    {},
    keyed(),
  );
