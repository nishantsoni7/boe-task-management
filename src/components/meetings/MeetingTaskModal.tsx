'use client'

import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { SupabaseClient } from '@supabase/supabase-js'
import { assignedByMeKey } from '@/hooks/queries/useAssignedByMe'
import { requestAssignmentNotification } from '@/lib/tasks/assignmentNotification'
import { colors } from '@/lib/tokens'
import type { UserProfile } from '@/lib/types'
import { MeetingModal, MeetingField, MeetingModalActions, MeetingModalError } from './MeetingModal'
import { meetingErrorMessage, logMeetingFailure } from '@/lib/meetings/errors'
import { buildMeetingTaskDraft, meetingTaskTeam } from '@/lib/meetings/taskDraft'
import type { Meeting, MeetingOrder, MeetingOrderItem } from '@/lib/meetings/types'

// Turn a SKU discussion into a task in Task Management.
//
// The title, the description and the team are prefilled from the discussion —
// order reference, SKU, meeting, stage, issue, latest update — so the assignee
// can act on it in three days without the meeting in front of them.
//
// Three things are NOT prefilled, because each is a decision: assignee, due
// date and priority. A task that arrives pre-assigned to a default person on a
// default date is a task nobody owns.
//
// This writes a task exactly the way /tasks/create does — same table, same
// activity-log entry — and then records the LINK.
// Meetings never mirrors acknowledgement, status or completion: Task Management
// stays the execution source of truth.

const PRIORITIES = ['low', 'medium', 'high'] as const
type Priority = typeof PRIORITIES[number]

const PRIORITY_STYLE: Record<Priority, { bg: string; border: string; text: string }> = {
  low:    { bg: '#276247', border: 'rgba(39,98,71,0.4)', text: '#276247' },
  medium: { bg: '#C48A1A', border: 'rgba(196,138,26,0.4)', text: '#805B0D' },
  high:   { bg: '#B42332', border: 'rgba(180,35,50,0.4)', text: '#B42332' },
}

type MemberOption = { id: string; full_name: string; team: string }

