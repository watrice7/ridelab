import { expect, test, type Page } from '@playwright/test';
import { exportZip } from './history';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;

const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', (e) => list.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') list.push(m.text()); });
});
test.afterEach(async ({ page }) => { expect(errors.get(page)).toEqual([]); });

const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name }).click();
async function begin(page: Page, simulate = true) {
  await page.goto('/');
  await page.getByLabel('FTP (W)').fill('230');
  await page.getByRole('button', { name: 'Continue' }).click();
  if (!simulate) return;
  await tab(page, 'Devices');
  await page.getByRole('button', { name: 'Use pretend devices' }).click();
  await expect(page.locator('.light.connected')).toHaveCount(3);
}
/** Run the ride's own clock ahead without waiting for it. */
const forward = (page: Page, secs: number) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.ridelabRide.step(1); }, secs);

test('free ride: pair, ride, shift from the Click, lap, save and see the analysis', async ({ page }) => {
  await begin(page);
  await page.getByRole('button', { name: 'Press +' }).click();
  await expect(page.getByText('Last button: +')).toBeVisible();
  await tab(page, 'Ride');
  await page.getByRole('radio', { name: 'Timber rollers' }).click();
  await page.getByRole('button', { name: 'Start riding' }).click();
  await expect(page.getByTestId('time')).not.toHaveText('0:00');
  await expect(async () => expect(Number(await page.getByTestId('power').textContent())).toBeGreaterThan(80)).toPass();

  const gear = Number(await page.getByTestId('gear').textContent());
  const before = await page.evaluate(() => window.ridelabDevices.sim.grade);
  for (let i = 0; i < 3; i++) { await page.evaluate(() => window.ridelabDevices.sim.press('plus')); await page.waitForTimeout(150); }
  await expect(page.getByTestId('gear')).toHaveText(String(gear + 3));
  await expect.poll(() => page.evaluate(() => window.ridelabDevices.sim.grade)).toBeGreaterThan(before + 0.5);
  await page.evaluate(() => window.ridelabDevices.sim.press('b'));
  await expect(page.getByTestId('gear')).toHaveText(String(gear + 2));

  await forward(page, 700);
  await page.getByRole('button', { name: 'Lap' }).click();
  await forward(page, 200);
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Finish and save' }).click();
  await expect(page.getByRole('heading', { name: 'Timber rollers' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Gears you used' })).toBeVisible();

  // The chart measures itself just after the page appears; a drag before then would miss it.
  await expect.poll(async () => (await page.locator('.streams canvas').boundingBox())?.width ?? 0).toBeGreaterThan(500);
  const box = (await page.locator('.streams canvas').boundingBox())!;
  await page.mouse.move(box.x + 200, box.y + 80); await page.mouse.down(); await page.mouse.move(box.x + 500, box.y + 80, { steps: 5 }); await page.mouse.up();
  await expect(page.getByText('Selected')).toBeVisible();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export FIT' }).click();
  expect((await dl).suggestedFilename()).toMatch(/\.fit$/);
});

test('a ride survives the app being killed', async ({ page }) => {
  await begin(page);
  await tab(page, 'Ride');
  await page.getByRole('button', { name: 'Start riding' }).click();
  await expect(page.getByTestId('time')).not.toHaveText('0:00');
  await forward(page, 120);
  // Count what has really reached storage: all but the last few seconds.
  await expect.poll(() => page.evaluate(() => new Promise<number>((ok) => { const r = indexedDB.open('ridelab'); r.onsuccess = () => { const q = r.result.transaction('chunks').objectStore('chunks').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result.reduce((a: number, c: any) => a + c.data.length, 0)); }; }; }))).toBeGreaterThanOrEqual(120);
  await page.reload();
  await expect(page.getByText('You have an unsaved ride')).toBeVisible();
  await page.getByRole('button', { name: 'Save it' }).click();
  await expect(page.getByRole('heading', { name: 'Tuscan hills' })).toBeVisible();
  await expect(page.locator('.figures').first()).toContainText(/2:\d\d/);
  await page.reload();
  await expect(page.getByText('You have an unsaved ride')).toHaveCount(0);
});

test('workout: ERG targets reach the trainer, shifting changes intensity, results are compared', async ({ page }) => {
  await begin(page);
  await tab(page, 'Workouts');
  await page.getByRole('button', { name: /^VO2 max 5 × 3/ }).click();
  await page.getByRole('button', { name: 'Ride this' }).click();
  await page.getByRole('button', { name: 'Start riding' }).click();
  await expect(page.getByTestId('time')).not.toHaveText('0:00');
  await page.getByRole('button', { name: 'Skip step' }).click();
  await expect.poll(() => page.evaluate(() => window.ridelabDevices.sim.target)).toBe(Math.round(230 * 1.17));
  await page.evaluate(() => window.ridelabDevices.sim.press('plus'));
  await expect(page.getByTestId('gear')).toHaveText('102%');
  await expect.poll(() => page.evaluate(() => window.ridelabDevices.sim.target)).toBe(Math.round(230 * 1.17 * 1.02));
  await expect(async () => expect(Number(await page.getByTestId('power').textContent())).toBeGreaterThan(240)).toPass();
  await forward(page, 175);
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Finish and save' }).click();
  await expect(page.getByRole('heading', { name: 'Workout, planned and ridden' })).toBeVisible();
  await expect(page.locator('tr', { hasText: 'Hard 1 of 5' })).toContainText('On target');
});

test('ramp test ends when the legs do and offers a new FTP', async ({ page }) => {
  await begin(page);
  await tab(page, 'Workouts');
  await page.getByRole('button', { name: /^Ramp test/ }).click();
  await page.getByRole('button', { name: 'Ride this' }).click();
  await page.getByRole('button', { name: 'Start riding' }).click();
  await expect(page.getByTestId('time')).not.toHaveText('0:00');
  await page.evaluate(() => { const r = window.ridelabRide; const d = window.ridelabDevices; for (let i = 0; i < 1000; i++) { d.live = { ...d.live, power: r.store.get().target, cadence: 88, at: Date.now() }; r.step(1); } d.sim.resting = true; for (let i = 0; i < 12; i++) { d.live = { ...d.live, power: 40, cadence: 25, at: Date.now() }; r.step(1); } });
  await expect(page.getByText('Workout complete')).toBeVisible();
  // With nobody pedalling, the ride pauses itself.
  await page.getByRole('button', { name: 'Finish and save' }).click();
  await expect(page.getByRole('heading', { name: /Your test puts FTP at \d+ W/ })).toBeVisible();
  await page.getByRole('button', { name: /^Use \d+ W/ }).click();
  await tab(page, 'Settings');
  await expect(page.getByLabel('FTP (W)').first()).not.toHaveValue('230');
});

test('profiles keep their own numbers and rides, in pounds, feet and miles an hour', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Your name').fill('Sam');
  await page.getByLabel('Your weight (lb)').fill('180');
  await page.getByLabel('ft', { exact: true }).fill('6'); await page.getByLabel('in', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText(/miles a lap with [\d,]+ ft of climbing/)).toBeVisible();
  await tab(page, 'Devices'); await page.getByRole('button', { name: 'Use pretend devices' }).click(); await expect(page.locator('.light.connected')).toHaveCount(3);
  await tab(page, 'Ride'); await page.getByRole('button', { name: 'Start riding' }).click();
  await expect(page.getByTestId('time')).not.toHaveText('0:00');
  await expect(page.getByText('mph')).toBeVisible();
  await forward(page, 60); await page.getByRole('button', { name: 'Pause' }).click(); await page.getByRole('button', { name: 'Finish and save' }).click();
  await expect(page.getByRole('heading', { name: 'Tuscan hills' })).toBeVisible();

  await tab(page, 'Ride'); await page.getByRole('button', { name: /^Profile: Sam/ }).click();
  await expect(page.getByText('Riding now, 1 ride')).toBeVisible();
  await page.getByRole('button', { name: 'Add a profile' }).click();
  await page.getByLabel('Your name').fill('Alex'); await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: /^Profile: Alex/ }).click();
  await expect(page.getByText('Riding now, 0 rides')).toBeVisible();
  await page.getByRole('button', { name: 'Add a profile' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: /^Profile: Sam/ }).click();
  await page.getByRole('button', { name: 'Delete Alex' }).click(); await page.getByRole('button', { name: 'Delete Alex' }).click();
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await tab(page, 'Settings');
  await expect(page.getByLabel('Your weight (lb)')).toHaveValue('180'); await expect(page.getByLabel('ft', { exact: true })).toHaveValue('6'); await expect(page.getByLabel('in', { exact: true })).toHaveValue('1');
});

