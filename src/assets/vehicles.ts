import * as THREE from 'three';
import type { GseVehicleType } from '../core/types';
import { getGlowSpriteTexture, getSignageTexture } from './textures';

/**
 * Coordinate convention for GSE vehicles:
 * - Forward: +Z
 * - Up: +Y (tires rest at y = 0.0)
 */

export interface GseVehicleVisual {
  group: THREE.Group;
  beacon: THREE.Mesh;
  update: (dt: number, isWorking: boolean, isNight: boolean) => void;
}

export interface LandsideTrafficSystem {
  group: THREE.Group;
  update: (dt: number, nightFactor: number, trafficDensity: number) => void;
}

// ---------------------------------------------------------------------------
// Shared Vehicle Materials
// ---------------------------------------------------------------------------

interface VehicleMaterials {
  rubber: THREE.MeshStandardMaterial;
  rim: THREE.MeshStandardMaterial;
  cabGlass: THREE.MeshStandardMaterial;
  chassisDark: THREE.MeshStandardMaterial;
  yellowHiVis: THREE.MeshStandardMaterial;
  limeArff: THREE.MeshStandardMaterial;
  orangeHiVis: THREE.MeshStandardMaterial;
  whiteBody: THREE.MeshStandardMaterial;
  stainless: THREE.MeshStandardMaterial;
  redHazard: THREE.MeshStandardMaterial;
  ecoGreen: THREE.MeshStandardMaterial;
  blueAccent: THREE.MeshStandardMaterial;
  checkeredMat: THREE.MeshStandardMaterial;
}

let cachedVehicleMats: VehicleMaterials | null = null;

function createCheckeredTexture(): THREE.CanvasTexture {
  const S = 128;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  const step = 32;
  for (let y = 0; y < S; y += step) {
    for (let x = 0; x < S; x += step) {
      ctx.fillStyle = ((x / step + y / step) % 2 === 0) ? '#f0b818' : '#1b1f24';
      ctx.fillRect(x, y, step, step);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

function getVehicleMaterials(): VehicleMaterials {
  if (cachedVehicleMats) return cachedVehicleMats;
  cachedVehicleMats = {
    rubber: new THREE.MeshStandardMaterial({ color: '#1b1d21', roughness: 0.88, metalness: 0.04 }),
    rim: new THREE.MeshStandardMaterial({ color: '#c4ccd4', roughness: 0.3, metalness: 0.78 }),
    cabGlass: new THREE.MeshStandardMaterial({
      color: '#1b2b3a',
      roughness: 0.08,
      metalness: 0.35,
      envMapIntensity: 1.6,
    }),
    chassisDark: new THREE.MeshStandardMaterial({ color: '#2b3038', roughness: 0.6, metalness: 0.4 }),
    yellowHiVis: new THREE.MeshStandardMaterial({ color: '#f0b418', roughness: 0.38, metalness: 0.14 }),
    limeArff: new THREE.MeshStandardMaterial({ color: '#c4e42c', roughness: 0.32, metalness: 0.18 }),
    orangeHiVis: new THREE.MeshStandardMaterial({ color: '#e56820', roughness: 0.38, metalness: 0.14 }),
    whiteBody: new THREE.MeshStandardMaterial({ color: '#eceff2', roughness: 0.34, metalness: 0.16 }),
    stainless: new THREE.MeshStandardMaterial({ color: '#d4dce4', roughness: 0.22, metalness: 0.84 }),
    redHazard: new THREE.MeshStandardMaterial({ color: '#cc3228', roughness: 0.4, metalness: 0.15 }),
    ecoGreen: new THREE.MeshStandardMaterial({ color: '#28a86b', roughness: 0.36, metalness: 0.18 }),
    blueAccent: new THREE.MeshStandardMaterial({ color: '#2b5f8c', roughness: 0.4, metalness: 0.2 }),
    checkeredMat: new THREE.MeshStandardMaterial({
      map: createCheckeredTexture(),
      roughness: 0.4,
      metalness: 0.12,
    }),
  };
  return cachedVehicleMats;
}

function addWheels(
  parent: THREE.Group,
  halfTrack: number,
  zPositions: number[],
  radius: number,
  width: number,
): void {
  const mats = getVehicleMaterials();
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 12).rotateZ(Math.PI * 0.5);
  const rimGeo = new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width + 0.03, 10).rotateZ(Math.PI * 0.5);
  for (const z of zPositions) {
    for (const side of [-1, 1]) {
      const tire = new THREE.Mesh(tireGeo, mats.rubber);
      tire.position.set(side * halfTrack, radius, z);
      tire.castShadow = true;
      parent.add(tire);

      const rim = new THREE.Mesh(rimGeo, mats.rim);
      rim.position.copy(tire.position);
      parent.add(rim);
    }
  }
}

function addEcoStripe(parent: THREE.Group, width: number, y: number, length: number, zCenter = 0): void {
  const mats = getVehicleMaterials();
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(width + 0.08, 0.2, length), mats.ecoGreen);
  stripe.position.set(0, y, zCenter);
  parent.add(stripe);
}

