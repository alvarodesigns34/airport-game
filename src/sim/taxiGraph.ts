import type { RunwayEntity, StandEntity, TaxiNode, TaxiSegment } from '../core/types';

export interface RouteResult {
  nodeIds: string[];
  totalLength: number;
}

/**
 * Airfield taxiway & runway graph with weighted A* pathfinding and
 * deadlock-free exclusive segment/node reservation management.
 */
export class TaxiGraph {
  public nodes: Map<string, TaxiNode> = new Map();
  public segments: Map<string, TaxiSegment> = new Map();
  public adjacency: Map<string, TaxiSegment[]> = new Map();

  public clear(): void {
    this.nodes.clear();
    this.segments.clear();
    this.adjacency.clear();
  }

  public addNode(node: TaxiNode): void {
    this.nodes.set(node.id, node);
    if (!this.adjacency.has(node.id)) {
      this.adjacency.set(node.id, []);
    }
  }

  public addSegment(seg: TaxiSegment): void {
    this.segments.set(seg.id, seg);
    const fromList = this.adjacency.get(seg.from);
    if (fromList) fromList.push(seg);
    if (seg.bidirectional) {
      const toList = this.adjacency.get(seg.to);
      if (toList) toList.push(seg);
    }
  }

  public loadFromArrays(nodes: TaxiNode[], segments: TaxiSegment[]): void {
    this.clear();
    for (const n of nodes) this.addNode(n);
    for (const s of segments) this.addSegment(s);
  }

  public getNode(id: string): TaxiNode | undefined {
    return this.nodes.get(id);
  }

  public getSegmentBetween(a: string, b: string): TaxiSegment | undefined {
    const list = this.adjacency.get(a);
    if (!list) return undefined;
    for (const seg of list) {
      if ((seg.from === a && seg.to === b) || (seg.bidirectional && seg.from === b && seg.to === a)) {
        return seg;
      }
    }
    return undefined;
  }

  /**
   * Weighted A* search from startNodeId to goalNodeId respecting wingspan limits
   * and avoiding congested or occupied segments.
   */
  public findRoute(
    startNodeId: string,
    goalNodeId: string,
    wingspanM: number,
    aircraftId: string,
    avoidRunwaySegments = true,
  ): RouteResult | null {
    const start = this.nodes.get(startNodeId);
    const goal = this.nodes.get(goalNodeId);
    if (!start || !goal) return null;
    if (startNodeId === goalNodeId) return { nodeIds: [startNodeId], totalLength: 0 };

    const open = new Set<string>([startNodeId]);
    const cameFrom = new Map<string, string>();
    const gScore = new Map<string, number>([[startNodeId, 0]]);
    const fScore = new Map<string, number>([[startNodeId, Math.hypot(goal.x - start.x, goal.z - start.z)]]);

    while (open.size > 0) {
      let current = '';
      let bestF = Infinity;
      for (const id of open) {
        const f = fScore.get(id) ?? Infinity;
        if (f < bestF) {
          bestF = f;
          current = id;
        }
      }
      if (!current) break;
      if (current === goalNodeId) {
        const path: string[] = [current];
        let cursor = current;
        while (cameFrom.has(cursor)) {
          cursor = cameFrom.get(cursor)!;
          path.push(cursor);
        }
        path.reverse();
        return { nodeIds: path, totalLength: gScore.get(goalNodeId) ?? 0 };
      }

      open.delete(current);
      const edges = this.adjacency.get(current) ?? [];
      for (const seg of edges) {
        const neighborId = seg.from === current ? seg.to : seg.from;
        if (!seg.bidirectional && seg.from !== current) continue;
        if (seg.maxWingspan < wingspanM * 0.92 && neighborId !== goalNodeId) continue;
        if (avoidRunwaySegments && seg.isRunway && neighborId !== goalNodeId && current !== startNodeId) {
          continue;
        }

        const neighbor = this.nodes.get(neighborId);
        if (!neighbor) continue;

        let penalty = seg.length * (1 + seg.congestion * 1.4);
        if (seg.reservedBy && seg.reservedBy !== aircraftId) {
          penalty += 95;
        }
        if (neighbor.reservedBy && neighbor.reservedBy !== aircraftId && neighborId !== goalNodeId) {
          penalty += 75;
        }
        // Avoid cutting through occupied stands
        if (neighbor.kind === 'stand' && neighborId !== goalNodeId && neighborId !== startNodeId) {
          penalty += 5000;
        }

        const tentativeG = (gScore.get(current) ?? Infinity) + penalty;
        if (tentativeG < (gScore.get(neighborId) ?? Infinity)) {
          cameFrom.set(neighborId, current);
          gScore.set(neighborId, tentativeG);
          const h = Math.hypot(goal.x - neighbor.x, goal.z - neighbor.z);
          fScore.set(neighborId, tentativeG + h);
          open.add(neighborId);
        }
      }
    }

    // Fallback: relax wingspan/runway constraint so aircraft is never permanently stranded
    if (avoidRunwaySegments) {
      return this.findRoute(startNodeId, goalNodeId, 0, aircraftId, false);
    }
    return null;
  }

