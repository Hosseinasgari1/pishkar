import { refreshAccessToken } from './client';
import { getAccessToken } from './tokenStore';

export type WsConnectionStatus = 'connecting' | 'open' | 'fallback';

export interface ReconnectingWsClient {
  send: (payload: Record<string, unknown>) => boolean;
  close: () => void;
  isOpen: () => boolean;
}

const WS_BASE_PREFIX = (import.meta.env.VITE_WS_BASE_PREFIX || '').replace(/\/+$/, '');

function buildWsUrl(path: string, token: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${protocol}//${window.location.host}${WS_BASE_PREFIX}${normalizedPath}?token=${encodeURIComponent(token)}`;
}

export function createReconnectingWebSocket(
  wsPath: string,
  handlers: {
    onMessage: (data: Record<string, unknown>) => void;
    onStatusChange?: (status: WsConnectionStatus) => void;
  }
): ReconnectingWsClient {
  let socket: WebSocket | null = null;
  let stopped = false;
  let attempt = 0;
  let reconnectTimer: number | null = null;

  const setStatus = (status: WsConnectionStatus) => {
    if (!stopped) {
      handlers.onStatusChange?.(status);
    }
  };

  const connect = async () => {
    if (stopped) return;
    setStatus('connecting');

    let token = getAccessToken();
    if (!token) {
      token = await refreshAccessToken();
    }
    if (!token || stopped) {
      setStatus('fallback');
      scheduleReconnect();
      return;
    }

    try {
      const ws = new WebSocket(buildWsUrl(wsPath, token));
      socket = ws;

      ws.onopen = () => {
        if (stopped) {
          ws.close();
          return;
        }
        attempt = 0;
        setStatus('open');
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as Record<string, unknown>;
          handlers.onMessage(parsed);
        } catch {
          // Ignore malformed JSON frames
        }
      };

      ws.onerror = () => {
        // Error triggers onclose; fallback polling activates cleanly
      };

      ws.onclose = async (event) => {
        socket = null;
        if (stopped) return;
        setStatus('fallback');
        if (event.code === 4401) {
          await refreshAccessToken();
        }
        scheduleReconnect();
      };
    } catch {
      setStatus('fallback');
      scheduleReconnect();
    }
  };

  const scheduleReconnect = () => {
    if (stopped || reconnectTimer !== null) return;
    const delayMs = Math.min(15000, 1000 * Math.pow(2, attempt));
    attempt += 1;
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      void connect();
    }, delayMs);
  };

  void connect();

  return {
    send(payload: Record<string, unknown>): boolean {
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        return false;
      }
      socket.send(JSON.stringify(payload));
      return true;
    },
    isOpen(): boolean {
      return Boolean(socket && socket.readyState === WebSocket.OPEN);
    },
    close(): void {
      stopped = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (socket) {
        socket.close();
        socket = null;
      }
    },
  };
}
