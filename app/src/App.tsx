import { useEffect, useRef, useState, type ReactNode } from 'react'
import { renderAsync } from 'docx-preview'
import { GlassButton, GlassCard, GlassSlideToConfirm, GlassTabs } from '@/components/liquid-glass'
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle, GlassDialogTrigger } from '@/components/liquid-glass/glass-dialog'
import { GlassSearch, type GlassSearchLayer } from '@/components/liquid-glass/glass-search'
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast'
import * as K from './core'
import { X, type Course, type Group, type Task } from './core'

// ---- workspace: one screen. Things open as tabs in a pane, and a second pane sits beside the first to cross-reference. ----
// Tab ids: 'stream', 'task-<id>', 'course-<id>', 'item-<course module id>'. Pane 0 always keeps the stream.
type Pane = { tabs: string[]; on: string }
const UI: { panes: Pane[]; focus: number; open: Record<string, 1>; nav: boolean; split: number; side: number } = { panes: [{ tabs: ['stream'], on: 'stream' }], focus: 0, open: {}, nav: false, split: 0.5, side: 320 }
try { const u = JSON.parse(localStorage.getItem('onward.ui') || 'null'); if (u?.panes?.[0]?.tabs.includes('stream')) Object.assign(UI, u, { nav: false }) } catch { /* start fresh */ }
const keep = () => { try { localStorage.setItem('onward.ui', JSON.stringify(UI)) } catch { /* fine */ } K.bump() }
const wide = () => matchMedia('(min-width: 1024px)').matches
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
// Put a tab in pane n, before another tab or at the end. It leaves wherever it was, so this is also "move".
function place(id: string, n: number, before?: string) {
  if (before === id || (id === 'stream' && n !== 0)) return
  if (!wide()) n = 0
  for (const p of UI.panes) { const i = p.tabs.indexOf(id); if (i >= 0) { p.tabs.splice(i, 1); if (p.on === id) p.on = p.tabs[Math.max(0, i - 1)] || '' } }
  if (n === 1 && !UI.panes[1]) UI.panes[1] = { tabs: [], on: '' }
  const p = UI.panes[n] || UI.panes[0], at = before ? p.tabs.indexOf(before) : -1
  p.tabs.splice(at < 0 ? p.tabs.length : at, 0, id); p.on = id
  if (UI.panes[1] && !UI.panes[1].tabs.length) UI.panes.length = 1
  UI.focus = Math.max(0, UI.panes.indexOf(p)); UI.nav = false
  if (id.startsWith('item-')) K.seen(id.slice(5), true) // opening a file is what "seen" means
  keep()
}
// Open in the pane in use, or show it where it already is. With side, open in the other pane instead.
function open(id: string, side = false) {
  const has = UI.panes.findIndex(p => p.tabs.includes(id))
  if (has < 0) return place(id, side ? (UI.focus ? 0 : 1) : UI.focus)
  UI.panes[has].on = id; UI.focus = has; UI.nav = false; keep()
}
function shut(n: number, id: string) {
  const p = UI.panes[n], i = p.tabs.indexOf(id)
  p.tabs.splice(i, 1)
  if (p.on === id) p.on = p.tabs[Math.max(0, i - 1)] || ''
  if (n === 1 && !p.tabs.length) { UI.panes.length = 1; UI.focus = 0 }
  keep()
}
const go = (id: string, e?: { ctrlKey: boolean; metaKey: boolean; button: number }) => open(id, !!e && (e.ctrlKey || e.metaKey || e.button === 1))
const itemOf = (id: string) => { for (const c of X.COURSES) { const i = c.items.find(x => x.id === id); if (i) return { c, i } } }
const cmid = (u?: string) => (String(u || '').match(/[?&]id=(\d+)/) || [])[1]
const docOf = (id: string): [string, string] | undefined => { const [f, n] = id.slice(4).split('.'); return f[0] === 'a' ? X.D[f.slice(1)]?.files?.[+n] as [string, string] | undefined : X.F[f]?.[+n] } // one file inside a K-Hub folder: doc-<folder>.<n>
const framed = (id: string) => K.LIVE && (id.startsWith('doc-') || (id.startsWith('item-') && itemOf(id.slice(5))?.i.mod !== 'folder' && !K.task(id.slice(5))))
const titleOf = (id: string) => id === 'stream' ? 'Stream' : id.startsWith('doc-') ? docOf(id)?.[0] : id.startsWith('task-') ? K.task(id.slice(5))?.title : id.startsWith('course-') ? K.course(+id.slice(7))?.name : itemOf(id.slice(5))?.i.title
const finishTask = (t: Task) => { buzz(); K.mark(t.id, 1); toast('Marked done', { description: t.title, action: { label: 'Undo', onAction: () => K.mark(t.id, null) } }) }

// ---- direct handling: anything with an id can be dragged into a pane or onto the tab bar, and right-clicked ----
// Dragging is done with pointer events, not the browser's own drag and drop, so the app owns every frame of it:
// a ghost follows the pointer, tabs move aside for it, and a pane slides over to show the split before the drop.
type Hot = { pane: number; zone: 'tabs' | 'here' | 'side'; before?: string | null }
let drag: { id: string; w: number } | null = null, hot: Hot | null = null, at = [0, 0], sizing = false
const buzz = (ms = 8) => { try { navigator.vibrate?.(ms) } catch { /* no motor */ } } // a tick in the hand on phones that have one
const sameHot = (a: Hot | null, b: Hot | null) => a?.pane === b?.pane && a?.zone === b?.zone && a?.before === b?.before
const inside = (r: DOMRect, x: number, y: number) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
// Where a drop at this point would land. Read from layout, so a framed K-Hub page under the pointer does not matter.
function target(x: number, y: number, id: string): Hot | null {
  for (const bar of document.querySelectorAll<HTMLElement>('[data-strip]')) {
    if (!inside(bar.getBoundingClientRect(), x, y)) continue
    const list = bar.querySelector<HTMLElement>('[role=tablist]')!, left = list.getBoundingClientRect().left - list.scrollLeft
    // offsetLeft is the resting place of a tab: tabs already pushed aside must not move the answer, or it flickers
    const next = [...list.querySelectorAll<HTMLElement>('[data-tab]')].find(t => t.dataset.tab !== id && t.dataset.tab !== 'stream' && x < left + t.offsetLeft + t.offsetWidth / 2)
    return { pane: +bar.dataset.strip!, zone: 'tabs', before: next?.dataset.tab ?? null }
  }
  // The split zone is measured on the whole work area: the pane itself shrinks when the preview opens, so measuring
  // the pane would flip the answer on every move. Once in, it takes a clear move back to leave.
  const m = document.querySelector('main')!.getBoundingClientRect()
  if (UI.panes.length === 1 && wide() && id !== 'stream' && inside(m, x, y) && x > m.left + m.width * (hot?.zone === 'side' ? 0.5 : 0.62)) return { pane: 0, zone: 'side' }
  for (const body of document.querySelectorAll<HTMLElement>('[data-body]'))
    if (inside(body.getBoundingClientRect(), x, y)) return { pane: +body.dataset.body!, zone: 'here' }
  return null
}
const dragProps = (id: string) => ({
  onPointerDown: (e: React.PointerEvent) => {
    if (e.button !== 0 || e.pointerType === 'touch') return // touch scrolls; on a phone the same actions are in the menus
    const x0 = e.clientX, y0 = e.clientY, from = e.currentTarget as HTMLElement // read now: React clears currentTarget after the handler
    const move = (m: PointerEvent) => {
      if (!drag) { if (Math.hypot(m.clientX - x0, m.clientY - y0) < 6) return; drag = { id, w: clamp(from.closest('[data-tab]')?.getBoundingClientRect().width ?? 150, 90, 208) + 4 }; document.body.classList.add('dragging'); buzz() }
      at = [m.clientX, m.clientY]
      const g = document.getElementById('onward-ghost'); if (g) g.style.transform = `translate3d(${at[0] + 14}px, ${at[1] + 12}px, 0)`
      const h = target(m.clientX, m.clientY, id); if (!g || !sameHot(h, hot)) { hot = h; K.bump() }
    }
    const end = (drop: boolean) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', stop); removeEventListener('keydown', key, true)
      if (!drag) return
      const h = hot; drag = null; hot = null; document.body.classList.remove('dragging')
      const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault() } // the click that follows a drag is not a click
      addEventListener('click', swallow, { capture: true, once: true }); setTimeout(() => removeEventListener('click', swallow, true), 60)
      if (drop && h) { buzz(12); place(id, h.zone === 'side' ? 1 : h.pane, h.zone === 'tabs' ? h.before ?? undefined : undefined) } else K.bump()
    }
    const up = () => end(true), stop = () => end(false), key = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); end(false) } }
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', stop); addEventListener('keydown', key, true)
  },
})
const Ghost = () => <div id="onward-ghost" aria-hidden style={{ transform: `translate3d(${at[0] + 14}px, ${at[1] + 12}px, 0)` }} className="pointer-events-none fixed top-0 left-0 z-50">
  <div className={`flex h-9 max-w-60 items-center rounded-full border bg-surface px-4 text-[14px] font-semibold shadow-2xl transition-[border-color,scale] duration-150 ease-pop [animation:ghost-in_.2s_var(--ease-pop)] ${hot ? 'scale-105 border-accent text-accent' : 'border-line'}`}><span className="truncate">{titleOf(drag!.id)}</span></div>
