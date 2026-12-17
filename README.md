# Ticket Scout

**Find the cheapest movie tickets near you.**

Ticket Scout is a Windows app. You pick a movie, and it checks the websites of theaters near you and lists their showtimes, cheapest first.

![Search results in Ticket Scout, with the cheapest ticket at the top and a list of showtimes sorted by price](docs/screenshot.png)

## How to use it

1. Enter your zip code and pick a movie.
2. Pick the dates and theaters you like.
3. Compare the prices, then press **Open** to buy the ticket on the theater's own website.

## What it can do

- **Real prices:** it reads them from the Cinemark, AMC, and Regal websites. For other theaters, it uses Fandango.
- **Languages:** choose the version you want, such as Telugu or Tamil.
- **Early tickets:** see upcoming movies that already sell tickets near you.
- **Saved showtimes:** save one, and the app keeps checking its price and the seats left while it is open.

## Install

You need Windows and [Node.js](https://nodejs.org) 22.12 or newer.

```bash
git clone https://github.com/MayankKonduri/ticket-scout.git
cd ticket-scout
npm install
npm start
```

To add the app to your Desktop and Start menu, run `npm run install-app`.

## Good to know

- Prices are for one adult, before tax and online fees. Prices from Fandango include tax, and the app marks them.
- Member discounts, such as AMC Stubs, are not included.
- A search takes about 30 to 60 seconds for each theater.

Want the technical details? See [How it works](docs/HOW_IT_WORKS.md).
