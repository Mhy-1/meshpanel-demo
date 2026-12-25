import { expect, test as base, type Page } from '@playwright/test';

/** Every test fails on a console error, an uncaught exception, or a request that leaves the page's own origin. */
const test = base.extend<{ quiet: void }>({
  quiet: [
    async ({ page, baseURL }, use) => {
      const noise: string[] = [];
      page.on('console', (message) => message.type() === 'error' && noise.push(message.text()));
      page.on('pageerror', (error) => noise.push(error.message));
      page.on('request', (request) => {
        if (!request.url().startsWith(baseURL!) && !/^(data|blob):/.test(request.url())) noise.push(`left the page: ${request.url()}`);
      });
      await use();
      expect(noise).toEqual([]);
    },
    { auto: true },
  ],
});

const withoutWebGL = () => {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
    return kind.startsWith('webgl') ? null : Reflect.apply(original, this, [kind, ...rest]);
  } as typeof original;
};

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const ready = (page: Page) => expect(page.locator('.stage')).toHaveAttribute('data-view', /live|drawn/);
const middle = async (page: Page, selector: string) => {
  const box = (await page.locator(selector).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test('pulling Payments is held by the breaker, spreads without it, and heals by itself', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await ready(page);
  await expect(heading(page)).toHaveText(/One service goes quiet/);

  const plug = page.locator('[data-link="checkout-payments"]');
  const from = await middle(page, '[data-link="checkout-payments"]');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - 200, from.y + 60, { steps: 12 });
  await page.mouse.up();
  await expect(plug).toHaveAccessibleName('Plug Payments in');
  await expect(heading(page)).toHaveText(/Payments is gone\.\s*Checkout keeps taking orders\./);
  await expect(page.getByRole('button', { name: /Breaker from Checkout to Payments: open/ })).toBeVisible();
  await expect(page.locator('.hero .note')).toHaveText(/^0 of these [\d,]+ requests failed\. With the breakers off, it would have been [1-9]/, { timeout: 20_000 });

  await page.getByRole('switch', { name: 'Breakers' }).click();
  await expect(heading(page)).toHaveText(/Only Payments is gone\..*(Catalogue|Search).* fails? too\./, { timeout: 30_000 });
  await expect(page.locator('.hero .note')).toHaveText(/With the breakers on, it would have been 0\./);

  await plug.click();
  await expect(plug).toHaveAccessibleName('Pull Payments');
  await expect(heading(page)).toHaveText(/The breakers are off|Payments is back/, { timeout: 30_000 });
});

test('works with the keyboard alone', async ({ page }) => {
  await page.goto('/');
  await ready(page);
  const plug = page.locator('[data-link="gateway-search"]');
  for (let i = 0; i < 20 && !(await plug.evaluate((element) => element === document.activeElement)); i += 1) await page.keyboard.press('Tab');
  await expect(plug).toBeFocused();
  expect(await plug.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('solid');
  await page.keyboard.press('Enter');
  await expect(plug).toHaveAccessibleName('Plug Search in');
  await page.keyboard.press('Enter');
  await expect(plug).toHaveAccessibleName('Pull Search');

  const lever = page.getByRole('button', { name: /Breaker from Checkout to Stock/ });
  await lever.focus();
  await page.keyboard.press('Space');
  await expect(lever).toHaveAccessibleName(/open, no calls go through/);
  await expect(heading(page)).toHaveText(/You cut the line to Stock/);

  await page.getByRole('button', { name: /^Cache:/ }).press('Enter');
  const knob = page.getByRole('slider', { name: 'Delay of Cache' });
  await knob.press('PageUp');
  await knob.press('ArrowUp');
  await expect(knob).toHaveAttribute('aria-valuetext', '600 milliseconds late');
  await expect(page.locator('.log')).toContainText('You made Cache answer 600 ms late');
});

test('a slow service hurts others while its own breaker stays closed', async ({ page }) => {
  await page.goto('/');
  await ready(page);
  const knob = page.getByRole('slider', { name: 'Delay of Payments' });
  for (let i = 0; i < 7; i += 1) await knob.press('ArrowRight');
  await expect(heading(page)).toHaveText(/Payments is slow, not gone\./);
  await expect(heading(page)).toHaveText(/(Catalogue|Search).* anyway\./, { timeout: 40_000 });
  await expect(page.getByRole('button', { name: /Breaker from Checkout to Payments: closed/ })).toBeVisible();
});

test('a plug that never left its jack changes nothing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await ready(page);
  const at = await middle(page, '[data-link="checkout-payments"]');
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 9, at.y + 4, { steps: 3 });
  await page.mouse.up();
  await expect(page.locator('[data-link="checkout-payments"]')).toHaveAccessibleName('Pull Payments');
  await expect(page.locator('.log')).toContainText('Nothing yet');
});

