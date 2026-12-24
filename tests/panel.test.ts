import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';

import { links, services } from '../src/engine/graph';
import { choices, readSaved } from '../src/page/lab';
import { usual } from '../src/engine/simulation';
import { Cords } from '../src/panel/cords';
import { layoutFor, type PanelLayout } from '../src/panel/layout';
import { eye, plateToWorld, project, reach } from '../src/panel/view';

const layouts = (['wide', 'upright'] as const).flatMap((kind) => [layoutFor(kind, false), layoutFor(kind, true)]);
const name = (layout: PanelLayout) => `${layout.kind}${layout.mirrored ? ', mirrored' : ''}`;
const close = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

test('the buttons lie where the 3D camera draws the parts', () => {
  for (const layout of layouts) {
    const camera = new PerspectiveCamera(layout.camera.fov, layout.aspect, 1, 80);
    const from = eye(layout);
    camera.position.set(from.x, from.y, from.z);
    camera.lookAt(...layout.camera.look);
    camera.updateMatrixWorld();
    for (const { in: jack } of Object.values(layout.cords)) {
      const point = plateToWorld(layout, jack.x, jack.y, 0.3);
      const seen = new Vector3(point.x, point.y, point.z).project(camera);
      const at = project(layout, point, 1000);
      close(at.x, (seen.x + 1) * 500);
      close(at.y, ((1 - seen.y) * 500) / layout.aspect);
    }
  }
});

test('a pointer reaches the point it covers', () => {
  for (const layout of layouts) {
    const point = plateToWorld(layout, 1.2, 2.3, 0.62);
    const at = project(layout, point, 1440);
    const back = reach(layout, at.x, at.y, 1440, 0.62);
    for (const axis of ['x', 'y', 'z'] as const) close(back[axis], point[axis], 0.0001);
  }
});

test('the Arabic panel is the mirror image, part for part', () => {
  for (const kind of ['wide', 'upright'] as const) {
    const plain = layoutFor(kind, false);
    const mirrored = layoutFor(kind, true);
    const { w } = plain.plate;
    for (const { id } of links) {
      close(mirrored.cords[id].in.x, w - plain.cords[id].in.x);
      close(mirrored.cords[id].lever.x, w - plain.cords[id].lever.x);
    }
    for (const { id } of services) close(mirrored.cells[id].x + mirrored.cells[id].w, w - plain.cells[id].x);
  }
});

const rest = (cords: Cords) => {
  let seconds = 0;
  while (cords.step(1 / 60) && seconds < 30) seconds += 1 / 60;
  return seconds;
};

test('every cable comes to rest, so that a still panel costs nothing', () => {
  for (const layout of layouts) {
    const cords = new Cords(layout);
    assert.ok(rest(cords) < 10, name(layout));
    cords.pull('checkout-payments');
    assert.ok(rest(cords) < 10, name(layout));
    assert.equal(cords.step(1 / 60), false);
  }
});

test('a pulled plug falls, stays above the desk and in front of the plate, and finds its jack again', () => {
  for (const layout of layouts) {
    const cords = new Cords(layout);
    rest(cords);
    const seated: string[] = [];
    cords.seated = (id) => seated.push(id);
    const { rope } = cords.all['checkout-payments'];
    const before = { ...rope.points[rope.nose]! };

    cords.pull('checkout-payments');
    rest(cords);
    assert.ok(rope.points[rope.nose]!.y < before.y - 0.5, name(layout));
    for (const { y } of rope.points) assert.ok(y > 0);

    cords.plug('checkout-payments');
    rest(cords);
    assert.deepEqual(seated, ['checkout-payments']);
    for (const axis of ['x', 'y', 'z'] as const) close(rope.points[rope.nose]![axis], before[axis], 0.0001);
  }
});

test('a pull also takes a plug that is still on its way in', () => {
  const cords = new Cords(layoutFor('upright', false));
  rest(cords);
  const seated: string[] = [];
  cords.seated = (id) => seated.push(id);
  cords.pull('checkout-payments');
  rest(cords);
  cords.plug('checkout-payments');
  for (let i = 0; i < 9; i += 1) cords.step(1 / 60);
  assert.equal(cords.all['checkout-payments'].hold, 'going-in');
  cords.pull('checkout-payments');
  rest(cords);
  assert.equal(cords.all['checkout-payments'].hold, 'loose');
  assert.deepEqual(seated, []);
});

test('a plug that was held follows what was decided about it in the meantime', () => {
  const cords = new Cords(layoutFor('upright', false));
  const id = 'checkout-payments';
  rest(cords);
  cords.grab(id);
  cords.drag(id, { x: 0, y: 0.4, z: 1.6 });
  for (let i = 0; i < 30; i += 1) cords.step(1 / 60);
  cords.release(id);
  cords.agree(id, false);
  assert.equal(cords.all[id].hold, 'loose', 'pulled by the hand itself');
  cords.agree(id, true);
  rest(cords);
  assert.equal(cords.all[id].hold, 'in', 'plugged in with the button while the hand held it');
  cords.grab(id);
  cords.settleIn(id);
  cords.agree(id, false);
  rest(cords);
  assert.equal(cords.all[id].hold, 'loose', 'pulled with the button while the hand held it');
});

test('wherever a plug lands, all of it stays on the stage and within reach', () => {
  for (const layout of layouts) {
    const cords = new Cords(layout);
    rest(cords);
    for (const { id } of links) {
      cords.pull(id);
      // Uneven frames, as a browser gives them.
      for (let i = 0; i < 900 && cords.step([1 / 120, 1 / 60, 1 / 25][i % 3]!); i += 1);
      const { rope } = cords.all[id];
      for (const end of [rope.nose, rope.back]) {
        const at = project(layout, rope.points[end]!, 1);
        assert.ok(at.x > 0.02 && at.x < 0.98 && at.y > 0 && at.y * layout.aspect < 0.985, `${id}, ${name(layout)}: ${at.x} ${at.y * layout.aspect}`);
      }
      cords.plug(id);
      rest(cords);
    }
  }
});

test('a plug holds on to its jack until it is pulled far enough', () => {
  const layout = layoutFor('wide', false);
  const cords = new Cords(layout);
  const jack = cords.jack('search-cache');
  cords.grab('search-cache');
  assert.equal(cords.drag('search-cache', { ...jack, z: jack.z + 0.6 }), true);
  assert.equal(cords.drag('search-cache', { ...jack, z: jack.z + 1.6 }), false);
  assert.equal(cords.drag('search-cache', { ...jack, z: jack.z + 0.6 }), false, 'once out, it stays out until it is let go');
  assert.equal(cords.release('search-cache'), true, 'near its jack it goes in by itself');
});

test('what comes out of storage is one of the choices, or the usual setting', () => {
  const plain = { settings: usual, guided: 0 };
  for (const text of [null, '', 'null', '[]', '{"settings":null}', '{"settings":{"rate":"20; drop","timeout":-1},"guided":9}', '{broken']) {
    assert.deepEqual(readSaved(text), plain, String(text));
  }
  const saved = { settings: { rate: 30, timeout: 250, retry: false, trips: 8, cooldown: 2000 }, guided: 2 };
  assert.deepEqual(readSaved(JSON.stringify(saved)), saved);
  for (const key of Object.keys(choices) as (keyof typeof choices)[]) assert.ok((choices[key] as readonly unknown[]).includes(usual[key]));
});
