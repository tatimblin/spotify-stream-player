// The player without its look: the server's stream as now-playing states, for
// a page that draws the track its own way. <spotify-player> is one drawing of
// it (main.ts). Import it alone from "@tristimb/spotify-stream-player/stream";
// it defines no element and has no styles.

export interface Cover {
  url: string;
  width: number;
}

export interface NowPlaying {
  track: string;
  url: string;
  album: string;
  albumUrl: string;
  artists: string;
  artistUrl: string;
  cover?: string;
  covers?: Cover[];
  /** False when paused, or when the server says the player is gone. */
  playing: boolean;
  /** How far in, in ms, as of `at`. */
  progress: number;
  duration: number;
  /** When `progress` was measured (the server's `time`, Spotify's timestamp),
   *  in epoch ms; when it was received if the server sent none. */
  at: number;
}

/** One server message as a state, or null when it isn't one. */
export function parse(raw: string, now = Date.now()): NowPlaying | null {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== "object") {
    return null;
  }
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  const ms = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
  const measured = typeof m.time === "string" ? Date.parse(m.time) : NaN;
  return {
    track: text(m.track),
    url: text(m.url),
    album: text(m.album),
    albumUrl: text(m.albumUrl),
    artists: text(m.artists),
    artistUrl: text(m.artistUrl),
    ...(typeof m.cover === "string" ? { cover: m.cover } : {}),
    ...(Array.isArray(m.covers) ? { covers: m.covers as Cover[] } : {}),
    playing: m.playing === true && m.destroy !== true,
    progress: ms(m.progress),
    duration: ms(m.duration),
    at: Number.isNaN(measured) ? now : measured,
  };
}

/** How far into the track at `now`: moved on since `at` while it plays,
 *  never past its end. */
export function elapsed(s: NowPlaying, now = Date.now()): number {
  const ms = s.progress + (s.playing ? Math.max(0, now - s.at) : 0);
  return s.duration ? Math.min(ms, s.duration) : ms;
}

/** Whether a playing track has run to its end: the next state is due. */
export function ended(s: NowPlaying, now = Date.now()): boolean {
  return s.playing && s.duration > 0 && s.progress + Math.max(0, now - s.at) >= s.duration;
}

export interface StreamOptions {
  /** Each state, as the server sends it. */
  onState: (s: NowPlaying) => void;
  /** No state this long after opening: `onTimeout`, and the stream closes.
   *  Unset: it waits. */
  timeoutMs?: number;
  onTimeout?: () => void;
  /** No message this long: `onIdle`, and the stream closes. 30 minutes. */
  idleMs?: number;
  onIdle?: () => void;
  onError?: (e: Event) => void;
  /** For tests. */
  EventSource?: new (url: string) => Pick<EventSource, "onmessage" | "onerror" | "close">;
}

/** Opens the server's stream at `src`. The server sends the state when the
 *  stream opens, then each time the track, play or pause, or the position
 *  (a scrub) changes. */
export function stream(src: string, o: StreamOptions): { close(): void } {
  const Source = o.EventSource ?? EventSource;
  const source = new Source(src);
  let first: ReturnType<typeof setTimeout> | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let open = true;

  const close = () => {
    open = false;
    clearTimeout(first);
    clearTimeout(idle);
    source.close();
  };
  const waitIdle = () => {
    clearTimeout(idle);
    idle = setTimeout(() => {
      close();
      o.onIdle?.();
    }, o.idleMs ?? 30 * 60_000);
  };

  if (o.timeoutMs !== undefined) {
    first = setTimeout(() => {
      close();
      o.onTimeout?.();
    }, o.timeoutMs);
  }
  waitIdle();

  source.onerror = (e) => o.onError?.(e);
  source.onmessage = (e: MessageEvent) => {
    if (!open) {
      return;
    }
    waitIdle();
    const s = parse(e.data);
    if (!s) {
      return;
    }
    clearTimeout(first);
    first = undefined;
    o.onState(s);
  };

  return { close };
}
