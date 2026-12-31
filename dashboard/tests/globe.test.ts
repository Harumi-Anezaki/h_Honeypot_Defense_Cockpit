import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { countryPlace } from '../server/geo.ts';
import { countryAt } from '../src/globe/atlas.ts';
import isoCodes from '../src/globe/country-codes.json' with { type: 'json' };
import { buildHoneycomb } from '../src/globe/honeycomb.ts';
import { Orbit } from '../src/globe/orbit.ts';
import { angleBetween, nearestTurn, toPlace, toVector } from '../src/globe/sphere.ts';
import type { StreamEvent } from '../shared/model.ts';
import { updateQueue, waitFor } from '../src/useReplay.ts';

describe('positions on the sphere', () => {
  it('come back unchanged', () => {
    for (const [lat, lng] of [[35.68, 139.76], [-33.9, -70.7], [0, 0], [71, 179.5]]) {
      const place = toPlace(toVector(lat, lng));
      assert.ok(Math.abs(place.lat - lat) < 1e-9 && Math.abs(place.lng - lng) < 1e-9, `${lat}, ${lng}`);
    }
  });

  it('turn the short way round', () => {
    assert.equal(nearestTurn(10, 350), 370);
    assert.equal(nearestTurn(-179, 179), 181);
    assert.equal(nearestTurn(20, 0), 20);
  });
});

describe('buildHoneycomb', () => {
  it('covers the sphere with hexagons and twelve pentagons', () => {
    for (const frequency of [1, 4, 9]) {
      const cells = buildHoneycomb(frequency);
      assert.equal(cells.length, 10 * frequency ** 2 + 2);
      assert.equal(cells.filter(({ corners }) => corners.length === 5).length, 12);
      assert.equal(cells.filter(({ corners }) => corners.length === 6).length, cells.length - 12);
    }
  });

  it('keeps the corners of a cell in order around its centre', () => {
    for (const { center, corners } of buildHoneycomb(6)) {
      const reach = Math.max(...corners.map((corner) => angleBetween(center, corner)));
      corners.forEach((corner, index) => {
        assert.ok(Math.abs(Math.hypot(...corner) - 1) < 1e-9);
        // Neighbours are one edge apart. Corners in the wrong order would be up to two radii apart.
        assert.ok(angleBetween(corner, corners[(index + 1) % corners.length]) < reach * 1.4);
      });
    }
  });
});

describe('countryAt', () => {
  it('finds countries, also across the 180th meridian and around the pole', () => {
    const places: [string | null, number, number][] = [
      ['JP', 35.68, 139.4],
      ['RU', 55.75, 37.6],
      ['RU', 66, 172],
      ['RU', 66.5, -174],
      ['US', 39, -98],
      ['BR', -14, -51],
      ['AQ', -90, 0],
      ['AQ', -85, 180],
      ['AQ', -85, -180],
      [null, -80, 180],
      [null, 0, -30],
      [null, 88, 0],
    ];
    for (const [code, lat, lng] of places) assert.equal(countryAt(lat, lng), code, `${lat}, ${lng}`);
  });

  it('uses the same codes as the country table of the server', () => {
    for (const code of Object.values(isoCodes)) assert.ok(countryPlace(code), code);
  });
});

describe('Orbit', () => {
  const run = (orbit: Orbit, seconds: number, sway: boolean) => {
    let moved = false;
    for (let step = 0; step < seconds * 60; step += 1) moved = orbit.step(1 / 60, sway);
    return moved;
  };

  it('visits a country the short way round and stays there while nothing plays', () => {
    const orbit = new Orbit({ lat: 34, lng: 170 });
    orbit.show({ lat: -10, lng: -170 });
    assert.equal(run(orbit, 20, false), false);
    assert.ok(Math.abs(orbit.lat + 10) < 0.1 && Math.abs(orbit.lng - 190) < 0.1);
  });

  it('returns to its place by itself while records are played', () => {
    const orbit = new Orbit({ lat: 34, lng: 100 });
    orbit.show({ lat: -20, lng: 0 });
    run(orbit, 5, true);
    assert.ok(Math.abs(orbit.lng) < 1);
    run(orbit, 20, true);
    assert.ok(Math.abs(orbit.lat - 34) < 1 && Math.abs(orbit.lng - 100) < 30);
  });

  it('never turns over a pole', () => {
    const orbit = new Orbit({ lat: 0, lng: 0 });
    for (let step = 0; step < 50; step += 1) orbit.drag(0, 10, 1 / 60);
    assert.equal(orbit.lat, 80);
  });
});

describe('updateQueue', () => {
  const record = (id: string) => ({ id }) as StreamEvent;
  const names = (queue: ReturnType<typeof updateQueue>) => queue.map(({ event, fresh }) => event.id + (fresh ? '!' : ''));

  it('plays new records first, in the order in which they came', () => {
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(record);
    const queue = updateQueue([{ event: a, fresh: false }], [b], [b, a]);
    assert.deepEqual(names(queue), ['b!', 'a']);
    assert.deepEqual(names(updateQueue(queue, [c, d], [d, c, b, a])), ['b!', 'c!', 'd!', 'a']);
  });

  it('never holds more than the newest records, however many arrive', () => {
    let queue: ReturnType<typeof updateQueue> = [];
    let newest: StreamEvent[] = [];
    for (let round = 0; round < 50; round += 1) {
      const arrivals = Array.from({ length: 30 }, (_, index) => record(`${round}-${index}`));
      newest = [...arrivals.toReversed(), ...newest].slice(0, 100);
      queue = updateQueue(queue, arrivals, newest);
    }
    assert.equal(queue.length, 100);
    assert.equal(queue[99].event.id, '49-29');
  });
});

describe('waitFor', () => {
  it('keeps bursts fast and long pauses short', () => {
    assert.equal(waitFor(0), 300);
    assert.equal(waitFor(9000), 680);
    assert.ok(waitFor(3_600_000) > waitFor(60_000) && waitFor(3_600_000) < 2000);
    assert.equal(waitFor(Number.MAX_VALUE), 2600);
    // The next round begins.
    assert.equal(waitFor(-1), 2600);
  });
});
