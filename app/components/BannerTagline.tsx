import { Fragment } from 'react'
import s from './BannerTagline.module.css'

/** Line under a banner title: "A | B | C ( place )" → names with thin dividers, the place on its own line below */
export default function BannerTagline({ text }: { text: string }) {
  const m = text.trim().match(/^(.*?)\s*(\([^()]*\))$/)
  const names = (m ? m[1] : text).split('|').map(n => n.trim()).filter(Boolean)
  return (
    <span className={s.tagline}>
      <span className={s.names}>
        {names.map((n, i) => (
          <Fragment key={i}>
            {i > 0 && <span className={s.divider}> | </span>}
            <span>{n}</span>
          </Fragment>
        ))}
      </span>
      {m && <span className={s.place}> {m[2]}</span>}
    </span>
  )
}
