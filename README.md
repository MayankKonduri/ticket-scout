# Ticket Scout

A Windows desktop app that finds the cheapest adult movie tickets near a zip code.

1. Fandango supplies the list of movies, posters, language versions (for example Jailer 2 in Telugu or Tamil), and the theaters nearest the zip code.
2. For the closest theaters (6 by default), the app reads the schedule and the ticket price on each theater chain's own website, for every showtime over the next 7 days.
3. It shows the adult price before tax and online fees, with a link to that exact showtime on the theater's site.

## Where each price comes from

| Chain | Schedule | Price |
|---|---|---|
| Cinemark | `cinemark.com/papi/theaters/{id}/showtimes` | Seat-map page of the showtime: ticket name, price before tax, tax rate |
| AMC | Theater showtimes page | Showtime page: price before tax, AMC fee, tax |
| Regal | `regmovies.com/api/getShowtimes` | `regmovies.com/api/getTicketsForSession`: price with tax and the tax amount. The app subtracts the tax. Members-only tickets are skipped. |
| Other chains | Fandango | Fandango seat page. This price includes sales tax and is marked in the results. |

Each site gets one hidden browser tab. Requests wait for each other: Cinemark gets one page every 3 seconds, because it refuses more than about 20 a minute. A search over 6 theaters takes about 2 to 5 minutes.

If a site shows a "verify you are human" check that does not clear by itself, the app shows that site's window so you can complete it. The app does not click it.

## Run and build

```bash
npm install
npm start                      # run from source
npm run selftest -- --zip=90045 --movie="Jailer 2" --lang=Telugu   # one search, printed to the console
npm run icon                   # redraw build/icon.png and build/icon.ico
npm run pack                   # build dist/Ticket Scout-win32-x64/Ticket Scout.exe
```

Settings and the last movie lists are saved in `%APPDATA%\Ticket Scout\ticket-scout.json`. Movie lists are kept for 3 hours.

`tools/probe.js` loads one site in a hidden window and tries one request. Use it when a chain starts to answer with errors. In Git Bash, set `MSYS_NO_PATHCONV=1` first, or Git Bash changes paths such as `/showtimes/1` into Windows file paths.

## Limits

- The sites can change their pages at any time. If a chain stops working, its theaters fall back to Fandango prices, and the results say so.
- Prices exclude memberships and rewards (AMC Stubs, Cinemark Movie Club, Regal Rewards).
- AMC's `robots.txt` asks crawlers not to fetch showtime pages. The app only reads them when you start a search, one page at a time.