function addVehicleLamps(
  parent: THREE.Group,
  halfW: number,
  y: number,
  frontZ: number,
  rearZ: number,
): { headlights: THREE.MeshBasicMaterial; taillights: THREE.MeshBasicMaterial } {
  const headlights = new THREE.MeshBasicMaterial({ color: '#fff8dc' });
  const taillights = new THREE.MeshBasicMaterial({ color: '#e62820' });
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.1), headlights);
    hl.position.set(side * (halfW - 0.28), y, frontZ);
    parent.add(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.18, 0.1), taillights);
    tl.position.set(side * (halfW - 0.28), y, rearZ);
    parent.add(tl);
  }
  return { headlights, taillights };
}

function createBeaconMesh(colorHex: string, x: number, y: number, z: number): THREE.Mesh {
  const glowTex = getGlowSpriteTexture();
  const beaconMat = new THREE.MeshBasicMaterial({ color: colorHex });
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.24, 10), beaconMat);
  beacon.position.set(x, y, z);

  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  sprite.scale.setScalar(2.4);
  beacon.add(sprite);
  return beacon;
}

// ---------------------------------------------------------------------------
// 1. All 8 GSE Vehicle Procedural 3D Models
// ---------------------------------------------------------------------------

export function createGseVehicleMesh(type: GseVehicleType, electric: boolean): GseVehicleVisual {
  const mats = getVehicleMaterials();
  const group = new THREE.Group();
  group.name = `gse_${type}${electric ? '_ev' : ''}`;

  let beacon: THREE.Mesh;
  let extraUpdate: ((dt: number, isWorking: boolean, isNight: boolean, phase: number) => void) | null = null;
  let lamps: { headlights: THREE.MeshBasicMaterial; taillights: THREE.MeshBasicMaterial };

  switch (type) {
    case 'pushback_tug': {
      // Wide, ultra-low towbarless aircraft tractor
      const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.95, 5.6), mats.yellowHiVis);
      body.position.set(0, 0.85, 0);
      body.castShadow = true;
      group.add(body);

      // Sloped panoramic operator cab
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.72, 2.0), mats.cabGlass);
      cab.position.set(0, 1.55, 0.8);
      group.add(cab);

      const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.14, 1.85), mats.chassisDark);
      cabRoof.position.set(0, 1.95, 0.75);
      group.add(cabRoof);

      // Rear nosewheel cradle scoop arms
      for (const side of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.65, 1.7), mats.chassisDark);
        arm.position.set(side * 1.15, 0.65, -3.2);
        group.add(arm);
      }

      addWheels(group, 1.48, [1.85, -1.75], 0.52, 0.44);
      if (electric) addEcoStripe(group, 3.2, 0.88, 3.8, 0.2);
      lamps = addVehicleLamps(group, 1.55, 0.85, 2.82, -2.82);
      beacon = createBeaconMesh('#ffae19', 0, 2.15, 0.8);
      group.add(beacon);
      break;
    }

    case 'fuel_truck': {
      // Heavy aviation Jet-A1 tanker with stainless tank & hazard stripes
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.45, 9.2), mats.chassisDark);
      chassis.position.set(0, 0.78, 0);
      group.add(chassis);

      // Cab-over front cabin
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.45, 2.0, 2.1), mats.whiteBody);
      cab.position.set(0, 1.9, 3.45);
      cab.castShadow = true;
      group.add(cab);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.32, 0.82, 0.14), mats.cabGlass);
      windshield.position.set(0, 2.25, 4.48);
      group.add(windshield);

      // Brushed stainless cylindrical fuel tank
      const tank = new THREE.Mesh(
        new THREE.CylinderGeometry(1.18, 1.18, 6.1, 18).rotateX(Math.PI * 0.5),
        mats.stainless,
      );
      tank.position.set(0, 2.05, -0.95);
      tank.scale.set(1.06, 0.88, 1);
      tank.castShadow = true;
      group.add(tank);

      // Red flammable hazard band + hose reel cabinet
      const hazBand = new THREE.Mesh(
        new THREE.CylinderGeometry(1.2, 1.2, 0.8, 18).rotateX(Math.PI * 0.5),
        mats.redHazard,
      );
      hazBand.position.set(0, 2.05, -0.95);
      hazBand.scale.set(1.07, 0.89, 1);
      group.add(hazBand);

      const pumpCabinet = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.45, 0.9), mats.redHazard);
      pumpCabinet.position.set(0, 1.65, -4.35);
      group.add(pumpCabinet);

      addWheels(group, 1.18, [3.3, -1.6, -3.1], 0.54, 0.36);
      if (electric) addEcoStripe(group, 2.48, 1.45, 2.0, 3.45);
      lamps = addVehicleLamps(group, 1.2, 1.15, 4.55, -4.65);
      beacon = createBeaconMesh('#ffae19', 0, 3.05, 3.5);
      group.add(beacon);
      break;
    }

    case 'baggage_train': {
      // Compact tug tractor + 2 towed open baggage carts with colorful luggage
      const tug = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.85, 2.9), mats.whiteBody);
      tug.position.set(0, 0.72, 3.2);
      tug.castShadow = true;
      group.add(tug);

      const tugCab = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.92, 1.45), mats.cabGlass);
      tugCab.position.set(0, 1.52, 3.05);
      group.add(tugCab);

      const tugRoof = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.12, 1.55), mats.yellowHiVis);
      tugRoof.position.set(0, 2.02, 3.05);
      group.add(tugRoof);

      addWheels(group, 0.8, [4.1, 2.3], 0.34, 0.24);

      const suitcaseColors = ['#b83b32', '#26466d', '#2b7a68', '#d99a26', '#3a424d', '#7a4b7d'];
      for (let c = 0; c < 2; c++) {
        const cz = 0.0 - c * 3.45;
        // Tow bar link
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.95), mats.chassisDark);
        bar.position.set(0, 0.48, cz + 1.65);
        group.add(bar);

        const bed = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.22, 2.65), mats.chassisDark);
        bed.position.set(0, 0.56, cz);
        bed.castShadow = true;
        group.add(bed);

        const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.1, 2.65), mats.whiteBody);
        canopy.position.set(0, 1.78, cz);
        group.add(canopy);

        // Corner roof posts
        for (const px of [-0.76, 0.76]) {
          for (const pz of [-1.22, 1.22]) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.18, 0.08), mats.chassisDark);
            post.position.set(px, 1.18, cz + pz);
            group.add(post);
          }
        }

        // Stacked colorful suitcases inside cart
        for (let b = 0; b < 6; b++) {
          const bagColor = suitcaseColors[(c * 6 + b) % suitcaseColors.length] ?? '#26466d';
          const bag = new THREE.Mesh(
            new THREE.BoxGeometry(0.55, 0.34, 0.72),
            new THREE.MeshStandardMaterial({ color: bagColor, roughness: 0.65 }),
          );
          bag.position.set(
            (b % 2 === 0 ? -0.34 : 0.34),
            0.84 + Math.floor(b / 4) * 0.34,
            cz - 0.7 + Math.floor((b % 4) / 2) * 0.95,
          );
          group.add(bag);
        }

        addWheels(group, 0.76, [cz + 0.88, cz - 0.88], 0.28, 0.2);
      }

      if (electric) addEcoStripe(group, 1.68, 0.78, 2.4, 3.2);
      lamps = addVehicleLamps(group, 0.8, 0.85, 4.68, -4.85);
      beacon = createBeaconMesh('#ffae19', 0, 2.2, 3.05);
      group.add(beacon);
      break;
    }

    case 'catering_truck': {
      // Scissor-lift galley hi-loader truck
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.45, 8.2), mats.chassisDark);
      chassis.position.set(0, 0.75, 0);
      group.add(chassis);

      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.85, 2.0), mats.whiteBody);
      cab.position.set(0, 1.8, 3.1);
      cab.castShadow = true;
      group.add(cab);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.78, 0.14), mats.cabGlass);
      windshield.position.set(0, 2.1, 4.1);
      group.add(windshield);

      // Elevating scissor lift mechanism + insulated catering galley box
      const liftBox = new THREE.Group();
      const galley = new THREE.Mesh(new THREE.BoxGeometry(2.42, 2.35, 5.6), mats.whiteBody);
      galley.position.set(0, 2.25, -0.95);
      galley.castShadow = true;
      liftBox.add(galley);

      const band = new THREE.Mesh(new THREE.BoxGeometry(2.46, 0.42, 5.62), mats.blueAccent);
      band.position.set(0, 2.25, -0.95);
      liftBox.add(band);

      const frontBridge = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.9, 1.9), mats.stainless);
      frontBridge.position.set(0, 2.4, 2.65);
      liftBox.add(frontBridge);
      group.add(liftBox);

      const scissorStruts = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.4, 3.4), mats.yellowHiVis);
      scissorStruts.position.set(0, 1.0, -0.95);
      group.add(scissorStruts);

      addWheels(group, 1.15, [2.95, -2.4], 0.5, 0.34);
      if (electric) addEcoStripe(group, 2.48, 1.5, 5.2, -0.95);
      lamps = addVehicleLamps(group, 1.15, 1.1, 4.15, -4.15);
      beacon = createBeaconMesh('#ffae19', 0, 2.9, 3.15);
      group.add(beacon);

      let liftY = 0;
      extraUpdate = (dt, isWorking) => {
        const targetY = isWorking ? 2.15 : 0;
        liftY += (targetY - liftY) * Math.min(1, dt * 2.5);
        liftBox.position.y = liftY;
        scissorStruts.scale.y = 1 + liftY * 2.4;
        scissorStruts.position.y = 1.0 + liftY * 0.45;
      };
      break;
    }

    case 'follow_me': {
      // High-visibility checkered airfield operations van + roof LED sign bar
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.95, 4.5), mats.checkeredMat);
      body.position.set(0, 0.85, 0);
      body.castShadow = true;
      group.add(body);

      const greenhouse = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.72, 2.45), mats.cabGlass);
      greenhouse.position.set(0, 1.64, -0.2);
      group.add(greenhouse);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.14, 2.42), mats.yellowHiVis);
      roof.position.set(0, 2.04, -0.2);
      group.add(roof);

      // Rooftop "FOLLOW ME" amber LED sign matrix board
      const signTex = getSignageTexture('FOLLOW ME', '#181c22', '#ffae19');
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(1.55, 0.5, 0.16),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      board.position.set(0, 2.38, -0.55);
      group.add(board);

      addWheels(group, 0.94, [1.45, -1.42], 0.38, 0.24);
      if (electric) addEcoStripe(group, 1.98, 0.65, 2.4, 0);
      lamps = addVehicleLamps(group, 0.92, 0.88, 2.28, -2.28);
      beacon = createBeaconMesh('#ffae19', 0, 2.25, 0.45);
      group.add(beacon);
      break;
    }

    case 'fire_truck': {
      // Lime-yellow 6x6 ARFF Crash Tender with panoramic cab & roof water cannon
      const lower = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.35, 9.8), mats.limeArff);
      lower.position.set(0, 1.32, 0);
      lower.castShadow = true;
      group.add(lower);

      // Sloped aerodynamic crash tender nose & huge panoramic windshield
      const upper = new THREE.Mesh(new THREE.BoxGeometry(2.85, 1.45, 7.6), mats.limeArff);
      upper.position.set(0, 2.65, -0.6);
      upper.castShadow = true;
      group.add(upper);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.35, 1.65), mats.cabGlass);
      windshield.position.set(0, 2.55, 3.65);
      windshield.rotation.x = 0.34;
      group.add(windshield);

      // Red emergency side stripe & equipment roller shutters
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.42, 9.5), mats.redHazard);
      stripe.position.set(0, 1.75, 0);
      group.add(stripe);

      // Articulated rooftop water/foam cannon turret
      const turretPivot = new THREE.Group();
      turretPivot.position.set(0, 3.45, 2.4);
      const turretBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.5, 10), mats.chassisDark);
      turretPivot.add(turretBase);
      const nozzle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.18, 2.2, 8).rotateX(Math.PI * 0.5),
        mats.stainless,
      );
      nozzle.position.set(0, 0.25, 1.0);
      turretPivot.add(nozzle);
      group.add(turretPivot);

      addWheels(group, 1.36, [3.2, -1.5, -3.25], 0.68, 0.48);
      if (electric) addEcoStripe(group, 2.98, 1.25, 4.5, -0.8);
      lamps = addVehicleLamps(group, 1.38, 1.25, 4.94, -4.94);

      // Dual red/blue emergency strobes
      beacon = createBeaconMesh('#ff2822', -0.95, 3.55, 3.1);
      group.add(beacon);
      const blueBeacon = createBeaconMesh('#2288ff', 0.95, 3.55, 3.1);
      group.add(blueBeacon);

      extraUpdate = (_dt, isWorking, _isNight, phase) => {
        blueBeacon.visible = Math.sin(phase + Math.PI) > 0;
        turretPivot.rotation.y = isWorking ? Math.sin(phase * 0.35) * 0.55 : 0;
      };
      break;
    }

    case 'snowplow': {
      // Heavy airfield winter-ops truck with wide angled orange snow blade & spreader
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.5, 7.8), mats.chassisDark);
      chassis.position.set(0, 0.82, 0);
      group.add(chassis);

      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.45, 2.0, 2.2), mats.orangeHiVis);
      cab.position.set(0, 1.98, 2.45);
      cab.castShadow = true;
      group.add(cab);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.85, 0.14), mats.cabGlass);
      windshield.position.set(0, 2.35, 3.56);
      group.add(windshield);

      // Rear salt/de-icing sand hopper bed
      const hopper = new THREE.Mesh(new THREE.BoxGeometry(2.45, 1.55, 4.8), mats.yellowHiVis);
      hopper.position.set(0, 1.85, -1.25);
      hopper.castShadow = true;
      group.add(hopper);

      // Wide angled curved high-visibility front snow blade
      const bladePivot = new THREE.Group();
      bladePivot.position.set(0, 0.72, 4.45);
      bladePivot.rotation.y = 0.24;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.35, 0.35), mats.orangeHiVis);
      blade.castShadow = true;
      bladePivot.add(blade);
      const cuttingEdge = new THREE.Mesh(new THREE.BoxGeometry(5.65, 0.2, 0.42), mats.chassisDark);
      cuttingEdge.position.y = -0.58;
      bladePivot.add(cuttingEdge);
      group.add(bladePivot);

      addWheels(group, 1.24, [2.35, -1.8, -3.1], 0.56, 0.42);
      if (electric) addEcoStripe(group, 2.5, 1.4, 2.0, 2.45);
      lamps = addVehicleLamps(group, 1.2, 1.2, 3.6, -3.95);
      beacon = createBeaconMesh('#ffae19', 0, 3.15, 2.45);
      group.add(beacon);

      extraUpdate = (_dt, isWorking) => {
        bladePivot.position.y = isWorking ? 0.68 : 1.05;
      };
      break;
    }

    case 'deicing_truck': {
      // Heavy airfield de-icing truck with glycol tank & articulated aerial spray boom
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.48, 8.2), mats.chassisDark);
      chassis.position.set(0, 0.78, 0);
      group.add(chassis);

      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.38, 1.9, 2.1), mats.whiteBody);
      cab.position.set(0, 1.85, 2.95);
      cab.castShadow = true;
      group.add(cab);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.8, 0.14), mats.cabGlass);
      windshield.position.set(0, 2.2, 4.02);
      group.add(windshield);

      // Heated glycol tank body
      const tank = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.65, 5.2), mats.ecoGreen);
      tank.position.set(0, 1.85, -1.1);
      tank.castShadow = true;
      group.add(tank);

      // Articulated telescopic deicing boom + operator spray bucket
      const boomPivot = new THREE.Group();
      boomPivot.position.set(0, 2.75, -1.4);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 6.2), mats.orangeHiVis);
      arm.position.set(0, 0.3, 2.9);
      arm.castShadow = true;
      boomPivot.add(arm);

      const bucket = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.2, 1.1), mats.whiteBody);
      bucket.position.set(0, 0.55, 6.1);
      boomPivot.add(bucket);
      group.add(boomPivot);

      addWheels(group, 1.18, [2.8, -1.5, -2.9], 0.52, 0.36);
      if (electric) addEcoStripe(group, 2.44, 1.3, 2.0, 2.95);
      lamps = addVehicleLamps(group, 1.18, 1.12, 4.05, -4.15);
      beacon = createBeaconMesh('#ffae19', 0, 2.98, 2.95);
      group.add(beacon);

      let boomElev = 0;
      extraUpdate = (dt, isWorking, _isNight, phase) => {
        const targetElev = isWorking ? -0.68 : -0.06;
        boomElev += (targetElev - boomElev) * Math.min(1, dt * 2.4);
        boomPivot.rotation.x = boomElev;
        boomPivot.rotation.y = isWorking ? Math.sin(phase * 0.25) * 0.42 : 0;
      };
      break;
    }

    default: {
      const _exhaustive: never = type;
      throw new Error(`Unhandled GseVehicleType: ${String(_exhaustive)}`);
    }
  }

  let phase = Math.random() * Math.PI * 2;
  const update = (dt: number, isWorking: boolean, isNight: boolean): void => {
    phase += dt * 9.5;
    beacon.visible = Math.sin(phase) > 0.1;

    const hlBright = isNight ? 1.0 : 0.45;
    lamps.headlights.color.setRGB(hlBright, hlBright * 0.96, hlBright * 0.84);
    const tlBright = isNight ? 1.0 : 0.35;
    lamps.taillights.color.setRGB(tlBright, tlBright * 0.15, tlBright * 0.12);

    if (extraUpdate) {
      extraUpdate(dt, isWorking, isNight, phase);
    }
  };

  return { group, beacon, update };
}

