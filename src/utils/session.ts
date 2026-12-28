import { selected, multiEnv } from "@/api/scope";
const TOKEN_KEY = multiEnv
  ? "roamly.admin.token." + selected
  : "roamly.admin.token";
const storage = multiEnv ? window.sessionStorage : window.localStorage;

export function readAdminToken(): string | null {
  return storage.getItem(TOKEN_KEY);
}

export function writeAdminToken(token: string): void {
  storage.setItem(TOKEN_KEY, token);
}

export function clearAdminToken(): void {
  storage.removeItem(TOKEN_KEY);
}

export { TOKEN_KEY };
