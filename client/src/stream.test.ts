import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { elapsed, ended, parse, stream } from "./stream.ts";

const T0 = Date.parse("2026-12-15T19:00:00Z");
const msg = (m: Record<string, unknown> = {}) =>
  JSON.stringify({ track: "Dive", artists: "Olivia Dean", playing: true, progress: 60_000, duration: 180_000, time: new Date(T0).toISOString(), ...m });

test("parse: a message as a state, anchored on the server's time", () => {
  const s = parse(msg({ covers: [{ url: "https://i.scdn.co/a", width: 64 }] }), T0 + 5_000)!;
  assert.equal(s.track, "Dive");
  assert.equal(s.at, T0);
  assert.equal(s.covers?.length, 1);
  assert.equal(parse(msg({ time: "" }), T0 + 5_000)!.at, T0 + 5_000);
  assert.equal(parse(msg({ destroy: true }))!.playing, false);
  assert.equal(parse("not json"), null);
  assert.equal(parse("null"), null);
});

test("elapsed moves on while playing, stops at the end; ended says so", () => {
  const s = parse(msg())!;
  assert.equal(elapsed(s, T0 + 5_000), 65_000);
  assert.equal(elapsed(s, T0 + 999_000), 180_000);
  assert.equal(elapsed({ ...s, playing: false }, T0 + 5_000), 60_000);
  assert.equal(ended(s, T0 + 119_999), false);
  assert.equal(ended(s, T0 + 120_000), true);
  assert.equal(ended({ ...s, playing: false }, T0 + 999_000), false);
});

/** A stand-in EventSource the test drives. */
function fakeSource() {
  const made: { onmessage: ((e: MessageEvent) => void) | null; onerror: ((e: Event) => void) | null; closed: boolean; send(d: string): void }[] = [];
  class Fake {
    onmessage: ((e: MessageEvent) => void) | null = null;
    onerror: ((e: Event) => void) | null = null;
    closed = false;
    constructor() {
      made.push(this);
    }
    close() {
      this.closed = true;
    }
    send(d: string) {
      this.onmessage?.({ data: d } as MessageEvent);
    }
  }
  return { Fake, made };
}

test("stream: each state; a timeout with no state closes it", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { Fake, made } = fakeSource();
    const states: string[] = [];
    let timedOut = 0;
    stream("https://feed", { EventSource: Fake, onState: (s) => states.push(s.track), timeoutMs: 10_000, onTimeout: () => timedOut++ });
    made[0].send("junk");
    mock.timers.tick(9_999);
    assert.equal(timedOut, 0);
    mock.timers.tick(1);
    assert.equal(timedOut, 1);
    assert.equal(made[0].closed, true);
    made[0].send(msg());
    assert.deepEqual(states, []);

    const s2 = stream("https://feed", { EventSource: Fake, onState: (s) => states.push(s.track), timeoutMs: 10_000, onTimeout: () => timedOut++ });
    made[1].send(msg());
    mock.timers.tick(60_000);
    assert.equal(timedOut, 1);
    assert.deepEqual(states, ["Dive"]);
    s2.close();
    assert.equal(made[1].closed, true);
  } finally {
    mock.timers.reset();
  }
});

test("stream: closes after idleMs with no message", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { Fake, made } = fakeSource();
    let idle = 0;
    stream("https://feed", { EventSource: Fake, onState: () => {}, idleMs: 1_000, onIdle: () => idle++ });
    mock.timers.tick(900);
    made[0].send(msg());
    mock.timers.tick(900);
    assert.equal(idle, 0);
    mock.timers.tick(100);
    assert.equal(idle, 1);
    assert.equal(made[0].closed, true);
  } finally {
    mock.timers.reset();
  }
});
