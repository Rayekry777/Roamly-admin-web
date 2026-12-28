/** -1 只取消请求次数上限。免费资格和有效期仍须核验。 */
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
  return "启用（旧次数限制已取消）";
}
