import { useEffect, useRef, useState } from 'react'

/**
 * The loading state of a page per CONTRACT §6: a skeleton of hairlines,
 * not a spinner and not a «загрузка…» line. Rows pulse until the data
 * arrives; reduced motion is respected via the CSS token durations
 * (see .skeleton in index.css: --d-* become 0ms under
 * prefers-reduced-motion, set in tokens.css).
 */
export function Skeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="skeleton" aria-hidden="true" data-state="loading">
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="skeleton-row" style={{ width: `${72 + ((i * 13) % 24)}%` }} />
      ))}
      <span className="sr-only">Загружаем данные партии…</span>
    </div>
  )
}

/**
 * The empty state per CONTRACT §6/§7: one short line of WHY it is empty
 * plus one action that helps. «Тихий раунд» вместо пустого списка.
 */
export function EmptyState({
  title,
  hint,
  actionLabel,
  onAction,
}: {
  title: string
  hint?: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <div className="empty-state" data-state="empty">
      <p className="empty-title">{title}</p>
      {hint && <p className="muted">{hint}</p>}
      {actionLabel && onAction && (
        <button type="button" className="ghost" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  )
}

/**
 * The host's dangerous action confirmation per PLAN_design.md §7 (D4.4):
 * «Подвести итоги» / «Выдать бомбу» require a dialog — the only element
 * allowed the --shadow-pop shadow (CONTRACT §4.3). Native <dialog>
 * keeps focus trapped and Esc-closable for free.
 */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  danger = true,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  body: string
  confirmLabel: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // open is controlled: show/hide from the parent's state
  useEffect(() => {
    const dlg = ref.current
    if (!dlg) return
    if (open && !dlg.open) {
      // jsdom (vitest) не имеет showModal/close — фолбэк на атрибут open
      if (typeof dlg.showModal === 'function') dlg.showModal()
      else dlg.setAttribute('open', '')
    }
    if (!open && dlg.open) {
      if (typeof dlg.close === 'function') dlg.close()
      else dlg.removeAttribute('open')
    }
  }, [open])

  return (
    <dialog ref={ref} className="confirm" onClose={onCancel}>
      {/* form method=dialog: Enter submits, Esc cancels — native semantics */}
      <form method="dialog">
        <h2>{title}</h2>
        <p>{body}</p>
        <div className="row">
          <button type="button" className="ghost" onClick={onCancel}>
            Отмена
          </button>
          <button type="submit" className={danger ? 'danger' : undefined} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  )
}

/** Small helper to drive the confirm flow without lifting three useStates. */
export function useConfirm() {
  const [confirming, setConfirming] = useState(false)
  const open = () => setConfirming(true)
  const close = () => setConfirming(false)
  return { confirming, open, close }
}
