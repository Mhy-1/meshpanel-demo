// Renders the two still pictures that lie under the drawn version of the panel, from the real 3D scene.
// Needs a machine with a graphics chip: npm run still
import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'vite';

const server = await createServer({ server: { port: 53512, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] });

for (const [kind, width] of [['wide', 1440], ['upright', 620]]) {
  const page = await browser.newPage();
  // An empty page of the same origin, so that the modules load without the app around them.
  await page.route('**/empty', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto('http://127.0.0.1:53512/empty');
  const picture = await page.evaluate(
    async ([kind, width]) => {
      const [{ PanelScene }, { Cords }, { layoutFor }, { Strip }, { texts }] = await Promise.all(
        ['panel/scene/scene', 'panel/cords', 'panel/layout', 'panel/strip', 'page/text'].map((name) => import(/* @vite-ignore */ `/src/${name}.ts`)),
      );
      const layout = layoutFor(kind, false);
      const cords = new Cords(layout);
      await cords.settle();
      const canvas = document.createElement('canvas');
      const strip = new Strip({ length: layout.paper.to + layout.paper.free, height: layout.paper.h }, 60, { mark: () => '', clock: () => '' }, false);
      const scene = new PanelScene(canvas, layout, cords, texts.en.plate, strip, true);
      const height = Math.round(width / layout.aspect);
      scene.resize({ width, height }, { left: 0, top: 0, width }, 1.25);
      const picture = new Promise((done) => {
        scene.frame(0, { moved: true, turn: 0, ink: true, calm: true });
        canvas.toBlob((blob) => done(blob), 'image/webp', 0.72);
      });
      return Array.from(new Uint8Array(await (await picture).arrayBuffer()));
    },
    [kind, width],
  );
  await writeFile(`src/panel/drawing/${kind}.webp`, Buffer.from(picture));
  console.log(`${kind}.webp`, picture.length);
  await page.close();
}

await browser.close();
await server.close();