// ---------------------------------------------------------------------------
// 2. Instanced Landside Traffic System (Cars, Taxis & Airport Shuttle Buses)
// ---------------------------------------------------------------------------

interface TrafficAgent {
  lane: 0 | 1;
  t: number; // 0..1 progress along loop
  speed: number;
  isBus: boolean;
  length: number;
  width: number;
  height: number;
  color: THREE.Color;
}

export function createLandsideTrafficSystem(): LandsideTrafficSystem {
  const group = new THREE.Group();
  group.name = 'landside_traffic_system';

  const MAX_VEHICLES = 48;

  // Build two smooth closed road paths along the paved landside access boulevard (south / +Z side of terminals, z = 116..156)
  const laneCurves: [THREE.CatmullRomCurve3, THREE.CatmullRomCurve3] = [
    new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-215, 0, 116.5),
        new THREE.Vector3(-100, 0, 116.5),
        new THREE.Vector3(0, 0, 116.5),
        new THREE.Vector3(100, 0, 116.5),
        new THREE.Vector3(215, 0, 116.5),
        new THREE.Vector3(226, 0, 121.0),
        new THREE.Vector3(215, 0, 124.5),
        new THREE.Vector3(100, 0, 124.5),
        new THREE.Vector3(0, 0, 124.5),
        new THREE.Vector3(-100, 0, 124.5),
        new THREE.Vector3(-215, 0, 124.5),
        new THREE.Vector3(-226, 0, 120.5),
      ],
      true,
    ),
    new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(210, 0, 123.5),
        new THREE.Vector3(95, 0, 123.5),
        new THREE.Vector3(0, 0, 123.5),
        new THREE.Vector3(-95, 0, 123.5),
        new THREE.Vector3(-210, 0, 123.5),
        new THREE.Vector3(-220, 0, 119.5),
        new THREE.Vector3(-210, 0, 117.5),
        new THREE.Vector3(-95, 0, 117.5),
        new THREE.Vector3(0, 0, 117.5),
        new THREE.Vector3(95, 0, 117.5),
        new THREE.Vector3(210, 0, 117.5),
        new THREE.Vector3(220, 0, 120.5),
      ],
      true,
    ),
  ];

  // Instanced geometries: body, cabin greenhouse, headlights, taillights
  const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
  const cabinGeo = new THREE.BoxGeometry(0.86, 0.72, 0.56);
  const lampGeo = new THREE.BoxGeometry(0.76, 0.24, 0.14);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.34,
    metalness: 0.42,
  });
  const cabinMat = new THREE.MeshStandardMaterial({
    color: '#203040',
    roughness: 0.1,
    metalness: 0.35,
  });
  const headMat = new THREE.MeshBasicMaterial({ color: '#fff7d6' });
  const tailMat = new THREE.MeshBasicMaterial({ color: '#ff2b22' });

  const bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, MAX_VEHICLES);
  const cabinInst = new THREE.InstancedMesh(cabinGeo, cabinMat, MAX_VEHICLES);
  const headInst = new THREE.InstancedMesh(lampGeo, headMat, MAX_VEHICLES);
  const tailInst = new THREE.InstancedMesh(lampGeo, tailMat, MAX_VEHICLES);

  bodyInst.castShadow = true;
  bodyInst.receiveShadow = true;
  bodyInst.frustumCulled = false;
  cabinInst.frustumCulled = false;
  headInst.frustumCulled = false;
  tailInst.frustumCulled = false;

  group.add(bodyInst, cabinInst, headInst, tailInst);

  // Deterministic mix of passenger sedans, yellow taxis, and airport express shuttle buses
  const palette = [
    '#e4e8ee', // silver sedan
    '#2a3648', // dark navy
    '#f2b718', // airport taxi
    '#9a342e', // burgundy
    '#4c5664', // slate grey
    '#f2b718', // airport taxi
    '#346482', // steel blue
    '#ecefe8', // white shuttle bus
  ];

  const agents: TrafficAgent[] = [];
  for (let i = 0; i < MAX_VEHICLES; i++) {
    const isBus = i % 7 === 0;
    const hex = isBus ? '#eef2f6' : (palette[i % palette.length] ?? '#e4e8ee');
    agents.push({
      lane: (i % 2) as 0 | 1,
      t: (i / MAX_VEHICLES + (i % 3) * 0.013) % 1,
      speed: isBus ? 0.012 : 0.015 + ((i * 17) % 10) * 0.0009,
      isBus,
      length: isBus ? 10.2 : 4.4,
      width: isBus ? 2.55 : 1.9,
      height: isBus ? 2.4 : 0.92,
      color: new THREE.Color(hex),
    });
    bodyInst.setColorAt(i, agents[i]!.color);
  }
  if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;

  const dummy = new THREE.Object3D();
  const pos = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const forward = new THREE.Vector3();

  const update = (dt: number, nightFactor: number, trafficDensity: number): void => {
    const clampedDensity = Math.max(0.15, Math.min(1, trafficDensity));
    const activeCount = Math.max(4, Math.round(MAX_VEHICLES * clampedDensity));
    bodyInst.count = activeCount;
    cabinInst.count = activeCount;
    headInst.count = activeCount;
    tailInst.count = activeCount;

    const headIntensity = 0.45 + nightFactor * 0.55;
    headMat.color.setRGB(headIntensity, headIntensity * 0.95, headIntensity * 0.8);
    const tailIntensity = 0.3 + nightFactor * 0.7;
    tailMat.color.setRGB(tailIntensity, tailIntensity * 0.14, tailIntensity * 0.1);

    for (let i = 0; i < activeCount; i++) {
      const a = agents[i]!;
      const dir = a.lane === 0 ? 1 : -1;
      a.t = (a.t + dir * a.speed * dt + 1) % 1;

      const curve = laneCurves[a.lane];
      curve.getPointAt(a.t, pos);
      curve.getTangentAt(a.t, tangent);
      if (dir < 0) tangent.negate();

      const yaw = Math.atan2(tangent.x, tangent.z);
      forward.copy(tangent).normalize();

      // Chassis body
      dummy.position.set(pos.x, a.height * 0.5 + 0.34, pos.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(a.width, a.height, a.length);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(i, dummy.matrix);

      // Cabin greenhouse (cars sit higher; buses get panoramic upper glass belt)
      dummy.position.set(
        pos.x - forward.x * (a.isBus ? 0 : 0.25),
        a.isBus ? a.height * 0.72 + 0.34 : a.height + 0.62,
        pos.z - forward.z * (a.isBus ? 0 : 0.25),
      );
      dummy.scale.set(
        a.width * (a.isBus ? 1.02 : 0.86),
        a.isBus ? 0.95 : 0.68,
        a.length * (a.isBus ? 0.92 : 0.54),
      );
      dummy.updateMatrix();
      cabinInst.setMatrixAt(i, dummy.matrix);

      // Headlights
      const frontOffset = a.length * 0.5 + 0.06;
      dummy.position.set(
        pos.x + forward.x * frontOffset,
        0.72,
        pos.z + forward.z * frontOffset,
      );
      dummy.scale.set(a.width * 0.85, 0.26, 0.15);
      dummy.updateMatrix();
      headInst.setMatrixAt(i, dummy.matrix);

      // Taillights
      const rearOffset = -a.length * 0.5 - 0.06;
      dummy.position.set(
        pos.x + forward.x * rearOffset,
        0.76,
        pos.z + forward.z * rearOffset,
      );
      dummy.scale.set(a.width * 0.85, 0.24, 0.15);
      dummy.updateMatrix();
      tailInst.setMatrixAt(i, dummy.matrix);
    }

    bodyInst.instanceMatrix.needsUpdate = true;
    cabinInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    tailInst.instanceMatrix.needsUpdate = true;
  };

  // Seed initial matrices immediately
  update(0, 0, 0.6);

  return { group, update };
}
