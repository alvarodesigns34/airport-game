import * as THREE from 'three';
import type {
  BuildingEntity,
  ColorblindMode,
  DataOverlayMode,
  SimSnapshot,
  TaxiNode,
} from '../core/types';

interface OverlayPalette {
  good: THREE.Color;
  mid: THREE.Color;
  bad: THREE.Color;
  accent: THREE.Color;
  neutral: THREE.Color;
}

function getPalette(mode: ColorblindMode): OverlayPalette {
  switch (mode) {
    case 'protanopia':
    case 'deuteranopia':
      // Okabe-Ito perceptual palette (cobalt blue -> amber -> signal vermilion, cyan accent)
      return {
        good: new THREE.Color(0x2b7ce9),
        mid: new THREE.Color(0xe69f00),
        bad: new THREE.Color(0xd55e00),
        accent: new THREE.Color(0x56b4e9),
        neutral: new THREE.Color(0x8899ad),
      };
    case 'tritanopia':
      // Perceptually distinct teal -> gold -> crimson rose
      return {
        good: new THREE.Color(0x009e73),
        mid: new THREE.Color(0xf0b840),
        bad: new THREE.Color(0xd6335c),
        accent: new THREE.Color(0x33b5b5),
        neutral: new THREE.Color(0x909aa6),
      };
    case 'none':
    default:
      // Art Bible aeronautical instrumentation palette
      return {
        good: new THREE.Color(0x2ec486),
        mid: new THREE.Color(0xf0b418),
        bad: new THREE.Color(0xe05252),
        accent: new THREE.Color(0x38a6d6),
        neutral: new THREE.Color(0x8c9bb0),
      };
  }
}

function createRadialGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.45)');
    grad.addColorStop(0.8, 'rgba(255, 255, 255, 0.12)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChevronGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 1.5);
  shape.lineTo(1.2, -0.9);
  shape.lineTo(0, -0.25);
  shape.lineTo(-1.2, -0.9);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function isTerminalOrPaxBuilding(b: BuildingEntity): boolean {
  return (
    b.type === 'terminal_small' ||
    b.type === 'terminal_regional' ||
    b.type === 'terminal_international' ||
    b.type === 'terminal_mega' ||
    b.type === 'security_checkpoint' ||
    b.type === 'baggage_belt' ||
    b.type === 'customs_hall' ||
    b.type === 'duty_free' ||
    b.type === 'commercial_shop' ||
    b.type === 'vip_lounge'
  );
}

function isCommercialOrRevenueBuilding(b: BuildingEntity): boolean {
  return (
    b.type === 'commercial_shop' ||
    b.type === 'duty_free' ||
    b.type === 'vip_lounge' ||
    b.type === 'parking_lot' ||
    b.type === 'airport_hotel' ||
    b.type === 'cargo_terminal' ||
    b.type === 'solar_farm' ||
    b.type === 'metro_station' ||
    b.type === 'terminal_small' ||
    b.type === 'terminal_regional' ||
    b.type === 'terminal_international' ||
    b.type === 'terminal_mega'
  );
}

const MAX_RIBBONS = 320;
const MAX_RINGS = 160;
const MAX_HEAT_PADS = 180;
const MAX_CHEVRONS = 240;
const MAX_BARS = 140;
const MAX_NOISE_CONTOURS = 48;

export class DataOverlayRenderer {
  private readonly scene: THREE.Scene;
  private readonly root: THREE.Group;

  private mode: DataOverlayMode = 'none';
  private colorblind: ColorblindMode = 'none';
  private palette: OverlayPalette = getPalette('none');

  // Congestion visuals
  private readonly congestionGroup: THREE.Group;
  private readonly ribbonMesh: THREE.InstancedMesh;
  private readonly holdRingMesh: THREE.InstancedMesh;

  // Passenger flow visuals
  private readonly paxFlowGroup: THREE.Group;
  private readonly heatPadMesh: THREE.InstancedMesh;
  private readonly chevronMesh: THREE.InstancedMesh;

  // Satisfaction visuals
  private readonly satisfactionGroup: THREE.Group;
  private readonly satSlabMesh: THREE.InstancedMesh;
  private readonly satHaloMesh: THREE.InstancedMesh;

  // Noise contour visuals
  private readonly noiseGroup: THREE.Group;
  private readonly noiseContourMesh: THREE.InstancedMesh;
  private readonly noiseWaveMesh: THREE.InstancedMesh;

  // Profitability visuals
  private readonly profitGroup: THREE.Group;
  private readonly profitSlabMesh: THREE.InstancedMesh;
  private readonly profitBarMesh: THREE.InstancedMesh;

  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly nodeById = new Map<string, TaxiNode>();
  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'DataOverlayRoot';
    this.root.visible = false;
    this.scene.add(this.root);

    const radialTex = createRadialGlowTexture();
    this.disposables.push(radialTex);

    // 1. Congestion group: glowing taxiway ribbons + pulsing hold-short rings
    this.congestionGroup = new THREE.Group();
    const ribbonGeo = new THREE.PlaneGeometry(1, 1);
    ribbonGeo.rotateX(-Math.PI / 2);
    const ribbonMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ribbonMesh = new THREE.InstancedMesh(ribbonGeo, ribbonMat, MAX_RIBBONS);
    this.ribbonMesh.frustumCulled = false;
    this.ribbonMesh.renderOrder = 20;

    const ringGeo = new THREE.RingGeometry(0.72, 1.0, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.holdRingMesh = new THREE.InstancedMesh(ringGeo, ringMat, MAX_RINGS);
    this.holdRingMesh.frustumCulled = false;
    this.holdRingMesh.renderOrder = 22;

    this.congestionGroup.add(this.ribbonMesh, this.holdRingMesh);
    this.root.add(this.congestionGroup);

    // 2. Passenger flow group: radial density heatmaps + animated streamline chevrons
    this.paxFlowGroup = new THREE.Group();
    const heatGeo = new THREE.PlaneGeometry(1, 1);
    heatGeo.rotateX(-Math.PI / 2);
    const heatMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: radialTex,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.heatPadMesh = new THREE.InstancedMesh(heatGeo, heatMat, MAX_HEAT_PADS);
    this.heatPadMesh.frustumCulled = false;
    this.heatPadMesh.renderOrder = 19;

    const chevronGeo = createChevronGeometry();
    const chevronMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.chevronMesh = new THREE.InstancedMesh(chevronGeo, chevronMat, MAX_CHEVRONS);
    this.chevronMesh.frustumCulled = false;
    this.chevronMesh.renderOrder = 23;

    this.paxFlowGroup.add(this.heatPadMesh, this.chevronMesh);
    this.root.add(this.paxFlowGroup);

    // 3. Satisfaction group: ground pads + hovering architectural halo rings
    this.satisfactionGroup = new THREE.Group();
    const slabGeo = new THREE.PlaneGeometry(1, 1);
    slabGeo.rotateX(-Math.PI / 2);
    const satSlabMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.satSlabMesh = new THREE.InstancedMesh(slabGeo, satSlabMat, MAX_BARS);
    this.satSlabMesh.frustumCulled = false;
    this.satSlabMesh.renderOrder = 18;

    const haloGeo = new THREE.TorusGeometry(1.0, 0.08, 8, 32);
    haloGeo.rotateX(Math.PI / 2);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.satHaloMesh = new THREE.InstancedMesh(haloGeo, haloMat, MAX_BARS);
    this.satHaloMesh.frustumCulled = false;
    this.satHaloMesh.renderOrder = 24;

    this.satisfactionGroup.add(this.satSlabMesh, this.satHaloMesh);
    this.root.add(this.satisfactionGroup);

    // 4. Noise group: stretched concentric decibel contour rings (65/75/85 dB) + acoustic pulse waves
    this.noiseGroup = new THREE.Group();
    const noiseBandGeo = new THREE.RingGeometry(0.84, 1.0, 48);
    noiseBandGeo.rotateX(-Math.PI / 2);
    const noiseBandMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.noiseContourMesh = new THREE.InstancedMesh(noiseBandGeo, noiseBandMat, MAX_NOISE_CONTOURS);
    this.noiseContourMesh.frustumCulled = false;
    this.noiseContourMesh.renderOrder = 21;

    const noiseWaveGeo = new THREE.RingGeometry(0.94, 1.0, 48);
    noiseWaveGeo.rotateX(-Math.PI / 2);
    const noiseWaveMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.noiseWaveMesh = new THREE.InstancedMesh(noiseWaveGeo, noiseWaveMat, MAX_NOISE_CONTOURS);
    this.noiseWaveMesh.frustumCulled = false;
    this.noiseWaveMesh.renderOrder = 22;

    this.noiseGroup.add(this.noiseContourMesh, this.noiseWaveMesh);
    this.root.add(this.noiseGroup);

    // 5. Profitability group: zone value slabs + vertical translucent revenue bars
    this.profitGroup = new THREE.Group();
    const profitSlabMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.profitSlabMesh = new THREE.InstancedMesh(slabGeo, profitSlabMat, MAX_BARS);
    this.profitSlabMesh.frustumCulled = false;
    this.profitSlabMesh.renderOrder = 18;

    const barGeo = new THREE.BoxGeometry(1, 1, 1);
    barGeo.translate(0, 0.5, 0);
    const barMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.profitBarMesh = new THREE.InstancedMesh(barGeo, barMat, MAX_BARS);
    this.profitBarMesh.frustumCulled = false;
    this.profitBarMesh.renderOrder = 25;

    this.profitGroup.add(this.profitSlabMesh, this.profitBarMesh);
    this.root.add(this.profitGroup);

    this.disposables.push(
      ribbonGeo,
      ribbonMat,
      ringGeo,
      ringMat,
      heatGeo,
      heatMat,
      chevronGeo,
      chevronMat,
      slabGeo,
      satSlabMat,
      haloGeo,
      haloMat,
      noiseBandGeo,
      noiseBandMat,
      noiseWaveGeo,
      noiseWaveMat,
      profitSlabMat,
      barGeo,
      barMat,
    );

    this.syncVisibility();
  }

  public setMode(mode: DataOverlayMode, colorblind: ColorblindMode): void {
    this.mode = mode;
    if (colorblind !== this.colorblind) {
      this.colorblind = colorblind;
      this.palette = getPalette(colorblind);
    }
    this.syncVisibility();
  }

  private syncVisibility(): void {
    this.root.visible = this.mode !== 'none';
    this.congestionGroup.visible = this.mode === 'congestion';
    this.paxFlowGroup.visible = this.mode === 'passenger_flow';
    this.satisfactionGroup.visible = this.mode === 'satisfaction';
    this.noiseGroup.visible = this.mode === 'noise';
    this.profitGroup.visible = this.mode === 'profitability';
  }

  private sampleGradientColor(t01: number, out: THREE.Color): THREE.Color {
    const t = THREE.MathUtils.clamp(t01, 0, 1);
    if (t < 0.5) {
      return out.copy(this.palette.good).lerp(this.palette.mid, t * 2);
    }
    return out.copy(this.palette.mid).lerp(this.palette.bad, (t - 0.5) * 2);
  }

  public update(snapshot: SimSnapshot, timeSec: number): void {
    if (this.mode === 'none') return;

    switch (this.mode) {
      case 'congestion':
        this.updateCongestion(snapshot, timeSec);
        break;
      case 'passenger_flow':
        this.updatePassengerFlow(snapshot, timeSec);
        break;
      case 'satisfaction':
        this.updateSatisfaction(snapshot, timeSec);
        break;
      case 'noise':
        this.updateNoise(snapshot, timeSec);
        break;
      case 'profitability':
        this.updateProfitability(snapshot, timeSec);
        break;
    }
  }

  private updateCongestion(snapshot: SimSnapshot, timeSec: number): void {
    this.nodeById.clear();
    for (let i = 0; i < snapshot.taxiNodes.length; i++) {
      const n = snapshot.taxiNodes[i]!;
      this.nodeById.set(n.id, n);
    }

    let segCount = 0;
    for (let i = 0; i < snapshot.taxiSegments.length && segCount < MAX_RIBBONS; i++) {
      const seg = snapshot.taxiSegments[i]!;
      const from = this.nodeById.get(seg.from);
      const to = this.nodeById.get(seg.to);
      if (!from || !to) continue;

      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;

      const load = THREE.MathUtils.clamp(
        seg.congestion + (seg.reservedBy ? 0.35 : 0),
        0,
        1,
      );
      const ribbonWidth = seg.isRunway ? 8.5 : 4.8 + load * 2.2;
      const angle = Math.atan2(dx, dz);

      this.dummy.position.set((from.x + to.x) * 0.5, 0.52, (from.z + to.z) * 0.5);
      this.dummy.rotation.set(0, angle, 0);
      this.dummy.scale.set(ribbonWidth, 1, len);
      this.dummy.updateMatrix();
      this.ribbonMesh.setMatrixAt(segCount, this.dummy.matrix);

      this.sampleGradientColor(load, this.tmpColor);
      if (seg.reservedBy) {
        const pulse = 0.85 + 0.25 * Math.sin(timeSec * 5.0 + i);
        this.tmpColor.multiplyScalar(pulse);
      }
      this.ribbonMesh.setColorAt(segCount, this.tmpColor);
      segCount++;
    }
    this.ribbonMesh.count = segCount;
    this.ribbonMesh.instanceMatrix.needsUpdate = true;
    if (this.ribbonMesh.instanceColor) this.ribbonMesh.instanceColor.needsUpdate = true;

    // Pulsing warning rings on hold-short nodes & queued/blocked nodes
    let ringCount = 0;
    for (let i = 0; i < snapshot.taxiNodes.length && ringCount < MAX_RINGS; i++) {
      const node = snapshot.taxiNodes[i]!;
      const queued = node.waitQueue.length;
      const isHold = node.kind === 'hold_short';
      if (!isHold && queued === 0) continue;

      const severity = queued > 0 ? Math.min(1, 0.55 + queued * 0.25) : node.reservedBy ? 0.65 : 0.25;
      const pulseSpeed = 2.6 + severity * 4.5;
      const pulse = 0.82 + 0.28 * Math.sin(timeSec * pulseSpeed + i * 0.7);
      const radius = (isHold ? 8.5 : 6.5) * pulse + queued * 2.5;

      this.dummy.position.set(node.x, 0.68, node.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(radius, 1, radius);
      this.dummy.updateMatrix();
      this.holdRingMesh.setMatrixAt(ringCount, this.dummy.matrix);

      this.sampleGradientColor(severity, this.tmpColor);
      this.holdRingMesh.setColorAt(ringCount, this.tmpColor);
      ringCount++;
    }
    this.holdRingMesh.count = ringCount;
    this.holdRingMesh.instanceMatrix.needsUpdate = true;
    if (this.holdRingMesh.instanceColor) this.holdRingMesh.instanceColor.needsUpdate = true;
  }

  private updatePassengerFlow(snapshot: SimSnapshot, timeSec: number): void {
    const pax = snapshot.passengers;
    const totalLoad = THREE.MathUtils.clamp(pax.totalInTerminal / 650, 0.15, 1.0);
    const securityPressure = THREE.MathUtils.clamp(pax.waitingSecurity / 140, 0, 1);
    const checkinPressure = THREE.MathUtils.clamp(pax.waitingCheckin / 140, 0, 1);

    // 1. Density heatmap pads around terminals, checkpoints, and active stands
    let padCount = 0;
    const terminals: BuildingEntity[] = [];

    for (let i = 0; i < snapshot.buildings.length && padCount < MAX_HEAT_PADS; i++) {
      const b = snapshot.buildings[i]!;
      if (!isTerminalOrPaxBuilding(b)) continue;
      if (b.type.startsWith('terminal_')) {
        terminals.push(b);
      }

      let heat = totalLoad * 0.65;
      if (b.type === 'security_checkpoint') heat = Math.max(heat, securityPressure);
      else if (b.type === 'customs_hall') heat = Math.max(heat, THREE.MathUtils.clamp(pax.waitingCustoms / 90, 0.2, 1));
      else if (b.type === 'baggage_belt') heat = Math.max(heat, THREE.MathUtils.clamp(pax.baggageClaim / 100, 0.2, 1));
      else if (b.type.startsWith('terminal_')) heat = Math.max(heat, checkinPressure * 0.8 + totalLoad * 0.35);

      const radius = Math.max(b.width, b.depth) * (1.15 + 0.12 * Math.sin(timeSec * 2.2 + i));
      this.dummy.position.set(b.x, 0.56, b.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(radius, 1, radius);
      this.dummy.updateMatrix();
      this.heatPadMesh.setMatrixAt(padCount, this.dummy.matrix);

      // Blend accent cyan -> amber -> alert red by crowd heat
      if (heat < 0.5) {
        this.tmpColor.copy(this.palette.accent).lerp(this.palette.mid, heat * 2);
      } else {
        this.tmpColor.copy(this.palette.mid).lerp(this.palette.bad, (heat - 0.5) * 2);
      }
      this.heatPadMesh.setColorAt(padCount, this.tmpColor);
      padCount++;
    }

    // Add gate density glow under occupied stands
    for (let i = 0; i < snapshot.stands.length && padCount < MAX_HEAT_PADS; i++) {
      const stand = snapshot.stands[i]!;
      if (!stand.occupiedBy && !stand.reservedBy) continue;
      const pulse = 1.0 + 0.1 * Math.sin(timeSec * 3.1 + i);
      const r = (stand.sizeClass === 'large' ? 30 : 22) * pulse;
      this.dummy.position.set(stand.x, 0.54, stand.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(r, 1, r);
      this.dummy.updateMatrix();
      this.heatPadMesh.setMatrixAt(padCount, this.dummy.matrix);
      this.heatPadMesh.setColorAt(padCount, stand.occupiedBy ? this.palette.accent : this.palette.good);
      padCount++;
    }

    this.heatPadMesh.count = padCount;
    this.heatPadMesh.instanceMatrix.needsUpdate = true;
    if (this.heatPadMesh.instanceColor) this.heatPadMesh.instanceColor.needsUpdate = true;

    // 2. Animated directional flow streamlines between terminals and stands
    let chevCount = 0;
    const anchorTerm = terminals[0];
    if (anchorTerm) {
      for (let i = 0; i < snapshot.stands.length && chevCount < MAX_CHEVRONS - 4; i++) {
        const stand = snapshot.stands[i]!;
        const nearestTerm =
          terminals.find((t) => t.id === stand.terminalId) ?? anchorTerm;
        const active = stand.occupiedBy !== null || stand.reservedBy !== null;
        const streamDots = active ? 5 : 2;
        const dx = stand.x - nearestTerm.x;
        const dz = stand.z - nearestTerm.z;
        const yaw = Math.atan2(dx, dz);

        for (let d = 0; d < streamDots && chevCount < MAX_CHEVRONS; d++) {
          const speed = active ? 0.34 : 0.14;
          const t = (timeSec * speed + d / streamDots + i * 0.17) % 1.0;
          const px = THREE.MathUtils.lerp(nearestTerm.x, stand.x, t);
          const pz = THREE.MathUtils.lerp(nearestTerm.z, stand.z, t);

          const scale = active ? 2.1 : 1.3;
          this.dummy.position.set(px, 1.35, pz);
          this.dummy.rotation.set(0, yaw, 0);
          this.dummy.scale.set(scale, 1, scale);
          this.dummy.updateMatrix();
          this.chevronMesh.setMatrixAt(chevCount, this.dummy.matrix);

          this.tmpColor.copy(active ? this.palette.accent : this.palette.good);
          this.chevronMesh.setColorAt(chevCount, this.tmpColor);
          chevCount++;
        }
      }
    }

    this.chevronMesh.count = chevCount;
    this.chevronMesh.instanceMatrix.needsUpdate = true;
    if (this.chevronMesh.instanceColor) this.chevronMesh.instanceColor.needsUpdate = true;
  }

  private updateSatisfaction(snapshot: SimSnapshot, timeSec: number): void {
    const baseSat = THREE.MathUtils.clamp(snapshot.passengers.avgSatisfaction / 100, 0, 1);

    let slabCount = 0;
    let haloCount = 0;

    // Buildings: terminals, lounges, duty-free, commercial areas
    for (let i = 0; i < snapshot.buildings.length && slabCount < MAX_BARS; i++) {
      const b = snapshot.buildings[i]!;
      if (!isTerminalOrPaxBuilding(b) && b.type !== 'airport_hotel' && b.type !== 'parking_lot') {
        continue;
      }

      const condScore = THREE.MathUtils.clamp(b.condition / 100, 0, 1);
      const localSat = THREE.MathUtils.clamp(baseSat * 0.72 + condScore * 0.28, 0, 1);
      // Invert for gradient (0 = good/high sat, 1 = bad/low sat)
      this.sampleGradientColor(1.0 - localSat, this.tmpColor);

      this.dummy.position.set(b.x, 0.55, b.z);
      this.dummy.rotation.set(0, THREE.MathUtils.degToRad(b.rotationDeg), 0);
      this.dummy.scale.set(b.width + 6, 1, b.depth + 6);
      this.dummy.updateMatrix();
      this.satSlabMesh.setMatrixAt(slabCount, this.dummy.matrix);
      this.satSlabMesh.setColorAt(slabCount, this.tmpColor);
      slabCount++;

      if (haloCount < MAX_BARS) {
        const hoverY = 12.5 + Math.sin(timeSec * 2.1 + i * 0.9) * 1.1;
        const haloR = Math.max(b.width, b.depth) * 0.42;
        this.dummy.position.set(b.x, hoverY, b.z);
        this.dummy.rotation.set(0, timeSec * 0.4 + i, 0);
        this.dummy.scale.set(haloR, haloR, haloR);
        this.dummy.updateMatrix();
        this.satHaloMesh.setMatrixAt(haloCount, this.dummy.matrix);
        this.satHaloMesh.setColorAt(haloCount, this.tmpColor);
        haloCount++;
      }
    }

    // Active stands also receive satisfaction rings colored by docked aircraft delay
    for (let i = 0; i < snapshot.stands.length && haloCount < MAX_BARS; i++) {
      const stand = snapshot.stands[i]!;
      if (!stand.occupiedBy) continue;
      const ac = snapshot.aircraft.find((a) => a.id === stand.occupiedBy);
      const delayPenalty = ac ? THREE.MathUtils.clamp(ac.delaySec / 900, 0, 0.85) : 0;
      const gateSat = THREE.MathUtils.clamp(baseSat - delayPenalty * 0.5, 0, 1);
      this.sampleGradientColor(1.0 - gateSat, this.tmpColor);

      const haloR = stand.sizeClass === 'large' ? 16 : 11;
      this.dummy.position.set(stand.x, 6.5 + Math.sin(timeSec * 2.5 + i) * 0.6, stand.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(haloR, haloR, haloR);
      this.dummy.updateMatrix();
      this.satHaloMesh.setMatrixAt(haloCount, this.dummy.matrix);
      this.satHaloMesh.setColorAt(haloCount, this.tmpColor);
      haloCount++;
    }

    this.satSlabMesh.count = slabCount;
    this.satSlabMesh.instanceMatrix.needsUpdate = true;
    if (this.satSlabMesh.instanceColor) this.satSlabMesh.instanceColor.needsUpdate = true;

    this.satHaloMesh.count = haloCount;
    this.satHaloMesh.instanceMatrix.needsUpdate = true;
    if (this.satHaloMesh.instanceColor) this.satHaloMesh.instanceColor.needsUpdate = true;
  }

  private updateNoise(snapshot: SimSnapshot, timeSec: number): void {
    // Check if any aircraft are actively generating high runway acoustic load
    const activeRunwayTraffic = snapshot.aircraft.some(
      (a) =>
        a.state === 'takeoff' ||
        a.state === 'climbout' ||
        a.state === 'landing' ||
        a.state === 'rollout' ||
        a.state === 'approaching',
    );
    const trafficBoost = activeRunwayTraffic ? 1.12 : 0.92;

    let contourCount = 0;
    let waveCount = 0;

    // 3 concentric decibel contours per runway: 85 dB (inner red), 75 dB (mid amber), 65 dB (outer good/cyan)
    const contourSpecs = [
      { lengthMul: 0.72, widthMul: 2.4, severity: 1.0, y: 0.82 }, // 85 dB core
      { lengthMul: 1.18, widthMul: 4.4, severity: 0.54, y: 0.68 }, // 75 dB corridor
      { lengthMul: 1.72, widthMul: 7.0, severity: 0.12, y: 0.54 }, // 65 dB outer footprint
    ];

    for (let r = 0; r < snapshot.runways.length; r++) {
      const rw = snapshot.runways[r]!;
      if (rw.closed) continue;

      const activeHeadingDeg = rw.activeEnd === 0 ? rw.headingDeg : (rw.headingDeg + 180) % 360;
      const headingRad = THREE.MathUtils.degToRad(activeHeadingDeg);
      // Forward vector along active departure direction
      const fwdX = Math.sin(headingRad);
      const fwdZ = -Math.cos(headingRad);
      const rwLen = Math.max(220, Math.min(rw.length * 0.28, 420));
      const rwWidth = Math.max(24, rw.width * 0.85);

      for (let c = 0; c < contourSpecs.length && contourCount < MAX_NOISE_CONTOURS; c++) {
        const spec = contourSpecs[c]!;
        // Bias contour slightly down the active departure corridor
        const shift = rwLen * (0.14 + c * 0.08);
        const cx = rw.x + fwdX * shift;
        const cz = rw.z + fwdZ * shift;

        const scaleX = rwWidth * spec.widthMul * trafficBoost;
        const scaleZ = rwLen * spec.lengthMul * trafficBoost;

        this.dummy.position.set(cx, spec.y, cz);
        this.dummy.rotation.set(0, -headingRad, 0);
        this.dummy.scale.set(scaleX, 1, scaleZ);
        this.dummy.updateMatrix();
        this.noiseContourMesh.setMatrixAt(contourCount, this.dummy.matrix);

        this.sampleGradientColor(spec.severity, this.tmpColor);
        this.noiseContourMesh.setColorAt(contourCount, this.tmpColor);
        contourCount++;
      }

      // Animated expanding acoustic waves along runway axis
      for (let w = 0; w < 2 && waveCount < MAX_NOISE_CONTOURS; w++) {
        const phase = (timeSec * (activeRunwayTraffic ? 0.55 : 0.24) + w * 0.5 + r * 0.31) % 1.0;
        const scaleX = rwWidth * (1.8 + phase * 5.8);
        const scaleZ = rwLen * (0.55 + phase * 1.35);

        this.dummy.position.set(rw.x + fwdX * rwLen * 0.16, 0.92, rw.z + fwdZ * rwLen * 0.16);
        this.dummy.rotation.set(0, -headingRad, 0);
        this.dummy.scale.set(scaleX, 1, scaleZ);
        this.dummy.updateMatrix();
        this.noiseWaveMesh.setMatrixAt(waveCount, this.dummy.matrix);

        this.sampleGradientColor(1.0 - phase * 0.85, this.tmpColor);
        this.tmpColor.multiplyScalar(1.0 - phase * 0.75);
        this.noiseWaveMesh.setColorAt(waveCount, this.tmpColor);
        waveCount++;
      }
    }

    this.noiseContourMesh.count = contourCount;
    this.noiseContourMesh.instanceMatrix.needsUpdate = true;
    if (this.noiseContourMesh.instanceColor) this.noiseContourMesh.instanceColor.needsUpdate = true;

    this.noiseWaveMesh.count = waveCount;
    this.noiseWaveMesh.instanceMatrix.needsUpdate = true;
    if (this.noiseWaveMesh.instanceColor) this.noiseWaveMesh.instanceColor.needsUpdate = true;
  }

  private updateProfitability(snapshot: SimSnapshot, timeSec: number): void {
    let slabCount = 0;
    let barCount = 0;

    // Normalize max building profit so bars stay well-proportioned across Phase 1..5
    let maxAbsProfit = 1200;
    for (let i = 0; i < snapshot.buildings.length; i++) {
      const p = Math.abs(snapshot.buildings[i]!.profitPerHour);
      if (p > maxAbsProfit) maxAbsProfit = p;
    }

    for (let i = 0; i < snapshot.buildings.length && slabCount < MAX_BARS; i++) {
      const b = snapshot.buildings[i]!;
      if (!isCommercialOrRevenueBuilding(b) && Math.abs(b.profitPerHour) < 50) continue;

      const norm = THREE.MathUtils.clamp(b.profitPerHour / maxAbsProfit, -1, 1);
      // Map profit: positive -> good (emerald/cobalt), breakeven -> mid (amber), loss/upkeep -> bad (vermilion)
      const severity = norm >= 0 ? 0.5 - norm * 0.5 : 0.5 + Math.abs(norm) * 0.5;
      this.sampleGradientColor(severity, this.tmpColor);

      this.dummy.position.set(b.x, 0.54, b.z);
      this.dummy.rotation.set(0, THREE.MathUtils.degToRad(b.rotationDeg), 0);
      this.dummy.scale.set(b.width + 5, 1, b.depth + 5);
      this.dummy.updateMatrix();
      this.profitSlabMesh.setMatrixAt(slabCount, this.dummy.matrix);
      this.profitSlabMesh.setColorAt(slabCount, this.tmpColor);
      slabCount++;

      if (barCount < MAX_BARS) {
        const barH = 4.5 + Math.abs(norm) * 28.0 + Math.sin(timeSec * 2.0 + i) * 0.4;
        const barW = Math.min(Math.max(b.width, b.depth) * 0.24, 6.5);
        this.dummy.position.set(b.x, 0.6, b.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(barW, barH, barW);
        this.dummy.updateMatrix();
        this.profitBarMesh.setMatrixAt(barCount, this.dummy.matrix);
        this.profitBarMesh.setColorAt(barCount, this.tmpColor);
        barCount++;
      }
    }

    this.profitSlabMesh.count = slabCount;
    this.profitSlabMesh.instanceMatrix.needsUpdate = true;
    if (this.profitSlabMesh.instanceColor) this.profitSlabMesh.instanceColor.needsUpdate = true;

    this.profitBarMesh.count = barCount;
    this.profitBarMesh.instanceMatrix.needsUpdate = true;
    if (this.profitBarMesh.instanceColor) this.profitBarMesh.instanceColor.needsUpdate = true;
  }

  public dispose(): void {
    this.scene.remove(this.root);
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
