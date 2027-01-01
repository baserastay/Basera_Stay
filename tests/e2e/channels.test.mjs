// Admin → Channel Manager. No booking site is contacted here: real connections are tested in server/tests/channels.test.js
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
import { newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const shot = (page, n) => process.env.STRICT_SHOT && page.screenshot({ path: path.join(process.env.STRICT_SHOT, `cm-${n}.png`), fullPage: true })
const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
const API = '/api/v1/admin/channels'

test('Channel Manager: says "not connected", connects a calendar, shows what was synced', async () => {
  const api = await adminApi(), farm = (await api.content()).properties.find(p => p.code?.startsWith('FM'))
  const page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Channel Manager' }).click()
  const site = n => page.getByRole('article', { name: n }), dlg = page.getByRole('dialog'), log = page.getByRole('region', { name: 'Sync log' }), node = n => page.locator('.hub-node', { hasText: n }), pick = async n => { await node(n).click(); await site(n).waitFor() }
  const types = page.getByRole('group', { name: 'Choose property type' }), openFarm = () => node(farm.code).click(), again = async () => { await page.reload(); await page.locator('nav.adm-tabs button', { hasText: 'Channel Manager' }).click(); await openFarm() }
  const ours = n => page.getByRole('region', { name: `Basera to ${n}` }), theirs = n => page.getByRole('region', { name: `${n} to Basera` }), gone = () => dlg.waitFor({ state: 'detached' })
  // the picture: Basera in the middle, the properties around it; then one property with its platforms
  await page.getByRole('group', { name: 'Properties' }).waitFor({ timeout: 30_000 }) // the first page of the run is slow
  assert.match(await node(farm.code).innerText(), /Nothing connected\s*0 of 5/); assert.ok(await page.locator('.hub-mid img').evaluate(i => i.naturalWidth > 0)); await shot(page, 'all')
  await types.getByRole('button', { name: /^.*Farmhouses \(/ }).click(); await page.getByRole('group', { name: 'Choose property', exact: true }).getByRole('button', { name: new RegExp(farm.code) }).click()
  for (const n of ['MakeMyTrip', 'Booking.com', 'Agoda', 'Airbnb', 'MyTravaly']) assert.match(await node(n).innerText(), /Not connected/)
  assert.equal(await page.locator('.hub-node').count(), 5); assert.equal(await page.locator('.hub svg path').count(), 5); assert.equal(await page.getByText(/Channex/).count(), 0)
  await pick('Booking.com'); await theirs('Booking.com').getByLabel(/Paste the link from Booking.com/).waitFor(); await ours('Booking.com').getByRole('button', { name: 'Create our link' }).waitFor(); await shot(page, 'empty')
  assert.equal(await page.getByText('Rooms per night').count(), 0); await site('Booking.com').getByText(/only checks that the link works/).waitFor()
  await types.getByRole('button', { name: 'All properties' }).click(); await page.getByRole('group', { name: 'Properties' }).waitFor(); assert.equal(await page.getByText('Accounts for all properties').count(), 0); await openFarm()
  // Airbnb: a wrong link is refused in place; our link is made, shown and copied
  await pick('Airbnb'); await theirs('Airbnb').getByLabel(/Paste the link/).fill('https://example.com/x.ics'); await theirs('Airbnb').getByRole('button', { name: 'Save' }).click(); await site('Airbnb').getByRole('alert').getByText(/not a calendar link of Airbnb/).waitFor()
  await ours('Airbnb').getByRole('button', { name: 'Create our link' }).click()
  const box = ours('Airbnb').getByRole('textbox'); await box.waitFor(); const first = await box.inputValue(); assert.match(first, /\/api\/v1\/channels\/ical\/.+\.ics$/); await node('Airbnb').getByText('Waiting for the site').waitFor()
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']); await ours('Airbnb').getByRole('button', { name: 'Copy' }).click(); await ours('Airbnb').getByText('Copied').waitFor(); assert.equal(await page.evaluate(() => navigator.clipboard.readText()), first)
  // another secret address; the old one is dead
  const fetchIcs = u => fetch(`http://localhost:${process.env.E2E_API_PORT || 5310}${new URL(u).pathname}`)
  await ours('Airbnb').getByRole('button', { name: 'Make a new link' }).click(); await dlg.getByRole('button', { name: 'Make new link' }).click(); await gone(); await page.waitForFunction(o => document.querySelector('.lk-box input').value !== o, first); assert.equal((await fetchIcs(first)).status, 404)
  // an offline-style booking of another site is waiting for Airbnb, then read by it
  const b = await api.post('/api/v1/admin/platform-bookings', { propertyId: farm.id, platform: 'MyTravaly', reference: 'MT-55', guestName: 'Ravi Kumar', checkIn: iso(40), checkOut: iso(42), amount: 8000, paymentStatus: 'Pay at the property' }); assert.equal(b.status, 201)
  await again(); const row = log.locator('tr', { hasText: 'MT-55' }); await row.getByText('Pending').waitFor()
  const ics = await fetchIcs(await box.inputValue()).then(r => r.text())
  assert.match(ics, new RegExp(`DTSTART;VALUE=DATE:${iso(40).replaceAll('-', '')}`)); assert.ok(!ics.includes('Ravi'))
  await again(); await row.getByText('Synced').waitFor(); await node('Airbnb').getByText('Only one way').waitFor(); await ours('Airbnb').getByText(/Airbnb last read it/).waitFor(); await shot(page, 'one') // the connected platform is open by itself
  await log.getByLabel('Status').selectOption('failed'); await log.getByText('Nothing found.').waitFor()
  // take a platform off this property and put it back
  await site('Airbnb').getByRole('button', { name: 'Remove Airbnb' }).click(); await dlg.getByRole('button', { name: 'Remove', exact: true }).click(); await gone(); await node('Airbnb').waitFor({ state: 'detached' }); assert.equal(await page.locator('.hub-node').count(), 4); assert.equal((await api.get(API)).body.data.links.length, 0)
  await page.getByRole('button', { name: '+ Add platform' }).click(); await shot(page, 'site'); await dlg.getByRole('button', { name: '+ Airbnb' }).click(); await gone(); await site('Airbnb').getByRole('button', { name: 'Create our link' }).waitFor()
  // a platform of my own: in every property, with bookings by hand
  const name = dlg.getByLabel(/platform \*$/), addIt = dlg.getByRole('button', { name: 'Add platform' })
  await page.getByRole('button', { name: '+ Add platform' }).click(); await name.fill('agoda'); await addIt.click(); await gone(); await page.getByText('Agoda is already in the list. Connect it below.').waitFor(); await site('Agoda').waitFor()
  await page.getByRole('button', { name: '+ Add platform' }).click(); await name.fill('Vrbo')
  const file = dlg.locator('input[type=file]'); await file.setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') }); await dlg.getByText(/This file cannot be used/).waitFor()
  await file.setInputFiles(path.resolve('public/Images/basera-stays-logo-dark.png')); await dlg.getByAltText('Chosen logo').waitFor(); await shot(page, 'logo'); await addIt.click(); await gone()
  await site('Vrbo').getByRole('button', { name: 'Create our link' }).waitFor(); await shot(page, 'own'); const mine = node('Vrbo').locator('img'); assert.match(await mine.getAttribute('src'), /^data:image\/png/); assert.ok(await mine.evaluate(i => i.naturalWidth > 0 && i.naturalWidth <= 160 && i.naturalHeight <= 96))
  await site('Vrbo').getByRole('button', { name: 'Remove logo' }).click(); await mine.waitFor({ state: 'detached' }); await site('Vrbo').locator('input[type=file]').setInputFiles(path.resolve('public/Images/basera-stays-logo-dark.png')); await mine.waitFor()
  await site('Vrbo').getByRole('button', { name: '+ Add booking' }).click(); assert.equal(await page.getByLabel('Platform name *').inputValue(), 'Vrbo'); await page.getByRole('button', { name: 'Cancel', exact: true }).click(); await page.locator('nav.adm-tabs button', { hasText: 'Channel Manager' }).click()
  await types.getByRole('button', { name: 'All properties' }).click(); assert.equal(await node('of 6').count(), await page.locator('.hub-node').count())
  await openFarm(); await pick('Vrbo'); await site('Vrbo').getByRole('button', { name: 'Delete from every property' }).click(); await dlg.getByRole('button', { name: 'Delete' }).click(); await node('Vrbo').waitFor({ state: 'detached' })
  // the booking lists: online only, payment status in the form
  await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).first().click(); await page.getByRole('button', { name: 'Offline', exact: true }).click(); assert.equal(await page.getByText('Ravi Kumar').count(), 0)
  await page.getByRole('button', { name: 'Online', exact: true }).click(); await page.getByText('Ravi Kumar').first().click(); await page.getByRole('button', { name: 'Edit', exact: true }).click(); assert.equal(await page.getByLabel('Payment status').inputValue(), 'Pay at the property'); assert.equal(await page.getByLabel('Booking from *').inputValue(), 'MyTravaly')
  assert.deepEqual(page.errors, [])
})

test('connected, error, double booking and the log look right, also on a phone', async () => {
  const api = await adminApi(), props = (await api.content()).properties, farm = props.find(p => p.code?.startsWith('FM')), now = new Date().toISOString()
  const link = (id, o) => ({ id, provider: 'channex', channel: 'channex', propertyId: farm.id, room: '', remoteProperty: 'x', remoteName: 'Aravali Farm, Villa', sentAt: now, readAt: null, triedAt: now, error: '', readError: '', hasImport: false, notCopied: [], waiting: 0, ...o })
  const side = (o) => ({ id: 'a', kind: 'platform', ref: '0123936109', source: 'MakeMyTrip', guestName: 'Ravi Kumar', checkIn: iso(5), checkOut: iso(6), ...o })
  const data = async () => { const d = (await api.get(API)).body.data; return { ...d, accounts: { channex: { environment: 'production', keyEnd: '1234', error: '', checkedAt: now, pulledAt: now, instant: true, channels: [{ key: 'makemytrip', name: 'MakeMyTrip', active: true, properties: ['x'] }, { key: 'booking', name: 'Booking.com', active: false, properties: ['x'] }] }, mytravaly: null },
    links: [link('1', {}), link('2', { provider: 'ical', channel: 'airbnb', remoteName: '', readError: 'Airbnb answered 500', hasImport: true, waiting: 2, exportUrl: 'https://x/y.ics' })], failed: 1,
    conflicts: [{ propertyId: farm.id, code: farm.code, title: farm.title, day: iso(5), a: side({}), b: side({ id: 'b', kind: 'direct', ref: 'FM001-DEC-009', source: 'Offline', guestName: 'Asha Rao' }) }] } }
  const body = await data(), logs = ['synced', 'pending', 'retrying', 'failed'].map((status, i) => ({ id: String(i), direction: 'out', propertyCode: farm.code, propertyTitle: farm.title, bookingRef: 'FM001-DEC-009', source: 'Offline', target: 'MakeMyTrip, Booking.com, Agoda', action: 'New booking, 31/12/2026 to 01/01/2027', status, attempts: i + 1, error: i > 1 ? 'Channex has a problem (answer 503)' : '', createdAt: now, updatedAt: now }))
  for (const [name, o] of [['desktop', {}], ['phone', { viewport: { width: 390, height: 844 } }]]) {
    const page = await newPage(o); page.setDefaultTimeout(8000); await uiLogin(page)
    await page.route(`**${API}`, r => r.fulfill({ json: { ok: true, success: true, data: body } })); await page.route(`**${API}/logs*`, r => r.fulfill({ json: { ok: true, success: true, data: logs, meta: { page: 1, limit: 30, total: 4, pages: 1 } } }))
    if (name === 'phone') { await page.locator('button[aria-haspopup], .am-open, button:has-text("Menu")').first().click().catch(() => {}); await page.locator('button:visible', { hasText: 'Channel Manager' }).first().click() } else await page.locator('nav.adm-tabs button', { hasText: 'Channel Manager' }).click()
    await page.route(`**${API}/links/*/import`, r => r.fulfill({ json: { ok: true, success: true, data: { url: 'https://www.airbnb.com/calendar/ical/12345678.ics?s=abcdef0123456789' } } }))
    const site = n => page.getByRole('article', { name: n }), node = n => page.locator('.hub-node', { hasText: n }), card = node(farm.code)
    await card.getByText('Double booking').waitFor(); await shot(page, `${name}-all`); await card.click()
    await node('MakeMyTrip').getByText('Connected', { exact: true }).waitFor(); await node('Airbnb').getByText('Error', { exact: true }).waitFor(); await node('Booking.com').getByText('Not connected', { exact: true }).waitFor(); await node('Booking.com').click(); await site('Booking.com').getByText(/switched off there/).waitFor()
    await node('Airbnb').click(); await site('Airbnb').getByText('Airbnb answered 500').waitFor(); assert.match(await site('Airbnb').getByLabel('Link you added from Airbnb').inputValue(), /12345678/); await site('Airbnb').getByRole('button', { name: 'Change link' }).click(); await site('Airbnb').getByLabel(/Paste the link/).waitFor(); await site('Airbnb').getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('heading', { name: /Double booking/ }).waitFor(); await page.getByText('Retrying').last().waitFor(); await shot(page, name)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name}: nothing sticks out`)
  }
})

test('a booking from a calendar link: dates blocked at once, guest and email filled in later', async () => {
  const api = await adminApi(), farm = (await api.content()).properties.find(p => p.code?.startsWith('FM')), name = 'MakeMyTrip (dates closed there)'
  const pg = createRequire(path.resolve('server/package.json'))('pg'), db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL }); await db.connect()
  try { await db.query(`INSERT INTO platform_bookings (id, "propertyId", "propertyCode", "propertyTitle", platform, "guestName", "checkIn", "checkOut", amount, "createdBy", "extProvider", "extId") VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', $1, $2, $3, 'MakeMyTrip', $4, $5, $6, 0, 'MakeMyTrip', 'ical', 'e2e:1')`, [farm.id, farm.code, farm.title, name, iso(60), iso(62)]) } finally { await db.end() }
  for (const o of [{}, { viewport: { width: 390, height: 844 } }]) {
    const phone = !!o.viewport, page = await newPage(o); page.setDefaultTimeout(8000); await uiLogin(page); const edit = page.getByRole('button', { name: 'Edit', exact: true }), home = () => page.getByRole('button', { name: '← All bookings' }).click()
    if (phone) await page.getByRole('button', { name: /Menu/ }).first().click(); await page.locator('button:visible', { hasText: 'Bookings' }).first().click(); await page.getByRole('button', { name: 'Online', exact: true }).click()
    const row = page.locator('.bh-list li', { hasText: phone ? 'Asha Rao' : /MakeMyTrip( guest| \(dates)/ }).first()
    if (!phone) { await row.getByText('Fill in details').waitFor(); await row.getByText('Dates blocked').waitFor(); await shot(page, 'later-list') }
    await row.click()
    if (!phone) {
      const field = l => page.getByLabel(l, { exact: true }), save = async () => { await page.getByRole('button', { name: 'Save booking' }).click(); await edit.waitFor() }
      await page.getByText('Only the dates came from MakeMyTrip').waitFor(); await edit.click(); await page.getByText(/dates came from MakeMyTrip by themselves/).waitFor(); assert.equal(await field('Guest name').inputValue(), ''); assert.equal(await field('Check-in date *').isDisabled(), true); await shot(page, 'later-form')
      await field('Email').fill('guest@example.test'); await save(); await home(); await row.getByText('Fill in details').waitFor(); await row.click(); await edit.click()
      assert.equal(await field('Email').inputValue(), 'guest@example.test'); await field('Guest name').fill('Asha Rao'); await field('Final amount (₹)').fill('9000'); await field('Booking number on the platform').fill('NH123'); await save(); await home()
      const done = page.locator('.bh-list li', { hasText: 'Asha Rao' }).first(); await done.getByText('₹9,000').waitFor(); assert.equal(await page.getByText('Fill in details').count(), 0)
    } else { await edit.click(); assert.equal(await page.getByLabel('Email *', { exact: true }).or(page.getByLabel('Email', { exact: true })).inputValue(), 'guest@example.test'); assert.equal(await page.getByLabel('Booking number on the platform').isDisabled(), true); await shot(page, 'later-phone'); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)) }
    assert.deepEqual(page.errors, [])
  }
})

