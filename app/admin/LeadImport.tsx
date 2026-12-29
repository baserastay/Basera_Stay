'use client'
// Admin → Leads: many leads at once from a CSV file (scraped lists, or the lead files of Meta and Google).
import { useId, useState } from 'react'
import { api } from './BackendPanels'
import { FormDialog } from './FinancePanel'
import { FORM_CSS } from './LeadForms'
import { BASE, decode, readLeads, type Options, type Source } from './leads'

type Answer = { added: number; duplicates: number; problems: { row: number; error: string }[] }
const PART = 200, MAX_BYTES = 150_000 // the server takes 200 rows and 200 kB at a time

export default function LeadImport({ source, options, onDone, onClose }: { source: Source; options: Options; onDone: () => void; onClose: () => void }) {
  const u = useId(), S = options.sections[source]
  const [file, setFile] = useState<(ReturnType<typeof readLeads> & { name: string }) | null>(null), [f, setF] = useState({ category: 'new', campaign: '', assignedTo: '' }), [tags, setTags] = useState<string[]>(source === 'scraping' ? ['unverified'] : [])
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState<(Answer & { sent: number }) | null>(null)
  const open = async (x?: File) => {
    setErr(''); setFile(null); setDone(null)
    if (!x) return
    try {
      if (x.size > 10_000_000) throw new Error('This file is too large (at most 10 MB).')
      const r = readLeads(decode(await x.arrayBuffer()))
      if (!r.rows.length) throw new Error('There are no leads in this file.')
      if (!r.used.some(([, to]) => ['Contact number', 'WhatsApp number', 'Email', 'Lead name'].includes(to))) throw new Error('The first line of the file must hold the column names, for example: name, phone, email, budget.')
      setFile({ ...r, name: x.name })
    } catch (e) { setErr(e instanceof Error ? e.message : 'This file cannot be read.') }
  }
  const save = async () => {
    if (done) return onClose()
    if (!file) return setErr('Choose a CSV file')
    setBusy(true); setErr('')
    const sum = { added: 0, duplicates: 0, problems: [] as Answer['problems'], sent: 0 }
    for (let at = 0; at < file.rows.length;) {
      let n = 0, size = 0
      while (n < PART && at + n < file.rows.length) { const b = new Blob([JSON.stringify(file.rows[at + n])]).size; if (n && size + b > MAX_BYTES) break; size += b; n++ }
      const r = await api<Answer>(`${BASE}/import`, { method: 'POST', body: JSON.stringify({ source, ...f, tags, rows: file.rows.slice(at, at + n) }) })
      if (!r.ok) { setBusy(false); if (sum.sent) onDone(); return setErr(`${r.error}${sum.sent ? ` The first ${sum.sent} rows are done (${sum.added} added). Import the file again for the rest: nobody is added twice.` : ''}`) }
      sum.added += r.data.added; sum.duplicates += r.data.duplicates; sum.problems.push(...r.data.problems.map(p => ({ ...p, row: p.row + at }))); at += n; sum.sent = at
    }
    setBusy(false); setDone(sum); onDone()
  }
  const groups = Array.from(new Set(S.tags.map(t => t.group)))
  return (
    <FormDialog title={`Import leads: ${S.label}`} changed={!!file && !done} busy={busy} err={err} yes={done ? 'Done' : file ? `Import ${file.rows.length} ${file.rows.length === 1 ? 'lead' : 'leads'}` : 'Import'} onSave={save} onClose={onClose}>
      <style dangerouslySetInnerHTML={{ __html: FORM_CSS + CSS }} />
      {done ? <div className="wide li-done" role="status">
        <b>{done.added} {done.added === 1 ? 'lead' : 'leads'} added</b>
        {done.duplicates > 0 && <p>{done.duplicates} skipped: this number or email is a lead already.</p>}
        {done.problems.length > 0 && <><p>{done.problems.length} could not be added:</p><ul>{done.problems.slice(0, 50).map(p => <li key={p.row}>Lead {p.row + 1}: {p.error}</li>)}</ul></>}
      </div> : <>
        <div className="wide"><label htmlFor={u + 'f'}>CSV file</label><input id={u + 'f'} className="li-file" type="file" accept=".csv,.tsv,.txt,text/csv" onChange={e => open(e.target.files?.[0])} />
          <p className="pfd-note li-top">The first line holds the column names: name, phone, email, campaign, budget, location, property. Lead files of Meta and Google can be used as they are.</p></div>
        {file && <div className="wide li-cols"><b>{file.rows.length} leads in {file.name}</b><ul>{file.used.map(([a, b], i) => <li key={i}>{a} <span>→ {b}</span></li>)}</ul>{file.ignored.length > 0 && <p>Not used: {file.ignored.join(', ')}</p>}</div>}
        <div className="wide"><label htmlFor={u + 'c'}>Lead status of all of them</label><select id={u + 'c'} value={f.category} onChange={e => setF({ ...f, category: e.target.value })}>{S.steps.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}</select></div>
        {groups.map(g => <fieldset key={g} className="wide ld-pick"><legend>{g}</legend>{S.tags.filter(t => t.group === g).map(t => <button key={t.key} type="button" aria-pressed={tags.includes(t.key)} onClick={() => setTags(l => (l.includes(t.key) ? l.filter(x => x !== t.key) : [...l.filter(x => !t.one || S.tags.find(y => y.key === x)?.one !== t.one), t.key]))}>{t.label}</button>)}</fieldset>)}
        <div><label htmlFor={u + 'm'}>Campaign name (if the file has none)</label><input id={u + 'm'} maxLength={120} list={u + 'lc'} value={f.campaign} onChange={e => setF({ ...f, campaign: e.target.value })} /></div>
        <div><label htmlFor={u + 'e'}>Assigned sales executive</label><input id={u + 'e'} maxLength={80} list={u + 'le'} value={f.assignedTo} onChange={e => setF({ ...f, assignedTo: e.target.value })} /></div>
        <datalist id={u + 'lc'}>{options.campaigns.map(x => <option key={x} value={x} />)}</datalist><datalist id={u + 'le'}>{options.executives.map(x => <option key={x} value={x} />)}</datalist>
      </>}
    </FormDialog>
  )
}
const CSS = `
.pfd .li-file{height:auto;padding:9px 12px}.li-top{margin-top:8px}
.li-cols{padding:12px 14px;border-radius:10px;background:#f7f3ec;font-size:14px}.li-cols ul{display:flex;flex-wrap:wrap;gap:4px 16px;margin:8px 0 0;padding:0;list-style:none}.li-cols span{color:#6b5e4b}.li-cols p{margin:8px 0 0;font-size:13px;color:#6b5e4b}
.li-done{font-size:15px}.li-done b{font-size:20px;color:#1f5f35}.li-done p{margin:10px 0 0}.li-done ul{margin:6px 0 0;padding-left:20px;max-height:220px;overflow:auto}
`
