import { describe, expect, it } from 'vitest';
import { PassengerFlowSystem } from '../../src/sim/passengerFlow';
import { DeterministicRng } from '../../src/core/rng';
import type { BuildingEntity, StandEntity } from '../../src/core/types';

describe('PassengerFlowSystem (2D Flow Fields)', () => {
  it('simulates 1,800+ passengers smoothly through flow fields and packs render coordinates', () => {
    const flow = new PassengerFlowSystem();
    const rng = new DeterministicRng(101);
    const buildings: BuildingEntity[] = [
      { id: 't1', type: 'terminal_mega', x: 0, z: 88, width: 148, depth: 44, rotationDeg: 0, condition: 100, level: 1, active: true, profitPerHour: 1000 },
      { id: 's1', type: 'security_checkpoint', x: -12, z: 90, width: 18, depth: 14, rotationDeg: 0, condition: 100, level: 1, active: true, profitPerHour: 0 },
      { id: 'c1', type: 'customs_hall', x: 24, z: 86, width: 32, depth: 20, rotationDeg: 0, condition: 100, level: 1, active: true, profitPerHour: 0 },
    ];
    const stand: StandEntity = {
      id: 'stand_C1',
      label: 'C1',
      x: 0,
      z: 46,
      headingDeg: 180,
      sizeClass: 'large',
      maxWingspan: 82,
      hasJetway: true,
      jetwayProgress: 1,
      occupiedBy: null,
      reservedBy: null,
      terminalId: 't1',
      nodeId: 'node_C1',
      pushbackNodeId: 'pb_C1',
    };

    flow.rebuildFlowFields(buildings, [stand]);
    flow.spawnBatch({ count: 1200, kind: 'departing', stand, terminalX: 0, terminalZ: 88, rng });
    flow.spawnBatch({ count: 400, kind: 'arriving', stand, terminalX: 0, terminalZ: 88, rng });
    flow.spawnBatch({ count: 250, kind: 'connecting', stand, terminalX: 0, terminalZ: 88, rng });

    expect(flow.getActiveCount()).toBe(1850);

    let stats = flow.step(0.05, {
      securityThroughput: 1.2,
      customsEnabled: true,
      customsThroughput: 1.1,
      baggageWorking: true,
      terminalQuality: 0.9,
      powerOutage: false,
      rng,
    });
    const packed = flow.packRenderPositions();
    expect(packed.length).toBe(stats.totalInTerminal * 4);
    for (let i = 0; i < packed.length; i++) {
      expect(Number.isFinite(packed[i])).toBe(true);
    }

    // Advance 90 seconds of simulated flow and verify passengers complete journeys
    for (let step = 0; step < 1800; step++) {
      stats = flow.step(0.05, {
        securityThroughput: 1.4,
        customsEnabled: true,
        customsThroughput: 1.3,
        baggageWorking: true,
        terminalQuality: 0.95,
        powerOutage: false,
        rng,
      });
    }
    expect(stats.servedTotal).toBeGreaterThan(200);
    expect(stats.avgSatisfaction).toBeGreaterThanOrEqual(45);
  });
});
