// Something that is typed but not saved, and is not part of the "Save changes" of the page (the booking form, Bookings → Details).
// Whoever is about to close it (another tab, Back, Log out) asks here first, so nothing typed is lost by one click.
import { useEffect, useRef } from 'react'
import { ask } from './askDialog'

const open: (() => boolean)[] = [] // is something typed there? The one opened last is at the end

/** For the form: changed = something was typed and is not saved */
export function useLeaveGuard(changed: boolean) {
  const now = useRef(changed); now.current = changed
  useEffect(() => {
    const mine = () => now.current
    open.push(mine)
    const leave = (e: BeforeUnloadEvent) => { if (now.current) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', leave)
    return () => { window.removeEventListener('beforeunload', leave); open.splice(open.indexOf(mine), 1) }
  }, [])
}
/** true = nothing would be lost, or the admin said it may be. onlyLast: only the form opened last is closed, the rest stays */
export const mayLeave = async (onlyLast = false): Promise<boolean> =>
  !(onlyLast ? open.slice(-1) : open).some(f => f()) || ask({ title: 'Leave without saving?', text: 'What you typed here is lost.', yes: 'Leave', no: 'Keep editing', danger: true })
