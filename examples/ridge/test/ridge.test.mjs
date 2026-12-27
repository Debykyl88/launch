import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse, oddOneOut, peak, chart } from '../ridge.mjs';

const trams = parse(readFileSync(new URL('../trams.csv', import.meta.url), 'utf8'));

test('finds the row that does not fit, and its peak', () => {
  const odd = oddOneOut(trams.rows);
  assert.equal(odd.name, 'Night Market');
  assert.equal(trams.columns[peak(odd)], '02');
});
test('draws one ridge per row and marks only one', () => {
  const html = chart(trams, { title: 'trams.csv' });
  assert.equal(html.match(/<g class="row/g).length, 14);
  assert.equal(html.match(/<g class="row odd"/g).length, 1);
});
test('names the bad row', () => {
  assert.throws(() => parse('a,1,2\nx,3,oops'), /row 2 \("x"\)/);
});
test('escapes names from the file', () => {
  assert.ok(!chart(parse('n,1,2\n<img>,1,2')).includes('data-row="<img>'));
});
