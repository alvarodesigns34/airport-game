import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve(process.cwd(), 'docs/screenshots');
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 4179;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Preview server did not start at ${url}`);
}

async function run() {
  const server = spawn('./node_modules/.bin/vite', ['preview', '--port', String(PORT), '--host', '127.0.0.1', '--bypass-lock'], {
    stdio: 'pipe',
  });

  try {
    await waitForServer(BASE_URL);

    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
        '--no-sandbox',
      ],
    });

    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const consoleErrors = [];
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => consoleErrors.push(e.message));

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__AIRSIDE_DEBUG__?.getSnapshot()), { timeout: 15000 });

    // Dismiss main menu & pause sim gently after initial frames so reference cameras are crisp
    await page.evaluate(() => {
      window.__AIRSIDE_DEBUG__.setMainMenuVisible(false);
      window.__AIRSIDE_DEBUG__.setScenario('valcumbres', false);
    });
    await page.waitForTimeout(1200);

    // 4 Mandatory Reference Cameras on Phase 1 / Valcumbres
    const refShots = [
      {
        name: 'ref_01_dawn_clear.png',
        hours: 6.25,
        weather: 'clear',
        pos: [155, 68, 170],
        target: [-15, 4, -22],
        cutaway: false,
        hideUi: false,
      },
      {
        name: 'ref_02_noon_detail.png',
        hours: 13.0,
        weather: 'partly_cloudy',
        pos: [-26, 62, 142],
        target: [-20, 3, 56],
        cutaway: true,
        hideUi: false,
      },
      {
        name: 'ref_03_sunset_golden.png',
        hours: 18.75,
        weather: 'partly_cloudy',
        pos: [125, 32, 95],
        target: [-45, 6, 18],
        cutaway: false,
        hideUi: false,
      },
      {
        name: 'ref_04_night_rain.png',
        hours: 22.5,
        weather: 'rain',
        pos: [165, 58, 130],
        target: [-20, 4, -38],
        cutaway: false,
        hideUi: false,
      },
    ];

    const metricsLog = [];

    for (const shot of refShots) {
      await page.evaluate((s) => {
        const dbg = window.__AIRSIDE_DEBUG__;
        dbg.setCutaway(s.cutaway);
        dbg.setHideUi(s.hideUi);
        dbg.setTimeAndWeather(s.hours, s.weather);
        dbg.setCameraPose(s.pos, s.target);
        dbg.sendCommand({ type: 'SET_TIME_SCALE', timeScale: 0 });
      }, shot);
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(OUT_DIR, shot.name) });
      const m = await page.evaluate(() => window.__AIRSIDE_DEBUG__.getMetrics());
      metricsLog.push({ shot: shot.name, ...m });
    }

    // Also capture Showcase Shots of all other 4 scenarios (Phase 5 Megahub, Island, Desert, Nordic Snow)
    const scenarioShots = [
      { name: 'scenario_isla_brisa.png', id: 'isla_brisa', hub: true, hours: 10.5, weather: 'clear', pos: [170, 72, 185], target: [-10, 4, -10] },
      { name: 'scenario_solis_mesa.png', id: 'solis_mesa', hub: true, hours: 17.5, weather: 'clear', pos: [-165, 62, 165], target: [0, 4, -20] },
      { name: 'scenario_fjordvik_snow.png', id: 'fjordvik', hub: true, hours: 11.0, weather: 'snow', pos: [160, 62, 160], target: [-15, 4, -25] },
      { name: 'scenario_puerto_metropoli_hub.png', id: 'puerto_metropoli', hub: true, hours: 21.8, weather: 'partly_cloudy', pos: [195, 78, 195], target: [-15, 6, -35] },
    ];

    for (const sc of scenarioShots) {
      await page.evaluate((s) => {
        const dbg = window.__AIRSIDE_DEBUG__;
        dbg.setScenario(s.id, s.hub);
        dbg.setCutaway(false);
        dbg.setTimeAndWeather(s.hours, s.weather);
        dbg.setCameraPose(s.pos, s.target);
        dbg.sendCommand({ type: 'SET_TIME_SCALE', timeScale: 0 });
      }, sc);
      await page.waitForTimeout(1000);
      await page.screenshot({ path: path.join(OUT_DIR, sc.name) });
      const m = await page.evaluate(() => window.__AIRSIDE_DEBUG__.getMetrics());
      metricsLog.push({ shot: sc.name, ...m });
    }

    console.log(JSON.stringify({ consoleErrors, metricsLog }, null, 2));
    await browser.close();
    if (consoleErrors.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    server.kill('SIGTERM');
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