test('import a big export, then trends, backup and restore', async ({ page }) => {
  const { zip, rides, copies } = exportZip(20);
  await begin(page, false);
  await tab(page, 'History');
  await page.locator('#ride-files').setInputFiles({ name: 'export.zip', mimeType: 'application/zip', buffer: zip });
  await expect(page.getByText(`Finished. ${rides} added, ${copies} already here, 0 not rides.`)).toBeVisible({ timeout: 60_000 });
  await tab(page, 'Trends');
  await expect(page.getByRole('heading', { name: 'Fitness and fatigue' })).toBeVisible();
  await expect(page.getByText('Your critical power model')).toBeVisible();
  const bikes = { points: 1200, earned: 5200, owned: ['runabout', 'goat'], bike: 'goat', paid: [], best: 5200 };
  const reload = async (saved: object | null) => { await page.evaluate((g) => (g ? localStorage.setItem('ridelab.garage', JSON.stringify(g)) : localStorage.removeItem('ridelab.garage')), saved); await page.reload(); };
  await reload(bikes);
  await tab(page, 'Settings');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Make a backup' }).click();
  const path = await (await dl).path();
  await page.evaluate(() => new Promise((ok) => { const r = indexedDB.open('ridelab'); r.onsuccess = () => { const t = r.result.transaction(['activities', 'streams'], 'readwrite'); t.objectStore('activities').clear(); t.objectStore('streams').clear(); t.oncomplete = () => { r.result.close(); ok(1); }; }; }));
  await reload(null);
  await tab(page, 'Settings');
  await page.locator('#restore').setInputFiles(path);
  await expect(page.getByText(`Restored ${rides} rides and your settings.`)).toBeVisible({ timeout: 30_000 });
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('ridelab.garage') ?? '{}'))).toMatchObject(bikes);
});

