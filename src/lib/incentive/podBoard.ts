/**
 * The Sales pods board: who stands where, and what a move, an end or a save means. Pure: the screen draws what comes out
 * and the database door (incentive_pod_board_save) holds the rules; the checks here only say them in words first.
 */
export type BoardPerson = {
  id: string
  name: string | null
  openOrders: number
  /** An active member of the sales team. False only for somebody still in a pod who has left it. */
  eligible: boolean
  off: boolean
  /** The role held in a pod THIS month: it cannot change from a later month only. */
  podRole: 'senior' | 'junior' | null
}
type SavedPod = { id: string; name: string; senior: string; juniors: string[] }
export type PodBoard = { month: string; thisMonth: string; pods: SavedPod[]; plannedLater: boolean; people: BoardPerson[] }

/** `key` is the pod's id, or a made-up one for a pod not saved yet. `tone` keeps its colour while it is edited. */
export type DraftPod = { key: string; id: string | null; name: string; senior: string | null; juniors: string[]; tone: number }
/** Everybody who is in neither list is "Not in a pod". */
export type BoardDraft = { pods: DraftPod[]; off: string[] }

export type Spot = { kind: 'senior' | 'junior'; pod: string } | { kind: 'new' | 'free' | 'off' }
export type Place = { kind: 'senior' | 'junior'; pod: DraftPod } | { kind: 'free' | 'off' }

export const startDraft = (board: PodBoard): BoardDraft => ({
  pods: board.pods.map((p, tone) => ({ key: p.id, id: p.id, name: p.name, senior: p.senior, juniors: p.juniors, tone })),
  off: board.people.filter(p => p.off).map(p => p.id),
})

export function placeOf(draft: BoardDraft, person: string): Place {
  for (const pod of draft.pods) {
    if (pod.senior === person) return { kind: 'senior', pod }
    if (pod.juniors.includes(person)) return { kind: 'junior', pod }
  }
  return { kind: draft.off.includes(person) ? 'off' : 'free' }
}

export function newPod(draft: BoardDraft, senior: string | null = null): BoardDraft {
  const names = new Set(draft.pods.map(p => p.name.trim().toLowerCase()))
  let n = 0
  const nameAt = (i: number) => `Pod ${i < 26 ? String.fromCharCode(65 + i) : i + 1}`
  while (names.has(nameAt(n).toLowerCase())) n++
  const tone = draft.pods.reduce((top, p) => Math.max(top, p.tone + 1), 0)
  return { ...draft, pods: [...draft.pods, { key: `new-${tone}`, id: null, name: nameAt(n), senior, juniors: [], tone }] }
}

/** The person leaves where they stand and takes the new spot. A senior who is replaced swaps with somebody from the same pod, else goes to "Not in a pod". */
export function movePerson(draft: BoardDraft, person: string, to: Spot): BoardDraft {
  const from = placeOf(draft, person)
  const target = 'pod' in to ? draft.pods.find(p => p.key === to.pod) : undefined
  if ('pod' in to && !target) return draft
  if (from.kind === to.kind && (!('pod' in from) || from.pod === target)) return draft
  const out: BoardDraft = {
    pods: draft.pods.map(p => ({ ...p, senior: p.senior === person ? null : p.senior, juniors: p.juniors.filter(j => j !== person) })),
    off: draft.off.filter(x => x !== person),
  }
  if (to.kind === 'off') return { ...out, off: [...out.off, person] }
  if (to.kind === 'new') return newPod(out, person)
  if (!target) return out
  return {
    ...out,
    pods: out.pods.map(p => {
      if (p.key !== target.key) return p
      if (to.kind === 'junior') return { ...p, juniors: [...p.juniors, person] }
      const swapped = target.senior && 'pod' in from && from.pod === target ? [target.senior] : []
      return { ...p, senior: person, juniors: [...p.juniors, ...swapped] }
    }),
  }
}

export type BoardChange =
  | { kind: 'new' | 'end'; key: string; name: string }
  | { kind: 'rename'; key: string; name: string; was: string }
  | { kind: 'person'; id: string; from: Place; to: Place }

