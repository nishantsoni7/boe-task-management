'use client'

// Hotel Catalog, categories (owner, 26 Dec 2026): sort one bed or many at once, and manage the list of categories.

import { useEffect, useRef, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { FinanceModal } from '@/app/finance/components/FinanceModalShell'
import { categoryNameProblem, MAX_CATEGORY_NAME, type CatalogCategory, type CatalogCollectionCard } from '@/lib/hotelCatalog/catalog'
import { errorOf, type useCatalogSession } from './useCatalogSession'
import styles from './catalog.module.css'

const PATH = '/api/image-editor/catalog/categories'
type Call = ReturnType<typeof useCatalogSession>['call']

/** One request at a time. `send` answers the JSON, or null when it failed (the error is then on screen). */
function useSend(call: Call) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const send = async (method: string, body: unknown, path = PATH) => {
    setSaving(true); setError(null)
    try {
      const res = await call(path, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) })
      if (!res) return null
      if (res.ok) return (await res.json()) as { category?: CatalogCategory }
      setError(await errorOf(res, 'That could not be saved. Please try again.'))
    } catch {
      setError('That could not be saved. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
    return null
  }
  return { saving, error, setError, send }
}

function AddCategory({ saving, onAdd }: { saving: boolean; onAdd: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState('')
  return (
    <form className={styles.add} onSubmit={e => { e.preventDefault(); if (name.trim()) void onAdd(name).then(ok => { if (ok) setName('') }) }}>
      <input className="boe-input" aria-label="New category" placeholder="New category, for example: Rattan" value={name} maxLength={MAX_CATEGORY_NAME} onChange={e => setName(e.target.value)} />
      <button type="submit" className="boe-btn boe-btn-ghost" disabled={saving || !name.trim()}><Plus />Add</button>
    </form>
  )
}

/** Tick the categories of one bed, or of many. With many, a box is half ticked when only some are in it, and stays so unless pressed. */
export function SortModal({ collections, categories, call, onClose, onSaved, onChanged }: {
  collections: CatalogCollectionCard[]
  categories: CatalogCategory[]
  call: Call
  onClose: () => void
  onSaved: () => void
  /** A category was added here: the list behind is read again. */
  onChanged: () => void
}) {
  const [added, setAdded] = useState<CatalogCategory[]>([])
  const [changed, setChanged] = useState<Record<string, boolean>>({})
  const { saving, error, setError, send } = useSend(call)
  const list = [...categories, ...added.filter(a => !categories.some(c => c.id === a.id))]
  const inIt = (id: string) => collections.filter(c => c.categoryIds.includes(id)).length
  const close = () => { if (!saving) onClose() }

  const add = async (name: string) => {
    const problem = categoryNameProblem(name)
    if (problem) { setError(problem); return false }
    const answer = await send('POST', { name })
    if (!answer?.category) return false
    const { category } = answer
    setAdded(old => [...old, category]); setChanged(old => ({ ...old, [category.id]: true }))
    onChanged()
    return true
  }
  const save = async () => {
    const pick = (on: boolean) => Object.keys(changed).filter(id => changed[id] === on && list.some(c => c.id === id))
    if (await send('PUT', { collectionIds: collections.map(c => c.id), add: pick(true), remove: pick(false) })) onSaved()
  }

  return (
    <FinanceModal title={collections.length === 1 ? `Categories of ${collections[0].name}` : `Categories of ${collections.length} collections`} onClose={close} width="440px" closeOnBackdropClick={false}>
      <p className={styles.note}>
        Tick every category {collections.length === 1 ? 'this bed belongs' : 'these beds belong'} to. The Resort and Business hotel editions of a bed share them.
      </p>
      <div className={styles.checks}>
        {list.map(c => {
          const n = inIt(c.id), on = changed[c.id] ?? n === collections.length
          return <Check key={c.id} label={c.name} on={on} some={changed[c.id] === undefined && n > 0 && !on} disabled={saving} onChange={v => setChanged(old => ({ ...old, [c.id]: v }))} />
        })}
        {list.length === 0 && <p className={styles.note}>There are no categories yet. Add the first one below.</p>}
      </div>
      <AddCategory saving={saving} onAdd={add} />
      {error && <div className="boe-alert-red" role="alert">{error}</div>}
      <div className={styles.actions}>
        <button type="button" className="boe-btn boe-btn-ghost" disabled={saving} onClick={close}>Cancel</button>
        <button type="button" className="boe-btn boe-btn-primary" disabled={saving || !Object.keys(changed).length} onClick={() => void save()}>{saving ? 'Saving...' : 'Save'}</button>
      </div>
    </FinanceModal>
  )
}

function Check({ label, on, some, disabled, onChange }: { label: string; on: boolean; some: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = some }, [some])
  return (
    <label className={styles.check}>
      <input ref={ref} type="checkbox" checked={on} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      <span>{label}</span>{some && <small>Some of them</small>}
    </label>
  )
}

