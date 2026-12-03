/**
 * GRIDGO's clock, as far as this phone can tell.
 *
 * Express deadlines (the offer's minute, the price discussion's five minutes)
 * are server timestamps, and a phone whose own clock runs a minute fast would
 * otherwise hide an action GRIDGO still allows, or show one it has already
 * closed. Every API answer carries an HTTP `Date` header; `lib/api.ts` hands
 * each one here with when the request left and when the answer arrived, and
 * the offset is the header against the middle of that trip.
 *
 * The header is whole seconds, so an offset under a second is noise and reads
 * as none. A slow round trip says too little to be trusted and is skipped. A
 * runtime that hides the header (a browser without the CORS exposure) leaves
 * the offset at zero — the phone's own clock, exactly as before.
 */

/** A trip slower than this cannot place the server's second. */
const MAX_TRIP_MS = 4_000;
/** Below this the header's one-second resolution cannot tell skew from rounding. */
const NOISE_MS = 1_000;

let offsetMs = 0;

/** Read one answer's `Date` header against when the request left and the answer came. */
export function noteServerDate(header: string | null | undefined, sentAt: number, receivedAt: number): void {
  if (!header) return;
  const serverSecond = Date.parse(header);
  if (Number.isNaN(serverSecond) || receivedAt < sentAt || receivedAt - sentAt > MAX_TRIP_MS) return;
  // The header truncates to the second: the server's instant sat somewhere in it.
  const raw = serverSecond + 500 - (sentAt + receivedAt) / 2;
  offsetMs = Math.abs(raw) < NOISE_MS ? 0 : Math.round(raw);
}

/** How far GRIDGO's clock is ahead of this phone's, in ms (negative when behind). */
export function serverClockOffsetMs(): number {
  return offsetMs;
}

/** Now, on GRIDGO's clock. */
export function serverNow(): Date {
  return new Date(Date.now() + offsetMs);
}

/** For tests only. */
export function resetServerClock(offset = 0): void {
  offsetMs = offset;
}
