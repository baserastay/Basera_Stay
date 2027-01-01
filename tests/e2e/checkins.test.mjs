// Bookings → check-ins today, tomorrow and later: details on WhatsApp, reminder, money received. Bookings → Details: property details and messages, edited and saved.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { MOBILE, newPage, uiLogin, closeBrowser, adminApi, isoDay } from './helpers.mjs'

after(closeBrowser)
const shot = (page, name) => process.env.STRICT_SHOT && page.screenshot({ path: path.join(process.env.STRICT_SHOT, name), fullPage: true })

test('check-ins: details, reminder, payment; guest details of a property', async () => {
  const api = await adminApi(), all = (await api.content()).properties, [p, q] = all
  const make = async x => { const r = await api.post('/api/v1/admin/bookings', { propertyId: p.id, bookingDate: isoDay(0), guestName: 'Asha Today', phone: '9876543210', email: 'asha@example.test', checkIn: isoDay(0), checkInTime: '13:00', checkOut: isoDay(1), checkOutTime: '11:00', visitors: 4, staying: 4, idType: 'Collect later', finalAmount: 20000, tokenAmount: 5000, extras: [], wifiName: 'Test_Guest', wifiPassword: 'pass1234', caretakerName: 'Ramesh', caretakerPhone: '9000000009', rules: ['Be nice'], upiId: 'pay@okaxis', upiName: 'Basera', allowOverlap: true, ...x }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body?.data?.booking }
  await make(); await make({ guestName: 'Ravi Tomorrow', checkIn: isoDay(1), checkOut: isoDay(2) }); await make({ guestName: 'Meera Later', checkIn: isoDay(9), checkOut: isoDay(10) })
  if (q) await make({ propertyId: q.id, guestName: 'Kabir Later', checkIn: isoDay(5), checkOut: isoDay(6) })
  const page = await newPage(); page.setDefaultTimeout(10000); await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).first().click()
  // the details of the property, edited and saved
  const D = async part => { await page.getByRole('button', { name: 'Details', exact: true }).click(); await page.getByRole('button', { name: part, exact: true }).click() }; await D('Property details'); const card = page.getByRole('region', { name: `Guest details of ${p.code}` }); await card.getByRole('button', { name: new RegExp(p.code) }).click()
  await card.getByLabel('Bluetooth speaker name').fill('Aravali Music Box'); await card.getByLabel('Google Maps link').fill('share.google/abc'); await card.getByText('Not saved yet').waitFor(); await card.getByRole('button', { name: 'Save details' }).click(); await card.getByText(/must start with https/).waitFor()
  await card.getByLabel('Google Maps link').fill('https://share.google/abc'); await card.getByLabel('Address in the message').fill('Plot No. 7A, Panchgaon')
  // typed and not saved: still there after a look at another part, and asked about before the tab is left
  await page.getByRole('button', { name: 'By property' }).click(); await D('Property details'); assert.equal(await card.getByLabel('Address in the message').inputValue(), 'Plot No. 7A, Panchgaon')
  await page.locator('nav.adm-tabs button', { hasText: 'Pricing' }).first().click(); await page.getByRole('button', { name: 'Keep editing' }).click()
  await card.getByRole('button', { name: 'Save details' }).click(); await card.getByText(/^Saved ✓/).waitFor(); await card.getByText('Ready to send').waitFor(); await shot(page, 'c-details.png')
  const saved = (await api.content()).properties.find(x => x.id === p.id); assert.equal(saved.stayInfo.speaker, 'Aravali Music Box'); assert.equal(saved.wifiName, 'Test_Guest'); assert.equal(await page.getByText('Unsaved changes').count(), 0)
  // messages: the reminder changed, a new one added
  await D('Messages'); const pay = page.getByRole('region', { name: 'Message Payment reminder' }); await pay.getByRole('button', { name: /^Payment reminder/ }).click(); const words = pay.getByLabel('Message', { exact: true }), first = await words.inputValue(), preview = pay.getByLabel('Message preview')
  for (const t of ['Token Amount Received: ₹5,000', 'Remaining Balance: ₹15,000', '/pay/example', 'example@upi']) assert.ok((await preview.innerText()).includes(t), t)
  await words.fill(first + '\n{Balence}'); await pay.getByRole('button', { name: 'Save message' }).click(); await pay.getByText(/\{Balence\} is not a field/).waitFor()
  await words.fill(first + '\n\nSecond line '); await pay.getByRole('button', { name: 'Token', exact: true }).click(); assert.ok((await words.inputValue()).endsWith('Second line {Token}')); await shot(page, 'c-message.png'); await pay.getByRole('button', { name: 'Save message' }).click(); await pay.getByText(/^Saved ✓/).waitFor(); await pay.getByText('Changed by you').waitFor()
  await page.getByRole('button', { name: '+ Add new message' }).click(); const fresh = page.getByRole('region', { name: 'Message new' }); await fresh.getByRole('button', { name: 'Save message' }).click(); await fresh.getByText(/Give the message a name/).waitFor()
  await fresh.getByLabel('Name of the message').fill('Check-out reminder'); await fresh.getByLabel('Message', { exact: true }).fill('Hi {guest name}, check-out is {Check-out}.\n\nWi-Fi was {Wi-Fi name}'); await page.locator('nav.adm-tabs button', { hasText: 'Pricing' }).first().click(); await page.getByRole('button', { name: 'Keep editing' }).click()
  await fresh.getByRole('button', { name: 'Save message' }).click(); await page.getByRole('region', { name: 'Message Check-out reminder' }).getByText('Added by you').waitFor()
  // today
  await page.getByRole('button', { name: 'By booking date' }).click(); const asha = page.getByRole('listitem', { name: 'Asha Today' }); await asha.getByText('₹15,000 left').waitFor(); assert.equal(await page.getByText('Ravi Tomorrow').count(), 0)
  const link = asha.getByRole('link', { name: 'Send check-in details' }), url = new URL(await link.getAttribute('href')), text = url.searchParams.get('text'); assert.equal(url.searchParams.get('phone'), '919876543210')
  for (const t of ['Hello Asha Today! 👋', 'Today is your check-in day', '9000000009 (Ramesh)', 'Plot No. 7A, Panchgaon', 'https://share.google/abc', '*Wi-Fi Name:* Test_Guest', '*Password:* pass1234', 'Aravali Music Box', '*Team Basera Stay*']) assert.ok(text.includes(t), t)
  await page.context().route(/wa\.me|whatsapp\.com/, r => r.fulfill({ body: 'chat' }))
  const [tab] = await Promise.all([page.waitForEvent('popup'), link.click()]); await tab.close(); await asha.getByText(/^Check-in details opened in WhatsApp/).waitFor(); await page.getByText('0 of 1').waitFor()
  await asha.getByRole('button', { name: /^Mark as sent, check-in details/ }).click(); await asha.getByText(/^✓ Check-in details sent/).waitFor(); await page.getByText('1 of 1').waitFor()
  assert.match(new URL(await asha.getByRole('link', { name: 'Payment reminder' }).getAttribute('href')).searchParams.get('text'), /Payment Reminder[\s\S]*Token Amount Received: ₹5,000[\s\S]*₹15,000[\s\S]*\/pay\/[\s\S]*pay@okaxis[\s\S]*Second line ₹5,000/)
  assert.match(new URL(await asha.getByRole('link', { name: 'Check-out reminder' }).getAttribute('href')).searchParams.get('text'), /^Hi Asha Today, check-out is .+11:00 am\.\n\nWi-Fi was Test_Guest$/)
  await asha.getByRole('button', { name: 'See messages' }).click(); await asha.getByText(/Today is your check-in day/).waitFor(); await shot(page, 'c-today.png')
  // money: not more than what is left, a part, then the rest
  await asha.getByRole('button', { name: 'Collect payment' }).click(); const amount = asha.getByLabel('Amount received (₹)'), take = asha.getByRole('button', { name: 'Mark as received' }); assert.equal(await amount.inputValue(), '15000')
  await amount.fill('16000'); await take.click(); await asha.getByText('Only ₹15,000 is left to pay.').waitFor(); await amount.fill('5,000'); await asha.getByLabel('Paid by').selectOption('Cash'); await take.click(); await asha.getByText('₹5,000 received by Cash. ₹10,000 is left.').waitFor(); await asha.getByText('₹10,000 left', { exact: true }).waitFor()
  await asha.getByRole('button', { name: 'Collect payment' }).click(); await take.click(); await asha.getByText('Paid in full', { exact: true }).waitFor(); assert.equal(await asha.getByRole('link', { name: 'Payment reminder' }).count(), 0)
  // tomorrow and later
  await page.getByRole('button', { name: 'Check-in tomorrow' }).click(); const ravi = page.getByRole('listitem', { name: 'Ravi Tomorrow' }); assert.ok(new URL(await ravi.getByRole('link', { name: 'Send check-in details' }).getAttribute('href')).searchParams.get('text').includes('Tomorrow is your check-in day')); assert.equal(await page.getByText('Meera Later').count(), 0)
  await page.getByRole('button', { name: 'Future bookings' }).click(); const later = page.getByRole('list', { name: `${p.code} check-ins` }); await later.getByRole('listitem', { name: 'Meera Later' }).waitFor(); assert.equal(await later.getByText('Kabir Later').count(), 0); if (q) await page.getByRole('list', { name: `${q.code} check-ins` }).getByRole('listitem', { name: 'Kabir Later' }).waitFor(); await shot(page, 'c-later.png')
  // the reminder list uses the same text; deleted and original again
  await page.getByRole('button', { name: 'Payment reminders' }).click(); assert.match(new URL(await page.getByRole('listitem', { name: 'Meera Later' }).getByRole('link', { name: 'Remind on WhatsApp' }).getAttribute('href')).searchParams.get('text'), /Second line ₹5,000/)
  await D('Messages'); if (!(await words.isVisible())) await pay.getByRole('button', { name: /^Payment reminder/ }).click(); await pay.getByRole('button', { name: 'Use original text' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Use original text' }).click(); await pay.getByText('Original text', { exact: true }).waitFor(); assert.equal(await words.inputValue(), first)
  const mine = page.getByRole('region', { name: 'Message Check-out reminder' }); await mine.getByRole('button', { name: /^Check-out reminder/ }).click(); await mine.getByRole('button', { name: 'Delete message' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Delete message' }).click(); await mine.waitFor({ state: 'detached' }); await page.getByRole('button', { name: 'By booking date' }).click()
  // phone
  await page.setViewportSize(MOBILE.viewport); const fits = async n => { await page.waitForTimeout(400); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), n) }
  await page.getByRole('button', { name: 'Check-in today' }).click(); await asha.waitFor(); await fits('check-ins'); await shot(page, 'c-phone.png'); await D('Messages'); await page.getByRole('region', { name: 'Message Payment reminder' }).waitFor(); await fits('messages'); await shot(page, 'c-phone-messages.png'); await D('Property details'); await card.waitFor(); await fits('details'); await shot(page, 'c-phone-details.png')
  assert.deepEqual(page.errors, []); await page.context().close()
})

test('messages: brackets, empty messages, deleted property, numbers, double click, nothing typed is lost', async () => {
  const api = await adminApi(), p = (await api.content()).properties[0]
  const make = async x => { const r = await api.post('/api/v1/admin/bookings', { propertyId: p.id, bookingDate: isoDay(0), guestName: 'Dev *Star* Edge', phone: '9876543210', morePhones: ['+91 98765 43210', '98111 11111'], email: 'dev@example.test', checkIn: isoDay(0), checkInTime: '13:00', checkOut: isoDay(1), checkOutTime: '11:00', visitors: 4, staying: 4, idType: 'Collect later', finalAmount: 20000, tokenAmount: 0, extras: [], wifiName: 'Demo-WiFi', wifiPassword: 'demo12345', caretakerName: 'Demo Caretaker', caretakerPhone: '0000000000', rules: ['Be nice'], upiId: '', upiName: '', allowOverlap: true, ...x }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.data.booking }
  await make(); const M = '/api/v1/admin/bookings/messages'; assert.equal((await api.post(M, { name: 'Speaker only', text: 'Speaker: {Speaker}\n\nLink: {Payment link}' })).status, 201)
  const page = await newPage(); page.setDefaultTimeout(10000); await uiLogin(page)
  // the property is gone for this page: the reminder still names it and the amount
  await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).first().click(); await page.getByRole('button', { name: 'By booking date' }).click()
  const dev = page.getByRole('listitem', { name: 'Dev *Star* Edge' }), textOf = async (l, name) => new URL(await l.getByRole('link', { name }).getAttribute('href')).searchParams.get('text')
  const t = await textOf(dev, 'Payment reminder'); assert.ok(t.includes('Hello Dev Star Edge,') && t.includes('*₹20,000* is left')); assert.ok(!/Token|Pay ₹|UPI|\{|undefined/.test(t), t)
  assert.equal(await dev.getByRole('link', { name: /^Send details to/ }).count(), 1, 'the same number is offered once')
  const c = await textOf(dev, 'Send check-in details'); assert.ok(!/Demo|0000000000|demo12345|\{/.test(c), c)
  // money: a double click is one payment
  await dev.getByRole('button', { name: 'Collect payment' }).click(); for (const bad of ['', '0', '-5', '10.5', '1e3']) { await dev.getByLabel('Amount received (₹)').fill(bad); await dev.getByRole('button', { name: 'Mark as received' }).click(); await dev.getByText(/Enter the amount received/).waitFor() }
  await dev.getByLabel('Amount received (₹)').fill('1000'); await dev.getByRole('button', { name: 'Mark as received' }).dblclick(); await dev.getByText('₹19,000 left', { exact: true }).waitFor(); await page.waitForTimeout(600); assert.equal(await dev.getByText('₹19,000 left', { exact: true }).count(), 1)
  // an open bracket is refused; what is typed is asked about also while a booking is open
  await page.getByRole('button', { name: 'Details', exact: true }).click(); const box = page.getByRole('region', { name: 'Message Check-in details' }); await box.getByRole('button', { name: /^Check-in details/ }).click(); const words = box.getByLabel('Message', { exact: true }), first = await words.inputValue()
  await words.fill(first + '\nBye {Guest name'); await box.getByRole('button', { name: 'Save message' }).click(); await box.getByText(/has no partner in the line “Bye {Guest name”/).waitFor()
  await page.getByRole('button', { name: 'By booking date' }).click(); await dev.getByRole('button', { name: 'Dev *Star* Edge' }).click(); await page.getByRole('button', { name: '← All bookings' }).waitFor(); await page.locator('nav.adm-tabs button', { hasText: 'Pricing' }).first().click(); await page.getByRole('button', { name: 'Keep editing' }).click(); await page.getByRole('button', { name: '← All bookings' }).click()
  await page.getByRole('button', { name: 'Details', exact: true }).click(); assert.ok((await words.inputValue()).endsWith('Bye {Guest name'))
  // connection gone for a moment: the editor stays; typed back to the saved text = nothing to save
  await page.context().route('**' + M, r => r.abort()); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(500); assert.ok(await words.isVisible()); await page.context().unroute('**' + M)
  await words.fill(first); await box.getByText('Original text', { exact: true }).waitFor(); await page.locator('nav.adm-tabs button', { hasText: 'Pricing' }).first().click(); await page.locator('.pr-card').first().waitFor()
  // the property is deleted
  const content = await api.content(), gone = content.properties.find(x => x.id === p.id); await api.saveContent(x => { x.properties = x.properties.filter(q => q.id !== p.id); x.trash.push({ ...gone, deletedAt: new Date().toISOString() }) })
  await page.reload(); await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).first().click(); await page.getByRole('button', { name: 'By booking date' }).click(); const g = await textOf(dev, 'Payment reminder'); assert.ok(g.includes(`₹19,000* is left to pay for your booking at *${gone.title.trim()}*`), g); assert.equal(await dev.getByRole('link', { name: 'Send check-in details' }).count(), 0)
  assert.deepEqual(page.errors.filter(e => !/Failed to (load|fetch)|ERR_FAILED/.test(String(e))), []); await page.context().close()
})
