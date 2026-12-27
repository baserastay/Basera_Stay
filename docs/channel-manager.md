# Channel Manager: plan and state (26 December 2026)

Goal: one inventory in Basera. A booking or closed date anywhere closes it everywhere else, without a paid channel manager.

## The short answer

Without a paid channel manager, the only supported way for MakeMyTrip, Booking.com, Agoda and Airbnb is their **calendar link (iCal)**. It works in all 20 directions but **is not real time**: Basera reads every 5 minutes, the sites read Basera when they choose (Airbnb about every 3 hours). A double booking stays possible in between. Basera shows it as a red warning; it cannot prevent it.

## The ten questions

Checked = read on the site's own page. Reported = from other sources; confirm with the site.

| | MakeMyTrip | Booking.com | Agoda | Airbnb |
|---|---|---|---|---|
| Direct API for one owner | Not published. Reported: token for the channel manager you select | No (checked). New providers are paused too | No, for channel manager partners (checked) | Reported: no new API requests |
| How to get access | Ask your MakeMyTrip account manager | Only through an existing provider | Partner programme, survey and pilot with 2-3 live properties (checked) | Airbnb chooses partners |
| Calendar out (we read it) | Yes, tested with the real FM001 link | Yes, tested with the real FM001 link | Reported: yes | Yes (checked) |
| Calendar in (it reads ours) | Yes: read our FM001 link on 26 Dec 2026 | Yes: read our FM001 link on 26 Dec 2026 | Reported: yes | Yes (checked) |
| Limit of the calendar | Closed nights only | Reported: one unit per room type, 20 room types at most | Reported: one room per room type, not every account | One listing = one room |
| How often it reads ours | Not known | Reported: up to about 2 hours | Reported: several times a day | About every 3 hours (checked) |
| Tells us about bookings at once (webhook) | Not with a calendar | Not with a calendar | None described in its API pages | Not with a calendar |

**Only an API can do:** guest name, phone and price; number of free rooms; prices; updates within seconds; certain cancellations.
**A calendar can do:** closed and open dates.

Sources: [Booking.com connectivity](https://connect.booking.com/), [Booking.com calendar help](https://partner.booking.com/en-us/help/rates-availability/extranet-calendar/syncing-your-bookingcom-calendar-third-party-calendars), [Agoda API](https://developer.agoda.com/supply/docs/introduction), [Agoda certification](https://developer.agoda.com/supply/docs/certification), [Agoda calendar help](https://partnerhub.agoda.com/how-do-i-connect-my-agoda-calendar-with-other-websites/), [Airbnb calendar help](https://www.airbnb.com/help/article/99), [Airbnb API access, third party](https://repull.dev/airbnb-api-access), [MakeMyTrip token, third party](https://docs.channex.io/channel-api-examples/make-my-trip).

## Architecture

```
MakeMyTrip  Booking.com  Agoda  Airbnb        Admin panel (offline bookings, blocked dates)
      \         |          |      /                     |
   adapter per way (channel.ical / .mytravaly / .channex)
                     |                                  |
            bookings + platform_bookings + dates blocked by hand      <- the only truth
                     |
       free rooms, worked out again each time (never added up or down)
                     |
        sync_logs (saved with the booking) -> job queue -> every other connected site
```

Five parties need 5 connections, not 20: each site talks only to Basera.

## Where each part of the request stands

| Part | State | Where |
|---|---|---|
| 20 directions | Done with calendars; one test walks through all 20 | `server/tests/channels.test.js` |
| Offline booking, block by hand, cancel, change | Done | `booking.*`, `platform.js`, `channel.log.js` |
| Dates closed by hand on a site | Done for all four. Airbnb's own settings (advance notice, preparation time, short gaps) are left out | `closedThere`, `airbnbSetting` |
| No duplicates, no loops | Done: outside booking ID, remembered calendars we served, one row per message | `channel.sync.js` |
| Two bookings at one moment | Done: a lock per property; both are kept and shown | `lockDates`, `conflicts` |
| Retry, errors, WhatsApp to the owner | Done | `background.js` |
| Keys and links encrypted, never sent to the browser | Done | `secretBox.js` |
| Rooms per night: total, booked by site, blocked, free | Counted on the server; not shown in the panel (removed on request) | `GET /admin/channels/inventory/:propertyId` |
| Test, sync now, try again, last and next read, calendar | Done | `ChannelPanel.tsx` |
| Several rooms of one type | Counted in Basera. Airbnb: one listing = one room. Booking.com, Agoda: calendar not offered | |
| Direct APIs of the four sites | **Not possible now**, see above. Nothing is faked | |
| Paying and booking on the website itself | **Does not exist yet**: guests send an enquiry and the admin saves the booking. From then on it syncs | |

## Tables

`channel_links` (one per property or room, site and account), `channel_accounts` (encrypted keys), `channel_sites` (own platforms), `sync_logs` (every update, 180 days), `platform_bookings` (bookings from the sites, with `extProvider`, `extId`), `channel_hidden` (platforms taken off the list of one property). New in this phase: `channel_links."triedAt"`. Created by themselves at start (`server/src/config/db.js`); nothing is deleted.

## Rules worth knowing

- The panel shows a picture of what is connected. A click on a platform shows both links: ours for the site, and the one from the site. Only an admin can see the site's link.
- Removing a platform removes its links on that property. Bookings stay.
- One property can have several accounts at the same site (for example two MakeMyTrip logins), each with its own two calendar links (`channel_links.account`, `"accountName"`; the first one has an empty account). A booking of one account closes the dates in the other. The same night sold in both is a double booking. The same link cannot be used for two accounts. Not for MyTravaly and Channex.
- New closed dates are taken over at the next read (5 minutes). Dates that open again are believed after two full looks, 15 minutes apart, so a hiccup of a site cannot free a sold night.
- A closed stretch of more than 30 nights is not taken as a booking. The panel shows it.
- A run on Airbnb that includes today and is up to 8 nights long is taken as its advance notice setting. Close such dates in Basera instead.
- Block dates in Basera whenever you can: that reaches every site in one step.

## Phases

1. Central inventory, calendars, log, retry: live since 26 December 2026.
2. Live since 26 December 2026: Airbnb dates closed by hand, 5 minute reading, rooms per night, test and retry buttons, calendar in the panel.
3. Owner: Basera's link is added on MakeMyTrip and Booking.com for FM001 (done). Still to do: get the Agoda and Airbnb links, enter the real bookings in the live panel.
4. Only if MakeMyTrip agrees in writing and gives its documents: an own adapter beside `channel.mytravaly.js`.
5. Optional: booking and paying on the website.

## Testing and going live

Tests: `server/tests/channels.test.js` (stand-in sites), `tests/e2e/channels.test.mjs` (panel). Deploy: build in a new folder, try it on a copy of the live database, back up, swap folders, keep the old one for going back.
