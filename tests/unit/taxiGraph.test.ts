import { describe, expect, it } from 'vitest';
import { TaxiGraph } from '../../src/sim/taxiGraph';
import type { RunwayEntity, StandEntity } from '../../src/core/types';

function makeTestAirfield(): { runways: RunwayEntity[]; stands: StandEntity[] } {
  const runways: RunwayEntity[] = [
    {
      id: 'rwy_1',
      name: '09/27',
      x: 0,
      z: -105,
      length: 1800,
      width: 45,
      headingDeg: 90,
      activeEnd: 0,
      reinforced: false,
      ilsCategory: 1,
      condition: 100,
      snowDepth: 0,
      wetness: 0,
      occupiedBy: null,
      approachClearedBy: null,
      closed: false,
    },
  ];
  const stands: StandEntity[] = [
    {
      id: 'stand_A1',
      label: 'A1',
      x: -80,
      z: 42,
      headingDeg: 180,
      sizeClass: 'small',
      maxWingspan: 30,
      hasJetway: false,
      jetwayProgress: 0,
      occupiedBy: null,
      reservedBy: null,
      terminalId: 'term_1',
      nodeId: 'node_stand_A1',
      pushbackNodeId: 'pb_stand_A1',
    },
    {
      id: 'stand_B1',
      label: 'B1',
      x: 80,
      z: 42,
      headingDeg: 180,
      sizeClass: 'medium',
      maxWingspan: 42,
      hasJetway: true,
      jetwayProgress: 0,
      occupiedBy: null,
      reservedBy: null,
      terminalId: 'term_1',
      nodeId: 'node_stand_B1',
      pushbackNodeId: 'pb_stand_B1',
    },
  ];
  return { runways, stands };
}

describe('TaxiGraph A* & Reservation System', () => {
  it('builds a connected airfield network and routes from runway exit to stand', () => {
    const graph = new TaxiGraph();
    const { runways, stands } = makeTestAirfield();
    graph.rebuildAirfieldNetwork(runways, stands);

    const route = graph.findRoute('rwy_1_exithold_R', 'node_stand_A1', 27, 'ac_1', true);
    expect(route).not.toBeNull();
    expect(route!.nodeIds[0]).toBe('rwy_1_exithold_R');
    expect(route!.nodeIds[route!.nodeIds.length - 1]).toBe('node_stand_A1');
    expect(route!.totalLength).toBeGreaterThan(0);
  });

  it('enforces exclusive segment/node reservations and supports deadlock break', () => {
    const graph = new TaxiGraph();
    const { runways, stands } = makeTestAirfield();
    graph.rebuildAirfieldNetwork(runways, stands);

    const acquiredA = graph.tryReserveNext('ac_1', 'twy_A_2', 'twy_A_3', false);
    expect(acquiredA).toBe(true);

    // Second aircraft blocked while first holds segment & node
    const blockedB = graph.tryReserveNext('ac_2', 'twy_A_2', 'twy_A_3', false);
    expect(blockedB).toBe(false);

    // Deadlock break allows priority override after wait threshold
    const brokenB = graph.tryReserveNext('ac_2', 'twy_A_2', 'twy_A_3', true);
    expect(brokenB).toBe(true);

    graph.releaseAllForAircraft('ac_2');
    expect(graph.getNode('twy_A_3')?.reservedBy).toBeNull();
  });

  it('routes around occupied/congested segments when parallel taxiways exist', () => {
    const graph = new TaxiGraph();
    const { runways, stands } = makeTestAirfield();
    graph.rebuildAirfieldNetwork(runways, stands);

    // Saturate Alpha center segment so A* routes via Bravo
    const seg = graph.getSegmentBetween('twy_A_2', 'twy_A_3');
    expect(seg).toBeDefined();
    seg!.reservedBy = 'ac_blocker';
    seg!.congestion = 1.0;

    const route = graph.findRoute('twy_A_2', 'twy_A_4', 35, 'ac_2', true);
    expect(route).not.toBeNull();
    expect(route!.nodeIds.includes('twy_B_2') || route!.nodeIds.includes('twy_B_3')).toBe(true);
  });
});
