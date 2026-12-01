import { describe, expect, it } from 'vitest';
import { SimEngine } from '../../src/sim/engine';
import { migrateSaveData } from '../../src/core/save';

describe('Economy, Specializations, Phases & Save/Load Migrations', () => {
  it('enforces specialization incompatibilities and costs cleanly', () => {
    const sim = new SimEngine();
    sim.applyCommand({ type: 'INIT_GAME', scenarioId: 'valcumbres', gameMode: 'sandbox', sandboxAllPhases: true, startingCash: 5000000 });

    sim.applyCommand({ type: 'TOGGLE_SPECIALIZATION', specId: 'premium_airport' });
    expect(sim.getSnapshot().specializations).toContain('premium_airport');

    // Low-cost conflicts with premium — must be rejected
    sim.applyCommand({ type: 'TOGGLE_SPECIALIZATION', specId: 'low_cost_base' });
    expect(sim.getSnapshot().specializations).not.toContain('low_cost_base');

    // Green airport is compatible with premium
    sim.applyCommand({ type: 'TOGGLE_SPECIALIZATION', specId: 'green_airport' });
    expect(sim.getSnapshot().specializations).toEqual(['premium_airport', 'green_airport']);
    expect(sim.getSnapshot().economy.safEnabled).toBe(true);
  });

  it('handles loans, construction undo/redo, and fees accurately', () => {
    const sim = new SimEngine();
    const initialCash = sim.getSnapshot().economy.cash;

    sim.applyCommand({ type: 'TAKE_LOAN', kind: 'bank_loan', amount: 250000 });
    expect(sim.getSnapshot().economy.cash).toBe(initialCash + 250000);
    expect(sim.getSnapshot().economy.loans.length).toBe(1);

    const cashBeforeBuild = sim.getSnapshot().economy.cash;
    sim.applyCommand({ type: 'BUILD_STRUCTURE', buildingType: 'commercial_shop', x: 48, z: 96 });
    expect(sim.getSnapshot().economy.cash).toBeLessThan(cashBeforeBuild);
    expect(sim.getSnapshot().canUndo).toBe(true);

    sim.applyCommand({ type: 'UNDO' });
    expect(sim.getSnapshot().economy.cash).toBe(cashBeforeBuild);
    expect(sim.getSnapshot().canRedo).toBe(true);

    sim.applyCommand({ type: 'REDO' });
    expect(sim.getSnapshot().economy.cash).toBeLessThan(cashBeforeBuild);
  });

  it('serializes, migrates v0->v1, and restores full simulation state deterministically', () => {
    const sim = new SimEngine();
    sim.applyCommand({ type: 'INIT_GAME', scenarioId: 'fjordvik', gameMode: 'campaign', seed: 9991 });
    for (let i = 0; i < 60; i++) sim.step(0.05);

    const savedJson = sim.serializeSave('slot_test', 'Fjordvik Test');
    const snapshotBefore = sim.getSnapshot();

    // Test loading into a fresh engine
    const sim2 = new SimEngine();
    sim2.loadFromSave(savedJson);
    const snapshotAfter = sim2.getSnapshot();

    expect(snapshotAfter.scenarioId).toBe('fjordvik');
    expect(snapshotAfter.day).toBe(snapshotBefore.day);
    expect(snapshotAfter.economy.cash).toBe(snapshotBefore.economy.cash);
    expect(snapshotAfter.aircraft.length).toBe(snapshotBefore.aircraft.length);

    // Test legacy v0 schema migration
    const parsed = JSON.parse(savedJson) as Record<string, unknown>;
    const legacyV0 = { state: parsed.state, rngState: parsed.rngState };
    const migrated = migrateSaveData(legacyV0);
    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.state).toBeDefined();
  });
});
