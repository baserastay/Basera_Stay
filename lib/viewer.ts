// The Viewer role: sees and tries everything in the admin panel, changes nothing. The server refuses every change by
// itself (server/src/middlewares/auth.js); this file only holds the text and what this browser tab knows.
/** same text as VIEWER_MESSAGE in server/src/middlewares/auth.js */
export const VIEWER_MESSAGE = "You are logged in as a Viewer. You have permission to explore and preview all features, but you don't have permission to save or execute changes. Please contact your Admin for full access."

let on = false
const KEY = 'fs_viewer' // for the website in another tab of this browser
export const isViewer = () => on
export const setViewer = (v: boolean) => { on = v; try { v ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY) } catch {} }

/** On the website itself: is a Viewer logged in here now? Asks the server only in a browser where a Viewer logged in */
export async function viewerHere(): Promise<boolean> {
  try {
    if (localStorage.getItem(KEY) !== '1') return false
    const d = await (await fetch('/api/admin/login', { cache: 'no-store' })).json()
    if (d.role === 'viewer') return true
    localStorage.removeItem(KEY)
  } catch {}
  return false
}
