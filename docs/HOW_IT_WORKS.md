# How Ticket Scout works

The technical details: where each price comes from, how saved showtimes are checked, and the commands for testing and building.
For a short introduction, see the [README](../README.md).

1. Fandango supplies the list of movies, posters, and language versions (for example Jailer 2 in Telugu or Tamil).
2. You pick a version, enter a zip code, and pick dates on a four-week calendar that starts on this week's Sunday. Days that have passed, and days with no showtimes of the movie near the zip code (from Fandango's own date list), are grayed out. The app then lists the 10 closest theaters that show that version on those dates, and you tick the theaters you would go to. It uses Fandango's per-movie list first; when that gives fewer than 10 (it stops near 15 miles in busy cities), it also reads Fandango's full listing, which reaches about 50 miles. The ticked theaters are remembered for that zip code.
3. For the ticked theaters, the app reads the schedule and the ticket price on each theater chain's own website, for every showtime on the picked dates.
4. It shows the adult price before tax and online fees, with a link to that exact showtime on the theater's site.

## Movies with tickets on sale early

Below "Now playing", the home screen lists movies that open later but already sell tickets near the zip code, under "Tickets on sale early". An example is a December opening whose tickets went on sale in October. The "Early tickets" link at the top of "Now playing" jumps there.

- The app reads Fandango's coming-soon list. For each movie, it asks Fandango which dates have showtimes near the zip code.
- A movie is listed only if at least one showtime near the zip code can be bought now. The showtime must have a ticket link and must not be marked expired or not yet on sale, and the theater must sell tickets online. A movie with only a page and no showtime you can buy is left out.
- Each card shows the first date with tickets ("From Dec 17") and the number of days on sale near you.
- When you open one, the calendar opens on the weeks of its first showtimes, with its first 7 days on sale picked.
- The list loads after "Now playing" (about a minute, with progress shown) and is kept for 3 hours.

## Where each price comes from

| Chain | Schedule | Price |
|---|---|---|
| Cinemark | `cinemark.com/papi/theaters/{id}/showtimes` | Seat-map page of the showtime: ticket name, price before tax, tax rate. A D-BOX or XD show that also sells regular seats in the same room gets the regular-seat price. |
| AMC | Theater showtimes page | Showtime page: price before tax, AMC fee, tax |
| Regal | `regmovies.com/api/getShowtimes` | `regmovies.com/api/getTicketsForSession`: price with tax and the tax amount. The app subtracts the tax. Members-only tickets are skipped. |
| Other chains | Fandango | Fandango seat page. This price includes sales tax and is marked in the results. |

If a chain's site refuses a price (Cinemark does this for a while after heavy use), the app uses Fandango's price for that showtime instead. That price includes tax and is marked "from Fandango". The "Open" button still goes to the chain's own site.

## Saved showtimes

Press the bookmark on any showtime to save it. Saved showtimes appear on the home screen and on the Saved screen, with the movie, version, theater, address, time, ticket type and price.

- When the app opens, and every 30 minutes while it is open, each saved showtime is checked again on the chain's site:
  - Cinemark: the schedule and seat-map page give the seats left and the price.
  - AMC: the theater page says if the showtime is still listed or sold out; the showtime page gives the price; Fandango's seat page gives the seats left.
  - Regal: the schedule says if the showtime is still on sale; the ticket list gives the price; Fandango's seat page gives the seats left.
- Each one shows: available (with seats left), almost full, sold out, no longer listed, or no longer on sale. A price change since it was saved is shown too.
- A showtime is removed automatically once its start time passes.
- Problems found by these checks show on the Saved screen and in a message in the app.

Each site gets one hidden browser tab. To stay well within what the sites allow, the app:

- sends one request at a time per site, with a pause between requests that varies a little (Cinemark: about 4.5 seconds),
- keeps each answer for 10 minutes, so searching again soon does not ask the sites again (checks of saved showtimes always ask again),
- reads only the picked dates and the ticked theaters,
- waits and then pauses a site that keeps refusing, and falls back to Fandango's price for those showtimes.

The sites decide their own limits, so this lowers the chance of being refused but cannot rule it out.

One Windows notification appears when a search finishes and the window is not in front. Nothing else sends notifications.

Cinemark refuses more than about 20 pages a minute; after several refusals in a row, the app pauses Cinemark seat pages for 5 minutes. Finding the theaters takes about 3 seconds, or about 25 seconds when the full listing is needed. Pricing takes about 30 to 60 seconds per theater.

If a site shows a "verify you are human" check that does not clear by itself, the app shows that site's window so you can complete it. The app does not click it.

## Run and build

```bash
npm install
npm start                      # run from source
npm run selftest -- --zip=90045 --movie="Jailer 2" --lang=Telugu   # one search (closest 6 of the 10), printed to the console
npm run selftest -- --zip=10001 --movie="Jailer 2" --lang=Telugu --theatersOnly   # only list the 10 closest theaters
npm run selftest -- --zip=90045 --movie="Jailer 2" --lang=Telugu --recheck   # also checks one showtime per theater again, as saved showtimes are
npm run selftest -- --zip=90045 --upcoming --movie="Avengers: Doomsday" --days=1 --theaters=10   # list the early-ticket movies, then search one on its first day on sale
npm run icon                   # redraw build/icon.png and build/icon.ico
npm run pack                   # build dist/Ticket Scout-win32-x64/Ticket Scout.exe
npm run install-app            # build, copy to %LOCALAPPDATA%\Programs\Ticket Scout, and update the Desktop and Start menu shortcuts (close the app first)
```

Settings and the last movie lists are saved in `%APPDATA%\Ticket Scout\ticket-scout.json`. Movie lists are kept for 3 hours.

`tools/probe.js` loads one site in a hidden window and tries one request. Use it when a chain starts to answer with errors. In Git Bash, set `MSYS_NO_PATHCONV=1` first, or Git Bash changes paths such as `/showtimes/1` into Windows file paths.

## Limits

- The sites can change their pages at any time. If a chain stops working, its theaters fall back to Fandango prices, and the results say so.
- Prices exclude memberships and rewards (AMC Stubs, Cinemark Movie Club, Regal Rewards).
- AMC's `robots.txt` asks crawlers not to fetch showtime pages. The app only reads them when you start a search, one page at a time.
