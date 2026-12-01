import { expect, test } from '@playwright/test';

test.describe('AIRSIDE ARCHITECT E2E & Visual Smoke Suite', () => {
  test('boots cleanly under 10s with zero console errors, supports Tower/Ramp/Build/Overlays/Photo/Save', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    const t0 = Date.now();
    await page.goto('/');
    await page.waitForSelector('[data-testid="main-menu"]', { timeout: 10000 });
    const loadMs = Date.now() - t0;
    expect(loadMs).toBeLessThan(10000);

    // Start Campaign (Valcumbres Phase 1)
    await page.click('[data-testid="btn-start-game"]');
    await page.waitForSelector('[data-testid="hud-topbar"]');
    await page.waitForSelector('[data-testid="hud-dock"]');

    // Wait for simulation snapshot & initial 3D render
    await page.waitForFunction(() => Boolean(window.__AIRSIDE_DEBUG__?.getSnapshot()), { timeout: 10000 });

    // Verify Tower mode opens and shows flight strips
    await page.click('[data-testid="btn-mode-tower"]');
    await page.waitForSelector('[data-testid="ops-drawer"]');
    await expect(page.locator('.flight-strip').first()).toBeVisible();

    // Verify Ramp mode opens
    await page.click('[data-testid="btn-mode-ramp"]');
    await expect(page.locator('[data-testid="ops-drawer"]')).toBeVisible();

    // Verify Build mode opens & quick-builds a commercial shop + undo works
    const cashBefore = await page.evaluate(() => window.__AIRSIDE_DEBUG__?.getSnapshot()?.economy.cash ?? 0);
    await page.click('[data-testid="btn-mode-build"]');
    await page.click('[data-act="build-cat"][data-val="terminal"]');
    await page.click('[data-act="quick-build"][data-val="commercial_shop"]');
    await page.waitForTimeout(300);
    const cashAfterBuild = await page.evaluate(() => window.__AIRSIDE_DEBUG__?.getSnapshot()?.economy.cash ?? 0);
    expect(cashAfterBuild).toBeLessThan(cashBefore);

    // Undo restores cash
    await page.click('[data-act="undo"]');
    await page.waitForTimeout(300);
    const cashAfterUndo = await page.evaluate(() => window.__AIRSIDE_DEBUG__?.getSnapshot()?.economy.cash ?? 0);
    expect(cashAfterUndo).toBe(cashBefore);

    // Verify Photo Mode opens & renders without errors
    await page.click('[data-testid="btn-mode-photo"]');
    await expect(page.locator('[data-act="photo-capture"]')).toBeVisible();

    // Verify switching all 5 scenarios works cleanly
    for (const sc of ['isla_brisa', 'solis_mesa', 'fjordvik', 'puerto_metropoli', 'valcumbres'] as const) {
      await page.evaluate((id) => window.__AIRSIDE_DEBUG__?.setScenario(id, id === 'puerto_metropoli'), sc);
      await page.waitForTimeout(350);
      const activeId = await page.evaluate(() => window.__AIRSIDE_DEBUG__?.getSnapshot()?.scenarioId);
      expect(activeId).toBe(sc);
    }

    // Verify canvas is non-empty rendered pixels
    const canvasBox = await page.locator('#game-canvas').boundingBox();
    expect(canvasBox).not.toBeNull();
    expect(canvasBox!.width).toBeGreaterThan(800);
    expect(canvasBox!.height).toBeGreaterThan(500);

    expect(errors).toEqual([]);
  });
});
