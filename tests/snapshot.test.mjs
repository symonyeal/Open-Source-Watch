import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { snapshot } from '../scripts/snapshot.mjs';

const work = resolve('../../open-source-watch-recovery/snapshot-tests');
mkdirSync(work, { recursive: true });
writeFileSync(join(work, 'README.md'), '# Snapshot acceptance checks\n\nRetained output from tests/snapshot.test.mjs. Each run uses a separate directory.\n');
const output = name => join(mkdtempSync(join(work, `${name}-`)), 'public');
const response = body => new Response(JSON.stringify(body), {
  headers: { 'x-served-by': 'engine', 'x-osw-generation': 'fixture-1', 'x-osw-mode': 'recorded' },
});
const options = { regions: ['test'], strict: true };

// Default publication preserves recorded evidence alongside map and sensor feeds.
test('publication', async () => {
  const bodies = {
    corridors: { series: [] }, context: { series: [], sources: [] }, signals: { sources: [] },
    indicators: [], products: { text: 'Fixture report', t: '2026-11-06T00:00:00Z' },
    sources: [], news: [], telegram: { posts: [], channels: [] },
    alerts: { alerts: [] }, drones: { drones: [] }, fires: { events: [] },
    flights: { flights: [] }, ships: { ships: [] }, conflicts: [], strikes: [],
    'regional-alerts': { alerts: [] },
  };
  const m = await snapshot('http://fixture.invalid', output('monitor'), {
    ...options, fetcher: async url => response(bodies[url.pathname.split('/')[2]]),
  });
  const published = new Set(m.routes.map(r => new URL(r.url, 'http://fixture.invalid').pathname));
  for (const route of ['corridors', 'context', 'signals', 'indicators', 'products', 'sources', 'news', 'telegram',
    'alerts', 'drones', 'fires', 'flights', 'ships', 'conflicts', 'strikes', 'regional-alerts']) {
    assert.ok(published.has(`/api/${route}`), `missing dashboard feed: ${route}`);
  }
});

// Missing provenance and mixed generations reject the snapshot.
test('provenance', async () => {
  for (const generation of [null, 'unknown', 'fixture-2']) {
    let n = 0;
    await assert.rejects(snapshot('http://fixture.invalid', output('generation'), {
      ...options, routes: ['news', 'sources'], fetcher: async () => {
        const r = response([]);
        if (++n === 2) {
          if (generation === null) r.headers.delete('x-osw-generation');
          else r.headers.set('x-osw-generation', generation);
        }
        return r;
      },
    }), /missing engine generation|mixed engine generations/);
  }
});

// All-503 extraction exits nonzero and never exposes partial output.
test('total outage', () => {
  const out = output('all-503');
  const script = `globalThis.fetch=async()=>new Response('',{status:503}); process.argv=['node','scripts/snapshot.mjs', 'http://audit.invalid', ${JSON.stringify(out)}]; await import('./scripts/snapshot.mjs');`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(run.status, 1, run.stderr);
  // One corridors route plus 16 routes per region.
  const regions = readdirSync('regions').filter(d => existsSync(join('regions', d, 'region.toml'))).length;
  assert.match(run.stderr, new RegExp(`0 routes written; ${1 + 16 * regions} failed`));
  assert.equal(existsSync(join(out, 'api')), false);
});

// One required failure rejects otherwise valid extraction.
test('required failure', async () => {
  const out = output('partial');
  await assert.rejects(snapshot('http://fixture.invalid', out, {
    ...options, routes: ['news', 'sources'],
    fetcher: async url => url.pathname.endsWith('/sources') ? new Response('', { status: 503 }) : response([]),
  }), /1 routes written; 1 failed/);
  assert.equal(existsSync(join(out, 'api')), false);
});

// HTML, null products, missing fields and silent engine fallback fail acceptance.
test('invalid responses', async () => {
  for (const [route, body] of [['news', '<html>error</html>'], ['products', null], ['signals', {}]]) {
    await assert.rejects(snapshot('http://fixture.invalid', output('invalid'), {
      ...options, routes: [route], fetcher: async () => response(body),
    }), /failed/);
  }
  await assert.rejects(snapshot('http://fixture.invalid', output('fallback'), {
    ...options, routes: ['sources'], fetcher: async () => new Response('[]'),
  }), /recorded route fell back/);
});

// Accepted snapshot reconciles dynamic products, bytes, provenance and explicit unavailability.
test('accepted snapshot', async () => {
  const out = output('accepted');
  const board = [{ indicators: [{ status: 'triggered', metric: 'unusual', areas: [{ area: 'Kharkiv Oblast', count: 4 }] }] }];
  const m = await snapshot('http://fixture.invalid', out, {
    ...options, routes: ['indicators', 'products', 'alerts', 'news'],
    codeRevision: 'fixture-code', dataRevision: 'fixture-data',
    fetcher: async url => response({
      '/api/indicators': board,
      '/api/products': { text: 'Fixture report', t: '2026-11-05T00:00:00Z' },
      '/api/alerts': { alerts: [], status: 'UNAVAILABLE' },
      '/api/news': [],
    }[url.pathname]),
  });
  assert.equal(m.accepted, true);
  assert.equal(m.code_revision, 'fixture-code');
  assert.equal(m.data_revision, 'fixture-data');
  assert.equal(m.routes.length, 6);
  assert.equal(m.required.length, new Set(m.required).size);
  assert.ok(m.routes.some(r => r.url.includes('area=Kharkiv%20Oblast')));
  assert.equal(m.routes.find(r => r.url.startsWith('/api/alerts')).status, 'unavailable');
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'api/snapshot-manifest.json'))), m);
  for (const r of m.routes) {
    assert.equal(createHash('sha256').update(readFileSync(join(out, r.path))).digest('hex'), r.sha256);
    assert.equal(r.mode, 'recorded');
    assert.equal(r.generation, 'fixture-1');
    assert.equal(r.observed_at, null);
  }
  await assert.rejects(snapshot('http://fixture.invalid', out, {
    ...options, routes: ['news'], fetcher: async () => response([]),
  }), /already exists/);
});

// Tampering after validation blocks promotion.
test('tampering', async () => {
  const out = output('tampered');
  const parent = resolve(out, '..');
  await assert.rejects(snapshot('http://fixture.invalid', out, {
    ...options, routes: ['news', 'sources'], fetcher: async url => {
      if (url.pathname === '/api/sources') {
        const stage = readdirSync(parent).find(name => name.startsWith('public.snapshot-'));
        writeFileSync(join(parent, stage, 'api/news/test.json'), '[{}]');
      }
      return response([]);
    },
  }), /staged at/);
  assert.equal(existsSync(join(out, 'api')), false);
});
