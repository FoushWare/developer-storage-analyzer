/**
 * Live updates from the local server, shared by every dashboard tab of this browser (#109).
 *
 * Browsers open at most 6 HTTP/1.1 connections to one host. An event stream never ends, so
 * one stream per tab used them all up with 6 tabs open, and any other request of that
 * browser (a page's code, an API call) then waited forever. Now only one tab at a time
 * holds the stream (a Web Lock picks it) and passes the events to the other tabs over a
 * BroadcastChannel. A tab holds the stream only while it is visible: a hidden tab gives
 * it up, so another visible tab can take it over, and it catches up when it is shown again.
 * Browsers without Web Locks or BroadcastChannel fall back to one stream per visible tab.
 */

export type LiveEventType = 'hello' | 'scan' | 'scan-settled' | 'cleanup';
export interface LiveEvent {
  type: LiveEventType;
  data: unknown;
}
export interface EventsOptions {
  url: string;
  onEvent(e: LiveEvent): void;
  /** The tab became visible again after missing events while hidden: refresh from the server. */
  onResync(): void;
}

const LOCK = 'dsa-live-events';
const CHANNEL = 'dsa-live-events';
const TYPES: LiveEventType[] = ['hello', 'scan', 'scan-settled', 'cleanup'];

/** Counts the event streams this page opened (read by the multi-tab tests). */
function countStream(delta: number) {
  const w = window as unknown as { __dsaStreams?: number };
  w.__dsaStreams = (w.__dsaStreams ?? 0) + delta;
}

function openStream(url: string, deliver: (e: LiveEvent) => void): () => void {
  const es = new EventSource(url);
  countStream(1);
  for (const type of TYPES)
    es.addEventListener(type, (m) => {
      let data: unknown;
      try {
        data = JSON.parse((m as MessageEvent).data);
      } catch {
        return;
      }
      deliver({ type, data });
    });
  es.onerror = () => {
    /* EventSource reconnects automatically */
  };
  return () => {
    es.close();
    countStream(-1);
  };
}

const visible = () => document.visibilityState !== 'hidden';

export function connectLiveEvents(opts: EventsOptions): () => void {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  const shared = typeof BroadcastChannel === 'function' && Boolean(locks?.request);
  let disposed = false;
  let wasHidden = !visible();

  if (!shared) {
    // Fallback: a stream per tab, released while the tab is hidden.
    let close: (() => void) | null = null;
    const sync = () => {
      if (disposed) return;
      if (visible() && !close) {
        close = openStream(opts.url, opts.onEvent);
        if (wasHidden) opts.onResync();
        wasHidden = false;
      } else if (!visible() && close) {
        close();
        close = null;
        wasHidden = true;
      }
    };
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', sync);
      close?.();
    };
  }

  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (m) => {
    const e = m.data as LiveEvent;
    if (e && TYPES.includes(e.type)) opts.onEvent(e);
  };
  // While visible this tab waits for (or holds) the lock; the holder runs the one stream.
  let release: (() => void) | null = null; // ends the lock callback (holder)
  let abort: AbortController | null = null; // cancels a waiting request
  const request = () => {
    if (release || abort) return;
    const ac = new AbortController();
    abort = ac;
    locks!
      .request(LOCK, { signal: ac.signal }, () => {
        abort = null;
        if (disposed || !visible()) return undefined; // give it straight back
        return new Promise<void>((resolve) => {
          const close = openStream(opts.url, (e) => {
            opts.onEvent(e);
            channel.postMessage(e);
          });
          release = () => {
            release = null;
            close();
            resolve();
          };
        });
      })
      .catch(() => {
        if (abort === ac) abort = null; // aborted while waiting
      });
  };
  const giveUp = () => {
    abort?.abort();
    abort = null;
    release?.();
  };
  const sync = () => {
    if (disposed) return;
    if (visible()) {
      request();
      if (wasHidden) opts.onResync();
      wasHidden = false;
    } else {
      giveUp();
      wasHidden = true;
    }
  };
  document.addEventListener('visibilitychange', sync);
  sync();
  return () => {
    disposed = true;
    document.removeEventListener('visibilitychange', sync);
    giveUp();
    channel.close();
  };
}
