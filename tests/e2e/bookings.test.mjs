// Bookings in the real admin panel: property details are filled in, PDF + WhatsApp link, a guest uploads an ID on a phone, the admin sees it.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { BASE, MOBILE, newPage, uiLogin, closeBrowser, adminApi } from './helpers.mjs'

after(closeBrowser)
const shot = (page, name) => process.env.STRICT_SHOT && page.screenshot({ path: path.join(process.env.STRICT_SHOT, name), fullPage: true })

test('booking: form → PDF and links → guest uploads ID → admin sees it', async () => {
  const api = await adminApi()
  await api.saveContent(c => Object.assign(c.properties[0], { wifiName: 'E2E-NET', wifiPassword: 'E2E-PW', caretakerName: 'Ramesh', caretakerPhone: '90000 00009', paidExtras: [{ name: 'Bonfire', price: '₹1,500' }], strictRules: ['E2E own rule', 'late check-out after 11:00 AM: ₹999 per hour (strictly no negotiation)'] }))
  const p0 = (await api.content()).properties[0]
  const page = await newPage()
  await uiLogin(page)
  await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).click()
  await page.getByRole('button', { name: '+ New booking' }).click()
  page.on('dialog', d => { page.errors.push('browser popup: ' + d.message()); d.dismiss() })
  const f = l => page.getByLabel(l, { exact: true })
  await page.getByLabel('Property name and code *').selectOption(p0.id)
  assert.equal(await f('Wi-Fi name *').inputValue(), 'E2E-NET'); assert.equal(await f('Caretaker number *').inputValue(), '90000 00009')
  assert.equal(await f('Check-in time *').inputValue(), '13:00'); assert.equal(await f('Extra amenity 1').inputValue(), 'Bonfire')
  const fixed = page.getByRole('group', { name: 'Fixed rules for all farmhouses' }), own = page.getByRole('group', { name: `Rules only for ${p0.code}` })
  assert.equal(await fixed.getByRole('textbox').count(), 4); assert.equal(await f('Property rule 1').inputValue(), 'E2E own rule'); assert.equal(await own.getByRole('textbox').count(), 2); assert.equal(await fixed.getByRole('checkbox', { checked: true }).count(), 4); assert.equal(await fixed.getByRole('status').count(), 0, 'nothing changed yet')
  await page.getByRole('button', { name: '+ Add fixed rule' }).click(); await f('Fixed rule 5').fill('Only for this booking')
  await page.getByRole('button', { name: '+ Add property rule' }).click(); await f('Property rule 3').fill('Kept for next time'); await page.getByRole('checkbox', { name: 'Fixed: property rule 3' }).check(); await own.getByText(/1 added/).waitFor()
  if (process.env.STRICT_SHOT) await page.getByRole('region', { name: 'Rules', exact: true }).evaluate(e => e.scrollIntoView({ block: 'end' })); await shot(page, 'b-rules.png')
  await f('Wi-Fi password *').fill('CHANGED-IN-BOOKING')
  await f('Guest name *').fill('Asha Verma'); await f('Mobile number (WhatsApp) *').fill('98765 43210'); await f('Aadhaar number *').fill('123456789012')
  await f('Email *').fill('asha@example.test')
  await page.getByRole('button', { name: '+ Add email (CC)' }).click(); await page.keyboard.type('ravi@example.test'); await page.getByRole('button', { name: '+ Add email (CC)' }).click(); await page.getByRole('button', { name: '+ Add number' }).click(); await page.keyboard.type('98111 11111'); await page.getByRole('region', { name: 'Guest' }).first().scrollIntoViewIfNeeded(); await shot(page, 'b-people.png')
  await f('Check-in date *').fill('2035-01-10'); await f('Check-out date *').fill('2035-01-11'); await f('People coming *').fill('3'); await f('People staying *').fill('4')
  await page.getByText('People staying cannot be more than people coming.').waitFor()
  await f('People staying *').fill('2')
  assert.equal(await page.getByText('People staying cannot be more').count(), 0)
  await f('Final amount (₹) *').fill('20000'); await f('Token amount received (₹) *').fill('5000')
  assert.equal(await page.getByLabel('Remaining balance', { exact: true }).textContent(), '₹15,000')
  await page.getByRole('button', { name: '+ Add payment' }).click(); const pay1 = page.getByRole('group', { name: 'Payment 1' }); await pay1.getByLabel('Amount (₹)').fill('1000'); await pay1.getByLabel('Paid by').selectOption('Cash')
  assert.equal(await page.getByLabel('Remaining balance', { exact: true }).textContent(), '₹14,000')
  await f('Time for extra amenity 1').fill('7 PM to 12 AM')
  // an extra the guest takes is added to what is left to pay
  const bal = page.getByLabel('Remaining balance', { exact: true }), take = page.getByRole('checkbox', { name: 'Add to bill: Bonfire' }), one = page.getByRole('group', { name: 'Extra 1', exact: true })
  await take.check(); assert.equal(await bal.textContent(), '₹15,500'); await one.getByRole('button', { name: 'One more: Bonfire' }).click(); assert.equal(await bal.textContent(), '₹17,000'); await one.getByText('₹1,500 × 2 = ₹3,000').waitFor()
  assert.ok(await one.getByRole('button', { name: 'One less: Bonfire' }).isEnabled()); assert.match(await page.getByRole('complementary', { name: 'Booking summary' }).innerText(), /Extras\s*\+ ₹3,000\s*Total to pay\s*₹23,000/); await shot(page, 'b-extras.png')
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(300); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'form fits a phone'); if (process.env.STRICT_SHOT) await page.getByRole('region', { name: 'Extra amenities (paid)' }).screenshot({ path: path.join(process.env.STRICT_SHOT, 'b-extras-m.png') }); await page.setViewportSize({ width: 1366, height: 900 })
  await f('Charge for extra amenity 1').fill('On request'); await one.getByText('Write the charge as one amount').waitFor(); await f('Charge for extra amenity 1').press('Enter'); await page.getByText('Write the charge of “Bonfire” as one amount').waitFor()
  await f('Charge for extra amenity 1').fill('₹1,500'); await take.uncheck(); assert.equal(await bal.textContent(), '₹14,000', 'not taken: only in the price list')
  await shot(page, 'b-form.png')
  await f('Token amount received (₹) *').press('Enter') // Enter saves
  await page.getByText('Booking saved and PDF ready').waitFor()
  assert.equal(await page.getByText(/Not emailed|emailed to/).count(), 0, 'nothing is sent by itself'); await page.getByText(/Email goes to asha@example\.test, CC ravi@example\.test/).waitFor(); assert.match(await page.getByRole('link', { name: 'WhatsApp to 98111 11111' }).getAttribute('href'), /wa\.me\/919811111111\?text=/)
  await page.getByRole('button', { name: 'Send email', exact: true }).click(); await page.getByText(/Not emailed: Email sending is not set up/).waitFor()
  // the same links and message to copy and paste
  await page.evaluate(() => { window.__copied = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__copied.push(t) } } }) })
  for (const n of ['Copy link: Booking PDF link', 'Copy message: WhatsApp message', 'Copy address: Guest’s email address', 'Copy subject: Email subject', 'Copy message: Email message']) await page.getByRole('button', { name: n }).click()
  const got = await page.evaluate(() => window.__copied), waText = new URL(await page.getByRole('link', { name: 'Send on WhatsApp' }).getAttribute('href')).searchParams.get('text')
  assert.equal(got.length, 5); assert.match(got[1], /^🎉 \*Booking Confirmed – Basera Stay's\*\n\nHello /); assert.match(got[4], /^Dear [\s\S]*Warm regards,/); assert.ok(got[4].includes(got[0])); assert.match(got[0], /^https?:\/\//); assert.equal(got[1], waText, 'same message as the WhatsApp button'); assert.ok(got[1].includes(got[0])); assert.match(got[2], /@/); assert.match(got[3], /^Booking Confirmed – .+ \| .+ \| FM\d+-JAN-001$/)
  assert.equal((await page.request.get(got[0])).headers()['content-type'], 'application/pdf'); await shot(page, 'b-copy.png')
  if (process.env.STRICT_SHOT) for (const [w, n] of [[1366, 'bd-d'], [876, 'bd-t'], [390, 'bd-m']]) { await page.setViewportSize({ width: w, height: 900 }); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(200); await shot(page, n + '.png') }
  await page.setViewportSize({ width: 1366, height: 900 })
  // the email is copied with its buttons, for Gmail
  await page.evaluate(() => { navigator.clipboard.write = async ([i]) => { window.__html = await (await i.getType('text/html')).text() } }); await page.getByRole('button', { name: 'Copy message: Email message' }).click(); await page.waitForFunction(() => window.__html?.includes('Submit Guest IDs'))
  // seen as the guest gets it, each in its own tab
  const see = page.getByRole('group', { name: 'See it before you send' })
  for (const [n, text] of [['WhatsApp', 'We look forward to hosting you'], ['Email', 'Greetings from Basera Stay']]) {
    const [tab] = await Promise.all([page.waitForEvent('popup'), see.getByRole('link', { name: n }).click()]); await tab.getByText(text).waitFor()
    assert.ok(await tab.locator(`a[href="${got[0]}"]`).count(), n + ': PDF link'); assert.equal(await tab.locator('a[href*="google.com/maps"]').count(), 1, n + ': location link'); assert.ok(await tab.locator('a[href*="/guest-id/"]').count(), n + ': ID link')
    if (n === 'Email') { await tab.getByText(got[3]).waitFor(); assert.ok(await tab.locator('img').evaluate(i => i.complete && i.naturalWidth > 0), 'logo shows') } else assert.equal(await tab.getByText('*Booking').count(), 0, 'bold, not stars')
    for (const [w, k] of [[1000, 'd'], [390, 'm']]) { await tab.setViewportSize({ width: w, height: 900 }); assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n} fits ${w}`); if (process.env.STRICT_SHOT) await tab.screenshot({ path: `${process.env.STRICT_SHOT}/see-${n}-${k}.png`, fullPage: true }) }
    await tab.close()
  }
  await page.getByText('has no exact Google Maps link').waitFor(); assert.match(await page.getByLabel('Location link', { exact: true }).inputValue(), /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/)
  assert.match(await see.getByRole('link', { name: 'PDF' }).getAttribute('href'), /\/pdf$/)
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(300); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'fits a phone'); await shot(page, 'b-copy-m.png'); await page.setViewportSize({ width: 1366, height: 900 })
  const wa = decodeURIComponent(await page.getByRole('link', { name: 'Send on WhatsApp' }).getAttribute('href'))
  assert.match(wa, /^https:\/\/wa\.me\/919876543210\?text=/); assert.match(wa, /₹14,000/); assert.ok(!wa.includes('123456789012'))
  // the PDF: the guest's own chat opens with its link, the file is saved to be added there; the same for the other number
  for (const [n, to] of [['Share PDF on WhatsApp', '919876543210'], ['PDF to 98111 11111', '919811111111']]) {
    const link = page.getByRole('link', { name: n }), href = new URL(await link.getAttribute('href')); assert.equal(href.origin + href.pathname, `https://wa.me/${to}`); assert.ok(href.searchParams.get('text').includes(got[0]))
    const [file, chat] = await Promise.all([page.waitForEvent('download'), page.waitForEvent('popup'), link.click()]); assert.match(file.suggestedFilename(), /^Basera-Booking-.*\.pdf$/); assert.equal((await import('node:fs')).readFileSync(await file.path()).subarray(0, 5).toString(), '%PDF-'); await chat.close()
  }
  await page.getByText(/The chat with 98111 11111 is open with the PDF link/).waitFor(); await shot(page, 'b-share.png')
  // the guest pays the rest later
  const pays = page.getByRole('region', { name: 'Payments' }); await pays.getByText('₹14,000').waitFor(); await pays.getByLabel('Amount received (₹)').fill('15000'); await pays.getByRole('button', { name: 'Add payment' }).click(); await pays.getByText('Only ₹14,000 is left to pay.').waitFor()
  await pays.getByLabel('Amount received (₹)').fill('4000'); await pays.getByRole('button', { name: 'Add payment' }).click(); await pays.getByText('₹10,000').nth(1).waitFor(); assert.equal(await pays.getByLabel('Amount received (₹)').inputValue(), '10000')
  assert.match(await pays.getByRole('list').innerText(), /Token[\s\S]*₹5,000[\s\S]*Cash[\s\S]*₹1,000[\s\S]*UPI[\s\S]*added by E2E Admin[\s\S]*₹4,000/); await shot(page, 'b-pay.png')
  await pays.getByRole('button', { name: 'Remove payment of ₹4,000' }).click(); await page.getByRole('dialog', { name: 'Remove this payment?' }).getByRole('button', { name: 'Remove payment' }).click(); await pays.getByText('₹14,000').waitFor()
  // the guest takes the bonfire on the evening: Edit → Add to bill
  await page.getByRole('button', { name: 'Edit', exact: true }).click(); await page.getByRole('checkbox', { name: 'Add to bill: Bonfire' }).check(); await page.getByRole('button', { name: 'Save booking' }).click()
  await pays.getByText('Final amount ₹20,000 + extra amenities ₹1,500 (Bonfire)').waitFor(); await pays.getByText('₹15,500').waitFor(); await shot(page, 'b-paid-extras.png')
  await page.getByRole('button', { name: 'Edit', exact: true }).click(); const again = page.getByRole('checkbox', { name: 'Add to bill: Bonfire' }); assert.ok(await again.isChecked()); await again.uncheck(); await page.getByRole('button', { name: 'Save booking' }).click(); await pays.getByText('₹14,000').waitFor()
  const idLink = await page.getByLabel('Guest ID link', { exact: true }).inputValue()
  assert.ok(idLink.startsWith(BASE + '/guest-id/')); assert.ok(wa.includes(idLink))
  const pdf = await fetch(/https?:\S+\/pdf\/[\w-]+/.exec(wa)[0])
  assert.equal(pdf.status, 200); assert.equal(pdf.headers.get('content-type'), 'application/pdf')

  // the night is booked on the website, shown in the admin calendar, and a second booking on it is warned about
  const nights = async () => (await (await fetch(`${BASE}/api/content`)).json()).properties[0].bookedDates
  assert.deepEqual(await nights(), ['2035-01-10'])
  await page.locator('nav.adm-tabs button', { hasText: 'Properties & Availability' }).click()
  await page.getByRole('button', { name: /edit property/i }).first().click()
  const line = page.getByRole('list', { name: 'Booked and blocked dates' }).getByRole('listitem').filter({ hasText: 'Asha Verma' })
  assert.match(await line.innerText(), /10 Jan 2035 to 11 Jan 2035[\s\S]*1 night[\s\S]*FM\d+-JAN-001[\s\S]*Added by E2E Admin/); await shot(page, 'b-calendar.png')
  // booked night → warning → open on the website → booked again
  const jan = page.getByRole('region', { name: 'Availability calendar' }).getByRole('button', { name: /^10 Jan 2035/ })
  const later = page.getByRole('region', { name: 'Availability calendar' }).getByRole('button', { name: 'Month after' })
  for (let i = 0; i < 120 && !(await jan.count()); i++) await later.evaluate(b => b.click())
  const pop = page.getByRole('dialog', { name: 'This date is already booked' })
  await page.getByRole('button', { name: 'Block these dates' }).click(); await page.getByText('Choose the From date first.').waitFor()
  await page.getByLabel('From', { exact: true }).fill('2035-02-05'); await page.getByLabel('To', { exact: true }).fill('2035-02-01')
  await page.getByRole('button', { name: 'Make available' }).click(); await page.getByText('The To date cannot be before the From date.').waitFor(); await shot(page, 'b-range.png')
  await page.getByLabel('From', { exact: true }).fill(''); await page.getByLabel('To', { exact: true }).fill('')
  await jan.click(); assert.match(await pop.innerText(), /10 Jan 2035[\s\S]*Asha Verma \(FM\d+-JAN-001\)[\s\S]*double booking/)
  assert.ok(await pop.getByRole('button', { name: 'Keep booked' }).evaluate(e => e === document.activeElement), 'the safe answer has the focus')
  if (process.env.STRICT_SHOT) { await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'pop.png') }); await page.setViewportSize({ width: 375, height: 700 }); await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'pop-m.png') }); await page.setViewportSize({ width: 1366, height: 768 }) }
  await pop.getByRole('button', { name: 'Keep booked' }).click(); await pop.waitFor({ state: 'detached' }); assert.deepEqual(await nights(), ['2035-01-10'])
  await jan.click(); await pop.waitFor(); await page.keyboard.press('Escape'); await pop.waitFor({ state: 'detached' })
  await jan.click(); await pop.waitFor(); await page.mouse.click(5, 5); await pop.waitFor({ state: 'detached' }); assert.deepEqual(await nights(), ['2035-01-10'])
  await jan.click(); await pop.getByRole('button', { name: 'Open this date' }).click()
  const chip = page.getByRole('button', { name: 'Remove 10/01/2035: show it as booked again' })
  await chip.waitFor(); assert.deepEqual(await nights(), []); await shot(page, 'b-opened.png')
  await jan.click(); await chip.waitFor({ state: 'detached' }); assert.deepEqual(await nights(), ['2035-01-10'], 'clicking the day again closes it')
  await jan.click(); await pop.getByRole('button', { name: 'Open this date' }).click(); await chip.waitFor()
  await chip.click(); await chip.waitFor({ state: 'detached' }); assert.deepEqual(await nights(), ['2035-01-10'], 'removed from the booking line')
  // the property has it too, and saving another edit is not mistaken for "changed elsewhere"
  const wifi = page.getByRole('region', { name: 'Wi-Fi' }); assert.equal(await wifi.getByLabel('Wi-Fi password').inputValue(), 'CHANGED-IN-BOOKING')
  await wifi.getByLabel('Wi-Fi name').fill('E2E-NET-2'); await page.locator('button.hb-save').click(); await page.getByText('Saved ✓').first().waitFor()
  assert.deepEqual((await api.content()).properties.slice(0, 1).map(p => [p.wifiName, p.wifiPassword])[0], ['E2E-NET-2', 'CHANGED-IN-BOOKING'])
  if (process.env.STRICT_SHOT) { await wifi.scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'wifi-care.png') }) }
  await page.getByRole('button', { name: 'All properties' }).click(); await page.getByText('1 upcoming date booked').waitFor()
  await page.locator('nav.adm-tabs button', { hasText: 'Bookings' }).click()
  await page.getByRole('button', { name: '+ New booking' }).click()
  await page.getByLabel('Property name and code *').selectOption(p0.id)
  assert.equal(await f('Wi-Fi password *').inputValue(), 'CHANGED-IN-BOOKING', 'the next booking starts with the last change'); assert.equal(await f('Time for extra amenity 1').inputValue(), '7 PM to 12 AM', 'amenities too')
  assert.equal(await f('Property rule 3').inputValue(), 'Kept for next time', 'ticked: kept'); assert.equal(await f('Fixed rule 5').count(), 0, 'not ticked: only that booking')
  await f('Check-in date *').fill('2035-01-11'); await f('Check-out date *').fill('2035-01-12')
  assert.equal(await page.getByText(/Already booked/).count(), 0, 'same-day turnover is fine')
  await f('Check-in date *').fill('2035-01-09'); await page.getByText(/Already booked: FM\d+-JAN-001, Asha Verma/).waitFor()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click(); await page.locator('dialog.ask').getByRole('button', { name: 'Leave' }).click(); await page.getByText('Asha Verma').click()

  const guest = await newPage(MOBILE)
  await guest.goto(idLink)
  await guest.getByText('0 of 3 IDs received').waitFor()
  assert.equal(await guest.locator('meta[name=robots]').getAttribute('content'), 'noindex, nofollow')
  assert.ok(!/Asha|20,000|E2E-/.test(await guest.locator('main').innerText()))
  await guest.getByLabel(/Full name/).fill('Ravi Guest')
  await guest.getByLabel('Front of ID', { exact: true }).setInputFiles('public/icon-512.png')
  await guest.getByRole('checkbox').check()
  assert.ok(await guest.getByLabel('Mobile number *').evaluate(e => e.required)); assert.ok(!(await guest.getByLabel('Email (optional)').evaluate(e => e.required)))
  await guest.getByLabel('Mobile number *').fill('12345'); await guest.getByRole('button', { name: 'Submit ID' }).click(); await guest.getByRole('alert').filter({ hasText: 'valid mobile number' }).waitFor()
  await guest.getByLabel('Mobile number *').fill('99999 12345'); await guest.getByLabel('Email (optional)').fill('Ravi.G@example.test')
  await guest.getByAltText('Front of ID preview').waitFor(); await shot(guest, 'b-guest.png')
  assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on a phone')
  await guest.getByRole('button', { name: 'Submit ID' }).click()
  await guest.getByText('Thank you, Ravi Guest').waitFor(); await guest.getByText('1 of 3 IDs received').waitFor()

  await page.getByRole('button', { name: 'Refresh' }).click()
  assert.equal(await page.getByRole('link', { name: '99999 12345' }).getAttribute('href'), 'tel:9999912345'); assert.ok(await page.getByRole('link', { name: 'ravi.g@example.test' }).isVisible())
  const img = page.getByAltText("front of Ravi Guest's ID"); await img.scrollIntoViewIfNeeded(); await img.waitFor()
  await page.waitForFunction(e => e.complete && e.naturalWidth > 0, await img.elementHandle())
  await shot(page, 'b-detail.png')
  await page.getByText(/deleted automatically 30 days after check-out \(10 Feb 2035\)/).waitFor()
  // with Google Drive: first waiting, then in the folder of the booking
  const folder = 'https://drive.google.com/drive/folders/F1'
  const asDrive = async (drive, id) => { await page.route(/\/admin\/bookings\/[a-f0-9]{24}$/, async r => { const x = await r.fetch(), j = await x.json(); j.data.drive = drive; j.data.guestIds.forEach(g => Object.assign(g, id)); await r.fulfill({ response: x, json: j }) }); await page.getByRole('button', { name: 'Refresh' }).click() }
  await asDrive({ folder: '', name: 'FM001-JAN-001 _Asha', problem: 'The Google Drive folder is open to anyone with the link.' }, {})
  await page.getByText(/safe here, but not in Google Drive yet.*open to anyone/).waitFor(); assert.equal(await img.count(), 1); await shot(page, 'b-drive-wait.png')
  await page.unroute(/\/admin\/bookings\/[a-f0-9]{24}$/)
  // in Drive: the photo still shows here, with a link to the one in Drive
  const drive = { front: 'https://drive.google.com/file/d/A/view', back: 'https://drive.google.com/file/d/B/view' }
  await asDrive({ folder, name: 'FM001-JAN-001 _Asha', problem: '' }, { front: drive.front }); await page.getByRole('link', { name: "front of Ravi Guest's ID in Google Drive" }).waitFor(); await page.waitForFunction(e => e.complete && e.naturalWidth > 0, await img.elementHandle()); assert.ok(await img.evaluate(e => e.getBoundingClientRect().height <= e.parentElement.getBoundingClientRect().height), 'the whole ID is seen'); await img.scrollIntoViewIfNeeded(); process.env.STRICT_SHOT && await page.getByRole('region', { name: /^Guest IDs/ }).screenshot({ path: path.join(process.env.STRICT_SHOT, 'b-drive-seen.png') }).catch(() => {})
  await page.unroute(/\/admin\/bookings\/[a-f0-9]{24}$/)
  // an older ID that is only in Drive (and this browser cannot load it from there): a tile that opens it, no broken picture
  await asDrive({ folder, name: 'FM001-JAN-001 _Asha', problem: '' }, { hasPhotos: false, hasBack: false, ...drive }); await page.getByText('This photo is in Google Drive. Tap to open it.').nth(1).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Open Drive folder' }).getAttribute('href'), folder); assert.equal(await img.count(), 0)
  assert.equal(await page.getByRole('link', { name: "back of Ravi Guest's ID in Google Drive" }).getAttribute('target'), '_blank')
  await page.getByText(/in the folder “FM001-JAN-001 _Asha”. The folder is deleted automatically 30 days after check-out/).waitFor(); await shot(page, 'b-drive.png')
  await page.unroute(/\/admin\/bookings\/[a-f0-9]{24}$/)
  // after the photos are gone: the name stays, no broken pictures
  await page.route(/\/admin\/bookings\/[a-f0-9]{24}$/, async r => { const x = await r.fetch(), j = await x.json(); j.data.guestIds.forEach(g => Object.assign(g, { hasPhotos: false, hasBack: false })); await r.fulfill({ response: x, json: j }) })
  await page.getByRole('button', { name: 'Refresh' }).click()
  await page.getByText('Photos deleted automatically after the stay.').waitFor()
  assert.equal(await img.count(), 0); assert.ok(await page.getByText('Ravi Guest').isVisible()); await shot(page, 'b-purged.png')
  await page.unroute(/\/admin\/bookings\/[a-f0-9]{24}$/)

  await page.getByRole('button', { name: 'Cancel booking' }).click(); await page.getByRole('dialog', { name: 'Cancel this booking?' }).getByRole('button', { name: 'Cancel booking' }).click(); await page.getByText('cancelled', { exact: true }).waitFor()
  assert.deepEqual(await nights(), [], 'cancelling frees the date')
  await guest.reload(); await guest.getByText('This link is not valid any more').waitFor()
  await page.getByRole('button', { name: '← All bookings' }).click(); await page.getByText('No future bookings yet.').waitFor(); await page.getByRole('group', { name: 'Properties' }).getByRole('button', { name: new RegExp(p0.code) }).click(); await page.getByRole('button', { name: /^Cancelled and no-show/ }).click(); await page.getByRole('list', { name: /^Cancelled and no-show/ }).getByText('Asha Verma').waitFor(); await page.getByLabel('Search bookings').fill('asha'); await page.getByRole('group', { name: 'Bookings found' }).getByText('Asha Verma').waitFor(); await shot(page, 'b-list.png')
  assert.deepEqual(page.errors, []); assert.deepEqual(guest.errors, [])
})