  /**
   * Attempts to reserve the next node and connecting segment exclusively for an aircraft.
   * Returns true if acquired (or already owned by this aircraft).
   */
  public tryReserveNext(
    aircraftId: string,
    fromNodeId: string,
    toNodeId: string,
    allowDeadlockBreak = false,
  ): boolean {
    const targetNode = this.nodes.get(toNodeId);
    const seg = this.getSegmentBetween(fromNodeId, toNodeId);
    if (!targetNode) return false;

    const nodeFree = targetNode.reservedBy === null || targetNode.reservedBy === aircraftId;
    const segFree = !seg || seg.reservedBy === null || seg.reservedBy === aircraftId;

    if (nodeFree && segFree) {
      targetNode.reservedBy = aircraftId;
      if (seg) {
        seg.reservedBy = aircraftId;
        seg.congestion = Math.min(1, seg.congestion + 0.16);
      }
      targetNode.waitQueue = targetNode.waitQueue.filter((id) => id !== aircraftId);
      return true;
    }

    if (allowDeadlockBreak) {
      // Controlled priority yield: let waiting aircraft pass cleanly without locking up the network
      targetNode.reservedBy = aircraftId;
      if (seg) {
        seg.reservedBy = aircraftId;
        seg.congestion = Math.min(1, seg.congestion + 0.25);
      }
      targetNode.waitQueue = targetNode.waitQueue.filter((id) => id !== aircraftId);
      return true;
    }

    if (!targetNode.waitQueue.includes(aircraftId)) {
      targetNode.waitQueue.push(aircraftId);
    }
    if (seg) {
      seg.congestion = Math.min(1, seg.congestion + 0.02);
    }
    return false;
  }

  public releaseNodeAndSegment(aircraftId: string, nodeId: string | null, segId: string | null): void {
    if (nodeId) {
      const node = this.nodes.get(nodeId);
      if (node && node.reservedBy === aircraftId) {
        node.reservedBy = null;
      }
    }
    if (segId) {
      const seg = this.segments.get(segId);
      if (seg && seg.reservedBy === aircraftId) {
        seg.reservedBy = null;
      }
    }
  }

  public releaseAllForAircraft(aircraftId: string): void {
    for (const node of this.nodes.values()) {
      if (node.reservedBy === aircraftId) node.reservedBy = null;
      if (node.waitQueue.length > 0) {
        node.waitQueue = node.waitQueue.filter((id) => id !== aircraftId);
      }
    }
    for (const seg of this.segments.values()) {
      if (seg.reservedBy === aircraftId) seg.reservedBy = null;
    }
  }

  public decayCongestion(dt: number): void {
    const decay = dt * 0.06;
    for (const seg of this.segments.values()) {
      if (seg.reservedBy === null) {
        seg.congestion = Math.max(0, seg.congestion - decay);
      } else {
        seg.congestion = Math.min(1, seg.congestion + dt * 0.03);
      }
    }
  }