/** Add, rename and delete categories. */
export function ManageCategoriesModal({ categories, countOf, call, onClose, onChanged }: {
  categories: CatalogCategory[]
  countOf: (id: string) => number
  call: Call
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const [open, setOpen] = useState<{ id: string; as: 'rename' | 'delete' } | null>(null)
  const [name, setName] = useState('')
  const { saving, error, setError, send } = useSend(call)
  const show = (next: typeof open) => { setOpen(next); setError(null) }
  const valid = (value: string) => { const problem = categoryNameProblem(value); if (problem) setError(problem); return !problem }

  const add = async (value: string) => {
    if (!valid(value) || !(await send('POST', { name: value }))) return false
    await onChanged()
    return true
  }
  const rename = async (id: string) => {
    if (!valid(name) || !(await send('PATCH', { id, name }))) return
    await onChanged(); setOpen(null)
  }
  const remove = async (id: string) => {
    if (!(await send('DELETE', null, `${PATH}?id=${id}`))) return
    await onChanged(); setOpen(null)
  }

  return (
    <FinanceModal title="Manage categories" onClose={() => { if (!saving) onClose() }} width="480px" closeOnBackdropClick={false}>
      <ul className={styles.manage}>
        {categories.map(c => {
          const n = countOf(c.id)
          if (open?.id === c.id && open.as === 'rename') return (
            <li key={c.id}>
              <form className={styles.add} onSubmit={e => { e.preventDefault(); void rename(c.id) }}>
                <input className="boe-input" autoFocus aria-label={`New name for ${c.name}`} value={name} maxLength={MAX_CATEGORY_NAME} onChange={e => setName(e.target.value)} />
                <button type="submit" className="boe-btn boe-btn-primary" disabled={saving || !name.trim()}>Save</button>
                <button type="button" className="boe-btn boe-btn-ghost" disabled={saving} onClick={() => show(null)}>Cancel</button>
              </form>
            </li>
          )
          if (open?.id === c.id) return (
            <li key={c.id}>
              <p>Delete <b>{c.name}</b>? {n ? `The ${n === 1 ? 'collection' : `${n} collections`} in it will stay, only without this category.` : 'No collection is in it.'}</p>
              <div className={styles.actions}>
                <button type="button" className="boe-btn boe-btn-ghost" autoFocus disabled={saving} onClick={() => show(null)}>Keep it</button>
                <button type="button" className="boe-btn boe-btn-danger-solid" disabled={saving} onClick={() => void remove(c.id)}>{saving ? 'Deleting...' : 'Delete category'}</button>
              </div>
            </li>
          )
          return (
            <li key={c.id} className={styles.manageRow}>
              <b>{c.name}</b><span>{n}</span>
              <button type="button" aria-label={`Rename ${c.name}`} title="Rename" disabled={saving} onClick={() => { setName(c.name); show({ id: c.id, as: 'rename' }) }}><Pencil size={16} /></button>
              <button type="button" aria-label={`Delete ${c.name}`} title="Delete" disabled={saving} onClick={() => show({ id: c.id, as: 'delete' })}><Trash2 size={16} /></button>
            </li>
          )
        })}
        {categories.length === 0 && <li className={styles.note}>There are no categories yet.</li>}
      </ul>
      <AddCategory saving={saving} onAdd={add} />
      {error && <div className="boe-alert-red" role="alert">{error}</div>}
    </FinanceModal>
  )
}
