// Leads tab: website form and visitors, adding, follow-ups, categories, files, dashboard, phone.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { BASE, MOBILE, newPage, uiLogin, closeBrowser, adminApi, isoDay } from './helpers.mjs'

after(closeBrowser)
const L = '/api/v1/admin/leads'
const shot = async (page, name) => { if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, name), fullPage: true }) }
const openLeads = page => page.locator('nav.adm-tabs button', { hasText: 'Leads' }).first().click()
const section = (page, n) => page.getByRole('group', { name: 'Lead sections' }).getByRole('button', { name: n }).click()
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)

test('a visitor from an Instagram ad who sends the form is an Instagram lead; others stay visitors', async () => {
  const api = await adminApi(), page = await newPage(); page.setDefaultTimeout(15000)
  const said = () => page.waitForResponse(r => r.url().endsWith('/api/v1/visits') && r.status() === 204)
  let w = said(); await page.goto(`${BASE}/contact?utm_source=instagram&utm_campaign=Pool%20Reel`); await w
  await page.evaluate(async () => { const visit = sessionStorage.getItem('fs_visit'); await fetch('/api/v1/enquiries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Insta Guest', phone: '9876500001', source: 'contact', message: 'Pool party for 12', visit }) }) })
  const [l] = (await api.get(`${L}?source=instagram`)).body.data; assert.equal(l.name, 'Insta Guest'); assert.equal(l.campaign, 'Pool Reel')
  const other = await newPage(); w = other.waitForResponse(r => r.url().endsWith('/api/v1/visits')); const p = (await api.content()).properties[0]
  await other.goto(`${BASE}/property/${p.id}`); await w
  await other.evaluate(() => { const a = document.createElement('a'); a.href = 'tel:+911'; a.onclick = e => e.preventDefault(); document.body.append(a); a.click() }); await other.waitForTimeout(600)
  const v = (await api.get(`${L}/visits?category=clicked`)).body.data; assert.equal(v.length, 1); assert.equal(v[0].clicked, 'call'); assert.equal(v[0].pages.length, 1)
  assert.deepEqual(page.errors, []); assert.deepEqual(other.errors, [])
})

