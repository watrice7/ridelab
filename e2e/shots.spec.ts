import { test, type Page } from '@playwright/test';
import { exportZip } from './history';

/** Pictures for looking at, not a check. Run with SHOTS=<folder> npx playwright test shots */
const dir = process.env.SHOTS;
test.skip(!dir, 'only runs when SHOTS names a folder');
declare const window: any; // eslint-disable-line @typescript-eslint/no-explicit-any

const SIZES = { ipad: { width: 1180, height: 820 }, phone: { width: 390, height: 844 }, wide: { width: 844, height: 390 } } as const;
const go = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name }).click();

async function setup(page: Page, size: keyof typeof SIZES, dark: boolean) {
  await page.setViewportSize(SIZES[size]);
  await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
  await page.goto('/');
  await page.getByLabel('FTP (W)').fill('240');
  await page.getByRole('button', { name: 'Continue' }).click();
}
const snap = (page: Page, name: string, full = false) => page.waitForTimeout(500).then(() => (full
  ? page.evaluate(() => { const b = document.querySelector('.body') as HTMLElement; b.style.height = 'auto'; b.style.overflow = 'visible'; document.documentElement.style.height = 'auto'; document.body.style.height = 'auto'; (document.querySelector('#root') as HTMLElement).style.height = 'auto'; (document.querySelector('.app') as HTMLElement).style.height = 'auto'; }) : undefined))
  .then(() => page.screenshot({ path: `${dir}/${name}.png`, fullPage: full }));

for (const [size, dark] of [['ipad', false], ['phone', true]] as const) {
  test(`analysis ${size}`, async ({ page }) => {
    await setup(page, size, dark);
    await go(page, 'History');
    await page.locator('#ride-files').setInputFiles({ name: 'export.zip', mimeType: 'application/zip', buffer: exportZip(26).zip });
    await page.getByText('Finished.').waitFor({ timeout: 45_000 });
    await snap(page, `${size}-history`);
    await go(page, 'Trends'); await snap(page, `${size}-trends`, true);
    await go(page, 'History'); await page.locator('.rides button', { hasText: 'VO2 intervals' }).first().click();
    await page.getByText('Best power for every duration').waitFor();
    await snap(page, `${size}-activity`, true);
  });
}
for (const size of ['ipad', 'phone', 'wide'] as const) {
  test(`riding ${size}`, async ({ page }) => {
    await setup(page, size, size === 'phone');
    await page.evaluate(() => window.ridelabDevices.setSimulated(true));
    await snap(page, `${size}-home`);
    await page.getByRole('button', { name: 'Start riding' }).click();
    await page.waitForTimeout(3000);
    await page.evaluate(() => { for (let i = 0; i < 260; i++) window.ridelabRide.step(1); });
    await page.waitForTimeout(3500);
    await snap(page, `${size}-ride`);
    await page.getByRole('button', { name: 'Pause' }).click(); await page.getByRole('button', { name: 'Discard ride' }).click(); await page.getByRole('button', { name: /Yes/ }).click();
    await go(page, 'Workouts'); await snap(page, `${size}-workouts`);
    await page.getByRole('button', { name: /^Over-unders/ }).click(); await snap(page, `${size}-detail`);
    await page.getByRole('button', { name: 'Ride this' }).click(); await page.getByRole('button', { name: 'Start riding' }).click();
    await page.waitForTimeout(2500);
    await page.evaluate(() => { for (let i = 0; i < 790; i++) window.ridelabRide.step(1); });
    await page.waitForTimeout(4000);
    await snap(page, `${size}-workout-ride`);
    await page.getByRole('button', { name: 'Pause' }).click(); await page.getByRole('button', { name: 'Discard ride' }).click(); await page.getByRole('button', { name: /Yes/ }).click();
    await go(page, 'Devices'); await snap(page, `${size}-devices`);
    await go(page, 'Settings'); await snap(page, `${size}-settings`);
  });
}

for (const size of ['ipad', 'phone', 'wide'] as const) {
  test(`getaway ${size}`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('ridelab.garage', JSON.stringify({ points: 6200, earned: 24_000, best: 5400, owned: ['runabout', 'goat', 'dart'], bike: 'dart', paid: [] })));
    await setup(page, size, size === 'phone');
    await page.evaluate(() => window.ridelabDevices.setSimulated(true));
    await page.getByRole('radio', { name: 'Getaway' }).click();
    await snap(page, `${size}-game-home`);
    await page.getByRole('button', { name: /^Garage/ }).click(); await snap(page, `${size}-garage`);
    await page.getByRole('button', { name: 'Back to ride' }).click();
    await page.getByRole('button', { name: 'Start the getaway' }).click();
    await page.waitForTimeout(3000);
    await page.evaluate(() => { const r = window.ridelabRide; const g = r.game; g.lane = -1; while ((g.state(r.store.get().distance).fork?.in ?? 999) > 130) r.step(0.5); });
    await page.waitForTimeout(2500); await snap(page, `${size}-game-fork`);
    await page.evaluate(() => { const r = window.ridelabRide; while (!r.game.chasing) r.step(0.5); r.game.gap = 16; });
    await page.waitForTimeout(3500); await snap(page, `${size}-game-chase`);
  });
}
for (const size of ['ipad', 'phone', 'wide'] as const) {
  test(`city ${size}`, async ({ page }) => {
    await setup(page, size, size === 'phone');
    await page.evaluate(() => window.ridelabDevices.setSimulated(true));
    await page.getByRole('radio', { name: 'City Escape' }).click();
    await page.waitForTimeout(3000); await snap(page, `${size}-city-home`);
    await page.getByRole('button', { name: 'Start the escape' }).click();
    await page.waitForTimeout(2500);
    // Software drawing is slow, so ask for the full picture each time.
    const full = () => page.evaluate(() => { window.ridelabWorld.wet = true; });
    await page.evaluate(() => { const r = window.ridelabRide; for (let i = 0; i < 130; i++) r.step(0.5); while (r.route.toJunction(r.store.get().distance) > 45 || r.route.toJunction(r.store.get().distance) < 25) r.step(0.2); r.take(1); });
    await full(); await page.waitForTimeout(900); await snap(page, `${size}-city-turn`);
    await page.evaluate(() => { const r = window.ridelabRide; while (!r.game.chasing) r.step(0.5); for (let i = 0; i < 12; i++) r.step(0.5); while (r.route.toJunction(r.store.get().distance) < 50) r.step(0.2); r.game.gap = 22; });
    await full(); await page.waitForTimeout(900); await snap(page, `${size}-city-chase`);
  });
}