test('build a workout and import a Zwift one', async ({ page }) => {
  await begin(page, false);
  await tab(page, 'Workouts');
  await page.getByRole('button', { name: 'Build a workout' }).click();
  await page.getByLabel('Name').fill('Tuesday special');
  await page.getByRole('button', { name: 'Add 5 × 3 min intervals' }).click();
  await page.getByRole('button', { name: 'Save workout' }).click();
  await expect(page.getByRole('button', { name: /Tuesday special/ })).toContainText('55 min');
  await page.locator('#zwo-file').setInputFiles({ name: 'a.zwo', mimeType: 'text/xml', buffer: Buffer.from('<workout_file><name>From Zwift</name><workout><Warmup Duration="600" PowerLow="0.4" PowerHigh="0.7"/><IntervalsT Repeat="4" OnDuration="30" OffDuration="30" OnPower="1.2" OffPower="0.5"/></workout></workout_file>') });
  await expect(page.getByRole('button', { name: /From Zwift/ })).toContainText('14 min');
});

test('the dashboard says what to do, and both styles work', async ({ page }) => {
  await begin(page);
  await tab(page, 'Ride');
  await page.getByRole('button', { name: 'Threshold', exact: true }).click(); // from the start screen, straight to that kind
  await expect(page.getByRole('button', { name: /^Threshold 5 × 5/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Easy spin/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Threshold 5 × 5/ }).click();
  await page.getByRole('button', { name: 'Ride this' }).click();
  await page.getByRole('radio', { name: 'Dolomite valley' }).click();
  await page.getByRole('button', { name: 'Start riding' }).click();
  await expect(page.getByTestId('time')).not.toHaveText('0:00');
  await page.getByRole('button', { name: 'Skip step' }).click();
  await expect(page.getByTestId('figure')).toHaveText(/^4:5\d$/);
  await expect(page.getByText('Down to 115 W next, for 3 min')).toBeVisible();
  const show = (power: number, stepAge = 30) => page.evaluate(([p, a]) => { const r = window.ridelabRide; r.step = () => {}; r.store.set({ power: p, power3: p, stepAge: a }); }, [power, stepAge]);
  const dash = page.getByRole('region', { name: 'Dashboard' });
  for (const style of ['corsa', 'tele']) {
    await expect(dash).toHaveClass(new RegExp(style));
    await show(150); await expect(page.getByTestId('say')).toHaveText('Add 80 W'); await expect(dash).toHaveAttribute('data-mood', 'push');
    await show(231); await expect(page.getByTestId('say')).toHaveText('On target'); await expect(page.getByTestId('power')).toHaveText('231');
    await show(290); await expect(page.getByTestId('say')).toHaveText('Back off 60 W');
    await page.getByRole('button', { name: 'Change dashboard' }).click();
  }
});

for (const route of ['Tuscan hills', 'Dolomite valley', 'Lakeside loop', 'Timber rollers', 'High pass']) {
  test(`the world stays inside its drawing budget on ${route}`, async ({ page }) => {
    await begin(page);
    await tab(page, 'Ride');
    await page.getByRole('radio', { name: route }).click();
    await page.getByRole('button', { name: 'Start riding' }).click();
    await expect(page.getByTestId('time')).not.toHaveText('0:00');
    const worst = await page.evaluate(() => {
      const w = window.ridelabWorld; const L = w.route.length; const max = { calls: 0, triangles: 0, geometries: 0 };
      for (let k = 0; k < 10; k++) { w.snap(); w.update({ distance: (k / 10) * L, speed: 8, cadence: 80, power: 200 }, 0.016); w.render(16); const s = w.stats(); for (const key of ['calls', 'triangles', 'geometries'] as const) max[key] = Math.max(max[key], s[key]); }
      return max;
    });
    expect(worst.calls).toBeLessThan(100);
    expect(worst.triangles).toBeLessThan(150_000);
    expect(worst.geometries).toBeLessThan(220); // scenery left behind is freed
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('button', { name: 'Discard ride' }).click();
    await page.getByRole('button', { name: 'Yes, throw it away' }).click();
  });
}

test('getaway: steer, outrun the cops, get busted, finish and buy a bike', async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('ridelab.garage')) localStorage.setItem('ridelab.garage', JSON.stringify({ points: 3900, earned: 3900 })); });
  await begin(page);
  await tab(page, 'Ride');
  await page.getByRole('radio', { name: 'Getaway' }).click();
  await page.getByLabel('How long').selectOption('15');
  await page.getByRole('button', { name: 'Start the getaway' }).click();
  await expect(page.getByTestId('say')).toHaveText('Warm up');
  await expect(page.getByTestId('time')).not.toHaveText('0:00');

  const lane = () => page.evaluate(() => window.ridelabRide.game.lane);
  await page.evaluate(() => window.ridelabDevices.sim.press('z')); // the Click steers
  await expect.poll(lane).toBe(-1);
  await expect(page.getByRole('button', { name: 'Move left' })).toBeDisabled();
  await page.keyboard.press('ArrowRight'); await expect.poll(lane).toBe(0);
  await page.getByRole('button', { name: 'Move right' }).click(); await expect.poll(lane).toBe(1);

  const set = async (watts: number) => { await page.evaluate((w) => { window.ridelabDevices.sim.effort = w; }, watts); await expect.poll(() => page.evaluate(() => window.ridelabDevices.live.power), { timeout: 20_000 })[watts > 200 ? 'toBeGreaterThan' : 'toBeLessThan'](watts > 200 ? 235 : 150); };
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowUp');
  await set(290);
  await page.evaluate(() => { const r = window.ridelabRide; while (!r.game.chasing) r.step(0.5); for (let i = 0; i < 20; i++) r.step(0.5); });
  await expect(page.getByTestId('gap')).toBeVisible();
  await expect(page.locator('.rear')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.ridelabWorld.stats().calls)).toBeLessThan(115);
  await page.evaluate(() => { const r = window.ridelabRide; while (r.game.chasing) r.step(0.5); });
  await expect.poll(() => page.evaluate(() => window.ridelabRide.game.result().escapes)).toBe(1);
  await expect(page.getByTestId('stash')).not.toHaveText('0');

  await set(110);
  await page.evaluate(() => { const r = window.ridelabRide; while (!r.game.chasing) r.step(0.5); while (r.game.chasing) r.step(0.5); });
  expect(await page.evaluate(() => window.ridelabRide.game.result().busts)).toBe(1);
  await page.evaluate(() => { const r = window.ridelabRide; while (!r.game.done) r.step(0.5); });
  await expect(page.getByText('You reached the hideout')).toBeVisible();
  const points = await page.evaluate(() => window.ridelabRide.game.result().points);
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Finish and save' }).click();
  await expect(page.getByRole('heading', { name: 'You against the cops' })).toBeVisible();
  await expect(page.getByText('Chase 1, got away')).toBeVisible();
  await expect(page.getByText('Chase 2, busted')).toBeVisible();

  await page.getByRole('button', { name: 'Open the garage' }).click();
  await expect(page.getByTestId('points')).toHaveText((3900 + points).toLocaleString('en-GB'));
  await page.getByRole('button', { name: 'Buy for 4,000' }).click();
  await expect(page.getByTestId('points')).toHaveText((points - 100).toLocaleString('en-GB'));
  await page.reload();
  await expect(page.getByRole('button', { name: `Garage, ${(points - 100).toLocaleString('en-GB')} points` })).toBeVisible(); // still there after a restart
});

