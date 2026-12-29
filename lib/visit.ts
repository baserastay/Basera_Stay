const KEY = 'fs_visit'
/** Random id of this visit (this browser tab, until it is closed); '' when the browser keeps nothing */
export function visitId(): string {
  try {
    let id = sessionStorage.getItem(KEY)
    if (!id) { id = Array.from(crypto.getRandomValues(new Uint8Array(12)), n => n.toString(16).padStart(2, '0')).join(''); sessionStorage.setItem(KEY, id) }
    return id
  } catch { return '' }
}