for (const [name, opts] of [['computer', undefined], ['phone', { viewport: { width: 390, height: 844 } }]]) test(`two accounts of the same platform on one property (${name})`, async () => {
  const api = await adminApi(), farm = (await api.content()).properties.find(p => p.code?.startsWith('FM')), page = await newPage(opts); page.setDefaultTimeout(10_000); await uiLogin(page)
  await api.post(`${API}/platforms/remove`, { propertyId: farm.id, channel: 'makemytrip' }); await api.post(`${API}/platforms/add`, { propertyId: farm.id, channel: 'makemytrip' })
  const mine = async () => (await api.get(API)).body.data.links.filter(l => l.propertyId === farm.id && l.channel === 'makemytrip'), dlg = page.getByRole('dialog'), gone = () => dlg.waitFor({ state: 'detached' }), site = page.getByRole('article', { name: 'MakeMyTrip' })
  await page.evaluate(() => [...document.querySelectorAll('nav.adm-tabs button.tab')].find(b => b.textContent.includes('Channel')).click())
  await page.locator('.hub-node', { hasText: farm.code }).click(); await page.locator('.hub-node', { hasText: 'MakeMyTrip' }).click()
  const more = site.getByRole('button', { name: '+ Add another MakeMyTrip account' })
  await site.getByRole('button', { name: 'Create our link' }).waitFor(); assert.equal(await more.count(), 0, 'first connect one'); await site.getByRole('button', { name: 'Create our link' }).click()
  await more.click(); await dlg.getByLabel('Name of this account *').fill('Second login'); await shot(page, `account-add-${name}`)
  await dlg.getByLabel(/Link from this account/).fill('https://example.com/a.ics'); await dlg.getByRole('button', { name: 'Add account' }).click(); await dlg.getByText(/not a calendar link of MakeMyTrip/).waitFor()
  await dlg.getByLabel(/Link from this account/).fill(''); await dlg.getByRole('button', { name: 'Add account' }).click(); await gone()
  const second = page.getByRole('group', { name: 'Second login' }), first = page.getByRole('group', { name: 'Account 1' }); await second.waitFor()
  assert.notEqual(await first.locator('input[readonly]').inputValue(), await second.locator('input[readonly]').inputValue(), 'each has its own link'); assert.match(await page.locator('.hub-node', { hasText: 'MakeMyTrip' }).innerText(), /2 accounts/)
  for (const g of [first, second]) assert.ok(await g.locator('h3 img[src*=makemytrip]').evaluate(async i => { await i.decode(); return i.naturalWidth > 0 }), 'each account shows the logo')
  await first.getByRole('button', { name: 'Rename' }).click(); await dlg.getByLabel('Name of this account *').fill('Main login'); await dlg.getByRole('button', { name: 'Save name' }).click(); await gone(); await page.getByRole('group', { name: 'Main login' }).waitFor()
  await site.scrollIntoViewIfNeeded(); await shot(page, `accounts-${name}`); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits the screen')
  // “+ Add platform” with a platform that is there means one more account of it
  const plus = page.getByRole('button', { name: '+ Add platform' }), title = dlg.getByRole('heading', { name: 'Add another MakeMyTrip account' })
  for (const [typed, want] of [['MakeMyTrip', ''], ['mmt', ''], ['MakeMyTrip Goa login', 'MakeMyTrip Goa login']]) {
    await plus.click(); await dlg.getByLabel(/platform \*/).fill(typed); await dlg.getByText(/its logo is added by itself/).waitFor(); assert.equal(await dlg.getByText('Add logo').count(), 0); await dlg.getByRole('button', { name: 'Add platform', exact: true }).click(); await title.waitFor(); assert.equal(await dlg.getByLabel('Name of this account *').inputValue(), want)
    if (want) { await dlg.getByRole('button', { name: 'Add account' }).click(); await gone(); const g = page.getByRole('group', { name: want }); await g.waitFor(); await g.getByRole('button', { name: 'Remove account' }).click(); await dlg.getByRole('button', { name: 'Remove account' }).click(); await g.waitFor({ state: 'detached' }) } else { await dlg.getByRole('button', { name: 'Cancel' }).click(); await gone() }
  }
  await plus.click(); await dlg.getByRole('button', { name: '+ MakeMyTrip account' }).waitFor(); await shot(page, `account-plus-${name}`); await dlg.getByRole('button', { name: '+ MakeMyTrip account' }).click(); await title.waitFor(); await dlg.getByRole('button', { name: 'Cancel' }).click(); await gone()
  await second.getByRole('button', { name: 'Remove account' }).click(); await dlg.getByRole('button', { name: 'Remove account' }).click(); await second.waitFor({ state: 'detached' }); assert.deepEqual((await mine()).map(l => l.accountName), ['Main login'])
  await api.post(`${API}/platforms/remove`, { propertyId: farm.id, channel: 'makemytrip' }); await api.post(`${API}/platforms/add`, { propertyId: farm.id, channel: 'makemytrip' }); assert.deepEqual(page.errors, [])
})
