import { apiBase, controlEnabled, currentScope } from "./scope";
import { http } from "./client";

interface EventTicket {
  ticket: string;
  expiresAt: string;
}
export interface AdminRealtimeEvent {
  eventId?: string;
  type: string;
  resourceId?: string;
  shopId?: string;
  requiredPermission?: string;
  occurredAt?: string;
}

export function startAdminRealtime(options: {
  onEvent: (event: AdminRealtimeEvent) => void;
  onState?: (state: "connected" | "fallback") => void;
}): () => void {
  let stopped = false;
  let source: EventSource | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let fallbackTimer: ReturnType<typeof setInterval> | undefined;
  const scope = currentScope();
  const baseUrl = controlEnabled ? scope.baseURL : apiBase;
  const eventTypes = [
    "connected",
    "ALERT_CREATED",
    "ALERT_RESOLVED",
    "AI_CONFIG_UPDATED",
    "CUSTOMER_SERVICE_UPDATED",
    "PAYMENT_UPDATED",
    "REFUND_UPDATED",
    "VOUCHER_REDEEMED",
    "REDEMPTION_REVERSED",
    "MERCHANT_REVIEWED",
    "SETTLEMENT_UPDATED",
  ];

  const clearFallback = () => {
    if (fallbackTimer) clearInterval(fallbackTimer);
    fallbackTimer = undefined;
  };
  const schedule = (delay = 2_000) => {
    if (stopped || scope.signal.aborted || retryTimer) return;
    options.onState?.("fallback");
    if (!fallbackTimer)
      fallbackTimer = setInterval(
        () => options.onEvent({ type: "FALLBACK_REFRESH" }),
        30_000,
      );
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      void connect();
    }, delay);
  };
  const connect = async () => {
    if (stopped || scope.signal.aborted) return;
    try {
      const ticket = await http.post<EventTicket, EventTicket>(
        "/v1/admin/event-tickets",
      );
      if (stopped || scope.signal.aborted) return;
      const url = `${baseUrl.replace(/\/$/, "")}/v1/admin/events?ticket=${encodeURIComponent(ticket.ticket)}`;
      source = new EventSource(
        url +
          (controlEnabled
            ? "&contextId=" + encodeURIComponent(scope.contextId || "")
            : ""),
      );
      const handle = (message: MessageEvent<string>) => {
        if (stopped || scope.signal.aborted) return;
        try {
          options.onEvent(JSON.parse(message.data) as AdminRealtimeEvent);
        } catch {
          /* 忽略非契约事件 */
        }
      };
      eventTypes.forEach((type) => source?.addEventListener(type, handle));
      source.onopen = () => {
        if (stopped || scope.signal.aborted) return;
        clearFallback();
        options.onState?.("connected");
      };
      source.onerror = () => {
        source?.close();
        source = undefined;
        schedule();
      };
    } catch {
      schedule();
    }
  };
  void connect();
  const stop = () => {
    scope.signal.removeEventListener("abort", stop);
    stopped = true;
    if (retryTimer) clearTimeout(retryTimer);
    clearFallback();
    source?.close();
    source = undefined;
  };
  scope.signal.addEventListener("abort", stop, { once: true });
  return stop;
}
/** 告警流属于常驻控制端；业务机离线时仍可收到通知。 */
export function startAlertStream(refresh: () => void) {
  const scope = currentScope();
  if (!controlEnabled || !scope.contextId) return () => {};
  const endpoint =
    scope.baseURL +
    "/alert-events?contextId=" +
    encodeURIComponent(scope.contextId);
  let stopped = false;
  let timer: number | undefined;
  let source: EventSource | undefined;
  function update() {
    if (!stopped && !scope.signal.aborted) refresh();
  }
  function connect() {
    if (stopped || scope.signal.aborted) return;
    source = new EventSource(endpoint);
    source.onopen = update;
    source.addEventListener("ALERT_CREATED", update);
    source.addEventListener("ALERT_RESOLVED", update);
    source.onerror = () => {
      source?.close();
      if (!scope.signal.aborted && !stopped)
        timer = window.setTimeout(connect, 10000);
    };
  }
  function close() {
    stopped = true;
    window.clearTimeout(timer);
    source?.close();
    scope.signal.removeEventListener("abort", close);
  }
  scope.signal.addEventListener("abort", close, { once: true });
  connect();
  return close;
}
