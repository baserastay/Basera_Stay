/* Basera chat. One line on any page: <script src="https://…/widget.js" defer></script>
   Lives in a shadow root: the page's styles and this one's never touch each other. */
(() => {
  if (window.__baseraChat || /^\/(admin|pay|guest-id)(\/|$)/.test(location.pathname) && !document.currentScript?.dataset.force) return
  window.__baseraChat = true
  const BASE = new URL('.', document.currentScript.src).href.replace(/\/$/, '')
  const KEY = 'basera-chat-token'
  const store = { get: () => { try { return localStorage.getItem(KEY) } catch { return store.t } }, set: t => { store.t = t; try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY) } catch {} } }
  const el = (tag, props = {}, ...kids) => { const { on, attrs, ...p } = props, e = Object.assign(document.createElement(tag), p); for (const [k, v] of Object.entries(attrs ?? {})) e.setAttribute(k, v); for (const [k, f] of Object.entries(on ?? {})) e.addEventListener(k, f); e.append(...kids.filter(k => k || k === 0)); return e }

  const host = el('div'), root = host.attachShadow({ mode: 'open' })
  root.append(el('style', { textContent: `
:host{all:initial}*{box-sizing:border-box;margin:0;font-family:"Basera Jost","Helvetica Neue",Arial,sans-serif}
[hidden]{display:none!important}
button{font:inherit;cursor:pointer;border:0;background:none;color:inherit;padding:0;text-align:inherit}button:focus-visible,a:focus-visible{outline:2px solid #0b7285;outline-offset:2px}
.open{position:fixed;right:16px;bottom:16px;width:92px;height:108px;z-index:901}.open>svg{display:block;overflow:visible}.open .bot{width:92px;height:108px;filter:drop-shadow(0 8px 12px rgba(4,20,30,.32));animation:bob 3.6s ease-in-out infinite}.open:hover .bot{animation-duration:1.4s}
.cloud{position:absolute;right:76px;bottom:66px;width:156px;height:88px;transform-origin:100% 100%;filter:drop-shadow(0 6px 12px rgba(4,20,30,.24));animation:puff .5s .7s cubic-bezier(.2,1.3,.4,1) backwards;transition:opacity .4s,visibility .4s}.cloud text{font:600 18px "Basera Jost","Helvetica Neue",Arial,sans-serif;fill:#0d1f26;text-anchor:middle}
@keyframes bob{50%{transform:translateY(-5px)}}@keyframes puff{from{transform:scale(0);opacity:0}}
.arm{transform-origin:80px 78px;animation:arm 5s ease-in-out infinite}@keyframes arm{0%,60%,100%{transform:rotate(0)}66%,80%{transform:rotate(-26deg)}73%,87%{transform:rotate(8deg)}}
.eyes{transform-origin:50px 43px;animation:blink 4.6s infinite}@keyframes blink{0%,95%,100%{transform:scaleY(1)}97.5%{transform:scaleY(.1)}}.busy .eyes{animation:look 1.4s ease-in-out infinite}@keyframes look{0%,100%{transform:translateX(-4px)}50%{transform:translateX(4px)}}
.box{--ink:#0d1f26;--soft:#566871;--line:#dfe7ea;--tint:#f1f6f8;--teal:#0b7285;position:fixed;right:24px;bottom:24px;width:412px;height:min(720px,calc(100dvh - 48px));background:#fff;color:var(--ink);border-radius:20px;box-shadow:0 20px 60px rgba(4,20,30,.28),0 0 0 1px rgba(4,20,30,.06);z-index:9990;display:flex;flex-direction:column;overflow:hidden;font-size:16.5px;line-height:1.5}
.top{padding:10px 10px 10px 16px;display:flex;align-items:center;gap:11px;flex:none;border-bottom:1px solid var(--line)}.top b{font-size:17.5px;font-weight:600;display:block;line-height:1.25}.top span{font-size:14px;line-height:1.3;color:var(--soft);display:block}.top div{flex:1;min-width:0}
.icon{width:38px;height:38px;border-radius:10px;display:grid;place-items:center;color:var(--soft)}.icon:hover{background:var(--tint);color:var(--ink)}.icon svg{width:19px;height:19px}
.face{flex:none;width:38px;height:38px;border-radius:50%;background:linear-gradient(150deg,#0b7285,#0d1f26);padding:3px}
.log{flex:1;overflow-y:auto;padding:18px 16px 12px;display:flex;flex-direction:column;gap:16px;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#c9d6db transparent}.log>*{flex:none}
.u{align-self:flex-end;max-width:82%;background:#e3f1f4;border-radius:18px 18px 4px 18px;padding:9px 15px;white-space:pre-wrap;overflow-wrap:anywhere}
.turn{display:grid;grid-template-columns:30px 1fr;gap:4px 11px}.turn>.face{width:30px;height:30px;padding:2px}.turn>div{min-width:0;display:grid;gap:12px;justify-items:start;padding-top:2px}.turn>div>*{max-width:100%}
.who{font-size:14px;font-weight:600;color:var(--teal);margin-bottom:-10px}.team{width:30px;height:30px;border-radius:50%;background:var(--teal);color:#fff;display:grid;place-items:center}.team svg{width:17px;height:17px}
.t{overflow-wrap:anywhere;display:grid;gap:8px}.t strong{font-weight:600}.t ul{margin:0;padding:0;list-style:none;display:grid;gap:5px}.t li{position:relative;padding-left:16px}.t li:before{content:"";position:absolute;left:2px;top:.62em;width:5px;height:5px;border-radius:50%;background:var(--teal)}.t a{color:var(--teal);text-underline-offset:3px}
.step{color:transparent;background:linear-gradient(90deg,#566871 35%,#b9c9cf 50%,#566871 65%) 0 0/250% 100%;-webkit-background-clip:text;background-clip:text;animation:shine 1.5s linear infinite}@keyframes shine{from{background-position:125% 0}to{background-position:-25% 0}}
.tools{display:flex;gap:2px;margin:-6px 0 -4px -8px}.tools .icon{width:34px;height:32px}.tools svg{width:16px;height:16px}.tools .on{color:var(--teal);background:var(--tint)}
.cards{display:grid;gap:10px;width:100%}
.card{display:grid;grid-template-columns:112px 1fr;border:1px solid var(--line);border-radius:14px;overflow:hidden;min-height:138px}.ph{position:relative;background:#e6f0f3;display:block;overflow:hidden}.ph img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.noimg{width:100%;height:100%;display:grid;place-items:center;background:#e6f0f3;color:var(--teal)}.noimg svg{width:34px;height:34px}
.ph i{position:absolute;left:7px;bottom:7px;font-style:normal;font-size:13.5px;font-weight:600;line-height:1;background:#fff;color:#0a6b3f;border-radius:8px;padding:6px 8px}
.info{padding:11px 12px;display:flex;flex-direction:column;font-size:14.5px;line-height:1.4;color:var(--soft)}.info b{font-size:17px;font-weight:600;line-height:1.25;color:var(--ink)}.info em{font-style:normal}.info .hl{color:var(--teal);font-weight:500}
.act{display:flex;align-items:center;gap:14px;margin-top:auto;padding-top:9px}.act button{background:var(--ink);color:#fff;border-radius:9px;padding:7px 15px;font-size:15px;font-weight:500;line-height:1.3}.act button:hover{background:var(--teal)}.act a{color:var(--teal);font-weight:500;font-size:15px;text-underline-offset:3px}
.pics{display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px;width:100%;border-radius:14px;overflow:hidden}.pics img,.pics .noimg{width:100%;height:92px;object-fit:cover;display:block;background:#e6f0f3}.pics>:first-child{grid-column:1/-1;height:180px}
.quick{display:flex;flex-wrap:wrap;gap:8px}.quick button{border:1px solid #bfd0d6;border-radius:18px;padding:7px 14px;font-size:15.5px;font-weight:500;line-height:1.35}.quick button:hover{background:var(--tint);border-color:var(--teal)}.quick .main{background:var(--ink);border-color:var(--ink);color:#fff}.quick .main:hover{background:var(--teal)}
.hello{margin:auto 0;display:grid;gap:16px;padding:4px 2px}.hello>.bot{width:78px;height:92px;overflow:visible;filter:drop-shadow(0 6px 9px rgba(4,20,30,.24));animation:bob 3.6s ease-in-out infinite}.hello h2{font-size:25px;line-height:1.25;font-weight:600;letter-spacing:-.01em;text-wrap:balance}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(90px,1fr));gap:9px}.tiles button{font-size:15.5px;font-weight:500;display:grid;gap:5px}.tiles img,.tiles .noimg{width:100%;height:78px;border-radius:12px;object-fit:cover;display:block}.tiles button:hover{color:var(--teal)}
.asks{display:grid}.asks button{display:flex;align-items:center;gap:10px;padding:10px 2px;border-top:1px solid var(--line);font-size:16px;line-height:1.35}.asks button:hover{color:var(--teal)}.asks svg{width:17px;height:17px;margin-left:auto;flex:none;color:var(--soft)}
.pick,.cal{border:1px solid var(--line);border-radius:14px;padding:12px;width:100%}.pick{display:grid;gap:12px}.cal .go,.pick>button{width:100%;text-align:center;background:var(--ink);color:#fff;border-radius:10px;padding:10px;font-size:16px;font-weight:500;line-height:1.35}.cal .go{margin-top:10px}.cal .go:hover,.pick>button:hover{background:var(--teal)}.cal .go:disabled{background:var(--tint);color:var(--soft);cursor:default}
.num{display:flex;align-items:center;justify-content:center;gap:20px;font-size:28px;font-weight:500}.num span{min-width:52px;text-align:center}.num button{width:42px;height:42px;border-radius:50%;border:1px solid #bfd0d6;font-size:21px;line-height:1;text-align:center}.num button:hover{background:var(--tint)}
.cal header{display:flex;align-items:center;justify-content:space-between}.cal header b{font-size:16.5px;font-weight:600}.cal header button{width:40px;height:40px;border-radius:10px;display:grid;place-items:center}.cal header button:hover{background:var(--tint)}.cal header button:disabled{opacity:.25;cursor:default}.cal header svg{width:18px;height:18px}
.days{display:grid;grid-template-columns:repeat(7,1fr);row-gap:2px;text-align:center}.days i{font-style:normal;font-size:13.5px;color:var(--soft);padding:3px 0}.days button{height:37px;text-align:center;font-size:15.5px;font-weight:500}.days button:disabled{color:#a9b7bd;font-weight:400;cursor:default}.days button:not(:disabled):hover{background:var(--tint);border-radius:10px}.days .mid{background:#e3f1f4}.days button.end,.days button.end:hover{background:var(--ink);color:#fff;border-radius:10px}
.err{align-self:flex-end;font-size:15px;color:#b42318}.err button{text-decoration:underline;font-weight:500;padding:4px}
form.say{margin:6px 14px 0;padding:6px 6px 6px 16px;border:1px solid #bfd0d6;border-radius:22px;display:flex;align-items:flex-end;gap:8px;flex:none;box-shadow:0 2px 8px rgba(4,20,30,.06)}form.say:focus-within{border-color:var(--teal);box-shadow:0 0 0 3px rgba(11,114,133,.14)}
.say textarea{flex:1;min-width:0;border:0;outline:0;resize:none;background:none;color:var(--ink);font-size:17px;line-height:1.4;padding:7px 0;height:38px;max-height:124px}.say textarea::placeholder{color:#64757d;opacity:1}
.say button{width:38px;height:38px;border-radius:50%;background:var(--ink);color:#fff;display:grid;place-items:center;flex:none}.say button:hover{background:var(--teal)}.say button:disabled{background:#dfe7ea;color:#8b9aa1;cursor:default}.say svg{width:19px;height:19px}
.note{flex:none;text-align:center;font-size:13px;line-height:1.35;color:var(--soft);padding:7px 14px 10px}
.in{animation:in .3s ease-out}@keyframes in{from{opacity:0;transform:translateY(8px)}}
@media(max-width:768px){.open{right:6px;bottom:8px;width:68px;height:80px}.open .bot{width:68px;height:80px}.cloud{right:56px;bottom:46px;width:134px;height:76px}.cloud.off{opacity:0;visibility:hidden}.box{inset:0;width:auto;height:100dvh;border-radius:0}}
@media(prefers-reduced-motion:reduce){.open .bot,.hello>.bot,.cloud,.arm,.eyes,.busy .eyes,.step,.in{animation:none}.step{color:var(--soft);background:none}}` }))
  const svg = (cls, box, inner) => { const s = el('span'); s.innerHTML = `<svg class="${cls}" viewBox="${box}" aria-hidden="true">${inner}</svg>`; return s.firstChild }
  const icon = d => { const s = svg('', '0 0 24 24', d); for (const [k, v] of Object.entries({ fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) s.setAttribute(k, v); return s }
  // the robot: white shell, black glass face, a little Basera roof on the chest
  const PAINT = `<defs><radialGradient id="shell" cx=".36" cy=".2" r=".95"><stop stop-color="#fff"/><stop offset=".55" stop-color="#eef4f6"/><stop offset="1" stop-color="#a9bdc6"/></radialGradient><linearGradient id="glass" x1=".2" x2=".7" y2="1"><stop stop-color="#24505e"/><stop offset=".45" stop-color="#0a1a20"/><stop offset="1" stop-color="#03090c"/></linearGradient><radialGradient id="ear" cx=".4" cy=".3"><stop stop-color="#7fe6f5"/><stop offset="1" stop-color="#0b7285"/></radialGradient><filter id="glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="1.8" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`
  const HEAD = `${PAINT}<path d="M50 14V7" stroke="#a9bdc6" stroke-width="3" stroke-linecap="round"/><circle cx="50" cy="5.5" r="4" fill="#5fe3f5" filter="url(#glow)"/><ellipse cx="13.5" cy="42" rx="6" ry="10" fill="url(#ear)"/><ellipse cx="86.5" cy="42" rx="6" ry="10" fill="url(#ear)"/><rect x="15" y="13" width="70" height="56" rx="27" fill="url(#shell)"/><rect x="23" y="23" width="54" height="37" rx="18" fill="url(#glass)"/><path d="M29 33q4-7 14-7.500" stroke="#fff" stroke-opacity=".35" stroke-width="2.600" fill="none" stroke-linecap="round"/><g class="eyes" fill="#6ff0ff" filter="url(#glow)"><ellipse cx="39.500" cy="41" rx="4" ry="5.600"/><ellipse cx="60.500" cy="41" rx="4" ry="5.600"/></g><path d="M45 50q5 4 10 0" stroke="#6ff0ff" stroke-width="2.200" fill="none" stroke-linecap="round" filter="url(#glow)"/>`
  const ROBOT = `${HEAD}<path d="M28 80q0-7 8-7h28q8 0 8 7 0 30-22 34-22-4-22-34z" fill="url(#shell)"/><path d="m42 92 8-7 8 7M44.500 90.500V98h11v-7.500" stroke="#0b7285" stroke-width="2.200" fill="none" stroke-linecap="round" stroke-linejoin="round"/><rect x="12" y="78" width="11" height="24" rx="5.500" fill="url(#shell)" transform="rotate(12 17 90)"/><g class="arm"><rect x="78" y="58" width="11" height="24" rx="5.500" fill="url(#shell)" transform="rotate(24 83 70)"/></g>`
  const CLOUD = `<g fill="#fff"><path d="M30 58a17 17 0 0 1-3-32 19 19 0 0 1 28-13 23 23 0 0 1 40-3 20 20 0 0 1 31 11 19 19 0 0 1 3 37 32 32 0 0 1-49 4 32 32 0 0 1-50-4z"/><circle cx="133" cy="70" r="6"/><circle cx="146" cy="79" r="3.600"/></g><text x="78" y="43">Chat with me</text>`
  // own ids for every drawing: colours defined in one that is hidden would be missing in all others
  let drawn = 0
  const own = x => { const n = ++drawn; return x.replace(/id="(\w+)"/g, `id="$1${n}"`).replace(/url\(#(\w+)\)/g, `url(#$1${n})`) }
  const face = () => svg('face', '4 -2 92 76', own(HEAD)), robot = () => svg('bot', '0 0 100 117', own(ROBOT))

  const log = el('div', { className: 'log', attrs: { role: 'log', 'aria-live': 'polite', 'aria-label': 'Chat' } })
  const grow = () => { input.style.height = '38px'; input.style.height = Math.min(124, input.scrollHeight) + 'px'; send.disabled = busy || !input.value.trim() }
  const input = el('textarea', { placeholder: 'Kuch bhi poochein', maxLength: 1000, rows: 1, attrs: { 'aria-label': 'Message', enterkeyhint: 'send' }, on: { input: () => grow(), keydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit() } } } })
  const send = el('button', { type: 'submit', disabled: true, attrs: { 'aria-label': 'Send' } }, icon('<path d="M12 19V5M6 11l6-6 6 6"/>'))
  const submit = () => { const t = input.value.trim(); if (t && !busy) { input.value = ''; say(t) } }
  const box = el('section', { className: 'box', hidden: true, attrs: { role: 'dialog', 'aria-label': 'Basera AI chat' } },
    el('div', { className: 'top' }, face(), el('div', {}, el('b', { textContent: 'Basera AI' }), el('span', { textContent: 'AI booking assistant' })),
      el('button', { className: 'icon', title: 'Nayi chat', attrs: { 'aria-label': 'Delete this chat and start a new one' }, on: { click: renew } }, icon('<path d="M12 20h9M16.500 3.500a2.100 2.100 0 0 1 3 3L7 19l-4 1 1-4z"/>')),
      el('button', { className: 'icon', title: 'Band karein', attrs: { 'aria-label': 'Close chat' }, on: { click: close } }, icon('<path d="M18 6 6 18M6 6l12 12"/>'))),
    log, el('form', { className: 'say', on: { submit: e => { e.preventDefault(); submit() } } }, input, send),
    el('p', { className: 'note', textContent: 'AI se galti ho sakti hai. Booking hamari team confirm karti hai.' }))
  const cloud = svg('cloud', '0 0 156 88', CLOUD)
  const opener = el('button', { className: 'open', hidden: true, attrs: { 'aria-label': 'Chat with me' }, on: { click: open } }, cloud, robot())
  root.append(opener, box)
  // a font can only be declared in the page itself, not in a shadow root
  const font = () => { try { const f = new FontFace('Basera Jost', `url(${BASE}/jost.woff2)`, { weight: '400 600', display: 'swap' }); document.fonts.add(f); f.load().catch(() => {}) } catch {} }

  const SAY = { farmhouse: ['Farmhouse chahiye', 'Farmhouse'], airbnb: ['Apartment chahiye', 'Airbnb'], hotel: ['Hotel room chahiye', 'Hotel'] }
  const ASKS = ['12 dosto ke saath birthday party karni hai', 'Family ke liye pool wala farmhouse dikhao', 'Aapke farmhouses mein kya fark hai?']
  // what the server is really doing at that moment
  const DOING = { understand: 'Samajh raha hoon', discovery: 'Properties dekh raha hoon', stay: 'Calendar aur rate check kar raha hoon', knowledge: 'Property ki details padh raha hoon', negotiation: 'Rate dekh raha hoon', booking: 'Booking dekh raha hoon', human: 'Team ke liye note bana raha hoon', respond: 'Jawab likh raha hoon' }
  let welcome = '', tiles = [], busy = false, last = 0, poll = 0, ready = null, human = false
  const call = async (path, o = {}) => { const r = await fetch(BASE + path, { ...o, headers: { 'Content-Type': 'application/json', 'X-Chat-Token': store.get() ?? '' } }); if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).detail ?? ''), { status: r.status }); return r }
  const newSession = async () => store.set((await (await call('/chat/session', { method: 'POST' })).json()).token)
  const calmly = matchMedia('(prefers-reduced-motion:reduce)').matches

  /** To the end, but never past the customer's last message: a long answer is read from its beginning */
  const down = () => { const mine = [...log.querySelectorAll(':scope>.u')].at(-1); log.scrollTop = Math.min(log.scrollHeight, mine ? mine.offsetTop - log.offsetTop - 14 : Infinity) }
  /** **bold**, lists and links as elements; everything else stays text (never HTML) */
  function inline(text) {
    return text.split(/(\*\*[^*]+\*\*|https?:\/\/[^\s)]+)/).filter(Boolean).map(t => /^\*\*/.test(t) ? el('strong', { textContent: t.slice(2, -2) })
      : /^https?:/.test(t) ? el('a', { href: t, textContent: /\/property\/[^/]+$/.test(t) ? 'yahan dekhein' : t, target: '_blank', rel: 'noopener' }) : document.createTextNode(t))
  }
  function rich(text) {
    const out = el('div', { className: 't' }); let list = null
    for (const line of text.split('\n').map(x => x.trim()).filter(Boolean)) {
      const li = /^(?:[-•*]|\d+[.)])\s+(.*)$/.exec(line)
      if (li) { if (!list) out.append(list = el('ul')); list.append(el('li', {}, ...inline(li[1]))) } else { list = null; out.append(el('p', {}, ...inline(line))) }
    }
    return out
  }
  /** The checked reply appears word by word, at most about a second and a half */
  async function write(e) {
    if (calmly || document.hidden) return
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), parts = []
    while (walk.nextNode()) parts.push([walk.currentNode, walk.currentNode.data.match(/\s*\S+\s*/g) ?? [walk.currentNode.data]])
    const blocks = [...e.querySelectorAll('p,li')], n = parts.reduce((a, [, w]) => a + w.length, 0), each = Math.max(1, Math.ceil(n / 60))
    blocks.forEach(b => { b.hidden = true }); parts.forEach(([t]) => { t.data = '' })
    log.setAttribute('aria-busy', 'true'); let k = 0
    for (const [t, words] of parts) { t.parentElement.closest('p,li').hidden = false; for (const w of words) { t.data += w; if (++k % each === 0) { down(); await new Promise(r => setTimeout(r, 24)) } } }
    log.removeAttribute('aria-busy')
  }
  const usable = () => log.querySelectorAll('.quick,.pick,.cal,.hello,.tools').forEach(x => x.remove())
  const tap = (label, payload) => { if (!busy) say(label, payload) }
  const HOME = '<path d="M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6"/>'
  const blank = () => el('div', { className: 'noimg' }, icon(HOME))
  const photo = (src, alt) => {
    const at = src.indexOf('/media/'), small = at >= 0 && `/_next/image?url=${encodeURIComponent(src.slice(at))}&w=640&q=75`
    const i = el('img', { src: small || src, alt, referrerPolicy: 'no-referrer' })
    i.addEventListener('error', () => { if (small && i.getAttribute('src') === small) i.src = src; else i.replaceWith(blank()) })
    return i
  }
  const turn = (who, ...kids) => el('div', { className: 'turn' }, who === 'agent' ? el('span', { className: 'team' }, icon('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>')) : face(), el('div', {}, who === 'agent' && el('span', { className: 'who', textContent: 'Basera team' }), ...kids))

  async function show(m, old, atOnce) {
    if (m.id) { if (m.id <= last) return; last = m.id }
    if (m.role === 'user') { log.append(el('div', { className: 'u', textContent: m.text })); return }
    const p = m.payload ?? {}, text = m.text && rich(m.text), row = turn(m.role, text), body = row.lastChild
    log.append(row)
    if (text && !old && !atOnce && m.role !== 'agent') await write(text)
    const add = e => { if (!old) e.classList.add('in'); body.append(e) }
    if (p.images?.length) add(el('div', { className: 'pics' }, ...p.images.slice(0, 4).map(u => photo(u, 'Property photo'))))
    if (p.cards?.length) add(el('div', { className: 'cards' }, ...p.cards.map(c => {
      const choose = () => tap(c.name, 'prop:' + c.id)
      return el('article', { className: 'card' },
        el('button', { type: 'button', className: 'ph', tabIndex: -1, attrs: { 'aria-hidden': 'true' }, on: { click: choose } }, c.image ? photo(c.image, '') : blank(), c.available && el('i', { textContent: 'Khali hai' })),
        el('div', { className: 'info' }, el('b', { textContent: c.name }), el('span', { textContent: c.location }),
          el('em', { textContent: [c.bedrooms && `${c.bedrooms} bedrooms`, c.guests && `${c.guests} log tak${c.per_room ? ' (ek room)' : ''}`].filter(Boolean).join(', ') }),
          c.highlight ? el('span', { className: 'hl', textContent: c.highlight }) : c.amenities?.length ? el('span', { textContent: c.amenities.slice(0, 3).join(', ') }) : null,
          el('div', { className: 'act' }, el('button', { type: 'button', textContent: 'Chunein', attrs: { 'aria-label': `${c.name} chunein` }, on: { click: choose } }), el('a', { href: c.url, target: '_blank', rel: 'noopener', textContent: 'Details' }))))
    })))
    if (old) return
    if (m.role !== 'agent' && m.id && m.text) add(tools(m))
    if (p.ask === 'dates') add(datePicker())
    if (p.ask === 'guests') add(guestPicker())
    const quick = p.ask === 'guests' ? p.quick?.filter(q => !/^guests:/.test(q.payload)) : p.quick
    if (quick?.length) add(el('div', { className: 'quick' }, ...quick.map(q => el('button', { type: 'button', className: q.payload === 'book' ? 'main' : '', textContent: q.label, on: { click: () => tap(q.label, q.payload) } }))))
  }
  function tools(m) {
    const rate = good => ev => { const b = ev.currentTarget; b.parentNode.querySelectorAll('.on').forEach(x => x.classList.remove('on')); b.classList.add('on'); call('/chat/feedback', { method: 'POST', body: JSON.stringify({ id: m.id, good }) }).catch(() => {}) }
    const b = (name, d, click) => el('button', { type: 'button', className: 'icon', title: name, attrs: { 'aria-label': name }, on: { click } }, icon(d))
    const up = '<path d="M7 10v11H3V10zM7 10l4-8a3 3 0 0 1 3 3v4h5.500a2 2 0 0 1 2 2.300l-1.300 8a2 2 0 0 1-2 1.700H7"/>'
    return el('div', { className: 'tools' }, b('Copy', '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H3V3h12v2"/>', ev => { const x = ev.currentTarget; navigator.clipboard?.writeText(m.text.replace(/\*\*/g, '')).then(() => { x.classList.add('on'); setTimeout(() => x.classList.remove('on'), 1200) }, () => {}) }),
      b('Achha jawab', up, rate(true)), b('Galat jawab', `<g transform="rotate(180 12 12)">${up}</g>`, rate(false)))
  }
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const nice = s => new Date(s + 'T12:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  /** A month to tap on: first the check-in day, then the check-out day */
  function datePicker() {
    const today = iso(new Date()), first = new Date(); first.setDate(1)
    let a = '', b = '', add = 0
    const cal = el('div', { className: 'cal', attrs: { role: 'group', 'aria-label': 'Check-in aur check-out chunein' } })
    const nights = () => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5)
    const short = s => new Date(s + 'T12:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
    const pick = d => { if (!a || b || d <= a) { a = d; b = '' } else b = d; draw(d) }
    const turn = (n, name) => el('button', { type: 'button', disabled: add + n < 0 || add + n > 17, attrs: { 'aria-label': name }, on: { click: () => { add += n; draw() } } }, icon(n < 0 ? '<path d="m15 5-7 7 7 7"/>' : '<path d="m9 5 7 7-7 7"/>'))
    function draw(focus) {
      const m = new Date(first.getFullYear(), first.getMonth() + add, 1), n = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate()
      const days = Array.from({ length: n }, (_, i) => iso(new Date(m.getFullYear(), m.getMonth(), i + 1)))
      cal.replaceChildren(
        el('header', {}, turn(-1, 'Pichla mahina'), el('b', { textContent: m.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) }), turn(1, 'Agla mahina')),
        el('div', { className: 'days' }, ...['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => el('i', { textContent: d, attrs: { 'aria-hidden': 'true' } })),
          ...days.map((d, i) => { const x = el('button', { type: 'button', textContent: i + 1, disabled: d < today, className: d === a || d === b ? 'end' : a && b && d > a && d < b ? 'mid' : '', attrs: { 'aria-label': nice(d), 'aria-pressed': String(d === a || d === b), 'data-d': d }, on: { click: () => pick(d) } }); if (!i) x.style.gridColumnStart = (m.getDay() + 6) % 7 + 1; return x })),
        el('button', { type: 'button', className: 'go', disabled: !b, attrs: { 'aria-live': 'polite' }, textContent: b ? `${short(a)} se ${short(b)}, ${nights()} raat` : a ? 'Ab check-out ka din chunein' : 'Check-in ka din chunein', on: { click: () => tap(`${nice(a)} – ${nice(b)}`, `dates:${a}:${b}`) } }))
      if (focus) cal.querySelector(`[data-d="${focus}"]`)?.focus({ preventScroll: true })
    }
    draw(); return cal
  }
  function guestPicker() {
    let n = 10; const out = el('span', { textContent: n, attrs: { 'aria-live': 'polite' } }), step = d => () => { n = Math.min(200, Math.max(1, n + d)); out.textContent = n }
    return el('form', { className: 'pick', on: { submit: e => { e.preventDefault(); tap(`${n} guests`, 'guests:' + n) } } },
      el('div', { className: 'num' }, el('button', { type: 'button', textContent: '−', attrs: { 'aria-label': 'Fewer guests' }, on: { click: step(-1) } }), out, el('button', { type: 'button', textContent: '+', attrs: { 'aria-label': 'More guests' }, on: { click: step(1) } })),
      el('button', { type: 'submit', textContent: 'Guests confirm karein' }))
  }

  async function say(text, payload = '') {
    busy = true; box.classList.add('busy'); grow()
    await ready; usable() // sent while the earlier chat is still loading: it belongs below it
    const mine = el('div', { className: 'u in', textContent: text }), doing = el('span', { className: 'step', textContent: 'Samajh raha hoon' }), wait = turn('assistant', doing)
    log.append(mine); if (!human) log.append(wait); down()
    try {
      if (!store.get()) await newSession()
      const post = () => call('/chat/messages', { method: 'POST', body: JSON.stringify({ text, payload }) })
      const r = await post().catch(async e => { if (e.status !== 401) throw e; await newSession(); return post() })
      const got = await events(r, name => { doing.textContent = DOING[name] ?? doing.textContent })
      wait.remove()
      if (got.human) { if (!human) watch(true) } else await show(got)
    } catch (e) {
      wait.remove()
      log.append(el('div', { className: 'err', attrs: { role: 'alert' } }, e.status === 429 ? 'Bahut saare messages. Ek minute rukein. ' : 'Message nahi gaya. ', el('button', { type: 'button', textContent: 'Phir bhejein', on: { click: ev => { ev.target.parentNode.remove(); mine.remove(); say(text, payload) } } })))
    }
    busy = false; box.classList.remove('busy'); grow(); down()
  }
  /** Reads the event stream until the reply is there */
  async function events(r, step) {
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = ''
    for (;;) {
      const { done, value } = await rd.read(); buf += dec.decode(value ?? new Uint8Array(), { stream: !done })
      for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
        const [, kind, data] = /^event: (\w+)\ndata: (.*)$/s.exec(buf.slice(0, i)) ?? []
        if (kind === 'step') step(JSON.parse(data))
        if (kind === 'message' || kind === 'error') return JSON.parse(data)
      }
      if (done) throw new Error('No reply')
    }
  }
  /** Messages a person of the team writes: looked for while the chat is open */
  async function look() {
    if (busy || !store.get() || document.hidden) return
    try { const d = await (await call('/chat/messages?after=' + last)).json(); const news = d.messages.filter(m => m.id > last); if (busy) return; news.forEach(m => m.role === 'user' ? (last = Math.max(last, m.id)) : (usable(), show(m))); if (news.some(m => m.role !== 'user')) down(); watch(d.status === 'human') } catch {}
  }
  function watch(h) { if (h === human && poll) return; human = h; clearInterval(poll); poll = setInterval(look, human ? 5000 : 20000) }

  const hello = () => el('div', { className: 'hello' }, robot(), el('h2', { textContent: welcome || 'Namaste! Bataiye, kaisi jagah chahiye?' }),
    tiles.length ? el('div', { className: 'tiles' }, ...tiles.map(t => el('button', { type: 'button', on: { click: () => tap(SAY[t.kind][0]) } }, photo(t.image, ''), SAY[t.kind][1]))) : '',
    el('div', { className: 'asks' }, ...[...ASKS.map(x => [x]), ['Team se baat karni hai', 'human']].map(([l, p]) => el('button', { type: 'button', on: { click: () => tap(l, p) } }, l, icon('<path d="M5 12h14M13 6l6 6-6 6"/>')))))
  async function open() {
    box.hidden = false; opener.hidden = true
    if (!ready) ready = (async () => {
      if (store.get()) try {
        const d = await (await call('/chat/messages')).json(), n = d.messages.length
        for (const [i, m] of d.messages.entries()) show(m, i < n - 1, true)
        human = d.status === 'human'
        if (n) return
      } catch (e) { if (e.status === 401) store.set(null) }
      log.append(hello())
    })()
    await ready
    down(); if (matchMedia('(min-width:769px)').matches) input.focus()
    poll = 0; watch(human)
  }
  function close() { box.hidden = true; opener.hidden = false; clearInterval(poll); poll = 0; opener.focus() }
  async function renew() {
    if (busy) return
    if (store.get()) await call('/chat/session', { method: 'DELETE' }).catch(() => {})
    store.set(null); last = 0; ready = null; human = false; clearInterval(poll); poll = 0; log.replaceChildren(); open()
  }
  box.addEventListener('keydown', e => { if (e.key === 'Escape') close() })

  const start = () => { document.body.append(host); font(); setTimeout(() => cloud.classList.add('off'), 6000) // on a phone the cloud goes after a while: it would cover the page
    fetch(BASE + '/chat/config').then(r => r.json()).then(d => { welcome = d.welcome; tiles = d.tiles ?? []; opener.hidden = !d.enabled || !box.hidden }).catch(() => {}) }
  document.body ? start() : addEventListener('DOMContentLoaded', start)
})()
