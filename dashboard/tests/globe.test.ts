import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Vector3 } from 'three';
import { countryPlace } from '../server/geo.ts';
import { shareCells } from '../src/comb.ts';
import { countryAt } from '../src/globe/atlas.ts';
import isoCodes from '../src/globe/country-codes.json' with { type: 'json' };
import { Director, paceOver, type Pose } from '../src/globe/director.ts';
import { buildHoneycomb } from '../src/globe/honeycomb.ts';
import { Lens } from '../src/globe/lens.ts';
import { SHIELD } from '../src/globe/paint.ts';
import { angleBetween, bearing, nearestTurn, toPlace, toVector } from '../src/globe/sphere.ts';
import { heightOfPath, pathAt, untilShield } from '../src/globe/traffic.ts';
import type { StreamEvent } from '../shared/model.ts';
import { updateQueue, waitFor } from '../src/useReplay.ts';

describe('positions on the sphere', () => {
  it('come back unchanged', () => {
    for (const [lat, lng] of [[35.68, 139.76], [-33.9, -70.7], [0, 0], [71, 179.5]]) {
      const place = toPlace(toVector(lat, lng));
      assert.ok(Math.abs(place.lat - lat) < 1e-9 && Math.abs(place.lng - lng) < 1e-9, `${lat}, ${lng}`);
    }
  });

  it('know the direction to another place', () => {
    const tokyo = toVector(35.68, 139.76);
    assert.ok(Math.abs(bearing(tokyo, toVector(39.9, 116.4)) + 70) < 2); // Beijing
    assert.ok(Math.abs(bearing(tokyo, toVector(-33.87, 151.2)) - 170) < 2); // Sydney
    assert.ok(Math.abs(bearing(tokyo, toVector(34.05, -118.24)) - 55.5) < 2); // Los Angeles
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

describe('Director', () => {
  const run = (director: Director, seconds: number, running: boolean) => {
    let moved = false;
    for (let step = 0; step < seconds * 60; step += 1) moved = director.step(1 / 60, running);
    return moved;
  };

  it('visits a country the short way round and stays there while nothing plays', () => {
    const director = new Director(false);
    const { turn } = director.pose;
    director.visit({ turn: turn + 350, lean: 90, near: 0.25 });
    assert.equal(run(director, 20, false), false);
    const { pose } = director;
    assert.ok(Math.abs(pose.turn - (turn - 10)) < 0.1 && Math.abs(pose.lean - 90) < 0.1);
    assert.ok(Math.abs(pose.near - 0.25) < 0.01);
  });

  it('goes back to its film by itself while records are played', () => {
    const director = new Director(true);
    director.visit({ turn: 200, lean: 150, near: 0.25 });
    run(director, 5, true);
    assert.ok(Math.abs(director.pose.lean - 150) < 1);
    run(director, 15, true);
    assert.ok(director.pose.lean < 60);
  });

  it('stands still while the reader has stopped all motion', () => {
    assert.equal(run(new Director(false), 1, false), false);
  });

  it('never turns over a pole', () => {
    const director = new Director(false);
    for (let step = 0; step < 50; step += 1) director.drag(0, 10, 1 / 60);
    assert.equal(director.pose.lean, 176);
  });
});

describe('paceOver', () => {
  it('turns slowly where many records come from, and quickly over the empty sea', () => {
    const pace = paceOver([{ turn: 40, level: 1 }, { turn: 70, level: 0.5 }]);
    assert.ok(pace(45) < 1 && pace(45 + 360) < 1);
    assert.ok(pace(-90) > 2);
  });

  it('keeps an ordinary speed without any records', () => {
    assert.equal(paceOver([])(123), 1);
  });
});

describe('Lens', () => {
  const home = toVector(35.68, 139.76);
  const frame = { left: 360, top: 214, width: 560, height: 340 };
  const aim = (pose: Pose) => {
    const lens = new Lens(home);
    lens.aim(pose, 1280, 680, frame);
    return lens;
  };

  it('finds the place that it draws at a point', () => {
    const lens = aim({ turn: 52, lean: 46, near: 0 });
    for (const [lat, lng] of [[35.68, 139.76], [30, 105], [-6, 107], [55, 90]]) {
      const { x, y, seen } = lens.project(toVector(lat, lng), 0);
      const found = lens.locate(x, y);
      assert.ok(found && seen === 1, `${lat}, ${lng}`);
      assert.ok(angleBetween(found, toVector(lat, lng)) < 1e-6, `${lat}, ${lng}`);
    }
    assert.equal(lens.locate(5, 5), null);
  });

  it('keeps the shield and the horizon below the headline', () => {
    for (const near of [0, 0.5, 1]) {
      for (const lean of [10, 40, 62, 90, 120, 170]) {
        const lens = aim({ turn: 0, lean, near });
        const shield = lens.project(home, SHIELD);
        assert.ok(shield.seen === 0 || shield.y > frame.top - 0.01, `near ${near}, lean ${lean}`);
        assert.ok(lens.y - lens.radius > frame.top, `near ${near}, lean ${lean}`);
      }
    }
  });
});

describe('paths of the lights', () => {
  it('end at the shield, not inside it', () => {
    const home = toVector(35.68, 139.76);
    for (const [lat, lng] of [[37.5, 127], [39, -98], [-14, -51], [-35.7, -40]]) {
      const from = toVector(lat, lng);
      const height = heightOfPath(from, home);
      const end = untilShield(from, home, height);
      const away = pathAt(from, home, height, end).distanceTo(new Vector3(...home));
      assert.ok(away >= SHIELD && away < SHIELD * 1.35, `${lat}, ${lng}: ${away}`);
    }
  });
});

describe('shareCells', () => {
  it('gives every cell away, in proportion', () => {
    assert.deepEqual(shareCells([2552, 1678, 261, 161, 149, 199], 100), [51, 34, 5, 3, 3, 4]);
    for (const counts of [[1, 1, 1], [7, 0, 0], [333, 333, 334], [1, 2, 3, 4, 5, 6]]) {
      assert.equal(shareCells(counts, 100).reduce((sum, share) => sum + share, 0), 100, counts.join());
    }
  });

  it('never hides a kind that was recorded, and never shows one that was not', () => {
    assert.deepEqual(shareCells([1_100_000, 1, 0, 1, 1, 1], 100), [96, 1, 0, 1, 1, 1]);
    assert.deepEqual(shareCells([0, 0, 0], 100), [0, 0, 0]);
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
