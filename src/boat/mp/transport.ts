/**
 * Transporte de un canal en tiempo real: difusión (broadcast) de mensajes + presencia (quién está).
 * Lo usan la sala de una salida («egi-outing-<código>») y la lista de jugadores conectados («egi-lobby»).
 *
 * - supabaseTransport: Supabase Realtime. No necesita tablas ni SQL.
 * - localTransport: BroadcastChannel entre pestañas del mismo navegador (pruebas sin cuentas: ?mpnet=local).
 * - memoryHub: en memoria, para los tests.
 *
 * Nunca lanza errores hacia fuera: sin red, el estado pasa a «down» y se reintenta solo. En el móvil, al
 * volver de segundo plano (pantalla bloqueada), el canal se rehace aunque parezca vivo: el socket suele
 * estar muerto y el servidor ya nos habrá quitado de la presencia.
 */
import type { SupabaseClient, RealtimeChannel } from '@supabase/supabase-js';

export type LinkStatus = 'joining' | 'ok' | 'down';
export interface TransportHandlers {
  msg(m: unknown): void;
  presence(state: Record<string, unknown[]>): void;
  status(s: LinkStatus): void;
}
export interface Transport {
  open(h: TransportHandlers): void;
  send(m: unknown): void;
  track(p: object): void;
  close(): Promise<void>;
}

/** En segundo plano más de esto (ms) = el canal se da por muerto al volver. */
const STALE_MS = 12000;

/* ------------------------------------------------------------------ Supabase Realtime */

export function supabaseTransport(topic: string, key: string, getClient: () => Promise<SupabaseClient>): Transport {
  let h: TransportHandlers | null = null;
  let sb: SupabaseClient | null = null;
  let ch: RealtimeChannel | null = null;
  let ok = false;
  let closed = false;
  let me: object | null = null;
  let retry = 0;
  let hiddenAt = 0;
  let retryT: ReturnType<typeof setTimeout> | null = null;

  const drop = async () => {
    const c = ch;
    ch = null;
    ok = false;
    if (c && sb) {
      try {
        await sb.removeChannel(c);
      } catch {
        /* ya cerrado */
      }
    }
  };
  const later = () => {
    if (closed || retryT) return;
    const ms = Math.min(15000, 1000 * 2 ** retry++);
    retryT = setTimeout(() => {
      retryT = null;
      void connect();
    }, ms);
  };
  const connect = async () => {
    if (closed) return;
    h?.status('joining');
    try {
      sb ??= await getClient();
      await drop();
      if (closed) return;
      const c = sb.channel(topic, { config: { broadcast: { self: false, ack: false }, presence: { key } } });
      c.on('broadcast', { event: 'm' }, (e: { payload?: unknown }) => h?.msg(e.payload));
      c.on('presence', { event: 'sync' }, () => h?.presence(c.presenceState() as Record<string, unknown[]>));
      c.subscribe((status) => {
        if (c !== ch) return;
        if (status === 'SUBSCRIBED') {
          ok = true;
          retry = 0;
          h?.status('ok');
          if (me) c.track(me).catch(() => undefined);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          ok = false;
          h?.status('down');
          if (!closed) {
            void drop();
            later();
          }
        }
      });
      ch = c;
    } catch {
      h?.status('down');
      later();
    }
  };
  // Al volver de segundo plano (móvil), si se cayó el canal se reconecta ya.
  const onVis = () => {
    if (closed) return;
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    const stale = hiddenAt > 0 && Date.now() - hiddenAt > STALE_MS;
    hiddenAt = 0;
    if (ok && !stale) return;
    if (retryT) clearTimeout(retryT);
    retryT = null;
    retry = 0;
    void connect();
  };
  const onOnline = () => {
    if (ok || closed) return;
    if (retryT) clearTimeout(retryT);
    retryT = null;
    retry = 0;
    void connect();
  };
  return {
    open(handlers) {
      h = handlers;
      document.addEventListener('visibilitychange', onVis);
      addEventListener('online', onOnline);
      void connect();
    },
    send(m) {
      if (!ok || !ch) return;
      ch.send({ type: 'broadcast', event: 'm', payload: m }).catch(() => undefined);
    },
    track(p) {
      me = p;
      if (ok && ch) ch.track(p).catch(() => undefined);
    },
    async close() {
      closed = true;
      document.removeEventListener('visibilitychange', onVis);
      removeEventListener('online', onOnline);
      if (retryT) clearTimeout(retryT);
      if (ok && ch) {
        try {
          await ch.untrack();
        } catch {
          /* sin red */
        }
      }
      await drop();
      h = null;
    },
  };
}

