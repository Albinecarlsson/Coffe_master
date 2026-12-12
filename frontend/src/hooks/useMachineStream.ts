import { useCallback, useEffect, useRef, useState } from "react";

export type StreamStatus = "connecting" | "open" | "offline";

export interface UseMachineStreamOptions<T> {
  /** WebSocket path relative to the current origin, e.g. "/ws/kiosk". */
  path: string;
  /** Optional handler invoked for every parsed JSON message from the server. */
  onMessage?: (data: T) => void;
  /** Initial reconnect delay in milliseconds (doubles each retry). */
  initialDelayMs?: number;
  /** Cap on exponential-backoff reconnect delay in milliseconds. */
  maxDelayMs?: number;
}

export interface UseMachineStreamResult<T> {
  data: T | null;
  status: StreamStatus;
  offline: boolean;
  /** Send a JSON-serialisable message when the socket is open (no-op otherwise). */
  send: (payload: unknown) => void;
  /** Ask the server to push a fresh snapshot immediately. */
  refresh: () => void;
}

export function buildWsUrl(path: string): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}${path}`;
}

export function useMachineStream<T>({
  path,
  onMessage,
  initialDelayMs = 500,
  maxDelayMs = 10_000,
}: UseMachineStreamOptions<T>): UseMachineStreamResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [status, setStatus] = useState<StreamStatus>("connecting");

  const wsRef = useRef<WebSocket | null>(null);
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  useEffect(() => {
    let disposed = false;
    let attempt = 0;
    let reconnectTimer: number | null = null;
    let socket: WebSocket | null = null;

    const scheduleReconnect = () => {
      if (disposed) return;
      setStatus("offline");
      const delay = Math.min(maxDelayMs, initialDelayMs * 2 ** attempt);
      attempt += 1;
      reconnectTimer = window.setTimeout(connect, delay);
    };

    const connect = () => {
      if (disposed) return;
      let next: WebSocket;
      try {
        next = new WebSocket(buildWsUrl(path));
      } catch {
        scheduleReconnect();
        return;
      }

      socket = next;
      wsRef.current = next;

      next.onopen = () => {
        if (disposed) {
          next.close();
          return;
        }
        attempt = 0;
        setStatus("open");
      };

      next.onmessage = (event: MessageEvent) => {
        if (disposed || typeof event.data !== "string") return;
        try {
          const parsed = JSON.parse(event.data) as T;
          setData(parsed);
          onMessageRef.current?.(parsed);
        } catch {
          // Ignore malformed frames silently.
        }
      };

      next.onerror = () => {
        // The browser follows onerror with onclose; handle reconnect there without
        // emitting noisy console errors.
      };

      next.onclose = () => {
        if (wsRef.current === next) {
          wsRef.current = null;
        }
        scheduleReconnect();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        if (
          socket.readyState === WebSocket.OPEN ||
          socket.readyState === WebSocket.CONNECTING
        ) {
          socket.close();
        }
      }
      wsRef.current = null;
    };
  }, [path, initialDelayMs, maxDelayMs]);

  const send = useCallback((payload: unknown) => {
    const socket = wsRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(typeof payload === "string" ? payload : JSON.stringify(payload));
    }
  }, []);

  const refresh = useCallback(() => {
    send({ type: "refresh" });
  }, [send]);

  return {
    data,
    status,
    offline: status === "offline",
    send,
    refresh,
  };
}