test('leads: add, follow up, move, close, import, delete', async () => {
  const api = await adminApi(), page = await newPage(); page.setDefaultTimeout(8000); await uiLogin(page); await openLeads(page)
  await section(page, 'WhatsApp Ads'); await page.getByText('No leads yet.', { exact: false }).waitFor()
  for (const c of ['New Leads', 'Requirement Received', 'Site Visit / Property Visit Scheduled', 'Booking Confirmed', 'Future Follow-Up']) await page.getByRole('group', { name: 'Lead status' }).getByRole('button', { name: c }).waitFor()
  const dlg = page.locator('dialog.pfd'), card = n => page.getByRole('article', { name: `Lead ${n}` })
  await page.getByRole('button', { name: '+ Add lead' }).click(); await dlg.getByRole('button', { name: 'Add lead' }).click(); await dlg.getByRole('alert').getByText('Enter the lead name').waitFor()
  await dlg.getByLabel('Lead name').fill('Riya Sharma'); await dlg.getByLabel('Contact number').fill('+91 98765 43210'); await dlg.getByLabel('Customer budget').fill('₹40,000 a night'); await dlg.getByLabel('Campaign name').fill('Diwali Pool'); await dlg.getByLabel('Assigned sales executive').fill('Neha'); await dlg.getByLabel('Customer requirements').fill('Birthday for 20, pool and bonfire'); await shot(page, 'leads-form.png')
  await dlg.getByRole('button', { name: 'Add lead' }).click(); await card('Riya Sharma').getByText('Follow-up: Today').waitFor()
  // the same number again: asked first
  await page.getByRole('button', { name: '+ Add lead' }).click(); await dlg.getByLabel('Lead name').fill('Twin'); await dlg.getByLabel('Contact number').fill('9876543210'); await dlg.getByRole('button', { name: 'Add lead' }).click(); await page.getByText('Riya Sharma is already in WhatsApp Ads').waitFor(); await page.getByRole('button', { name: 'Go back' }).click(); await dlg.getByRole('button', { name: 'Cancel' }).click(); await page.locator('dialog.ask').getByRole('button', { name: 'Close' }).click(); await dlg.waitFor({ state: 'detached' })
  // follow-up: a next date is needed
  await card('Riya Sharma').getByRole('button', { name: 'Add follow-up' }).click(); await dlg.getByLabel('What was said').fill('Wants to see it on Sunday'); await dlg.getByRole('button', { name: 'Save follow-up' }).click(); await dlg.getByRole('alert').getByText('Choose the next follow-up date', { exact: false }).waitFor()
  await dlg.getByLabel('Lead status now').selectOption('site_visit'); await dlg.getByRole('button', { name: 'In 3 days' }).click(); await shot(page, 'leads-follow.png'); await dlg.getByRole('button', { name: 'Save follow-up' }).click(); await card('Riya Sharma').getByText('Wants to see it on Sunday').waitFor()
  await page.getByRole('group', { name: 'Lead status' }).getByRole('button', { name: /^Site Visit.* 1$/ }).click(); await card('Riya Sharma').waitFor()
  await page.getByRole('group', { name: 'Lead status' }).getByRole('button', { name: /^All leads/ }).click()
  await card('Riya Sharma').getByRole('button', { name: 'Details' }).click(); await dlg.getByText('Phone call', { exact: false }).waitFor(); await dlg.getByText('New Leads → Site Visit / Property Visit Scheduled').waitFor(); await shot(page, 'leads-details.png')
  await dlg.getByRole('button', { name: 'Edit' }).click(); await dlg.getByLabel('Location preference').fill('Sohna Road'); await dlg.getByRole('button', { name: 'Save changes' }).click(); await dlg.getByText('Sohna Road').waitFor(); await dlg.getByRole('button', { name: 'Close' }).click()
  // lost needs a reason
  await card('Riya Sharma').getByLabel('Status of Riya Sharma').selectOption('lost'); await page.getByLabel('Reason for lost lead').fill('Booked elsewhere'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await card('Riya Sharma').getByText('Reason: Booked elsewhere').waitFor()
  await card('Riya Sharma').getByLabel('Status of Riya Sharma').selectOption('converted'); await card('Riya Sharma').getByText('Converted', { exact: true }).waitFor()
  // a file, as Excel in India writes it
  await section(page, 'Farmhouse Data Scraping'); await page.getByRole('button', { name: 'Import a file' }).click()
  await dlg.getByLabel('CSV file').setInputFiles({ name: 'owners.csv', mimeType: 'text/csv', buffer: Buffer.from('\ufeffOwner Name,Mobile No,City,Plot size,Date\r\n"Mehta, Anil",+91 98111 22334,Sohna,"2 acres",05/01/2026\r\nRavi,98111 22334,Manesar,,\r\nBad Number,123,Gurgaon,,\r\n') })
  await dlg.getByText('3 leads in owners.csv').waitFor(); await dlg.getByRole('button', { name: 'Farmhouse Owners' }).click(); await shot(page, 'leads-import.png'); await dlg.getByRole('button', { name: 'Import 3 leads' }).click(); await dlg.getByText('2 leads added').waitFor(); await dlg.getByText('1 skipped', { exact: false }).waitFor(); await dlg.getByRole('button', { name: 'Done' }).click()
  const [m] = (await api.get(`${L}?source=scraping&category=owner&search=Mehta`)).body.data; assert.equal(m.name, 'Mehta, Anil'); assert.equal(m.leadDate, '2026-01-05'); assert.equal(m.requirements, 'Plot size: 2 acres'); assert.equal(m.location, 'Sohna')
  await page.getByRole('group', { name: 'Lead status' }).getByRole('button', { name: 'Invalid Contact Details 1' }).click(); await card('Bad Number').waitFor(); await shot(page, 'leads-scraping.png')
  // follow-up lists
  for (const [name, x] of [['Late Hot', { priority: 'hot', nextFollowUp: isoDay(-3) }], ['Google Caller', { source: 'google', tags: ['call_missed'], category: 'follow_up' }]]) assert.equal((await api.post(L, { source: 'whatsapp', category: 'new', name, phone: name === 'Late Hot' ? '9876500011' : '9876500012', ...x })).status, 201)
  await section(page, /^Follow-Ups/); await page.getByRole('group', { name: 'Follow-up lists' }).getByRole('button', { name: /Overdue/ }).click(); await card('Late Hot').getByText('Overdue:', { exact: false }).waitFor(); await page.getByRole('group', { name: 'Follow-up lists' }).getByRole('button', { name: /^1 Overdue/ }).waitFor(); await shot(page, 'leads-queues.png')
  await page.getByRole('group', { name: 'Follow-up lists' }).getByRole('button', { name: /Without Follow-Up/ }).click(); await card('Mehta, Anil').waitFor()
  await section(page, 'Google Ads & Website'); await page.getByRole('group', { name: 'Website Call Leads' }).getByRole('button', { name: /Follow-Up Pending/ }).click(); await card('Google Caller').waitFor(); await page.getByRole('group', { name: 'Website Visitors' }).getByRole('button', { name: /Clicked contact/ }).click(); await page.getByText('Clicked the phone number').waitFor(); await shot(page, 'leads-google.png')
  await section(page, 'Dashboard'); await page.getByText('Sales Executive Performance').waitFor(); await page.getByRole('row', { name: /Neha/ }).getByText('100%').waitFor(); await shot(page, 'leads-dash.png')
  await section(page, 'WhatsApp Ads'); await card('Late Hot').getByRole('button', { name: 'Details' }).click(); await dlg.getByRole('button', { name: 'Delete' }).click(); await page.locator('dialog.ask').getByRole('button', { name: 'Delete' }).click(); await card('Late Hot').waitFor({ state: 'detached' })
  assert.deepEqual(page.errors, [])
})

test('leads on a phone', async () => {
  const page = await newPage(MOBILE); page.setDefaultTimeout(8000); await uiLogin(page); await openLeads(page); await page.getByText('Total Leads Generated').waitFor(); assert.ok(await fits(page)); await shot(page, 'leads-m-dash.png')
  for (const [i, s] of ['WhatsApp Ads', 'Instagram Ads', 'Google Ads & Website', 'Farmhouse Data Scraping', /^Follow-Ups/].entries()) { await section(page, s); await page.waitForTimeout(700); assert.ok(await fits(page), String(s)); await shot(page, `leads-m-${i}.png`) }
  await section(page, 'WhatsApp Ads'); await page.getByRole('button', { name: 'Add follow-up' }).first().click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(300); assert.ok(await fits(page)); if (process.env.STRICT_SHOT) await page.screenshot({ path: path.join(process.env.STRICT_SHOT, 'leads-m-follow.png') })
  assert.deepEqual(page.errors, [])
})
