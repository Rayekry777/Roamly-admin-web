/** -1 只取消请求次数上限。免费 Token、有效期和预留量仍然生效。 */
export const UNLIMITED_CALLS = -1;
export const MAX_DAILY_CALLS = 100_000;

export function validDailyLimit(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= UNLIMITED_CALLS &&
    value <= MAX_DAILY_CALLS
  );
}

export function dailyLimitLabel(value: unknown): string {
  if (!validDailyLimit(value)) return "未知";
  if (value === UNLIMITED_CALLS) return "不限每日次数";
  if (value === 0) return "停用模型请求";
  return value.toLocaleString("zh-CN") + " 次/日";
}

export function remainingCallsLabel(calls?: number | null): string {
  if (calls === UNLIMITED_CALLS) return "不设日上限";
  if (calls == null || !Number.isSafeInteger(calls) || calls < 0) return "未知";
  return calls.toLocaleString("zh-CN") + " 次";
}

export function remainingTokensLabel(tokens?: number | null): string {
  if (tokens == null || !Number.isSafeInteger(tokens) || tokens < 0)
    return "未知";
  return tokens.toLocaleString("zh-CN") + " Token";
}
