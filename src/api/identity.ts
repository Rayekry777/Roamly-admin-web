import axios from "axios";
import { ApiError, mapHttpError } from "./client";
import {
  writeHeaders,
  type Environment,
  type EnvironmentContext,
  type ControlSession,
} from "./scope";
import type { Result } from "@/types/http";

async function identity<T>(path: string, body?: object): Promise<T> {
  try {
    const { data, status } = await axios.request<Result<T>>({
      baseURL: "/control",
      url: path,
      method: body ? "POST" : "GET",
      data: body,
      headers: body ? writeHeaders() : {},
      timeout: 10000,
    });
    if (status === 204) return undefined as T;
    if (data?.code !== "OK" || !("data" in data))
      throw new ApiError(status, "CONTROL_CONTRACT", "统一认证响应异常");
    return data.data as T;
  } catch (e) {
    throw mapHttpError(e);
  }
}
export const getControlSession = () => identity<ControlSession>("/session");
export const exchange = (envCode: Environment) =>
  identity<EnvironmentContext>("/contexts", { envCode });
export const endControlSession = () =>
  identity<{ logoutUrl?: string }>("/logout", {});
