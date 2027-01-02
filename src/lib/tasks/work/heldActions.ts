// Undo by waiting: finishing, approving and sending back are HELD for a few seconds before anything is sent, so Undo is
// simply not sending. The database has no way back from some of them (an approval undone there would return as Working).
//
// Nothing held is ever dropped: leaving the page, closing the tab or switching the phone away sends it at once.

export const HOLD_MS = 5000

export type Held = { taskId: string; label: string }

export function createHeldActions(onChange: (held: Held[]) => void, holdMs: number = HOLD_MS) {
  const held = new Map<string, Held & { run: () => void; timer: ReturnType<typeof setTimeout> }>()
  const list = (): Held[] => [...held.values()].map(({ taskId, label }) => ({ taskId, label }))
  const send = (taskId: string) => {
    const h = held.get(taskId)
    if (!h) return
    clearTimeout(h.timer)
    held.delete(taskId)
    h.run()
    onChange(list())
  }
  return {
    /** False when this task already has one waiting: a second click is not a second action. */
    hold(taskId: string, label: string, run: () => void): boolean {
      if (held.has(taskId)) return false
      held.set(taskId, { taskId, label, run, timer: setTimeout(() => send(taskId), holdMs) })
      onChange(list())
      return true
    },
    undoAll(): void {
      for (const h of held.values()) clearTimeout(h.timer)
      held.clear()
      onChange(list())
    },
    sendAll(): void { for (const id of [...held.keys()]) send(id) },
    list,
  }
}
