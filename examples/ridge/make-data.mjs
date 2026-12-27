// Writes trams.csv: invented boardings per hour at 14 invented tram stops.
// Seeded, so the file is the same on every machine.
import { writeFileSync } from 'node:fs';

let seed = 20;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const hump = (h, at, width, height) => {
  const d = Math.min(Math.abs(h - at), 24 - Math.abs(h - at));
  return height * Math.exp(-(d * d) / (2 * width * width));
};

// name, morning height, evening height, small shift in hours
const stops = [
  ['Harbour Gate', 520, 610, 0], ['Glassworks', 690, 540, -0.4], ['Orchard Hill', 480, 420, 0.3],
  ['Signal House', 560, 640, 0.1], ['Weavers Row', 430, 520, -0.2], ['Night Market', 0, 0, 0],
  ['Canal Street', 610, 700, 0.2], ['Old Mint', 400, 460, 0], ['Foundry', 720, 590, -0.7],
  ['Lantern Park', 380, 510, 0.4], ['Ropewalk', 540, 480, 0], ['University', 640, 430, 0.8],
  ['Saltings', 350, 390, -0.1], ['Terminus', 590, 660, 0],
];

const rows = stops.map(([name, am, pm, shift]) => {
  const values = Array.from({ length: 24 }, (_, h) => {
    const base = name === 'Night Market'
      ? hump(h, 2, 1.7, 640) + hump(h, 19, 2.4, 120) + 24
      : hump(h, 8 + shift, 1.5, am) + hump(h, 17.5 + shift / 2, 2, pm) + hump(h, 12.5, 2.5, 150) + 9;
    return Math.round(base * (0.93 + rand() * 0.14));
  });
  return [name, ...values].join(',');
});
const header = ['stop', ...Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'))].join(',');
writeFileSync(new URL('trams.csv', import.meta.url), [header, ...rows].join('\n') + '\n');