export function MeetingTaskModal({
  supabase, profile, meeting, order, item, onClose, onCreated,
}: {
  supabase: SupabaseClient
  profile: UserProfile
  meeting: Meeting
  order: MeetingOrder
  item: MeetingOrderItem
  onClose: () => void
  onCreated: (taskId: string) => void
}) {
  const draft = useMemo(() => buildMeetingTaskDraft(meeting, order, item), [meeting, order, item])

  const [title, setTitle]         = useState(draft.title)
  const [description, setDescription] = useState(draft.description)
  const [assigneeId, setAssignee] = useState('')
  const [dueDate, setDueDate]     = useState(item.next_follow_up_date ?? '')
  const [priority, setPriority]   = useState<Priority | ''>('')
  const [members, setMembers]     = useState<MemberOption[]>([])
  const [saving, setSaving]       = useState(false)
  const [error, setError]         = useState<string | null>(null)
  const queryClient = useQueryClient()

  /**
   * The cached Task Management lists a newly created task belongs to.
   *
   * A meeting-born task is an ordinary task: it appears in the assignee's My
   * Tasks and, when it was assigned to somebody else, in this creator's
   * Assigned By Me. Both are cached lists and nothing here marked them, so the
   * task could be missing from the list its creator opened straight afterwards
   * to check it had landed. /tasks/my papered over this by invalidating itself
   * on every mount — a request on every arrival, and no help to Assigned By Me
   * at all. These are the keys /tasks/create already marks after the same
   * insert.
   */
  const invalidateTaskLists = (assignee: string, creator: string) => {
    queryClient.invalidateQueries({ queryKey: ['tasks', 'assigned-to', assignee] })
    queryClient.invalidateQueries({ queryKey: assignedByMeKey(creator) })
    queryClient.invalidateQueries({ queryKey: ['nav-counts'] })
  }

  useEffect(() => {
    let active = true
    supabase
      .from('users')
      .select('id, full_name, team')
      .eq('is_active', true)
      .order('full_name')
      .then(({ data }) => { if (active && data) setMembers(data as MemberOption[]) })
    return () => { active = false }
  }, [supabase])

  const canSubmit = title.trim() !== '' && assigneeId !== '' && dueDate !== '' && priority !== ''

  const handleCreate = async () => {
    if (!canSubmit || saving) return
    setSaving(true)
    setError(null)

    const isSelf = assigneeId === profile.id
    const now = new Date().toISOString()

    const { data: task, error: taskErr } = await supabase
      .from('tasks')
      .insert({
        title: title.trim(),
        note: description.trim() || null,
        priority,
        type: 'completion',
        is_urgent: false,
        due_date: dueDate,
        assigned_to: assigneeId,
        created_by: profile.id,
        team: meetingTaskTeam(item, profile.team),
        // Mirrors /tasks/create: a task you assign to yourself is already
        // accepted, so it starts in `working` rather than waiting for you to
        // acknowledge your own decision.
        status: isSelf ? 'working' : 'pending',
        acknowledged_at: isSelf ? now : null,
      })
      .select('id')
      .single()

    if (taskErr || !task) {
      logMeetingFailure('create-task', taskErr ?? { message: 'no row returned' })
      setError(meetingErrorMessage('create-task', taskErr ?? {}))
      setSaving(false)
      return
    }

    invalidateTaskLists(assigneeId, profile.id)

    // The same activity entry /tasks/create writes, so a meeting-born task is
    // indistinguishable from any other once it reaches Task Management.
    const { error: logErr } = await supabase.from('task_activity_log').insert({
      task_id: task.id,
      actor_id: profile.id,
      action: 'created',
      note: `Task created from meeting: ${meeting.title}`,
    })
    if (logErr) console.error('[meetings:create-task] activity log insert failed:', logErr.message)
    if (!isSelf) void requestAssignmentNotification(task.id).then(r => { if (!r.ok) console.error('[meetings:create-task] assignee not notified:', r.reason) })

    // Record the relationship last. If this fails the task still exists and is
    // reported — losing the task would be far worse than losing the link, and
    // the link can be re-made by creating the task again from the row.
    const { error: linkErr } = await supabase.rpc('link_meeting_item_task', {
      p_item_id: item.id,
      p_task_id: task.id,
    })

    if (linkErr) {
      logMeetingFailure('create-task', linkErr)
      setError(
        'The task was created, but linking it back to this SKU failed. '
        + 'The task is in Task Management; try creating the link again from this row.',
      )
      setSaving(false)
      return
    }

    setSaving(false)
    onCreated(task.id)
  }

  return (
    <MeetingModal
      title="Create Task"
      subtitle={`${item.sku} · ${item.product_name} · Order ${order.order_number}`}
      onClose={onClose}
      width={540}
    >
      {error && <MeetingModalError message={error} />}

      <MeetingField label="Task Title">
        <input className="boe-input" value={title} onChange={e => setTitle(e.target.value)} />
      </MeetingField>

      <MeetingField label="Assign To">
        <select className="boe-input" value={assigneeId} onChange={e => setAssignee(e.target.value)}>
          <option value="">Select team member</option>
          {members.map(m => (
            <option key={m.id} value={m.id}>{m.full_name} — {m.team}</option>
          ))}
        </select>
      </MeetingField>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
        <MeetingField label="Priority" group>
          <div style={{ display: 'flex', gap: '5px' }}>
            {PRIORITIES.map(p => {
              const selected = priority === p
              const cfg = PRIORITY_STYLE[p]
              return (
                <button
                  key={p}
                  onClick={() => setPriority(p)}
                  aria-pressed={selected}
                  style={{
                    flex: 1, textAlign: 'center', textTransform: 'capitalize',
                    fontSize: '12px', fontWeight: selected ? 700 : 500,
                    padding: '7px 4px', borderRadius: '6px',
                    border: `1px solid ${selected ? cfg.bg : cfg.border}`,
                    background: selected ? cfg.bg : 'transparent',
                    color: selected ? '#fff' : cfg.text,
                    cursor: 'pointer', transition: 'all 0.12s',
                  }}
                >
                  {p}
                </button>
              )
            })}
          </div>
        </MeetingField>
        <MeetingField
          label="Due Date"
          hint={item.next_follow_up_date ? 'Prefilled from this SKU’s follow-up date.' : undefined}
        >
          <input
            type="date"
            className="boe-input"
            value={dueDate}
            onChange={e => setDueDate(e.target.value)}
            style={{ colorScheme: 'light' }}
          />
        </MeetingField>
      </div>

      <MeetingField
        label="Context for the assignee"
        hint="Prefilled from this discussion. A snapshot — later meeting updates do not change it."
      >
        <textarea
          className="boe-input"
          rows={7}
          value={description}
          onChange={e => setDescription(e.target.value)}
          style={{ resize: 'vertical', fontSize: '12px', lineHeight: 1.5 }}
        />
      </MeetingField>

      <div style={{ fontSize: '12px', color: colors.muted }}>
        The task lives in Task Management. Its status, updates and completion stay there — this
        screen only shows where it stands.
      </div>

      <MeetingModalActions
        onClose={onClose}
        onSave={handleCreate}
        saving={saving}
        disabled={!canSubmit}
        saveLabel="Create Task"
      />
    </MeetingModal>
  )
}