export function boardChanges(board: PodBoard, draft: BoardDraft): BoardChange[] {
  const saved = startDraft(board)
  const spot = (p: Place) => ('pod' in p ? `${p.kind}:${p.pod.key}` : p.kind)
  return [
    ...draft.pods.flatMap((p): BoardChange[] => {
      const was = saved.pods.find(q => q.key === p.key)
      if (!was) return [{ kind: 'new', key: p.key, name: p.name }]
      return was.name === p.name.trim() ? [] : [{ kind: 'rename', key: p.key, name: p.name, was: was.name }]
    }),
    ...saved.pods.filter(q => !draft.pods.some(p => p.key === q.key)).map((q): BoardChange => ({ kind: 'end', key: q.key, name: q.name })),
    ...board.people.flatMap((person): BoardChange[] => {
      const from = placeOf(saved, person.id), to = placeOf(draft, person.id)
      return spot(from) === spot(to) ? [] : [{ kind: 'person', id: person.id, from, to }]
    }),
  ]
}

/** Why the board cannot be saved yet, in words; null when it can. */
export function boardProblem(board: PodBoard, draft: BoardDraft): string | null {
  const personOf = (id: string) => board.people.find(p => p.id === id)
  for (const pod of draft.pods) {
    if (!pod.name.trim()) return 'Give every pod a name.'
    if (!pod.senior) return `${pod.name} needs a senior.`
    if (!pod.juniors.length) return `${pod.name} needs at least one junior.`
  }
  for (const id of draft.pods.flatMap(p => [p.senior!, ...p.juniors])) {
    const person = personOf(id)
    if (!person?.eligible) return `${person?.name ?? 'Somebody'} is no longer in the sales team. Move them out of the pod.`
  }
  if (board.month > board.thisMonth) {
    for (const person of board.people) {
      const to = placeOf(draft, person.id).kind
      if (person.podRole && (to === 'off' || ((to === 'senior' || to === 'junior') && to !== person.podRole))) {
        return `${person.name ?? 'Somebody'} is a ${person.podRole} in a pod this month. ${to === 'off' ? 'Making them inactive' : 'Changing their role'} can only start this month.`
      }
    }
  }
  return null
}

export function placeLabel(place: Place): string {
  if ('pod' in place) return place.kind === 'senior' ? `Leads ${place.pod.name}` : `Junior in ${place.pod.name}`
  return place.kind === 'off' ? 'Inactive' : 'Not in a pod'
}

/** Who gains and loses sight of whose Orders when this person stands somewhere new. */
export function accessEffect(board: PodBoard, draft: BoardDraft, person: string): string {
  const nameOf = (id: string) => board.people.find(p => p.id === id)?.name ?? 'Somebody'
  const name = nameOf(person)
  const was = placeOf(startDraft(board), person), now = placeOf(draft, person)
  const lines: string[] = []
  if (now.kind === 'junior' && now.pod.senior) lines.push(`${nameOf(now.pod.senior)} sees ${name}’s orders, prices and payments.`)
  if (now.kind === 'senior' && now.pod.juniors.length) lines.push(`${name} sees the orders, prices and payments of ${now.pod.juniors.map(nameOf).join(', ')}.`)
  if (now.kind === 'free' || now.kind === 'off') lines.push(`${name} sees only their own orders.`)
  const before = was.kind === 'junior' ? was.pod.senior : null
  const after = now.kind === 'junior' ? now.pod.senior : null
  if (before && before !== after) lines.push(`${nameOf(before)} no longer sees ${name}’s orders.`)
  return lines.join(' ')
}

export type BoardSave = { month: string; seen: SavedPod[]; pods: { id: string | null; name: string; senior: string; juniors: string[] }[]; off: string[]; on: string[] }

export function boardSave(board: PodBoard, draft: BoardDraft): BoardSave {
  const saved = startDraft(board)
  return {
    month: board.month,
    seen: board.pods,
    pods: draft.pods.map(p => ({ id: p.id, name: p.name.trim(), senior: p.senior!, juniors: p.juniors })),
    off: draft.off.filter(id => !saved.off.includes(id)),
    on: saved.off.filter(id => placeOf(draft, id).kind === 'free'),
  }
}
