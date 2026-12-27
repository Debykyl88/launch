import { createServer } from 'node:http';

const feed = process.env.TIDE_FEED_URL;
if (!feed) {
  console.error('harbour-board: TIDE_FEED_URL is not set. The board has no departures without it.');
  process.exit(1);
}
createServer((req, res) => res.end('departures')).listen(process.env.PORT ?? 4310);