/* ------------------------------------------------------------------ BroadcastChannel (pruebas) */

type LocalPacket = { k: 'm'; from: string; p: unknown } | { k: 'p'; from: string; p: object } | { k: 'x'; from: string };

/**
 * Entre pestañas del mismo navegador. La presencia se simula con latidos (cada 1 s; se olvida a los
 * 4 s sin latido). `lag` añade retraso (ms, con algo de jitter) para probar la interpolación.
 */
export function localTransport(topic: string, key: string, lag = 0): Transport {
  let h: TransportHandlers | null = null;
  let bc: BroadcastChannel | null = null;
  let me: object | null = null;
  const peers = new Map<string, { p: object; t: number }>();
  let beat: ReturnType<typeof setInterval> | null = null;
  const state = () => {
    const s: Record<string, unknown[]> = {};
    if (me) s[key] = [me];
    for (const [k, v] of peers) s[k] = [v.p];
    return s;
  };
  const emitPresence = () => h?.presence(state());
  const post = (pk: LocalPacket) => {
    if (!bc) return;
    try {
      bc.postMessage(pk);
    } catch {
      /* cerrado */
    }
  };
  const recv = (pk: LocalPacket) => {
    if (!pk || pk.from === key) return;
    if (pk.k === 'm') h?.msg(pk.p);
    else if (pk.k === 'p') {
      const was = peers.get(pk.from);
      peers.set(pk.from, { p: pk.p, t: Date.now() });
      if (!was || JSON.stringify(was.p) !== JSON.stringify(pk.p)) emitPresence();
    } else if (pk.k === 'x') {
      if (peers.delete(pk.from)) emitPresence();
    }
  };
  return {
    open(handlers) {
      h = handlers;
      try {
        bc = new BroadcastChannel(`egi-mp-${topic}`);
      } catch {
        h.status('down');
        return;
      }
      bc.onmessage = (e: MessageEvent<LocalPacket>) => {
        if (lag > 0) setTimeout(() => recv(e.data), lag * (0.7 + Math.random() * 0.6));
        else recv(e.data);
      };
      beat = setInterval(() => {
        if (me) post({ k: 'p', from: key, p: me });
        const now = Date.now();
        let changed = false;
        for (const [k, v] of peers)
          if (now - v.t > 4000) {
            peers.delete(k);
            changed = true;
          }
        if (changed) emitPresence();
      }, 1000);
      setTimeout(() => h?.status('ok'), 30);
    },
    send(m) {
      post({ k: 'm', from: key, p: m });
    },
    track(p) {
      me = p;
      post({ k: 'p', from: key, p });
      emitPresence();
    },
    async close() {
      post({ k: 'x', from: key });
      if (beat) clearInterval(beat);
      bc?.close();
      bc = null;
      h = null;
    },
  };
}

/* ------------------------------------------------------------------ memoria (tests) */

export function memoryHub() {
  const nodes = new Map<string, { h: TransportHandlers | null; me: object | null }>();
  const state = () => {
    const s: Record<string, unknown[]> = {};
    for (const [k, n] of nodes) if (n.me) s[k] = [n.me];
    return s;
  };
  const sync = () => {
    const s = state();
    for (const n of nodes.values()) n.h?.presence(s);
  };
  const away = new Map<string, { h: TransportHandlers | null; me: object | null }>();
  return {
    /** Se le cae la conexión (sin despedirse): desaparece de la presencia de los demás. */
    drop(key: string) {
      const n = nodes.get(key);
      if (!n) return;
      nodes.delete(key);
      away.set(key, n);
      n.h?.status('down');
      sync();
    },
    /** Vuelve la conexión: el transporte se vuelve a apuntar con lo último que publicó. */
    back(key: string) {
      const n = away.get(key);
      if (!n) return;
      away.delete(key);
      nodes.set(key, n);
      n.h?.status('ok');
      sync();
    },
    transport(key: string): Transport {
      return {
        open(h) {
          nodes.set(key, { h, me: null });
          h.status('ok');
        },
        send(m) {
          const copy = JSON.parse(JSON.stringify(m)) as unknown;
          for (const [k, n] of nodes) if (k !== key) n.h?.msg(copy);
        },
        track(p) {
          const n = nodes.get(key);
          if (n) n.me = p;
          sync();
        },
        async close() {
          nodes.delete(key);
          sync();
        },
      };
    },
  };
}