test('the game stays inside the drawing budget', async ({ page }) => {
  await begin(page);
  await tab(page, 'Ride');
  await page.getByRole('radio', { name: 'Getaway' }).click();
  await page.getByRole('radio', { name: 'Tuscan hills' }).click(); // the busiest scenery
  await page.getByRole('button', { name: 'Start the getaway' }).click();
  await expect(page.getByTestId('time')).not.toHaveText('0:00');
  const worst = await page.evaluate(() => {
    const w = window.ridelabWorld; const g = window.ridelabRide.game; const max = { calls: 0, triangles: 0, geometries: 0 };
    w.rear = { x: 100, y: 10, w: 300, h: 110 };
    for (const f of w.route.forks) for (const on of [f, null]) {
      const d = f.from + 150; w.snap();
      w.update({ distance: d, speed: 8, cadence: 80, power: 200, game: { x: 0, on, items: g.items, trap: { from: d + 40, to: d + 190 }, cops: { gap: 20, cars: 3 } } }, 0.016); w.render(16);
      const s = w.stats(); for (const key of ['calls', 'triangles', 'geometries'] as const) max[key] = Math.max(max[key], s[key]);
    }
    return max;
  });
  expect(worst.calls).toBeLessThan(120);
  expect(worst.triangles).toBeLessThan(150_000);
  expect(worst.geometries).toBeLessThan(240);
});