</div>
// Opens and closes by sliding. Children are only in the page while open or on their way out.
function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  const [show, setShow] = useState(open), [full, setFull] = useState(open)
  useEffect(() => {
    if (open) { setShow(true); const r = requestAnimationFrame(() => requestAnimationFrame(() => setFull(true))); return () => cancelAnimationFrame(r) }
    setFull(false); const t = setTimeout(() => setShow(false), 260); return () => clearTimeout(t)
  }, [open])
  if (!show) return null
  return <div className={`grid transition-[grid-template-rows,opacity] duration-250 ease-glide ${full ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}><div className="min-h-0 overflow-hidden">{children}</div></div>
}
let menu: { x: number; y: number; id: string; pane?: number } | null = null
const ctx = (id: string, pane?: number) => ({ onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); menu = { x: e.clientX, y: e.clientY, id, pane }; K.bump() } })
type Entry = [label: string, run: () => void] | null // null draws a divider
// What can be done to a thing depends on what it is: only work can be marked done, files can only be seen.
function entries(m: NonNullable<typeof menu>): Entry[] {
  const { id, pane } = m, out: Entry[] = [], shown = UI.panes.findIndex(p => p.tabs.includes(id))
  const hub = (url?: string) => { if (K.LIVE && url) out.push(['Open on K-Hub in a new tab', () => window.open(url, '_blank', 'noopener')]) }
  if (pane == null) out.push(['Open', () => open(id)])
  if (wide() && id !== 'stream') out.push([shown >= 0 && UI.panes.length > 1 ? 'Move to the other side' : 'Open beside', () => place(id, shown >= 0 ? (shown ? 0 : 1) : (UI.focus ? 0 : 1))])
  const t = id.startsWith('task-') ? K.task(id.slice(5)) : undefined, x = id.startsWith('item-') ? itemOf(id.slice(5)) : undefined
  if (t) {
    const st = K.state(t)
    out.push(null)
    if (st !== 'done') out.push(['Mark done', () => finishTask(t)])
    if (st === 'unknown') out.push(['Still to do', () => K.mark(t.id, 0)])
    if (X.S.done[t.id] != null) out.push([st === 'done' ? 'Not done yet' : 'Clear my mark', () => K.mark(t.id, null)])
    if (st !== 'done') out.push([K.pinned(t) ? 'Remove from your picks' : 'Pick to do first', () => K.pin(t.id)])
    hub(t.url)
  } else if (x) {
    const mk = K.markOf(x.i)
    out.push(null)
    if (mk === 'new') out.push(['Mark as seen', () => K.seen(x.i.id, true)])
    if (X.S.seen[x.i.id]) out.push(['Mark as new again', () => K.seen(x.i.id, false)])
    hub(x.i.url)
  } else if (id.startsWith('course-')) hub('/course/view.php?id=' + id.slice(7))
  if (pane != null && id !== 'stream') out.push(null, ['Close', () => shut(pane, id)], ['Close the other tabs', () => { UI.panes[pane].tabs = UI.panes[pane].tabs.filter(k => k === id || k === 'stream'); UI.panes[pane].on = id; keep() }])
  return out.filter((e, i, a) => e || (i > 0 && i < a.length - 1 && a[i - 1])) // no divider first, last or doubled
}
function Menu() {
  const m = menu!, [at, setAt] = useState({ x: m.x, y: m.y })
  const close = () => { menu = null; K.bump() }
  useEffect(() => {
    const el = document.getElementById('onward-menu')!, r = el.getBoundingClientRect()
    setAt({ x: clamp(m.x, 8, innerWidth - r.width - 8), y: clamp(m.y, 8, innerHeight - r.height - 8) }) // never off the screen
    el.querySelector('button')?.focus()
    const away = (e: Event) => { if (!el.contains(e.target as Node)) close() }
    addEventListener('pointerdown', away, true); addEventListener('blur', close); addEventListener('resize', close)
    return () => { removeEventListener('pointerdown', away, true); removeEventListener('blur', close); removeEventListener('resize', close) }
  }, [m])
  const key = (e: React.KeyboardEvent) => {
    const b = [...e.currentTarget.querySelectorAll('button')], i = b.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close() }
    if (e.key === 'ArrowDown') { e.preventDefault(); b[(i + 1) % b.length]?.focus() }
    if (e.key === 'ArrowUp') { e.preventDefault(); b[(i - 1 + b.length) % b.length]?.focus() }
  }
  return <div id="onward-menu" role="menu" aria-label={titleOf(m.id)} onKeyDown={key} onContextMenu={e => e.preventDefault()} style={{ left: at.x, top: at.y }} className="fixed z-50 min-w-52 origin-top-left rounded-2xl border border-line bg-surface p-1.5 shadow-2xl [animation:menu-in_.16s_var(--ease-glide)]">
    <p className="max-w-64 truncate px-3 pt-1 pb-1.5 text-[13px] font-semibold text-mute">{titleOf(m.id)}</p>
    {entries(m).map((e, i) => e ? <button key={i} role="menuitem" className="flex min-h-9 w-full items-center rounded-lg px-3 text-left text-[15px] hover:bg-fill focus-visible:bg-fill focus-visible:outline-none" onClick={() => { close(); e[1]() }}>{e[0]}</button> : <hr key={i} className="my-1 border-line" />)}
  </div>
}
// A bar to drag between two areas. Arrow keys move it too, and a double click puts it back.
function Grip({ label, onMove, onReset, className, style }: { label: string; onMove: (x: number, box: DOMRect, nudge?: number) => void; onReset: () => void; className: string; style?: React.CSSProperties }) {
  const box = (e: { currentTarget: HTMLElement }) => e.currentTarget.parentElement!.getBoundingClientRect()
  return <div role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0} style={style}
    className={`group z-10 hidden cursor-col-resize touch-none place-items-center outline-none lg:grid ${className}`}
    onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); sizing = true; K.bump() }}
    onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) onMove(e.clientX, box(e)) }}
    onPointerUp={() => { sizing = false; keep() }} onDoubleClick={() => { onReset(); keep() }}
    onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); onMove(0, box(e), e.key === 'ArrowLeft' ? -1 : 1); keep() } }}>
    <i className="h-10 w-1 rounded-full bg-line transition-colors group-hover:bg-accent group-focus-visible:bg-accent group-active:bg-accent" />
  </div>
}

// ---- small pieces ----
const I = { // icons: inline, so the userscript stays one file
  check: <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m3 7.5 3 3 5-6" /></svg>,
  chev: <svg className="shrink-0 text-mute" width="9" height="15" viewBox="0 0 9 15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m1.5 1.5 6 6-6 6" /></svg>,
  back: <svg viewBox="0 0 12 20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M10 2 2 10l8 8" /></svg>,
  pin: (on: boolean) => <svg width="20" height="20" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.100-6.100L3.200 9.400l6.100-.8L12 3Z" /></svg>,
  now: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-2 6.200c0-.6.7-1 1.200-.7l5 3.300c.5.3.5 1 0 1.400l-5 3.300c-.5.3-1.200 0-1.200-.7V8.200Z" /></svg>,
  list: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /></svg>,
  books: <svg viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="9.5" y="4" width="5" height="16" rx="1.5" /><rect x="16.2" y="6.5" width="5" height="13.700" rx="1.5" transform="rotate(-12 18.700 13.300)" /></svg>,
  close: <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="m3 3 8 8M11 3l-8 8" /></svg>,
  split: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M12 4v16" /></svg>,
  file: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4" /></svg>,
}
const Panel = ({ children, className = '' }: { children: ReactNode; className?: string }) => <div className={`overflow-hidden rounded-3xl bg-surface ${className}`}>{children}</div>
const H2 = ({ children, note }: { children: ReactNode; note?: string }) => <div className="mt-7 mb-2 px-1"><h2 className="text-[22px] leading-7 font-bold tracking-tight">{children}</h2>{note && <p className="text-[15px] leading-5 text-mute">{note}</p>}</div>
const Head = ({ over, children }: { over: string; children: ReactNode }) => <><p className="px-1 text-[15px] font-semibold text-mute">{over}</p><h1 className="mb-4 px-1 text-[34px] leading-10 font-extrabold tracking-tight">{children}</h1></>
const Mono = ({ c }: { c?: Course }) => <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-tint text-[15px] font-bold text-accent">{c?.s}</span>
const row = 'flex min-h-[60px] w-full items-center gap-3 border-b border-line px-4 py-2.5 text-left last:border-b-0'
const Label = ({ title, sub, soon }: { title: string; sub?: ReactNode; soon?: boolean }) => <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{title}</span>{sub && <small className={`block truncate text-[14px] leading-5 ${soon ? 'font-semibold text-bad' : 'text-mute'}`}>{sub}</small>}</span>
const Blue = (p: React.ComponentProps<typeof GlassButton>) => <GlassButton material="tinted" size="lg" {...p} className={`w-full bg-accent text-white ${p.className || ''}`} />
const today = () => new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })

function Ring({ done, total }: { done: number; total: number }) {
  const c = 2 * Math.PI * 26
  return <div className="relative size-[60px] shrink-0" role="img" aria-label={`${done} of ${total} steps done`}>
    <svg width="60" height="60" viewBox="0 0 60 60" fill="none" strokeWidth="7"><circle cx="30" cy="30" r="26" stroke="var(--color-fill)" /><circle cx="30" cy="30" r="26" stroke="var(--color-accent)" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - done / total)} transform="rotate(-90 30 30)" /></svg>
    <span className="absolute inset-0 grid place-items-center text-[14px] font-bold">{done}/{total}</span>
  </div>
}
// The student's own "do this first" mark. Picks lead the queue in the order they were picked.
const Pin = ({ t }: { t: Task }) => <button onClick={() => K.pin(t.id)} aria-pressed={K.pinned(t)} aria-label={K.pinned(t) ? 'Remove from your picks' : 'Pick to do first'} className={`grid size-11 shrink-0 place-items-center rounded-full ${K.pinned(t) ? 'text-accent' : 'text-mute'}`}>{I.pin(K.pinned(t))}</button>
// What a thing is, at a glance. Work is a circle that fills. A file is a page: new or plain, never "not done".
const MARKS: Record<K.Mark, string> = { done: 'Done', todo: 'To do', unknown: 'Only you know if this is done', new: 'New, not opened yet', ref: 'Reference' }
function Marker({ m, big }: { m: K.Mark; big?: boolean }) {
  const box = big ? 'size-6' : 'size-4', work = m === 'done' || m === 'todo' || m === 'unknown'
  return <span role="img" aria-label={MARKS[m]} title={MARKS[m]} className={`relative grid shrink-0 place-items-center ${box} ${work ? 'rounded-full' : 'text-mute'} ${m === 'done' ? 'bg-good text-white' : m === 'todo' ? 'border-2 border-mute' : m === 'unknown' ? 'border-2 border-dashed border-mute' : ''} [&>svg]:size-[70%]`}>
    {m === 'done' ? I.check : work ? null : I.file}{m === 'new' && <i className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-accent" />}
  </span>
}
// One piece of work in any list. It can be ticked off, starred, dragged into a pane and right-clicked.
function TaskRow({ t, withCourse = true }: { t: Task; withCourse?: boolean }) {
  const d = K.dueText(t), st = K.state(t), c = K.course(t.c), grade = X.D[t.id]?.grade, to = 'task-' + t.id
  const sub = [st === 'done' ? (grade ? 'Grade: ' + grade : 'Done') : t.due ? d.text : K.minsLeft(t) + ' min left', withCourse && c?.name].filter(Boolean).join(' · ')
  return <div className={`${row} transition-colors hover:bg-fill/50`} {...dragProps(to)} {...ctx(to)}>
    {st === 'todo' && <button aria-label={'Mark done: ' + t.title} title="Mark done" onClick={() => finishTask(t)} className="group/tick grid size-7 shrink-0 place-items-center rounded-full border-2 border-mute text-transparent transition-colors hover:border-good hover:text-good active:bg-good active:text-white">{I.check}</button>}
    <button className="tap flex min-w-0 flex-1 items-center gap-3 text-left" onClick={e => go(to, e)} onAuxClick={e => e.button === 1 && go(to, e)}><Mono c={c} /><Label title={t.title} sub={sub} soon={st !== 'done' && d.soon} /></button>
    {st === 'unknown' ? <span className="flex shrink-0 gap-2"><Chip on onClick={() => K.mark(t.id, 1)}>Done</Chip><Chip onClick={() => K.mark(t.id, 0)}>To do</Chip></span>
      : st === 'todo' ? <Pin t={t} /> : X.S.done[t.id] === 1 ? <Chip onClick={() => K.mark(t.id, null)}>Undo</Chip> : null}
  </div>
}
const Chip = ({ on, ...p }: { on?: boolean } & React.ComponentProps<'button'>) => <button {...p} className={`tap min-h-9 rounded-full px-3.5 text-[15px] font-semibold ${on ? 'bg-tint text-accent' : 'bg-fill'}`} />
const TaskList = ({ tasks, withCourse }: { tasks: Task[]; withCourse?: boolean }) => <Panel>{tasks.map(t => <TaskRow key={t.id} t={t} withCourse={withCourse} />)}</Panel>

// ---- Stream: the home tab. A suggestion, the week, then every piece of work. Nothing here moves the student on by itself. ----
function Stream() {
  if (K.LIVE && !X.COURSES.length) return <>
    <Head over={today()}>{X.stale === 'signin' ? 'Signed out' : X.stale ? 'No connection' : 'Getting your work'}</Head>
    <Panel className="space-y-3 p-5">
      <p className="text-mute">{X.stale === 'signin' ? 'Sign in to K-Hub, then come back to the dashboard.' : X.stale ? 'Could not load your work from K-Hub. Reason: ' + X.lastErr : 'One moment.'}</p>
      {X.stale === 'signin' ? <Blue asChild><a href="/login/index.php">Sign in</a></Blue> : X.stale ? <><Blue onClick={K.refresh}>Try again</Blue><a className="block text-center text-accent" href="/my/?classic=1">Open classic K-Hub</a></> : null}
    </Panel></>
  const p = K.plan(), f = p[0], total = p.reduce((a, x) => a + x.s[1], 0), g = K.groups(X.S.group)
  return <>
    <Head over={today()}>Stream</Head>
    <Week />
    <div className="mt-5 mb-2 flex flex-wrap items-center justify-between gap-3 px-1">
      <h2 className="text-[22px] font-bold tracking-tight">{f ? 'Suggested next' : 'All clear'}</h2>
      <GlassTabs aria-label="Minutes in one sitting" size="sm" value={String(X.S.sit)} onValueChange={v => { X.S.sit = +v; K.save() }} options={[15, 30, 45, 60].map(n => ({ value: String(n), label: n + ' min' }))} />
    </div>
    {!f ? <Panel className="p-5 text-mute">Nothing is waiting on you right now.</Panel> : <Panel className="space-y-4 p-5">
      <div className="flex items-start justify-between gap-4"><div className="min-w-0">
        <div className="text-[15px] font-semibold text-mute">{K.course(f.t.c)?.name}</div>
        <div className="text-[24px] leading-7 font-bold tracking-tight">{f.t.title}</div>
        <div className={`mt-1 text-[15px] font-semibold ${K.dueText(f.t).soon ? 'text-bad' : 'text-mute'}`}>{K.dueText(f.t).text}</div>
      </div><Ring done={K.ticked(f.t)} total={K.stepsOf(f.t).length} /></div>
      <div className="flex items-center gap-3 rounded-2xl bg-fill p-3"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-[15px] font-bold text-white">{f.i + 1}</span><span className="min-w-0"><small className="block text-[14px] leading-5 text-mute">Start here, {f.s[1]} min{p.length > 1 ? `. ${p.length - 1} more step${p.length > 2 ? 's' : ''} fit this sitting` : ''}</small>{f.s[0]}</span></div>
      <Blue onClick={() => { if (X.S.end < Date.now()) K.startSitting(); open('task-' + f.t.id) }}>Start {total} minutes</Blue>
    </Panel>}
    <div className="mt-7 mb-1 flex flex-wrap items-center justify-between gap-3 px-1">
      <h2 className="text-[22px] font-bold tracking-tight">All work</h2>
      <GlassTabs aria-label="Group by" size="sm" value={X.S.group} onValueChange={(v: Group) => { X.S.group = v; K.save() }} options={[{ value: 'date', label: 'Date' }, { value: 'course', label: 'Course' }, { value: 'kind', label: 'Type' }]} />
    </div>
    <p className="px-1 text-[15px] leading-5 text-mute">Star what you want first. Ctrl-click opens beside what you have open.</p>
    {g.length ? g.map(([name, tasks]) => <div key={name}><H2 note={name === 'Did you finish these?' ? 'The school site does not track them, so only you know.' : undefined}>{name}</H2><TaskList tasks={tasks} withCourse={X.S.group !== 'course'} /></div>)
      : <Panel className="mt-5 p-5 text-mute">No work found yet.</Panel>}
  </>
}
// The next 7 days at a glance: one dot per piece of work due that day. Red once it is today or late.
function Week() {
  const open = X.TASKS.filter(t => t.due && K.state(t) !== 'done'), late = open.filter(t => K.dueMs(t) < Date.now() && K.daysTo(K.dueMs(t)) < 0).length
  return <div className="grid w-full grid-cols-7 overflow-hidden rounded-3xl bg-surface py-3 text-center">
    {Array.from({ length: 7 }, (_, n) => {
      const d = new Date(Date.now() + n * 864e5), due = open.filter(t => K.daysTo(K.dueMs(t)) === n).length + (n ? 0 : late)
      return <span key={n} className="flex flex-col items-center gap-1">
        <small className="text-[13px] leading-4 font-semibold text-mute">{n ? d.toLocaleDateString(undefined, { weekday: 'short' }) : 'Today'}</small>
        <span className={`grid size-9 place-items-center rounded-full text-[17px] font-bold ${n ? '' : 'bg-accent text-white'}`}>{d.getDate()}</span>
        <span className="flex h-2 gap-0.5" aria-label={due + ' due'}>{Array.from({ length: Math.min(due, 4) }, (_, i) => <i key={i} className={`size-2 rounded-full ${n ? 'bg-accent' : 'bg-bad'}`} />)}</span>
      </span>
    })}
  </div>
}

// ---- one course on a single page: open work, then every section with its materials ----
function CoursePage({ id }: { id: number }) {
  const c = K.course(id); if (!c) return null
  const work = X.TASKS.filter(t => t.c === id && K.state(t) !== 'done' && t.mod !== 'read')
  return <>
    <Head over={[c.tracked ? c.done + ' of ' + c.tracked + ' done' : 'No tracking set up', c.grade && 'Grade ' + c.grade].filter(Boolean).join(' · ')}>{c.name}</Head>
    {work.length > 0 && <><H2>Open work</H2><TaskList tasks={work} withCourse={false} /></>}
    {c.sections.map(s => {
      const items = c.items.filter(i => i.sec === s.id && i.mod !== 'label'); if (!items.length) return null
      return <div key={s.id}><H2>{s.title}</H2><Panel>{items.map(i => {
        const t = K.task(i.id), to = t ? 'task-' + t.id : 'item-' + i.id, m = K.markOf(i)
        return <button key={i.id} className={`${row} transition-colors hover:bg-fill/50`} onClick={e => go(to, e)} onAuxClick={e => e.button === 1 && go(to, e)} {...dragProps(to)} {...ctx(to)}><Marker m={m} big /><Label title={i.title} sub={m === 'new' ? i.mod + ' · new' : i.mod} />{I.chev}</button>
      })}</Panel></div>
    })}
    {K.LIVE && <a className="mt-6 block text-center text-accent" href={'/course/view.php?id=' + c.id}>Open this course on K-Hub</a>}
  </>
}

// ---- one task: brief, steps, notes and hand-in on one page ----
function Timer() {
  const [, tickle] = useState(0)
  useEffect(() => { const i = setInterval(() => tickle(n => n + 1), 1000); return () => clearInterval(i) }, [])
  const left = Math.max(0, X.S.end - Date.now()), used = 100 - left / (X.S.sit * 600)
  if (!left) return <GlassButton material="tinted" size="lg" className="w-full bg-tint text-accent" onClick={K.startSitting}>{X.S.end ? `Sitting over. Go another ${X.S.sit} minutes` : `Start a ${X.S.sit} minute sitting`}</GlassButton>
  return <Panel className="flex items-center gap-4 px-5 py-4"><span className="text-[28px] font-bold tabular-nums">{String(Math.floor(left / 6e4)).padStart(2, '0')}:{String(Math.floor(left / 1e3) % 60).padStart(2, '0')}</span><div className="h-2 flex-1 overflow-hidden rounded-full bg-fill" role="progressbar" aria-label="Sitting time used" aria-valuenow={Math.round(used)}><i className="block h-full rounded-full bg-accent" style={{ width: Math.min(100, used) + '%' }} /></div></Panel>
}
function TaskPage({ id }: { id: string }) {
  const t = K.task(id)
  useEffect(() => { if (t) K.openTask(t) }, [t])
  if (!t) return <Panel className="p-5 text-mute">This work is no longer on K-Hub.</Panel>
  const st = K.stepsOf(t), n = K.nextStep(t), d = K.dueText(t), a = X.S.ai[t.id], done = K.state(t) === 'done', next = K.suggest(t.id)
  const finish = (e: React.MouseEvent) => { finishTask(t); e.currentTarget.closest('.overflow-auto')?.scrollTo(0, 0) } // the choices for what comes next are at the top
  return <>
    <p className="px-1 text-[15px] font-semibold text-mute"><button className="text-left text-accent" onClick={e => go('course-' + t.c, e)}>{K.course(t.c)?.name}</button></p>
    <div className="flex items-start gap-2"><h1 className="min-w-0 flex-1 px-1 break-words text-[30px] leading-9 font-extrabold tracking-tight">{t.title}</h1>{!done && <Pin t={t} />}</div>
    <p className={`mb-4 px-1 text-[15px] font-semibold ${d.soon && !done ? 'text-bad' : 'text-mute'}`}>{done ? 'Done' : d.text}</p>
    {/* Finished: the student chooses what comes next. Nothing opens by itself. */}
    {done && <><Panel className="p-5"><div className="text-[20px] font-bold">Done. What next?</div><p className="text-[15px] text-mute">{next.length ? 'Pick one, or stop here.' : 'Nothing else is waiting on you.'}</p></Panel>
      {next.length > 0 && <div className="mt-3"><TaskList tasks={next} /></div>}
      <div className="mt-3 flex gap-2"><GlassButton size="lg" className="flex-1" onClick={() => open('stream')}>Back to the stream</GlassButton>{X.S.done[t.id] === 1 && <GlassButton size="lg" className="flex-1" onClick={() => K.mark(t.id, null)}>Not done yet</GlassButton>}</div></>}
    {a && <Panel className="mb-3 p-5">{a.sum}</Panel>}
    {!done && <><Timer /><p className="mt-2 px-1 text-[15px] text-mute">{K.pace(t)}</p></>}
    <H2>Steps</H2>
    <Panel>{st.map((s, i) => { const on = !!X.S.ticks[t.id + ':' + i]; return <button key={i} className={row} aria-pressed={on} onClick={() => { buzz(); K.tick(t, i) }}>
      <span key={on ? 'on' : 'off'} className={`grid size-6 shrink-0 place-items-center rounded-full ${on ? 'bg-accent text-white [animation:pop_.3s_var(--ease-pop)]' : 'border-2 border-mute text-transparent'}`}>{I.check}</span>
      <Label title={s[0]} sub={i === n ? 'You are here' : undefined} /><span className="shrink-0 text-[15px] text-mute">{s[1]} min</span></button> })}</Panel>
    {st.some(s => s[2]) && <div className="mt-3 flex flex-wrap gap-2">{st.filter(s => s[2]).map(s => <Chip key={s[2]} onClick={() => open('item-' + cmid(s[2]), true)}>Open: {s[0]}</Chip>)}</div>}
    {a?.watch.length ? <><H2>Watch out</H2><Panel>{a.watch.map((w, i) => <div key={i} className={row}>{w}</div>)}</Panel></> : null}
    <Brief t={t} />
    <Rubric t={t} />
    <H2>Notes</H2>
    <Panel><textarea key={t.id} aria-label="Notes" defaultValue={X.S.notes[t.id] || ''} onInput={e => { X.S.notes[t.id] = e.currentTarget.value; K.save(true) }} placeholder="Think here. Every keystroke is kept on this device." className="block min-h-32 w-full resize-y bg-transparent p-4 outline-none" /></Panel>
    <Hand t={t} list={a?.hand || t.hand} />
    <div className="mt-6 space-y-3">
      {!done && <GlassButton size="lg" className="w-full" onClick={finish}>Mark whole task done</GlassButton>}
      {t.url && !K.isAssign(t) && K.LIVE && <GlassButton size="lg" className="w-full" onClick={() => open('item-' + t.id, true)}>Open it here, beside this</GlassButton>}
      {t.url && <a className="block py-2 text-center text-accent" href={t.url} target="_blank" rel="noopener">Open on K-Hub in a new tab</a>}
    </div>
  </>
}
// What the work is graded on. One row per thing; open it to read every level. The level the teacher gave is marked.
function Rubric({ t }: { t: Task }) {
  const r = X.D[t.id]?.rubric, [open, setOpen] = useState<Record<number, boolean>>({})
  if (!r?.length) return null
  const max = (c: K.Crit) => Math.max(...c.levels.map(l => l.pts)), got = (c: K.Crit) => c.levels.find(l => l.on)
  const total = r.reduce((s, c) => s + max(c), 0), graded = r.some(got), mine = r.reduce((s, c) => s + (got(c)?.pts ?? 0), 0), all = r.every((_, i) => open[i])
  return <><div className="flex items-end gap-2"><div className="min-w-0 flex-1"><H2 note={graded ? `You got ${mine} of ${total} points` : `${r.length} things you are graded on, ${total} points in all`}>Rubric</H2></div>
    <button className="tap mb-2 shrink-0 rounded-full px-3 py-1 text-[14px] font-semibold text-accent hover:bg-fill" onClick={() => setOpen(all ? {} : Object.fromEntries(r.map((_, i) => [i, true])))}>{all ? 'Close all' : 'Open all'}</button></div>
    <Panel>{r.map((c, i) => { const g = got(c), on = !!open[i], best = c.levels.reduce((a, b) => b.pts > a.pts ? b : a)
      return <div key={i} className="border-b border-line last:border-b-0">
        <button className="tap flex min-h-[60px] w-full items-start gap-3 px-4 py-3 text-left hover:bg-fill" aria-expanded={on} onClick={() => setOpen({ ...open, [i]: !on })}>
          <span className={`mt-1 grid size-4 shrink-0 place-items-center text-mute transition-transform duration-200 ease-glide [&>svg]:h-2.5 ${on ? 'rotate-90' : ''}`}>{I.chev}</span>
          <span className="min-w-0 flex-1"><span className="block font-semibold">{c.name}</span>
            {!on && <span className="line-clamp-2 text-[14px] leading-5 text-mute">{g ? g.text : best.text && 'Full marks: ' + best.text}</span>}</span>
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[14px] font-semibold tabular-nums ${g ? 'bg-tint text-accent' : 'bg-fill'}`}>{g ? g.pts + ' / ' + max(c) : max(c) + ' pts'}</span>
        </button>
        <Fold open={on}><div className="space-y-1.5 pr-4 pb-4 pl-11">
          {[...c.levels].sort((a, b) => b.pts - a.pts).map((l, k) => <div key={k} className={`flex gap-3 rounded-xl px-3 py-2 text-[15px] leading-[22px] ${l.on ? 'bg-tint' : 'bg-fill/50'}`}>
            <span className={`w-7 shrink-0 text-right font-bold tabular-nums ${l.on ? 'text-accent' : ''}`}>{l.pts}</span><span className={l.on ? '' : 'text-mute'}>{l.text || 'No description'}{l.on && <span className="ml-2 font-semibold text-accent">Yours</span>}</span></div>)}
          {c.note && <p className="rounded-xl border border-line px-3 py-2 text-[15px] leading-[22px]"><span className="font-semibold">Teacher: </span>{c.note}</p>}
        </div></Fold>
      </div> })}</Panel></>
}
// Long text shows its first screenful, then the rest on request.
function Clamp({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), [tall, setTall] = useState(false), [all, setAll] = useState(false)
  useEffect(() => { setTall((box.current?.scrollHeight ?? 0) > 460) }, [children])
  return <><div ref={box} className={`relative overflow-hidden ${tall && !all ? 'max-h-96' : ''}`}>{children}{tall && !all && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-linear-to-t from-surface to-transparent" />}</div>
    {tall && <button className="tap block w-full border-t border-line py-3 text-[15px] font-semibold text-accent" onClick={() => setAll(!all)}>{all ? 'Show less' : 'Show all of it'}</button>}</>
}
function Brief({ t }: { t: Task }) {
  const x = X.D[t.id]
  const body = x?.html ? <div className="prose" dangerouslySetInnerHTML={{ __html: x.html }} /> /* cleaned by tidy(): safe tags only */ : t.brief ? <div className="prose whitespace-pre-line">{t.brief}</div> : null
  if (!body) return null
  const more = <>{x?.files?.length ? <div className="flex flex-wrap gap-2 px-4 pb-4">{x.files.map((f, n) => { const d = 'doc-a' + t.id + '.' + n; return <button key={d} className="tap rounded-full bg-fill px-3.5 py-1.5 text-[15px] font-semibold hover:bg-line" title="Open here. Ctrl-click or drag to open beside." onClick={e => go(d, e)} onAuxClick={e => e.button === 1 && go(d, e)} {...dragProps(d)} {...ctx(d)}>{f[0]}</button> })}</div> : null}
    {x?.lost ? <p className="px-4 pb-4 text-[15px] text-mute">{x.lost} embedded item{x.lost === 1 ? '' : 's'} (video or outside content) cannot show here. Open on K-Hub to see {x.lost === 1 ? 'it' : 'them'}.</p> : null}</>
  return <><H2 note={X.aiBusy[t.id] ? 'Writing the short version…' : X.aiErr[t.id] ? 'Short version failed: ' + X.aiErr[t.id] : undefined}>Brief</H2>
    {X.aiErr[t.id] && <Chip onClick={() => K.aiBrief(t, true)}>Try again</Chip>}
    <Panel>{X.S.ai[t.id] ? <details><summary className={row + ' cursor-pointer font-semibold'}>Teacher's full brief</summary>{body}{more}</details> : <Clamp>{body}{more}</Clamp>}</Panel></>
}
function Hand({ t, list }: { t: Task; list?: string[] }) {
  const rows = (list || []).map((h, i) => <div key={i} className={row}>{h}</div>)
  if (!K.LIVE || !K.isAssign(t)) return rows.length ? <><H2>Hand in</H2><Panel>{rows}</Panel></> : null
  const x = X.D[t.id], f = x?.canEdit ? x.form : null, m = X.handMsg[t.id], ready = K.handReady(t)
  const add = (list: FileList | File[]) => { // same name replaces; a dropped file must be a kind K-Hub takes
    const ok = [...list].filter(n => !f?.types.length || f.types.some(k => k === '*' || n.name.toLowerCase().endsWith(k.toLowerCase()) || (k.includes('/') && n.type.startsWith(k.replace('*', '')))))
    if (ok.length < list.length) toast(`${list.length - ok.length} file${list.length - ok.length === 1 ? '' : 's'} left out: K-Hub takes ${f!.types.join(', ')} here`)
    X.pick = { id: t.id, files: [...(X.pick.id === t.id ? X.pick.files : []).filter(q => !ok.some(n => n.name === q.name)), ...ok] }; K.bump()
  }
  const size = (b: number) => b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB'
  const fileRow = (name: string, note: string, off?: () => void) => <div key={name} className="flex min-h-12 items-center gap-3 rounded-xl bg-fill px-3 py-1.5">
    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-tint text-accent [&>svg]:size-4">{I.file}</span>
    <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{name}</span><span className="block text-[13px] leading-4 text-mute">{note}</span></span>
    {off && <button aria-label={'Remove ' + name} className="tap grid size-8 shrink-0 place-items-center rounded-full hover:bg-line [&>svg]:size-3" onClick={off}>{I.close}</button>}
  </div>
  const words = (X.S.draft[t.id] ?? f?.had ?? '').trim().split(/\s+/).filter(Boolean).length
  const state = x ? x.status || 'Nothing handed in yet' : X.loadErr[t.id] ? 'Could not reach K-Hub: ' + X.loadErr[t.id] : 'Checking K-Hub…'
  return <>
    <H2>Hand in</H2>
    <Panel className="space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-3 py-1 text-[14px] font-semibold ${x?.submitted ? 'bg-tint text-accent' : X.loadErr[t.id] ? 'bg-bad-tint text-bad' : 'bg-fill text-mute'}`}>{state}</span>{x?.grade && <span className="rounded-full bg-fill px-3 py-1 text-[14px] font-semibold">Grade: {x.grade}</span>}</div>
      {rows.length > 0 && <ul className="list-disc space-y-1 pl-5 text-[15px] text-mute">{(list || []).map((h, i) => <li key={i}>{h}</li>)}</ul>}
      {x?.mine.length ? <div className="space-y-2"><p className="text-[14px] font-semibold text-mute">On K-Hub now</p>{x.mine.map(n => fileRow(n, 'Handed in'))}</div> : null}
      {x && !x.canEdit && <p className="text-[15px] text-mute">K-Hub is not taking hand-ins for this one.</p>}
      {f?.text && <div className="rounded-2xl border border-line bg-bg transition-colors focus-within:border-accent">
        <textarea key={t.id} aria-label="Your answer" defaultValue={X.S.draft[t.id] ?? f.had} onInput={e => { X.S.draft[t.id] = e.currentTarget.value; K.save(); K.bump() }} placeholder="Write your answer here." className="block min-h-40 w-full resize-y bg-transparent p-4 outline-none" />
        <p className="flex justify-between border-t border-line px-4 py-2 text-[13px] text-mute"><span>Kept on this device until you hand in</span><span>{words} word{words === 1 ? '' : 's'}</span></p>
      </div>}
      {f?.files && <div className="space-y-2">
        <label onDragOver={e => { e.preventDefault(); e.currentTarget.dataset.over = '1' }} onDragLeave={e => { delete e.currentTarget.dataset.over }} onDrop={e => { e.preventDefault(); delete e.currentTarget.dataset.over; add(e.dataTransfer.files) }}
          className="tap flex min-h-24 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl border-2 border-dashed border-line px-4 py-5 text-center hover:border-accent hover:bg-tint/40 focus-within:border-accent data-over:border-accent data-over:bg-tint">
          <input className="sr-only" type="file" multiple accept={f.types.join(',')} onChange={e => { add(e.currentTarget.files!); e.currentTarget.value = '' }} />
          <span className="font-semibold text-accent">{ready.files.length ? 'Add more files' : 'Choose files'}</span>
          <span className="text-[14px] text-mute">or drop them here{f.types.length && f.types[0] !== '*' ? ' · ' + f.types.join(', ') : ''}</span>
        </label>
        {ready.files.map(q => fileRow(q.name, size(q.size) + ' · ready to send', () => { X.pick = { id: t.id, files: X.pick.files.filter(o => o !== q) }; K.bump() }))}
      </div>}
      {f?.statement && <label className="flex gap-3 rounded-2xl bg-fill p-3 text-[15px]"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-(--color-accent)" checked={!!X.agree[t.id]} onChange={e => { X.agree[t.id] = e.currentTarget.checked; K.bump() }} /><span>{f.statement}</span></label>}
    </Panel>
    {m && <p role="status" className={`mt-3 rounded-2xl px-4 py-3 text-[15px] font-semibold ${m.ok ? 'bg-tint text-accent' : 'bg-bad-tint text-bad'}`}>{m.text}</p>}
    {/* Sliding is the confirmation: your teacher sees whatever is sent. */}
    {f && <div className="mt-3"><GlassSlideToConfirm disabled={!ready.ok || !!X.sending} onConfirm={() => K.doHandIn(t)} pendingLabel="Sending to K-Hub…" successLabel="Handed in" errorLabel="Not handed in" fillClassName="bg-accent">{x!.submitted ? 'Slide to hand in again' : 'Slide to hand in'}</GlassSlideToConfirm>
      {!ready.ok && ready.why && <p className="mt-2 px-1 text-[15px] text-mute">{ready.why}</p>}</div>}
  </>
}

// ---- any other K-Hub activity (page, file, quiz, forum): K-Hub's own page, framed inside the pane with its chrome hidden ----
function Viewer({ id }: { id: string }) {
  const x = itemOf(id)
  if (K.task(id)) return <TaskPage id={id} /> // a tab kept from before assignments opened as task pages
  if (!x) return <Panel className="p-5 text-mute">This item is no longer on K-Hub.</Panel>
  if (x.i.mod === 'folder') return <Folder x={x} />
  if (K.LIVE && x.i.url && x.i.mod === 'resource') return <Res url={x.i.url} title={x.i.title} />
  if (!K.LIVE || !x.i.url) return <><Head over={x.c.name}>{x.i.title}</Head><Panel className="p-5 text-mute">Sample data: on K-Hub this {x.i.mod} opens right here, without leaving the page.</Panel></>
  return <iframe title={x.i.title} src={x.i.url} className="absolute inset-0 size-full border-0 bg-surface" />
}

// A K-Hub folder (learning guides, references) as a plain list. Each file opens in a tab like anything else.
function Folder({ x }: { x: NonNullable<ReturnType<typeof itemOf>> }) {
  const id = x.i.id, files = X.F[id], [err, setErr] = useState(''), shown = UI.panes.map(p => p.on)
  useEffect(() => { K.folder(id).catch(e => setErr(e.message === 'signin' ? 'You are signed out of K-Hub.' : 'Could not reach K-Hub.')) }, [id])
  return <><Head over={x.c.name}>{x.i.title}</Head>
    {!files ? <Panel className="p-5 text-mute">{err || 'Reading the folder…'}</Panel> : !files.length ? <Panel className="p-5 text-mute">This folder is empty.</Panel> : <>
      <p className="mb-2 px-1 text-[15px] text-mute">{files.length} file{files.length === 1 ? '' : 's'}{err ? ' · saved copy, ' + err.toLowerCase() : ''}</p>
      <Panel>{files.map((f, n) => { const to = 'doc-' + id + '.' + n, dot = f[0].lastIndexOf('.')
        return <button key={to} className={`${row} tap hover:bg-fill ${shown.includes(to) ? 'bg-tint' : ''}`} title={f[0]} onClick={e => go(to, e)} onAuxClick={e => e.button === 1 && go(to, e)} {...dragProps(to)} {...ctx(to)}>
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-tint text-accent [&>svg]:size-5">{I.file}</span>
          <Label title={dot > 0 ? f[0].slice(0, dot) : f[0]} sub={dot > 0 ? f[0].slice(dot + 1).toUpperCase() : undefined} /></button> })}</Panel></>}
    {K.LIVE && x.i.url && <a className="block py-4 text-center text-accent" href={x.i.url} target="_blank" rel="noopener">Open on K-Hub in a new tab</a>}
  </>
}
function Doc({ id }: { id: string }) {
  const f = docOf(id)
  if (!f) return <Panel className="p-5 text-mute">This file is no longer where it was.</Panel>
  if (!K.LIVE || !f[1]) return <><Head over="File">{f[0]}</Head><Panel className="p-5 text-mute">Sample data: on K-Hub this file opens right here.</Panel></>
  return <FileView name={f[0]} url={f[1].replace(/[?&]forcedownload=1/, '')} />
}
// One file, shown the best way the browser can: its own viewer (PDF, pictures, video), a drawn Word document, or a download card.
const kindOf = (name: string) => { const e = (name.split(/[?#]/)[0].match(/\.(\w+)$/) || [])[1]?.toLowerCase() || ''; return e === 'docx' ? 'docx' : /^(pdf|png|jpe?g|gif|webp|svg|txt|csv|mp4|webm|mp3|wav|html?)$/.test(e) ? 'frame' : 'none' }
const center = 'absolute inset-0 grid place-content-center justify-items-center gap-3 p-6 text-center'
function FileView({ name, url }: { name: string; url: string }) {
  const k = kindOf(name), box = useRef<HTMLDivElement>(null), [st, setSt] = useState<'wait' | 'ok' | 'bad'>('wait')
  useEffect(() => {
    if (k !== 'docx') return
    let gone = false; setSt('wait')
    const el = box.current!, fit = () => { const page = el.querySelector<HTMLElement>('section.docx'); if (page) el.style.zoom = String(Math.min(1, (el.parentElement!.clientWidth - 32) / page.offsetWidth)) } // a page never needs sideways scrolling
    const ro = new ResizeObserver(fit); ro.observe(el.parentElement!)
    fetch(url).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.blob() }).then(b => gone ? null : renderAsync(b, el)).then(() => { if (!gone) { fit(); setSt('ok') } }).catch(() => { if (!gone) setSt('bad') })
    return () => { gone = true; ro.disconnect() }
  }, [url, k])
  const save = <GlassButton size="sm" asChild><a href={url} download={name}>Download</a></GlassButton>
  if (k === 'frame') return <iframe title={name} src={url} className="absolute inset-0 size-full border-0 bg-surface" />
  if (k === 'docx' && st !== 'bad') return <div className="absolute inset-0 overflow-auto">
    <div className="sticky top-0 z-10 flex justify-end p-2">{save}</div>
    {st === 'wait' && <p className="p-6 text-center text-mute">Opening the document…</p>}
    <div ref={box} className="docx-host -mt-10" />
  </div>
  return <div className={center}><span className="grid size-14 place-items-center rounded-2xl bg-tint text-accent [&>svg]:size-7">{I.file}</span>
    <p className="max-w-md font-semibold break-words">{name}</p><p className="text-[15px] text-mute">{st === 'bad' && k === 'docx' ? 'This document could not be drawn here.' : 'This kind of file has no preview here.'}</p>{save}</div>
}
// A single-file K-Hub activity: ask K-Hub where it leads. A file gets the file viewer; a page is framed as it is.
function Res({ url, title }: { url: string; title: string }) {
  const [f, setF] = useState<[string, string] | 'page' | null>(null)
  useEffect(() => {
    let gone = false; setF(null); const c = new AbortController()
    fetch(url, { signal: c.signal }).then(r => { const u = r.url; c.abort() // the address is all that is needed, not the body
      if (!gone) setF(/pluginfile\.php/.test(u) ? [decodeURIComponent(u.split(/[?#]/)[0].split('/').pop()!), u.replace(/[?&]forcedownload=1/, '')] : 'page') }).catch(() => { if (!gone) setF('page') })
    return () => { gone = true; c.abort() }
  }, [url])
  if (!f) return <p className={center + ' text-mute'}>Opening…</p>
  return f === 'page' ? <iframe title={title} src={url} className="absolute inset-0 size-full border-0 bg-surface" /> : <FileView name={f[0]} url={f[1]} />
}

// ---- sidebar: search, the stream, and every course as a tree down to each item ----
const leaf = 'tap flex min-h-9 w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[15px] leading-5 transition-colors hover:bg-fill active:bg-fill'
function Tree() {
  const shown = UI.panes.map(p => p.on), flip = (k: string) => { if (UI.open[k]) delete UI.open[k]; else UI.open[k] = 1; keep() }
  const twist = (k: string, bold?: boolean) => ({ className: `${leaf} ${bold ? 'font-semibold' : 'text-mute'}`, 'aria-expanded': !!UI.open[k], onClick: () => flip(k) })
  const arrow = (k: string) => <span className={`grid size-4 shrink-0 place-items-center transition-transform [&>svg]:h-2.5 ${UI.open[k] ? 'rotate-90' : ''}`}>{I.chev}</span>
  return <nav aria-label="Courses" className="space-y-2">
    <GlassCard className="rounded-2xl p-1"><button className={`${leaf} font-semibold ${shown.includes('stream') ? 'bg-tint text-accent' : ''}`} onClick={() => open('stream')}><span className="grid size-4 place-items-center [&>svg]:size-4">{I.now}</span>Stream<span className="ml-auto text-[13px] text-mute">{K.queue().length}</span></button></GlassCard>
    <p className="px-3 pt-2 text-[13px] font-semibold text-mute">Courses</p>
    {X.COURSES.map(c => {
      const mine = X.TASKS.filter(t => t.c === c.id && t.mod !== 'read' && K.state(t) === 'todo').length
      return <GlassCard key={c.id} className="rounded-2xl p-1">
        <button {...twist('c' + c.id, true)} {...dragProps('course-' + c.id)} {...ctx('course-' + c.id)}>{arrow('c' + c.id)}<span className="min-w-0 flex-1 truncate">{c.name}</span>{mine > 0 && <span className="shrink-0 rounded-full bg-tint px-1.5 text-[13px] text-accent">{mine}</span>}</button>
        <Fold open={!!UI.open['c' + c.id]}><div className="ml-3 border-l border-line pl-1">
          <button className={`${leaf} ${shown.includes('course-' + c.id) ? 'bg-tint text-accent' : ''}`} onClick={e => go('course-' + c.id, e)} onAuxClick={e => e.button === 1 && go('course-' + c.id, e)} {...dragProps('course-' + c.id)} {...ctx('course-' + c.id)}><span className="size-4" /><span className="truncate">Overview{c.grade ? ' · Grade ' + c.grade : ''}</span></button>
          {c.sections.map(s => {
            const items = c.items.filter(i => i.sec === s.id && i.mod !== 'label'), k = 's' + c.id + '-' + s.id; if (!items.length) return null
            return <div key={s.id}><button {...twist(k)}>{arrow(k)}<span className="truncate">{s.title}</span><span className="ml-auto shrink-0 text-[13px]">{items.length}</span></button>
              <Fold open={!!UI.open[k]}><div className="ml-3 border-l border-line pl-1">{items.map(i => {
                const t = K.task(i.id), to = t ? 'task-' + t.id : 'item-' + i.id
                if (i.mod === 'folder') { const fk = 'f' + i.id, fs = X.F[i.id] // a K-Hub folder opens in place; its files are read the first time
                  return <div key={i.id}><button {...twist(fk)} onClick={() => { flip(fk); if (UI.open[fk]) K.folder(i.id).catch(() => {}) }} title={i.title} {...dragProps(to)} {...ctx(to)}>{arrow(fk)}<span className="truncate">{i.title}</span>{fs && <span className="ml-auto shrink-0 text-[13px]">{fs.length}</span>}</button>
                    <Fold open={!!UI.open[fk]}><div className="ml-3 border-l border-line pl-1">{!fs ? <p className="px-2 py-1.5 text-[13px] text-mute">Reading the folder…</p> : fs.map((f, n) => { const d = 'doc-' + i.id + '.' + n
                      return <button key={d} className={`${leaf} ${shown.includes(d) ? 'bg-tint text-accent' : ''}`} title={f[0]} onClick={e => go(d, e)} onAuxClick={e => e.button === 1 && go(d, e)} {...dragProps(d)} {...ctx(d)}><span className="grid size-4 shrink-0 place-items-center text-mute [&>svg]:size-3.5">{I.file}</span><span className="truncate">{f[0]}</span></button> })}</div></Fold></div> }
                return <button key={i.id} className={`${leaf} ${shown.includes(to) ? 'bg-tint text-accent' : ''}`} title={i.title} onClick={e => go(to, e)} onAuxClick={e => e.button === 1 && go(to, e)} {...dragProps(to)} {...ctx(to)}><Marker m={K.markOf(i)} /><span className="truncate">{i.title}</span></button>
              })}</div></Fold></div>
          })}
        </div></Fold>
      </GlassCard>
    })}
  </nav>
}
function Search() {
  const layers: GlassSearchLayer[] = [
    { value: 'work', label: 'Work', icon: I.list, items: X.TASKS.map(t => ({ value: 'task-' + t.id, label: t.title, description: K.course(t.c)?.name })) },
    { value: 'courses', label: 'Courses', icon: I.books, items: X.COURSES.map(c => ({ value: 'course-' + c.id, label: c.name })) },
    { value: 'materials', label: 'Materials', icon: I.file, items: X.COURSES.flatMap(c => c.items.filter(i => i.mod !== 'label' && !X.TASKS.some(t => t.id === i.id)).map(i => ({ value: (K.task(i.id) ? 'task-' : 'item-') + i.id, label: i.title, description: c.name }))).concat(Object.entries(X.F).flatMap(([k, fs]) => fs.map((f, n) => ({ value: 'doc-' + k + '.' + n, label: f[0], description: itemOf(k)?.i.title || 'Folder' })))) },
  ]
  return <GlassSearch label="Search" placeholder="Search everything" layers={layers} limit={6} className="w-full" onAction={i => open(i.value)} />
}
function AiKey() {
  const on = !!K.aiKey()
  return <GlassDialog>
    <GlassDialogTrigger size="sm">{on ? 'AI briefs on' : 'AI briefs'}</GlassDialogTrigger>
    <GlassDialogContent>
      <GlassDialogTitle>Short briefs by AI</GlassDialogTitle>
      <GlassDialogDescription>Paste an Anthropic API key (starts with sk-ant-). It stays in this browser and is sent only to Anthropic, together with the brief of each assignment you open. Use a key with a low spend limit. Leave empty to turn AI briefs off.</GlassDialogDescription>
      <form method="dialog" className="flex flex-col gap-4" onSubmit={e => { const k = String(new FormData(e.currentTarget).get('key')).trim(); K.setAiKey(k); toast(k ? 'AI briefs are on' : 'AI briefs are off') }}>
        <input name="key" type="password" aria-label="Anthropic API key" autoComplete="off" pattern="(sk-ant-.+)?" title="Starts with sk-ant-" placeholder={on ? 'A key is saved. Paste to replace' : 'sk-ant-…'} className="-mx-2 h-12 rounded-full bg-current/8 px-5 outline-none placeholder:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" />
        <GlassDialogFooter><GlassDialogClose>Cancel</GlassDialogClose><GlassDialogClose type="submit" variant="solid">Save</GlassDialogClose></GlassDialogFooter>
      </form>
    </GlassDialogContent>
  </GlassDialog>
}
function Side() {
  return <aside className={`${UI.nav ? 'fixed inset-0 z-30 flex' : 'hidden'} min-h-0 flex-col gap-3 bg-bg p-3 lg:relative lg:flex`}>
    <Grip label="Resize the course list" className="absolute inset-y-0 -right-1.5 w-3" onMove={(x, _b, nudge) => { UI.side = clamp(nudge ? UI.side + nudge * 24 : x, 220, 560); K.bump() }} onReset={() => { UI.side = 320 }} />
    <div className="flex items-center gap-2"><div className="min-w-0 flex-1"><Search /></div><GlassButton size="lg" className="w-12 !px-0 lg:hidden" aria-label="Close the course list" icon={I.close} onClick={() => { UI.nav = false; keep() }} /></div>
    <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-0.5"><Tree /></div>
    <div className="flex flex-wrap items-center gap-2">
      {K.LIVE && <><GlassButton size="sm" disabled={X.busy} onClick={K.refresh}>{X.busy ? 'Refreshing…' : 'Refresh'}</GlassButton><AiKey /><GlassButton size="sm" asChild><a href="/my/?classic=1">Classic</a></GlassButton></>}
      <GlassButton size="sm" onClick={() => { if (confirm('Clear your ticks, notes, drafts and picks on this device?')) K.reset() }}>Reset</GlassButton>
    </div>
    <p className="px-1 text-[13px] leading-4 text-mute">{K.LIVE ? 'Live from your K-Hub session. Nothing is sent until you hand in. Ticks, notes and drafts stay on this device.' : 'Test build with sample data. Nothing here is sent to the school site.'}</p>
  </aside>
}
function PaneView({ p, n }: { p: Pane; n: number }) {
  const id = p.on, frame = framed(id), other = UI.panes.length > 1
  // While a tab is dragged over this bar, the tabs after the landing place step aside to show the gap.
  const rest = p.tabs.filter(t => t !== drag?.id && t !== 'stream'), over = hot?.zone === 'tabs' && hot.pane === n
  const gapAt = over ? (hot!.before ? rest.indexOf(hot!.before) : rest.length) : -1, here = hot?.zone === 'here' && hot.pane === n
  return <section onPointerDownCapture={() => { if (UI.focus !== n) { UI.focus = n; keep() } }} className={`${n === UI.focus ? 'grid' : 'hidden lg:grid'} min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-3xl border transition-[border-color,box-shadow] duration-200 ease-glide ${here || over ? 'border-accent shadow-[inset_0_0_0_2px_var(--color-accent)]' : n === UI.focus && other ? 'border-accent' : 'border-line'}`}>
    <div data-strip={n} className={`flex h-12 items-center gap-1 border-b border-line px-2 transition-colors duration-200 ${over ? 'bg-tint' : 'bg-surface'}`}>
      <span className="shrink-0 lg:hidden"><GlassButton size="sm" className="w-8 !px-0" aria-label="Browse courses" icon={I.list} onClick={() => { UI.nav = true; keep() }} /></span>
      <div role="tablist" aria-label={'Open tabs, pane ' + (n + 1)} className="relative flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]">
        {p.tabs.map(t => { const lifted = drag?.id === t, k = rest.indexOf(t), step = gapAt < 0 || lifted || t === 'stream' ? null : k - gapAt // 0 is the first tab after the gap
          return <span key={t} data-tab={t} {...dragProps(t)} {...ctx(t, n)}
            style={step == null ? undefined : { transform: step >= 0 ? `translateX(${drag!.w}px)` : step === -1 ? 'translateX(-6px)' : undefined, transitionDelay: Math.min(Math.abs(step >= 0 ? step : 0), 5) * 28 + 'ms' }}
            className={`flex h-8 shrink-0 items-center overflow-hidden rounded-full text-[14px] font-semibold transition-[transform,scale,max-width,opacity,background-color] active:scale-[.97] ${step == null ? 'duration-250 ease-glide' : 'duration-350 ease-pop'} [animation:tab-in_.22s_var(--ease-glide)] ${t === id ? 'bg-tint text-accent' : 'text-mute hover:bg-fill'} ${lifted ? 'max-w-0 opacity-0' : 'max-w-52'}`}>
            <button role="tab" aria-selected={t === id} className="truncate py-1 pr-1 pl-3 last:pr-3" title={titleOf(t)} onClick={() => { p.on = t; UI.focus = n; keep() }} onAuxClick={e => { if (e.button === 1 && t !== 'stream') shut(n, t) }}>{titleOf(t) || 'Gone'}</button>
            {t !== 'stream' && <button aria-label={'Close ' + (titleOf(t) || 'tab')} className="grid size-7 shrink-0 place-items-center rounded-full hover:bg-fill active:bg-line [&>svg]:size-3" onClick={() => shut(n, t)}>{I.close}</button>}
          </span> })}
      </div>
      {id !== 'stream' && id && <span className="hidden shrink-0 lg:block"><GlassButton size="sm" className="w-8 !px-0" aria-label={other ? 'Move this tab to the other side' : 'Open this tab beside'} icon={I.split} onClick={() => place(id, n ? 0 : 1)} /></span>}
    </div>
    <div data-body={n} className="relative min-h-0">
      {frame ? (id.startsWith('doc-') ? <Doc key={id} id={id} /> : <Viewer key={id} id={id.slice(5)} />) : <div key={id} className="absolute inset-0 overflow-auto [animation:rise_.24s_var(--ease-glide)]"><div className="mx-auto max-w-2xl px-4 pt-6 pb-16">
        {id === 'stream' ? <Stream /> : id.startsWith('task-') ? <TaskPage id={id.slice(5)} /> : id.startsWith('course-') ? <CoursePage id={+id.slice(7)} /> : id.startsWith('item-') ? <Viewer id={id.slice(5)} /> : id.startsWith('doc-') ? <Doc id={id} /> : <Panel className="p-5 text-mute">Pick something from the course list.</Panel>}
      </div></div>}
      {/* While something is dragged, a sheet covers the pane: a framed K-Hub page would swallow the pointer. */}
      {drag && <div className={`absolute inset-0 z-20 grid place-items-center transition-colors duration-200 ${here ? 'bg-tint/70' : ''}`}>{here && <span className="rounded-full bg-accent px-4 py-1.5 text-[15px] font-semibold text-white [animation:ghost-in_.2s_var(--ease-pop)]">Open here</span>}</div>}
    </div>
  </section>
}
export default function App() {
  K.useStore()
  useEffect(() => { // K-Hub's own dock links here as /my/#task-123: open that as a tab, then clear the hash
    const f = () => { const h = location.hash.slice(1); if (/^(task|course|item)-/.test(h)) { open(h); history.replaceState(null, '', location.pathname + location.search) } }
    f(); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f)
  }, [])
  const off = !X.online || X.stale, at_ = X.syncedAt ? new Date(X.syncedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '', two = UI.panes.length > 1
  // Dragging toward the right edge slides the pane over and shows the place the thing will take, before the drop.
  const preview = !two && hot?.zone === 'side', cols = two ? [UI.split, 1 - UI.split] : preview ? [0.6, 0.4] : [1, 0]
  return <>
    <div className="grid h-dvh grid-cols-1 lg:grid-cols-[var(--side)_minmax(0,1fr)]" style={{ '--side': UI.side + 'px' } as React.CSSProperties}>
      <Side />
      <main className={`relative grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] p-3 lg:grid-cols-[var(--a)_var(--b)] lg:pl-0 ${sizing ? '' : 'lg:transition-[grid-template-columns] lg:duration-300 lg:ease-glide'}`} style={{ '--a': cols[0] + 'fr', '--b': cols[1] + 'fr' } as React.CSSProperties}>
        <PaneView p={UI.panes[0]} n={0} />
        {two ? <div className="grid min-h-0 min-w-0 lg:pl-3"><PaneView p={UI.panes[1]} n={1} /></div>
          : preview ? <div className="hidden min-h-0 min-w-0 lg:grid lg:pl-3"><div className="grid min-w-0 place-content-center gap-1 overflow-hidden rounded-3xl border-2 border-dashed border-accent bg-tint/60 p-4 text-center text-accent"><span className="text-[15px] font-semibold">Opens beside</span><span className="truncate text-[20px] font-bold">{titleOf(drag!.id)}</span></div></div> : null}
        {two && <Grip label="Resize the two panes" className="absolute inset-y-3 w-3" style={{ left: `calc((100% - 12px) * ${UI.split})` }} onMove={(x, b, nudge) => { UI.split = clamp(nudge ? UI.split + nudge * 0.04 : (x - b.left) / (b.width - 12), 0.25, 0.75); K.bump() }} onReset={() => { UI.split = 0.5 }} />}
      </main>
    </div>
    {drag && <Ghost />}
    {menu && <Menu key={menu.x + ':' + menu.y + menu.id} />}
    {off && <span role="status" className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-2xl bg-bad px-4 py-2.5 text-[15px] font-semibold text-white">{X.stale === 'signin' ? 'Signed out of K-Hub. Showing your saved copy' : 'Offline. ' + (at_ ? 'Showing copy from ' + at_ : 'Your work is kept')}</span>}
    <GlassToaster side="top" align="end" />
  </>
}
