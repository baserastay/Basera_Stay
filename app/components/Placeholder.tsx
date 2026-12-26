// What is shown while something loads (Skeleton) and when there is nothing to show (EmptyState). Styles: globals.css (.sk, .es)
import type { ReactNode } from 'react'

const BARS = {
  lines: ['60%', '90%', '75%'], // a few lines of text
  card: ['38%', '70%', '55%'], // one row of a list
  tile: ['45%', '80%'],
}
/** Grey shapes in the place of what is coming, so the page does not jump. kind "card" = a list of cards, "tile" = number tiles side by side */
export function Skeleton({ kind = 'card', count = kind === 'lines' ? 1 : 3, label = 'Loading…' }: { kind?: keyof typeof BARS; count?: number; label?: string }) {
  return (
    <div role="status" className={`sk sk-${kind}`}>
      <span className="sk-say">{label}</span>
      {Array.from({ length: count }, (_, i) => <div key={i} aria-hidden="true">{BARS[kind].map((w, n) => <i key={n} style={{ width: w }} />)}</div>)}
    </div>
  )
}

/** title = what is missing; children = what to do about it (text, a button). plain: inside a card or fold that already has a frame */
export function EmptyState({ icon = '🗂️', title, plain, dark, children }: { icon?: string; title: string; plain?: boolean; dark?: boolean; children?: ReactNode }) {
  return (
    <div className={`es${plain ? ' es-plain' : ''}${dark ? ' es-dark' : ''}`}>
      <span className="es-i" aria-hidden="true">{icon}</span>
      <p className="es-t">{title}</p>
      {children && <div className="es-m">{children}</div>}
    </div>
  )
}
