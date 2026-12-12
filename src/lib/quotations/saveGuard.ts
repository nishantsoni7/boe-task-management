// A save covers the whole page (owner, 12 Dec 2026), so it has to end, and a slow one has to say where the time went.

export const SAVE_LIMIT_MS = 30_000
export const SLOW_SAVE_MS = 5_000

export const SAVE_TIMED_OUT = 'The server did not answer in 30 seconds. Your typing is kept on this computer. Reload the page to see whether it saved.'

/** Gives up after `ms` whatever it is waiting on: the signal stops the request, the race also ends a wait that never reached it. */
export async function withLimit<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => { stop.abort(); reject(new Error(SAVE_TIMED_OUT)) }, ms) })
  try { return await Promise.race([run(stop.signal), late]) }
  catch (e) { throw stop.signal.aborted ? new Error(SAVE_TIMED_OUT) : e }
  finally { clearTimeout(timer) }
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

/** What to say after a save that worked but was slow; null for a normal one. `sent` is when the request left (after the sign-in read). */
export function slowSaveNote(start: number, sent: number, end: number): string | null {
  if (end - start < SLOW_SAVE_MS) return null
  return `Saved, but it took ${seconds(end - start)}: ${seconds(sent - start)} before it was sent, ${seconds(end - sent)} waiting for the server. A screenshot of this helps find why.`
}