test('tearing the strip starts a new one, and broken storage is no trouble', async ({ page }) => {
  await page.goto('/?lang=xx');
  await page.evaluate(() => localStorage.setItem('meshpanel', '{"settings":{"rate":9000,"timeout":"x"},"guided":[]'));
  await page.reload();
  await ready(page);
  await expect(page.getByRole('radiogroup', { name: 'Requests a second' }).getByRole('radio', { name: '20', exact: true })).toBeChecked();
  await page.locator('[data-link="catalogue-cache"]').press('Enter');
  await page.getByRole('radio', { name: '30' }).check({ force: true });
  await expect(page.locator('.log li')).not.toHaveCount(0);
  await page.getByRole('button', { name: /Tear off/ }).press('Enter');
  await expect(page.locator('.log')).toContainText('Nothing yet');
  await expect(page.locator('[data-link="catalogue-cache"]')).toHaveAccessibleName('Pull the Catalogue cache');
  await page.reload();
  await expect(page.getByRole('radio', { name: '30' })).toBeChecked();
});

test('Arabic on a phone: mirrored, worked from the bar, and remembered in the address', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const canvas = await page.locator('canvas.room').elementHandle();
  await page.getByRole('link', { name: 'العربية' }).click();
  await expect(page).toHaveURL(/lang=ar/);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await ready(page);
  expect(await canvas!.evaluate((element) => element.isConnected), 'a canvas whose graphics were given up is not used again').toBe(false);
  await page.getByRole('button', { name: 'اسحب الدفع' }).last().click();
  await expect(heading(page)).toHaveText(/انقطع الدفع\.\s*والشراء ما زال يستقبل الطلبات\./);
  await page.getByRole('switch', { name: 'القواطع' }).last().click();
  await expect(heading(page)).toHaveText(/انقطع الدفع وحده/, { timeout: 30_000 });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await page.goBack();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});

test('without WebGL the drawn panel does the same work', async ({ page }) => {
  await page.addInitScript(withoutWebGL);
  await page.goto('/');
  await expect(page.locator('.stage')).toHaveAttribute('data-view', 'drawn');
  const painted = () => page.locator('.drawn canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const before = await painted();
  await page.locator('[data-link="checkout-stock"]').press('Enter');
  await expect(heading(page)).toHaveText(/Stock is gone\.\s*Checkout confirms stock later\./);
  expect(await painted()).not.toBe(before);
});

test('nothing is drawn while the drawn panel is paused', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(withoutWebGL);
  await page.goto('/');
  await expect(page.locator('.stage')).toHaveAttribute('data-view', 'drawn');
  const paints = (ms: number) =>
    page.locator('.drawn canvas').evaluate((canvas: HTMLCanvasElement, wait) => {
      const pen = canvas.getContext('2d')!;
      let count = 0;
      pen.clearRect = (...area) => {
        count += 1;
        CanvasRenderingContext2D.prototype.clearRect.apply(pen, area);
      };
      return new Promise<number>((done) => setTimeout(() => done(count), wait));
    }, ms);
  expect(await paints(800)).toBeGreaterThan(3);
  await page.getByRole('button', { name: 'Pause' }).click();
  // The pulses that are on their way still arrive, and the tag's last nudge comes to rest.
  await page.waitForTimeout(7000);
  expect(await paints(1500)).toBe(0);
});

test('a torn strip leaves no old ink on the comparison below', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await ready(page);
  const bare = page.locator('.both canvas').last();
  const red = () =>
    bare.evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i]! > 180 && data[i + 1]! < 60 && data[i + 2]! < 50) count += 1;
      return count;
    });
  const tear = page.getByRole('button', { name: /Tear off/ });
  await tear.press('Enter');
  await page.locator('[data-link="checkout-payments"]').press('Enter');
  await bare.scrollIntoViewIfNeeded();
  await expect.poll(red, { timeout: 20_000 }).toBeGreaterThan(200);
  // Out of sight while the strip is torn, and until the new one is longer than the old one was.
  await page.evaluate(() => scrollTo(0, 0));
  await expect(bare).not.toBeInViewport();
  const old = await page.evaluate(() => document.querySelector('.both-words p')!.textContent!);
  await tear.press('Enter');
  const seconds = Number(/0:(\d\d)/.exec(old)?.[1] ?? 20);
  await page.waitForTimeout((seconds + 2) * 1000);
  await bare.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  expect(await red()).toBe(0);
});