  /**
   * Rebuilds the complete connected airfield graph from runways and stands so
   * every newly built runway or stand automatically hooks into the A* taxiway network.
   */
  public rebuildAirfieldNetwork(runways: RunwayEntity[], stands: StandEntity[]): void {
    const prevNodeLocks = new Map<string, string | null>();
    const prevSegLocks = new Map<string, string | null>();
    for (const [id, n] of this.nodes) prevNodeLocks.set(id, n.reservedBy);
    for (const [id, s] of this.segments) prevSegLocks.set(id, s.reservedBy);

    this.clear();

    // Primary parallel taxiway Alpha at z = -42 (between runway at z = -105 and apron at z = 12..85)
    // Plus apron taxi lane Bravo at z = 10 connecting all stands smoothly.
    const spineXs = [-210, -140, -70, 0, 70, 140, 210];
    const alphaIds: string[] = [];
    const bravoIds: string[] = [];

    for (let i = 0; i < spineXs.length; i++) {
      const x = spineXs[i]!;
      const aId = `twy_A_${i}`;
      const bId = `twy_B_${i}`;
      alphaIds.push(aId);
      bravoIds.push(bId);
      this.addNode({
        id: aId,
        x,
        z: -42,
        kind: 'taxiway',
        label: `A${i + 1}`,
        reservedBy: prevNodeLocks.get(aId) ?? null,
        waitQueue: [],
      });
      this.addNode({
        id: bId,
        x,
        z: 10,
        kind: 'taxiway',
        label: `B${i + 1}`,
        reservedBy: prevNodeLocks.get(bId) ?? null,
        waitQueue: [],
      });
    }

    const connect = (fromId: string, toId: string, maxWingspan = 85, isRunway = false, runwayId?: string) => {
      const a = this.nodes.get(fromId);
      const b = this.nodes.get(toId);
      if (!a || !b) return;
      const segId = `seg_${fromId}__${toId}`;
      if (this.segments.has(segId)) return;
      this.addSegment({
        id: segId,
        from: fromId,
        to: toId,
        length: Math.hypot(b.x - a.x, b.z - a.z),
        maxWingspan,
        isRunway,
        runwayId,
        bidirectional: true,
        reservedBy: prevSegLocks.get(segId) ?? null,
        congestion: 0,
      });
    };

    for (let i = 0; i < spineXs.length - 1; i++) {
      connect(alphaIds[i]!, alphaIds[i + 1]!, 85);
      connect(bravoIds[i]!, bravoIds[i + 1]!, 85);
    }
    // Cross-connectors between Alpha and Bravo (multiple lanes prevent head-on bottlenecks)
    for (let i = 0; i < spineXs.length; i++) {
      connect(alphaIds[i]!, bravoIds[i]!, 85);
    }

    // Connect each runway with entry, hold-short, mid-exits, and reciprocal threshold
    for (const rwy of runways) {
      const halfLen = Math.min(200, Math.max(120, rwy.length * 0.085));
      const leftX = rwy.x - halfLen;
      const rightX = rwy.x + halfLen;
      const rZ = rwy.z;
      const holdZ = rZ < -42 ? rZ + 32 : rZ - 32;

      const leftEntry = `${rwy.id}_entry_0`;
      const rightEntry = `${rwy.id}_entry_1`;
      const midExitL = `${rwy.id}_exit_L`;
      const midExitR = `${rwy.id}_exit_R`;
      const holdL = `${rwy.id}_hold_0`;
      const holdR = `${rwy.id}_hold_1`;
      const exitHoldL = `${rwy.id}_exithold_L`;
      const exitHoldR = `${rwy.id}_exithold_R`;

      this.addNode({ id: leftEntry, x: leftX, z: rZ, kind: 'runway_entry', runwayId: rwy.id, label: rwy.name.split('/')[0], reservedBy: prevNodeLocks.get(leftEntry) ?? null, waitQueue: [] });
      this.addNode({ id: rightEntry, x: rightX, z: rZ, kind: 'runway_entry', runwayId: rwy.id, label: rwy.name.split('/')[1], reservedBy: prevNodeLocks.get(rightEntry) ?? null, waitQueue: [] });
      this.addNode({ id: midExitL, x: rwy.x - halfLen * 0.35, z: rZ, kind: 'runway_exit', runwayId: rwy.id, reservedBy: prevNodeLocks.get(midExitL) ?? null, waitQueue: [] });
      this.addNode({ id: midExitR, x: rwy.x + halfLen * 0.35, z: rZ, kind: 'runway_exit', runwayId: rwy.id, reservedBy: prevNodeLocks.get(midExitR) ?? null, waitQueue: [] });

      this.addNode({ id: holdL, x: leftX, z: holdZ, kind: 'hold_short', runwayId: rwy.id, label: 'HS-09', reservedBy: prevNodeLocks.get(holdL) ?? null, waitQueue: [] });
      this.addNode({ id: holdR, x: rightX, z: holdZ, kind: 'hold_short', runwayId: rwy.id, label: 'HS-27', reservedBy: prevNodeLocks.get(holdR) ?? null, waitQueue: [] });
      this.addNode({ id: exitHoldL, x: rwy.x - halfLen * 0.35, z: holdZ, kind: 'taxiway', runwayId: rwy.id, reservedBy: prevNodeLocks.get(exitHoldL) ?? null, waitQueue: [] });
      this.addNode({ id: exitHoldR, x: rwy.x + halfLen * 0.35, z: holdZ, kind: 'taxiway', runwayId: rwy.id, reservedBy: prevNodeLocks.get(exitHoldR) ?? null, waitQueue: [] });

      connect(leftEntry, midExitL, 85, true, rwy.id);
      connect(midExitL, midExitR, 85, true, rwy.id);
      connect(midExitR, rightEntry, 85, true, rwy.id);

      connect(holdL, leftEntry, 85);
      connect(holdR, rightEntry, 85);
      connect(midExitL, exitHoldL, 85);
      connect(midExitR, exitHoldR, 85);

      // Connect runway hold points to nearest Alpha taxiway spine nodes
      const attachToNearestAlpha = (nodeId: string, nx: number) => {
        let bestId = alphaIds[0]!;
        let bestDist = Infinity;
        for (let i = 0; i < alphaIds.length; i++) {
          const d = Math.abs(spineXs[i]! - nx);
          if (d < bestDist) {
            bestDist = d;
            bestId = alphaIds[i]!;
          }
        }
        connect(nodeId, bestId, 85);
      };

      attachToNearestAlpha(holdL, leftX);
      attachToNearestAlpha(holdR, rightX);
      attachToNearestAlpha(exitHoldL, rwy.x - halfLen * 0.35);
      attachToNearestAlpha(exitHoldR, rwy.x + halfLen * 0.35);
    }

    // Connect each stand to its pushback node and nearest Bravo taxi lane
    for (const stand of stands) {
      const standNodeId = stand.nodeId;
      const pbNodeId = stand.pushbackNodeId;
      const pbZ = stand.z > 10 ? stand.z - 22 : stand.z + 22;

      this.addNode({
        id: standNodeId,
        x: stand.x,
        z: stand.z,
        kind: 'stand',
        standId: stand.id,
        label: stand.label,
        reservedBy: prevNodeLocks.get(standNodeId) ?? null,
        waitQueue: [],
      });
      this.addNode({
        id: pbNodeId,
        x: stand.x,
        z: pbZ,
        kind: 'pushback',
        standId: stand.id,
        reservedBy: prevNodeLocks.get(pbNodeId) ?? null,
        waitQueue: [],
      });

      connect(pbNodeId, standNodeId, stand.maxWingspan + 6);

      // Link pushback node to two nearest Bravo nodes for smooth bidirectional flow
      const ranked = bravoIds
        .map((id, idx) => ({ id, dist: Math.abs(spineXs[idx]! - stand.x) }))
        .sort((a, b) => a.dist - b.dist);
      if (ranked[0]) connect(pbNodeId, ranked[0].id, 85);
      if (ranked[1]) connect(pbNodeId, ranked[1].id, 85);
    }
  }
}
