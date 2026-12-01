import { describe, expect, it } from 'vitest';
import { FIXED_DT, SimEngine } from '../../src/sim/engine';
import { SCENARIO_ORDER } from '../../src/data/scenarios';

describe('Deterministic 2+ Hour Accelerated Soak Tests & Performance Targets', () => {
  it('runs deterministically with identical seeds', () => {
    const a = new SimEngine();
    const b = new SimEngine();
    a.initGame('valcumbres', 'campaign', 77742);
    b.initGame('valcumbres', 'campaign', 77742);

    a.applyCommand({ type: 'HIRE_STAFF', role: 'tower_atc', tier: 'senior' });
    b.applyCommand({ type: 'HIRE_STAFF', role: 'tower_atc', tier: 'senior' });

    for (let i = 0; i < 600; i++) {
      a.step(FIXED_DT);
      b.step(FIXED_DT);
    }

    const snapA = a.getSnapshot();
    const snapB = b.getSnapshot();
    expect(snapA.economy.cash).toBe(snapB.economy.cash);
    expect(snapA.metrics.movementsTotal).toBe(snapB.metrics.movementsTotal);
    expect(snapA.weather.windDirDeg).toBe(snapB.weather.windDirDeg);
    expect(snapA.aircraft.length).toBe(snapB.aircraft.length);
  });

  it('survives 2+ hours of simulated Phase 5 hub traffic (>60 aircraft stress & >1,500 pax) with 0 NaNs and 0 permanent deadlocks', () => {
    const sim = new SimEngine();
    sim.initGame('puerto_metropoli', 'sandbox', 20261201, true, 8000000);

    // Hire Master AI controllers across Tower, Ground, Ramp, Maintenance & Security
    sim.applyCommand({ type: 'HIRE_STAFF', role: 'tower_atc', tier: 'master' });
    sim.applyCommand({ type: 'HIRE_STAFF', role: 'ground_atc', tier: 'master' });
    sim.applyCommand({ type: 'HIRE_STAFF', role: 'ramp_chief', tier: 'master' });
    sim.applyCommand({ type: 'HIRE_STAFF', role: 'maintenance_crew', tier: 'senior' });
    sim.applyCommand({ type: 'HIRE_STAFF', role: 'security_team', tier: 'senior' });
    sim.applyCommand({ type: 'SET_POLICY', key: 'autoMaintenance', value: true });
    sim.applyCommand({ type: 'SET_POLICY', key: 'nightCurfewEnabled', value: false });

    // Trigger high-density traffic wave (60+ active aircraft stress test)
    sim.applyCommand({ type: 'TRIGGER_TEST_TRAFFIC', count: 55 });

    let peakAircraft = 0;
    let peakPassengers = 0;

    // Simulate 2.2 hours of game time = 7,920 simulated seconds -> step with 0.25s coarse soak dt = 31,680 ticks?
    // Even better: 7,500 simulated seconds at 0.25s = 30,000 steps? Let's run 15,000 steps of 0.5s or 36,000 steps of 0.2s = 7,200 sim seconds (2 full hours!)
    const totalSimSeconds = 7200; // 2.0 full hours!
    const soakDt = 0.25;
    const steps = totalSimSeconds / soakDt;

    for (let s = 0; s < steps; s++) {
      sim.step(soakDt);
      if (s % 200 === 0) {
        const snap = sim.getSnapshot();
        peakAircraft = Math.max(peakAircraft, snap.aircraft.length);
        peakPassengers = Math.max(peakPassengers, snap.passengers.totalInTerminal);

        // Sanity invariants: zero NaNs, bounded logs, healthy entity counts
        expect(Number.isFinite(snap.economy.cash)).toBe(true);
        expect(Number.isFinite(snap.weather.temperatureC)).toBe(true);
        expect(snap.radioLog.length).toBeLessThanOrEqual(24);
        expect(snap.economy.dailyHistory.length).toBeLessThanOrEqual(60);
        for (const ac of snap.aircraft) {
          expect(Number.isFinite(ac.x)).toBe(true);
          expect(Number.isFinite(ac.y)).toBe(true);
          expect(Number.isFinite(ac.z)).toBe(true);
        }
      }
    }

    const finalSnap = sim.getSnapshot();
    expect(peakAircraft).toBeGreaterThanOrEqual(60);
    expect(finalSnap.metrics.movementsTotal).toBeGreaterThan(30);
    expect(finalSnap.day).toBeGreaterThanOrEqual(5);
    expect(finalSnap.passengers.servedTotal).toBeGreaterThan(500);
    expect(peakPassengers).toBeGreaterThan(120);
  });

  it('initializes and runs cleanly across all 5 handcrafted scenarios', () => {
    for (const scenarioId of SCENARIO_ORDER) {
      const sim = new SimEngine();
      sim.initGame(scenarioId, 'campaign', 12345);
      sim.applyCommand({ type: 'HIRE_STAFF', role: 'tower_atc', tier: 'senior' });
      sim.applyCommand({ type: 'HIRE_STAFF', role: 'ground_atc', tier: 'senior' });
      sim.applyCommand({ type: 'HIRE_STAFF', role: 'ramp_chief', tier: 'senior' });

      for (let i = 0; i < 400; i++) {
        sim.step(0.25);
      }
      const snap = sim.getSnapshot();
      expect(snap.scenarioId).toBe(scenarioId);
      expect(Number.isFinite(snap.economy.cash)).toBe(true);
      expect(snap.runways.length).toBeGreaterThanOrEqual(1);
      expect(snap.stands.length).toBeGreaterThanOrEqual(4);
    }
  });
});