test('in forced colours the chosen setting and the breaker switch can still be told apart', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await ready(page);
  const look = async (selector: string) => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    return (await page.locator(selector).screenshot()).toString('base64');
  };
  const on = await look('.switch i');
  await page.locator('.switch').click();
  await expect(page.locator('.switch')).toHaveAttribute('aria-checked', 'false');
  expect(await look('.switch i')).not.toBe(on);

  await page.locator('.bar').evaluate((bar) => bar.remove());
  const twenty = '.choice label:has(input:checked) >> nth=0';
  await page.locator(twenty).evaluate((label) => label.setAttribute('data-was', 'chosen'));
  const chosen = await look('[data-was]');
  await page.getByRole('radio', { name: '25', exact: true }).check({ force: true });
  expect(await look('[data-was]')).not.toBe(chosen);
});

test('plugging in and pulling again at once leaves the cable out, and the log honest', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await ready(page);
  const act = page.locator('.act');
  await act.click();
  await page.waitForTimeout(1500);
  await act.evaluate((button: HTMLButtonElement) => {
    button.click();
    setTimeout(() => button.click(), 120);
  });
  await page.waitForTimeout(1500);
  await expect(act).toHaveText('Plug Payments in');
  await expect(page.locator('.log li', { hasText: 'plugged Payments back in' })).toHaveCount(1);
});

test('a pulled plug lies on the first screen, also on a small laptop', async ({ page }) => {
  for (const [width, height] of [[1280, 720], [1440, 780], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    for (const lang of ['', '?lang=ar']) {
      await page.goto(`/${lang}`);
      await ready(page);
      const plug = page.locator('[data-link="checkout-payments"]');
      await plug.evaluate((button: HTMLButtonElement) => button.click());
      await page.waitForTimeout(700);
      const box = (await plug.boundingBox())!;
      expect(box.y + box.height, `${width}x${height} ${lang}`).toBeLessThanOrEqual(height);
      expect(await page.evaluate(() => scrollY)).toBe(0);
    }
  }
});

test('after a drag with a finger the next key press and the next tap still count', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'touches are sent through the Chromium protocol');
  await page.goto('/');
  await ready(page);
  const plug = page.locator('[data-link="checkout-payments"]');
  const touch = await page.context().newCDPSession(page);
  const drag = async (dx: number, dy: number) => {
    const { x, y } = await middle(page, '[data-link="checkout-payments"]');
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 10; i += 1) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / 10, y: y + (dy * i) / 10 }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await drag(-180, 40);
  await expect(plug).toHaveAccessibleName('Plug Payments in');
  await plug.press('Enter');
  await expect(plug).toHaveAccessibleName('Pull Payments');

  await drag(-180, 40);
  await expect(plug).toHaveAccessibleName('Plug Payments in');
  // It falls after the finger has let go.
  await page.waitForTimeout(400);
  const { x, y } = await middle(page, '[data-link="checkout-payments"]');
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(plug).toHaveAccessibleName('Pull Payments');
});

test('the page works under the headers it is published with, and ships its licences', async ({ page, request }) => {
  const response = (await page.goto('/'))!;
  await ready(page);
  const headers = response.headers();
  expect(headers['content-security-policy']).toContain("default-src 'none'");
  expect(headers['content-security-policy']).not.toContain('unsafe');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('no-referrer');
  expect(headers['vary'] ?? '').not.toMatch(/origin/i);
  for (const name of ['hubot-sans', 'changa', 'playpen-sans']) {
    expect(await (await request.get(`/fonts-license/${name}-OFL.txt`)).text()).toContain('SIL OPEN FONT LICENSE');
  }
});

for (const lang of ['', '?lang=ar']) {
  test(`nothing scrolls sideways ${lang || 'in English'}`, async ({ page }) => {
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/${lang}`);
      await ready(page);
      await page.locator('[data-link="checkout-payments"]').press('Enter');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} px`).toBeLessThanOrEqual(0);
      // Clipped is not fitted: the words themselves have to stay inside the screen.
      const outside = await page.evaluate(() =>
        [...document.querySelectorAll('header *, h1, .recent *, .bar *, .both *, .below *, footer *')]
          .filter((element) => { const { left, right, width } = element.getBoundingClientRect(); return width > 0 && (left < -1 || right > innerWidth + 1); })
          .map((element) => `${element.tagName}.${element.className} ${element.textContent?.slice(0, 20)}`),
      );
      expect(outside, `${width} px`).toEqual([]);
    }
  });
}