test('city escape: pick turns, deliver a parcel, get chased, hide and get paid', async ({ page }) => {
  await begin(page);
  await tab(page, 'Ride');
  await page.getByRole('radio', { name: 'City Escape' }).click();
  await expect(page.getByRole('heading', { name: 'Saltlamp City' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'High pass' })).toHaveCount(0);
  await page.getByLabel('How long').selectOption('15');
  await page.getByRole('button', { name: 'Start the escape' }).click();
  await expect(page.getByTestId('say')).toHaveText('Warm up');
  await expect(page.getByTestId('time')).not.toHaveText('0:00');
  await expect(page.getByTestId('tip')).toContainText('Parcel');

  // The Click and the buttons both choose the way out of the junction.
  const turn = () => page.evaluate(() => window.ridelabRide.route.street.turn);
  await page.evaluate(() => window.ridelabDevices.sim.press('z'));
  await expect.poll(turn).toBe(-1);
  await expect(page.getByRole('button', { name: /^Left:/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /^Right:/ }).click();
  await expect.poll(turn).toBe(1);
  const turned = await page.evaluate(() => { const r = window.ridelabRide; const was = r.route.street; let n = 0; while (r.route.street.start === was.start && n++ < 400) r.step(0.25); return [was.dir, r.route.street.dir]; });
  expect(turned[1]).toBe((turned[0] + 1) % 4);

  // Put the parcel, then its address, at the end of the street being ridden.
  const nextJunction = () => page.evaluate(() => { const r = window.ridelabRide; const n = r.route.current; let k = 0; while (r.route.current === n && k++ < 600) r.step(0.25); });
  const goalAhead = (kind?: string) => page.evaluate((k) => { const g = window.ridelabRide.game; const s = g.trip.street; const d = [[0, 1], [-1, 0], [0, -1], [1, 0]][s.dir]; g.goal = { kind: k ?? g.goal.kind, i: s.i + d[0], j: s.j + d[1] }; }, kind);
  await goalAhead(); await nextJunction();
  await expect(page.getByTestId('tip')).toContainText('Take the parcel');
  await goalAhead(); await nextJunction();
  expect(await page.evaluate(() => window.ridelabRide.game.result().deliveries)).toBe(1);

  await page.evaluate(() => { const r = window.ridelabRide; while (!r.game.chasing) r.step(0.5); });
  await expect(page.getByTestId('gap')).toBeVisible();
  await expect(page.locator('.rear')).toBeVisible();
  // Hold them off for a while first, as you would on the way to a hideout.
  await page.evaluate(() => { const r = window.ridelabRide; for (let i = 0; i < 50; i++) { r.game.gap = 80; r.step(0.5); } });
  await goalAhead('hideout');
  // The last street could be a slow climb, so neither the clock nor the gap may end the chase before the hideout does.
  await page.evaluate(() => { const r = window.ridelabRide; const g = r.game; g.now.secs += 200; const n = r.route.current; let k = 0; while (r.route.current === n && k++ < 600) { g.gap = 90; r.step(0.25); } });
  expect(await page.evaluate(() => { const g = window.ridelabRide.game; return [g.result().hideouts, g.chasing]; })).toEqual([1, false]);
  await expect(page.getByTestId('stash')).not.toHaveText('0');

  await page.evaluate(() => { const r = window.ridelabRide; while (!r.game.done) r.step(0.5); });
  await expect(page.getByText('You made it. Keep riding')).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click(); // coins still count until then
  const points = await page.evaluate(() => window.ridelabRide.game.result().points);
  await page.getByRole('button', { name: 'Finish and save' }).click();
  await expect(page.getByRole('heading', { name: 'City Escape' })).toBeVisible();
  await expect(page.getByText(/Parcels delivered: [1-9]/)).toBeVisible();
  await expect(page.getByText('Chase 1, got away')).toBeVisible();
  await page.getByRole('button', { name: 'Open the garage' }).click();
  await expect(page.getByTestId('points')).toHaveText(points.toLocaleString('en-GB'));
});

test('the city stays inside the drawing budget', async ({ page }) => {
  await begin(page);
  await tab(page, 'Ride');
  await page.getByRole('radio', { name: 'City Escape' }).click();
  await page.getByRole('button', { name: 'Start the escape' }).click();
  await expect(page.getByTestId('time')).not.toHaveText('0:00');
  await expect.poll(() => page.evaluate(() => !!window.ridelabWorld?.stats().calls)).toBe(true);
  const worst = await page.evaluate(() => {
    const w = window.ridelabWorld; const g = window.ridelabRide.game; const max = { calls: 0, triangles: 0, geometries: 0 };
    w.wet = true; w.quality = 'auto';
    // Ride a long way through different streets, drawing now and then with the reflections and the rear view on.
    let d = g.trip.street.start;
    for (let n = 0; n < 24; n++) {
      const was = g.trip.current;
      while (g.trip.current === was) { d += 1; if (g.trip.advance(d) === 'street') g.trip.choose((n % 3) - 1); }
      w.snap(); w.rear = { x: 100, y: 10, w: 300, h: 110 };
      w.update({ distance: d + 8, speed: 8, cadence: 80, power: 200, game: { x: 0, on: null, items: [], trap: null, cops: { gap: 20, cars: 3 }, city: g.view() } }, 0.016); w.render(16);
      const s = w.stats(); for (const key of ['calls', 'triangles', 'geometries'] as const) max[key] = Math.max(max[key], s[key]);
    }
    return max;
  });
  expect(worst.calls).toBeLessThan(120);
  expect(worst.triangles).toBeLessThan(200_000);
  expect(worst.geometries).toBeLessThan(120);
});
