// Basera Stay's: saves guests' ID photos and the booking PDF in YOUR Google Drive.
// Changed this code? Deploy → Manage deployments → ✏️ → Version: New version → Deploy (the link stays the same).
// Paste this in script.google.com (signed in as the owner of the folder). Steps: server/google-drive/README.md
// It only ever touches folders inside FOLDER_ID.
const FOLDER_ID = '__FOLDER_ID__'
const KEY = '__KEY__' // same as GOOGLE_DRIVE_SCRIPT_KEY in server/.env. Never share it.

// Run this once by hand (▶ Run) to give the permission and check the folder
function setup() { Logger.log(isPrivate_() ? 'OK: "' + root_().getName() + '" is ready' : 'NOT SAFE: open the folder → Share → General access → Restricted') }

function doPost(e) {
  let out
  const lock = LockService.getScriptLock()
  try {
    const d = JSON.parse(e.postData.contents)
    if (KEY.length < 32 || d.key !== KEY) out = { ok: false, error: 'key' }
    else { lock.waitLock(30000); out = Object.assign({ ok: true }, ACTIONS[d.action](d)) }
  } catch (err) { out = { ok: false, error: String((err && err.message) || err) } }
  finally { try { lock.releaseLock() } catch (_) {} }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON)
}

const ACTIONS = {
  check: () => ({ private: isPrivate_() }),
  // Saves one guest's photos in the folder of the booking. Asking twice never makes a second copy.
  save: d => {
    if (!isPrivate_()) throw new Error('public')
    const folder = bookingFolder_(d)
    const out = { folderId: folder.getId() }
    d.photos.forEach(p => {
      const mark = d.guestId + '-' + p.side
      let file = find_(folder.getFiles(), mark)
      if (!file) { file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(p.data), 'image/jpeg', p.name)); file.setDescription(mark) }
      out[p.side] = file.getId()
    })
    return out
  },
  // One file of a booking, e.g. its PDF: the new one takes the place of the old one
  put: d => {
    if (!isPrivate_()) throw new Error('public')
    const folder = bookingFolder_(d), old = [], it = folder.getFiles()
    while (it.hasNext()) { const x = it.next(); if (!x.isTrashed() && x.getDescription() === d.mark) old.push(x) }
    folder.createFile(Utilities.newBlob(Utilities.base64Decode(d.data), d.mime, d.name)).setDescription(d.mark)
    old.forEach(erase_)
    return { folderId: folder.getId() }
  },
  rename: d => { const f = folder_(d.id); if (f && inside_(f, FOLDER_ID)) f.setName(d.name); return {} },
  // A booking's folder, or one photo in it. Already gone = done.
  remove: d => {
    const item = d.kind === 'folder' ? folder_(d.id) : file_(d.id)
    if (!item) return {}
    const ours = d.kind === 'folder' ? inside_(item, FOLDER_ID) : parents_(item).some(p => inside_(p, FOLDER_ID))
    if (!ours) throw new Error('outside')
    erase_(item)
    return {}
  },
}

// with the "Drive API" service added: deleted for good. Without it: Drive's bin, emptied by Google after 30 days
function erase_(x) { if (typeof Drive !== 'undefined') Drive.Files.remove(x.getId()); else x.setTrashed(true) }
function root_() { return DriveApp.getFolderById(FOLDER_ID) }
function isPrivate_() { return root_().getSharingAccess() === DriveApp.Access.PRIVATE }
function live_(get) { try { const x = get(); return x.isTrashed() ? null : x } catch (e) { if (/not found|no item|does not exist|permission/i.test(String(e))) return null; throw e } }
function folder_(id) { return live_(() => DriveApp.getFolderById(id)) }
function file_(id) { return live_(() => DriveApp.getFileById(id)) }
function parents_(x) { const out = [], it = x.getParents(); while (it.hasNext()) out.push(it.next()); return out }
function inside_(x, id) { return parents_(x).some(p => p.getId() === id) }
function find_(it, mark) { while (it.hasNext()) { const x = it.next(); if (!x.isTrashed() && x.getDescription() === mark) return x } return null }
function bookingFolder_(d) {
  let f = d.folderId ? folder_(d.folderId) : null
  if (f && !inside_(f, FOLDER_ID)) f = null
  f = f || find_(root_().getFolders(), 'booking ' + d.bookingId)
  if (!f) { f = root_().createFolder(d.folderName); f.setDescription('booking ' + d.bookingId) }
  if (f.getName() !== d.folderName) f.setName(d.folderName)
  return f
}
