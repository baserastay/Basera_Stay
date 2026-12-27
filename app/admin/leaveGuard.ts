// A form that is filled in but not saved, and is not part of the "Save changes" of the page (the booking form).
// Whoever is about to close it (another tab, Back, Log out) asks here first, so nothing typed is lost by one click.
import { useEffect, useRef } from 'react'
import { ask } from './askDialog'

let open: (() => boolean) | null = null // is something typed in the open form?

/** For the form: changed = something was typed and is not saved */
export function useLeaveGuard(changed: boolean) {
  const now = useRef(changed); now.current = changed
  useEffect(() => {
    const mine = () => now.current
    open = mine
    const leave = (e: BeforeUnloadEvent) => { if (now.current) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', leave)
    return () => { window.removeEventListener('beforeunload', leave); if (open === mine) open = null }
  }, [])
}
/** true = nothing would be lost, or the admin said it may be */
export const mayLeave = async (): Promise<boolean> =>
  !open?.() || ask({ title: 'Leave without saving?', text: 'What you typed in this booking is lost.', yes: 'Leave', no: 'Keep editing', danger: true })
