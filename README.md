# Pit Stop

Toilets drivers can actually stop at. A web app you install on your phone from a link: it shows supermarkets, motorway services, forecourts, McDonald's and public toilets on a full UK street map, and in **Drive mode** it chimes and speaks when a good stop is coming up on your route.

## What's in it

| | |
|---|---|
| **🚗 / 🚶 switch** | Driving: stops with easy parking, drive times, Drive-mode alerts and airports. Walking: nearest toilets on foot ranked by walking distance, walking times and walking directions. Remembered on the phone. |
| **Units** | Miles and feet by default (UK); kilometres and metres as a setting under Filters. |
| **Nearby stops strip** | In Drive mode, the nearest 3–5 good stops under the top bar, each with an arrow pointing where it is relative to your direction of travel. Tap one for details. |
| **Opening hours** | Reads OpenStreetMap and council-style hours (`hours.js`): "Open now / Closed now, opens 06:00", closed places sink in lists and never trigger alerts, "Open now" filter. Vague hours are left as unknown. |
| **Directions** | Google Maps, Waze or Apple Maps (iPhone), chosen under Filters; the alert's Navigate button uses it. |
| **Share & save** | Share a stop (the link opens straight on it); save favourite stops, listed first when nearby. |
| **Shortcuts** | Long-press the home-screen icon: Need a loo, Drive mode, Airports (`?go=now|drive|airports`). |
| **About & privacy** | What stays on the phone, what is sent, data sources and a disclaimer. |
| **Go buttons** | Every stop in a list has a Go button that opens directions straight away in your chosen navigation app. |
| **🏁 My route** | Type or say where you are going: only the toilets and charging hubs on the way are shown, with the extra minutes each adds. The services it uses are free, for light use; set your own under `trip` in `config.js` before a public launch. |
| **▶ Start journey** | Spoken turns to the driver's own destination. Good stops are offered one to six minutes ahead: "yes" adds the stop and carries on afterwards, "carry on" ignores it. No live traffic; the app must stay on the screen. |
| **☕ Take a break** | One stop with everything, closest first. Electric: a charger with a toilet and food within about five minutes' walk. Hybrid, petrol and diesel: parking with a toilet and food, and fuel close by if wanted. Places to eat are looked up live from OpenStreetMap (Overpass). Also by voice ("I need a break"), on a route and during a journey. |
| **Need a loo** | The 6 nearest stops, closest first. Places that are closed, or may have no toilet, are listed separately. |
| **Drive mode** | Follows your GPS, keeps the screen on and alerts you (banner, chime, voice) about stops 200 m to 2 km ahead. It only alerts for places that almost always have toilets: supermarkets, services, public toilets and drive-thrus. Not forecourts. |
| **Airports** | All six London airports: drop-off charges, the driver waiting area (with driver-confirmed toilet info) and the best nearby stops with free parking. |
| **Check** | Drivers confirm places near them: ✓ Toilet works / ✗ No toilet / ? Not sure, plus *Add a place* and *Send feedback*. Opens automatically for people arriving from a shared link (`?from=whatsapp`). |
| **EV charging hubs** | 1,368 public sites (59 of them for Teslas only, offered only if you set your car to Tesla): hubs with 3+ chargers at 50 kW+, plus McDonald's with one or two (shown in their own list, nearest first) (Open Charge Map, Apr 2026), named by network (Gridserve, Gridserve Electric Highway, InstaVolt, Osprey, Ionity, BP Pulse, Tesla open to all…). Turn on *⚡ I drive an electric car* (Filters or the welcome card) for a **⚡ Charge** button: the best hub nearby with one-tap Navigate, a list with Go buttons, speed (50/100/150 kW+) and network filters, the nearest likely toilet for hubs where it is unknown, and hub alerts in Drive mode. |
| **Tesla sites** | Marked ⛔ Teslas only, ⚠️ needs the Tesla app, or ✓ any car by card. Set *My car* on the Charge screen; hide all Tesla sites, or say you have the Tesla app. *It's Teslas only here* on a site stops it being suggested on that phone and sends a report. |
| **Voice control** | The 🎤 button. Say "Pit Stop, nearest toilet" (or charger, McDonald's, fuel, supermarket), then "next one" or "take me there". Off until tapped. Uses the browser's speech service, so it needs a connection and may send sound to the browser's maker. |
| **Filters** | Stop types, plus must-haves: trusted chains, free, easy parking, open 24 h, accessible. Voice on/off and a voice test. |
| **Test drive** | Replays a real London route with simulated GPS, so you can try the alerts from your sofa. |

## Data (7,538 stops)

- **UK-wide:** ~2,400 large supermarkets (OpenStreetMap, Nov 2026); ~3,500 forecourts from the retailers' official station lists (no prices: they were often out of date); 390 motorway services.
- **London:** 103 McDonald's (OpenStreetMap, 2024); council toilets, Community Toilet Scheme venues, TfL stations and pubs from the open-source Toilets4London project (2020–2022).
- **Airports:** 2026 news coverage of drop-off charges, plus first-hand reports from drivers.

Supermarket and forecourt toilets are typical for those places but not checked at each site. Driver reports in `data/reports.json` override the data: `"toilet": false` hides a stop, `"toilet": true` marks it driver-verified.

## Drivers' reports

Reports are queued on each phone and sent to a Google Form whose answers land in a Google Sheet. Set the form in `config.js`:

```js
reportForm: { action: 'https://docs.google.com/forms/d/e/<FORM_ID>/formResponse', field: 'entry.<NUMBER>' }
```

Each report is one line of JSON (`type`: `check`, `add` or `feedback`) plus an anonymous random phone id. To apply them, download the sheet as CSV and run:

```
python3 -I tools/apply_reports.py responses.csv data/reports.json
```

A place is verified when 2+ different phones say the toilet works, and hidden when 2+ say there is none. Hand-written entries in `reports.json` are always kept. New places and feedback are printed for review.

## Usage numbers

With the daily check-in switched on (default; it can be turned off under About & privacy), each phone sends one anonymous row a day: a random code, the day, rough area (0.1°), platform, installed or not, mode, and counts of features used. No names, contact details or exact locations. Summarise them from the same sheet CSV:

```
python3 -I tools/usage_report.py responses.csv data/stops.json
```

## Releasing a change

Bump the `?v=` number on the scripts in `index.html` and the `VERSION` and `?v=` entries in `sw.js` together, so phones never mix old and new files.

## Files

```
index.html            app screen and styles
app.js                all app logic (no build step)
airports.js           airport details
data/stops.json       the 7,538 stops
data/demo-routes.json test-drive routes
data/ev.json          EV charging hubs (tools/build_ev.py)
data/reports.json     driver reports that override the data
config.js             where reports are sent
manifest.webmanifest  makes it installable
sw.js                 keeps the app working with a weak signal
icons/                app icons
```

## Hosting

The app is plain files. Put the folder on any HTTPS host and open the link on your phone. HTTPS is required for GPS.

- **GitHub Pages (free):** create a repository, upload these files, then Settings → Pages → Deploy from branch `main`, folder `/ (root)`. The app appears at `https://<your-username>.github.io/<repo>/`.
- **Netlify Drop (free):** drag this folder onto https://app.netlify.com/drop.

The map uses OpenFreeMap (free, no API key) and MapLibre GL from unpkg.

## Installing on your phone

- **Android (Chrome):** open the link, then tap the ⤓ button at the top, or menu → *Install app*.
- **iPhone (Safari):** open the link, tap *Share* → *Add to Home Screen*.

Allow location when asked. Turn on **Drive mode** before you set off so the voice alerts can play.

## Next steps

1. Live database so confirmations show for everyone instantly (today they go through the Google Sheet).
2. Red-route "no stopping" warnings in London (TfL open data).
3. More chains UK-wide (McDonald's, Costa, IKEA) and Sainsbury's/Shell forecourts.
4. Android app with a floating button over the Uber Driver app.
