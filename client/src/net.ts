import type { ClientMsg, ServerMsg } from '@yazwar/shared';

type Handler = (msg: ServerMsg) => void;

/** Thin WebSocket wrapper. Same origin: works with the Vite proxy in dev and the Node server in prod. */
export class Net {
  private ws: WebSocket | null = null;
  private handlers: Handler[] = [];
  private pingTimer = 0;
  onClose: (() => void) | null = null;
  ping = 0;

  connect(): Promise<void> {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onmessage = (ev) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(ev.data as string) as ServerMsg;
      } catch {
        return;
      }
      if (msg.t === 'pong') this.ping = Math.round(performance.now() - msg.time);
      for (const h of this.handlers) h(msg);
    };
    ws.onclose = () => {
      if (this.ws === ws) this.onClose?.();
    };
    clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(
      () => this.send({ t: 'ping', time: performance.now(), rtt: this.ping }),
      1000,
    );
    return new Promise((resolve, reject) => {
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error('connection failed'));
    });
  }

  get open(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  on(h: Handler): void {
    this.handlers.push(h);
  }

  send(msg: ClientMsg): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}
