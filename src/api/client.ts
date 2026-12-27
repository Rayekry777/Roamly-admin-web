import axios, { AxiosError, type AxiosInstance } from "axios";

import { apiBase, cloudDirect, controlEnabled, requestScope } from "./scope";
import type { ErrorResult, Result } from "@/types/http";
import { clearAdminToken, readAdminToken } from "@/utils/session";

let unauthorizedHandler: (() => void) | undefined;

export function setUnauthorizedHandler(handler?: () => void): void {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: ErrorResult["fieldErrors"] = [],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function isResult(value: unknown): value is Result<unknown> {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.code === "OK" &&
    typeof candidate.message === "string" &&
    "data" in candidate
  );
}

function isErrorResult(value: unknown): value is ErrorResult {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === "string" && typeof candidate.message === "string"
  );
}

function handleUnauthorized(error: ApiError): void {
  if (error.status !== 401) return;
  clearAdminToken();
  unauthorizedHandler?.();
}

export function mapHttpError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (!(error instanceof AxiosError)) {
    return new ApiError(0, "CLIENT_ERROR", "请求处理失败，请稍后重试");
  }
  if (!error.response)
    return new ApiError(0, "NETWORK_ERROR", "网络连接失败，请检查服务状态");
  const status = error.response.status;
  const body = error.response.data;
  if (
    cloudDirect &&
    status === 404 &&
    /^\/(health\/summary|metrics|logs|diagnostics|alerts)$/.test(
      error.config?.url ?? "",
    )
  ) {
    return new ApiError(
      404,
      "MONITOR_UNAVAILABLE",
      "当前微服务环境尚未提供此监控接口（404）",
    );
  }
  if (isErrorResult(body)) {
    return new ApiError(
      status,
      body.code,
      body.message,
      body.fieldErrors ?? [],
    );
  }
  return new ApiError(status, "RESPONSE_CONTRACT_INVALID", "服务响应格式异常");
}

const staleScope = () =>
  new ApiError(0, "SCOPE_CHANGED", "已切换环境，旧请求未更新页面");
export function createHttpClient(baseURL = apiBase): AxiosInstance {
  const client = axios.create({ baseURL, timeout: 10_000 });
  client.interceptors.request.use(
    (config) => {
      if (controlEnabled) {
        const scope = requestScope(config.method || "get", baseURL);
        if (
          !scope ||
          !config.url?.startsWith("/") ||
          config.url.startsWith("//")
        )
          throw new ApiError(400, "INVALID_SCOPE", "请求环境不正确");
        config.headers.delete("Authorization");
        config.headers.set(scope.headers);
        config.signal = scope.signal;
        config.baseURL = scope.baseURL;
        return config;
      }
      if (
        cloudDirect &&
        /^\/(?:alerts\/|channels(?:\/|$)|rules(?:\/|$)|maintenance(?:\/|$)|control(?:\/|$))/.test(
          config.url || "",
        )
      ) {
        throw new ApiError(403, "READ_ONLY", "微服务直连仅开放监控查询");
      }
      const token = readAdminToken();
      if (token) config.headers.Authorization = `Bearer ${token}`;
      return config;
    },
    (error: unknown) => {
      throw error;
    },
    { synchronous: true },
  );
  client.interceptors.response.use(
    (response) => {
      if (response.config.signal?.aborted) throw staleScope();
      if (response.status === 204) return undefined;
      const body: unknown = response.data;
      if (!isResult(body)) {
        throw new ApiError(
          response.status,
          "RESPONSE_CONTRACT_INVALID",
          "服务响应格式异常",
        );
      }
      return response.data.data;
    },
    (error: unknown) => {
      if (
        axios.isCancel(error) ||
        (axios.isAxiosError(error) && error.config?.signal?.aborted)
      )
        return Promise.reject(staleScope());
      const mapped = mapHttpError(error);
      handleUnauthorized(mapped);
      return Promise.reject(mapped);
    },
  );
  return client;
}

export const http = createHttpClient();

function readBlobText(blob: Blob): Promise<string> {
  if (typeof blob.text === "function") return blob.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

export async function mapBinaryHttpError(error: unknown): Promise<ApiError> {
  if (error instanceof ApiError) return error;
  if (!(error instanceof AxiosError) || !error.response) {
    return mapHttpError(error);
  }
  const body = error.response.data;
  if (body instanceof Blob) {
    try {
      const parsed: unknown = JSON.parse(await readBlobText(body));
      if (isErrorResult(parsed)) {
        return new ApiError(
          error.response.status,
          parsed.code,
          parsed.message,
          parsed.fieldErrors ?? [],
        );
      }
    } catch {
      // 非 JSON 二进制错误由统一契约异常处理。
    }
    return new ApiError(
      error.response.status,
      "RESPONSE_CONTRACT_INVALID",
      "服务响应格式异常",
    );
  }
  return mapHttpError(error);
}

export async function getBinary(
  path: string,
  baseURL = apiBase,
): Promise<Blob> {
  const scope = requestScope("get", baseURL);
  try {
    const response = await axios.get<Blob>(path, {
      timeout: 10_000,
      responseType: "blob",
      ...(scope ?? {
        baseURL,
        headers: readAdminToken()
          ? { Authorization: "Bearer " + readAdminToken() }
          : undefined,
      }),
    });
    if (scope?.signal.aborted) throw staleScope();
    return response.data;
  } catch (error) {
    const mapped = await mapBinaryHttpError(error);
    if (scope?.signal.aborted) throw staleScope();
    handleUnauthorized(mapped);
    throw mapped;
  }
}

export async function postBinary(
  path: string,
  data?: unknown,
  baseURL = apiBase,
): Promise<Blob> {
  const scope = requestScope("post", baseURL);
  try {
    const response = await axios.post<Blob>(path, data, {
      timeout: 30_000,
      responseType: "blob",
      ...(scope ?? {
        baseURL,
        headers: readAdminToken()
          ? { Authorization: "Bearer " + readAdminToken() }
          : undefined,
      }),
    });
    if (scope?.signal.aborted) throw staleScope();
    return response.data;
  } catch (error) {
    const mapped = await mapBinaryHttpError(error);
    if (scope?.signal.aborted) throw staleScope();
    handleUnauthorized(mapped);
    throw mapped;
  }
}

export function errorMessage(error: unknown): string {
  return mapHttpError(error).message;
}
