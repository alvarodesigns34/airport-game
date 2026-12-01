import * as THREE from 'three';
import type {
  BuildingType,
  ColorblindMode,
  DataOverlayMode,
  GraphicsSettings,
  PhotoModeState,
  RunwayEntity,
  ScenarioId,
  SimSnapshot,
  StandEntity,
  WeatherState,
} from '../core/types';
import { BUILDING_CATALOG } from '../data/phases';
import { SurfaceMaterialManager } from '../assets/textures';
import { batchStaticGroup } from '../assets/meshBatcher';
import { createAircraftRig, type AircraftVisualRig } from '../assets/aircraftModels';
import {
  createBuildingMesh,
  createJetwayRig,
  createStandMarkingsGroup,
  type BuildingVisualResult,
  type JetwayRig,
} from '../assets/buildings';
import {
  createGseVehicleMesh,
  createLandsideTrafficSystem,
  type GseVehicleVisual,
  type LandsideTrafficSystem,
} from '../assets/vehicles';
import { createAirfieldLightingSystem, type AirfieldLightingSystem } from '../assets/airfieldLights';
import { SkyAtmosphereSystem } from './skyAtmosphere';
import { TerrainEnvironment } from './terrain';
import { DataOverlayRenderer } from './dataOverlays';
import { WeatherAndAirfieldFx } from './fx';
import type { RenderBackend } from './rendererFactory';

const MAX_PAX_INSTANCES = 3000;

function lerpAngle(a: number, b: number, t: number): number {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + diff * t;
}

export class SceneController {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;

  private readonly backend: RenderBackend;
  private readonly materials = new SurfaceMaterialManager();
  private readonly sky: SkyAtmosphereSystem;
  private readonly terrain: TerrainEnvironment;
  private readonly overlays: DataOverlayRenderer;
  private readonly fx: WeatherAndAirfieldFx;
  private readonly landsideTraffic: LandsideTrafficSystem;

  // Dynamic world groups
  private readonly pavementGroup = new THREE.Group();
  private readonly standsGroup = new THREE.Group();
  private readonly buildingsGroup = new THREE.Group();
  private readonly aircraftGroup = new THREE.Group();
  private readonly gseGroup = new THREE.Group();
  private readonly selectionGroup = new THREE.Group();
  private lightingSystem: AirfieldLightingSystem | null = null;

  // Tracked visual instances
  private currentScenario: ScenarioId = 'valcumbres';
  private runwaySignature = '';
  private standSignature = '';
  private buildingVisuals = new Map<string, BuildingVisualResult>();
  private jetwayRigs = new Map<string, JetwayRig>();
  private aircraftRigs = new Map<string, { rig: AircraftVisualRig; lastState: string }>();
  private gseVisuals = new Map<string, GseVehicleVisual>();

  // Instanced passengers inside terminals (1 draw call for up to 3,000 agents!)
  private readonly paxMesh: THREE.InstancedMesh;
  private readonly paxMatrix = new THREE.Matrix4();
  private readonly paxColor = new THREE.Color();
  private readonly paxQuat = new THREE.Quaternion();
  private readonly paxPos = new THREE.Vector3();
  private readonly paxScale = new THREE.Vector3(1, 1, 1);

  // Selection ring + taxi route ribbon + build ghost
  private readonly selectionRing: THREE.Mesh;
  private routeLine: THREE.Line | null = null;
  private readonly buildGhost: THREE.Mesh;
  private activeBuildType: BuildingType | null = null;
  private selectedAircraftId: string | null = null;
  private followingAircraftId: string | null = null;

  // Smooth orbital/pan/zoom camera rig
  private targetPos = new THREE.Vector3(-12, 0, -8);
  private desiredTarget = new THREE.Vector3(-12, 0, -8);
  private camYaw = 0.62;
  private desiredYaw = 0.62;
  private camPitch = 0.46;
  private desiredPitch = 0.46;
  private camDistance = 245;
  private desiredDistance = 245;

  // Pointer/raycasting state
  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private isDraggingOrbit = false;
  private isDraggingPan = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerDownX = 0;
  private pointerDownY = 0;

  // Callbacks
  private onPickAircraft: (id: string | null) => void;
  private onPlaceBuilding: (type: BuildingType, x: number, z: number) => void;

  private elapsedSec = 0;
  private lastSnapshotTimeMs = 0;
  private latestSnapshot: SimSnapshot | null = null;
  private weatherOverride: WeatherState['type'] | null = null;

  constructor(
    backend: RenderBackend,
    graphics: GraphicsSettings,
    callbacks: {
      onPickAircraft: (id: string | null) => void;
      onPlaceBuilding: (type: BuildingType, x: number, z: number) => void;
    },
  ) {
    this.backend = backend;
    this.onPickAircraft = callbacks.onPickAircraft;
    this.onPlaceBuilding = callbacks.onPlaceBuilding;

    const aspect = Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(46, aspect, 1.0, 4800);

    this.scene.add(
      this.pavementGroup,
      this.standsGroup,
      this.buildingsGroup,
      this.aircraftGroup,
      this.gseGroup,
      this.selectionGroup,
    );

    this.sky = new SkyAtmosphereSystem(this.scene, backend.renderer);
    this.sky.setShadowQuality(graphics.preset, graphics.shadows);
    this.terrain = new TerrainEnvironment(this.scene, this.currentScenario);
    this.overlays = new DataOverlayRenderer(this.scene);
    this.fx = new WeatherAndAirfieldFx(this.scene);

    this.landsideTraffic = createLandsideTrafficSystem();
    this.scene.add(this.landsideTraffic.group);

    // Instanced passenger capsule silhouettes (single draw call)
    const paxGeo = new THREE.CapsuleGeometry(0.32, 1.05, 4, 8);
    const paxMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      metalness: 0.05,
    });
    this.paxMesh = new THREE.InstancedMesh(paxGeo, paxMat, MAX_PAX_INSTANCES);
    this.paxMesh.count = 0;
    this.paxMesh.frustumCulled = false;
    this.scene.add(this.paxMesh);

    // Selection ring around selected aircraft
    const ringGeo = new THREE.RingGeometry(14, 16.5, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xe5a235,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.selectionRing = new THREE.Mesh(ringGeo, ringMat);
    this.selectionRing.position.y = 0.45;
    this.selectionRing.visible = false;
    this.selectionGroup.add(this.selectionRing);

    // Build placement ghost
    const ghostGeo = new THREE.BoxGeometry(1, 1, 1);
    const ghostMat = new THREE.MeshBasicMaterial({
      color: 0x2ec486,
      transparent: true,
      opacity: 0.36,
      wireframe: false,
    });
    this.buildGhost = new THREE.Mesh(ghostGeo, ghostMat);
    this.buildGhost.visible = false;
    this.selectionGroup.add(this.buildGhost);

    this.updateCameraTransform(1);
    this.bindCanvasEvents(backend.domElement);
  }

  public applyGraphicsSettings(graphics: GraphicsSettings): void {
    this.backend.applyGraphicsSettings(graphics);
    this.sky.setShadowQuality(graphics.preset, graphics.shadows);
  }

  public setOverlayMode(mode: DataOverlayMode, colorblind: ColorblindMode): void {
    this.overlays.setMode(mode, colorblind);
  }

  public setSelectedAircraft(id: string | null): void {
    this.selectedAircraftId = id;
  }

  public setFollowingAircraft(id: string | null): void {
    this.followingAircraftId = id;
  }

  public setActiveBuildType(type: BuildingType | null): void {
    this.activeBuildType = type;
    if (!type) {
      this.buildGhost.visible = false;
    } else {
      const cat = BUILDING_CATALOG[type];
      this.buildGhost.scale.set(cat.width, Math.max(6, Math.min(22, cat.depth * 0.4)), cat.depth);
      this.buildGhost.position.y = this.buildGhost.scale.y * 0.5;
      this.buildGhost.visible = true;
    }
  }

  /**
   * Direct deterministic camera framing for Photo presets & 4-camera visual rubric verification.
   */
  public setCameraPose(pos: [number, number, number], target: [number, number, number]): void {
    this.followingAircraftId = null;
    this.targetPos.set(target[0], target[1], target[2]);
    this.desiredTarget.copy(this.targetPos);
    const offset = new THREE.Vector3(pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]);
    this.camDistance = offset.length();
    this.desiredDistance = this.camDistance;
    this.camPitch = Math.asin(Math.max(-0.95, Math.min(0.95, offset.y / Math.max(1, this.camDistance))));
    this.desiredPitch = this.camPitch;
    this.camYaw = Math.atan2(offset.x, offset.z);
    this.desiredYaw = this.camYaw;
    this.camera.position.set(pos[0], pos[1], pos[2]);
    this.camera.lookAt(this.targetPos);
  }

  public getCameraPose(): { pos: [number, number, number]; forward: [number, number, number]; up: [number, number, number] } {
    const fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd);
    return {
      pos: [this.camera.position.x, this.camera.position.y, this.camera.position.z],
      forward: [fwd.x, fwd.y, fwd.z],
      up: [this.camera.up.x, this.camera.up.y, this.camera.up.z],
    };
  }

  public ingestSnapshot(snapshot: SimSnapshot): void {
    this.latestSnapshot = snapshot;
    this.lastSnapshotTimeMs = performance.now();

    // Rebuild scenario terrain if scenario switched
    if (snapshot.scenarioId !== this.currentScenario) {
      this.currentScenario = snapshot.scenarioId;
      this.terrain.rebuild(snapshot.scenarioId);
    }

    this.syncAirfieldPavementAndLights(snapshot);
    this.syncStandsAndJetways(snapshot.stands);
    this.syncBuildings(snapshot);
    this.syncAircraftPool(snapshot);
    this.syncGsePool(snapshot);
    this.syncPassengers(snapshot.passengerPositions);
  }

  private syncAirfieldPavementAndLights(snapshot: SimSnapshot): void {
    const sig =
      snapshot.runways.map((r) => `${r.id}:${r.length}:${r.width}:${r.reinforced}`).join('|') +
      '::' +
      snapshot.taxiSegments.length;
    if (sig === this.runwaySignature) return;
    this.runwaySignature = sig;

    // Clear old pavement meshes
    while (this.pavementGroup.children.length > 0) {
      const child = this.pavementGroup.children.pop()!;
      this.pavementGroup.remove(child);
    }

    // 1. Concrete main apron pad covering stands & service lanes (x: -215..215, z: -16..76)
    const apronGeo = new THREE.PlaneGeometry(430, 92);
    apronGeo.rotateX(-Math.PI / 2);
    const apronMesh = new THREE.Mesh(apronGeo, this.materials.getApronMaterial());
    apronMesh.position.set(0, 0.02, 30);
    apronMesh.receiveShadow = true;
    this.pavementGroup.add(apronMesh);

    // Apron safety perimeter yellow boundary line
    const borderMat = new THREE.MeshBasicMaterial({ color: 0xf0b418 });
    const apronLineGeo = new THREE.PlaneGeometry(426, 0.7);
    apronLineGeo.rotateX(-Math.PI / 2);
    const apronLine = new THREE.Mesh(apronLineGeo, borderMat);
    apronLine.position.set(0, 0.04, -15);
    this.pavementGroup.add(apronLine);

    // 2. Landside access road & drop-off boulevard south of terminal (z = 114..132)
    const roadGeo = new THREE.PlaneGeometry(460, 18);
    roadGeo.rotateX(-Math.PI / 2);
    const roadMesh = new THREE.Mesh(roadGeo, this.materials.getRoadMaterial());
    roadMesh.position.set(0, 0.02, 120);
    roadMesh.receiveShadow = true;
    this.pavementGroup.add(roadMesh);

    // 3. Clean Orthogonal Paved Taxiway Network (zero ugly diagonal black stripes across concrete apron!)
    const twyMat = this.materials.getTaxiwayMaterial();

    // Primary continuous parallel Taxiway Alpha (z = -42)
    const alphaGeo = new THREE.PlaneGeometry(18, 434);
    alphaGeo.rotateX(-Math.PI / 2);
    const alphaMesh = new THREE.Mesh(alphaGeo, twyMat);
    alphaMesh.position.set(0, 0.036, -42);
    alphaMesh.rotation.y = Math.PI / 2;
    alphaMesh.receiveShadow = true;
    this.pavementGroup.add(alphaMesh);

    // Clean perpendicular runway exit/entry taxiways connecting each runway to Alpha
    for (const rwy of snapshot.runways) {
      const halfLen = Math.min(200, Math.max(120, rwy.length * 0.085));
      const connectorXs = [rwy.x - halfLen, rwy.x - halfLen * 0.35, rwy.x + halfLen * 0.35, rwy.x + halfLen];
      const spanZ = Math.abs(-42 - rwy.z);
      const midZ = (-42 + rwy.z) * 0.5;
      for (const cx of connectorXs) {
        const cGeo = new THREE.PlaneGeometry(16, spanZ + 6);
        cGeo.rotateX(-Math.PI / 2);
        const cMesh = new THREE.Mesh(cGeo, twyMat);
        cMesh.position.set(cx, 0.035, midZ);
        cMesh.receiveShadow = true;
        this.pavementGroup.add(cMesh);
      }
    }

    // Clean perpendicular Apron Access Throats from Alpha (z = -42) to Apron edge (z = -15)
    for (const ax of [-140, -70, 0, 70, 140]) {
      const throatGeo = new THREE.PlaneGeometry(16, 30);
      throatGeo.rotateX(-Math.PI / 2);
      const throat = new THREE.Mesh(throatGeo, twyMat);
      throat.position.set(ax, 0.035, -28.5);
      throat.receiveShadow = true;
      this.pavementGroup.add(throat);
    }

    // Crisp painted yellow Apron Taxilane Bravo (z = 10) & stand branches directly ON the concrete apron!
    const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xf0b418 });
    const bravoLineGeo = new THREE.PlaneGeometry(410, 0.45);
    bravoLineGeo.rotateX(-Math.PI / 2);
    const bravoLine = new THREE.Mesh(bravoLineGeo, yellowLineMat);
    bravoLine.position.set(0, 0.046, 10);
    this.pavementGroup.add(bravoLine);

    for (const ax of [-140, -70, 0, 70, 140]) {
      const branchGeo = new THREE.PlaneGeometry(0.45, 28);
      branchGeo.rotateX(-Math.PI / 2);
      const branch = new THREE.Mesh(branchGeo, yellowLineMat);
      branch.position.set(ax, 0.046, -4);
      this.pavementGroup.add(branch);
    }

    // 4. High-detail PBR Runways (touchdown rubber marks, piano keys, shoulders)
    for (const rwy of snapshot.runways) {
      this.buildRunwayVisual(rwy);
    }

    batchStaticGroup(this.pavementGroup);

    // 5. Rebuild authentic Airfield Lighting System (ALS, PAPI, edge/centerline, stop-bars, signage)
    if (this.lightingSystem) {
      this.scene.remove(this.lightingSystem.group);
      this.lightingSystem.dispose();
    }
    this.lightingSystem = createAirfieldLightingSystem(
      snapshot.runways,
      snapshot.taxiNodes,
      snapshot.taxiSegments,
    );
    this.scene.add(this.lightingSystem.group);
  }

  private buildRunwayVisual(rwy: RunwayEntity): void {
    const visualLen = Math.min(440, Math.max(260, rwy.length * 0.175));
    const visualWidth = Math.max(30, rwy.width * 0.82);

    // Asphalt blast shoulders (slightly darker & wider)
    const shoulderGeo = new THREE.PlaneGeometry(visualLen + 36, visualWidth + 14);
    shoulderGeo.rotateX(-Math.PI / 2);
    const shoulderMat = new THREE.MeshStandardMaterial({
      color: 0x26292e,
      roughness: 0.88,
      metalness: 0.0,
    });
    const shoulder = new THREE.Mesh(shoulderGeo, shoulderMat);
    shoulder.position.set(rwy.x, 0.03, rwy.z);
    shoulder.receiveShadow = true;
    this.pavementGroup.add(shoulder);

    // Main runway surface using high-res procedural PBR runway asphalt (threshold keys, TDZ, rubber marks)
    const rwyGeo = new THREE.PlaneGeometry(visualLen, visualWidth);
    rwyGeo.rotateX(-Math.PI / 2);
    // Rotate UVs so runway markings run along X axis (East-West)
    const uvAttr = rwyGeo.attributes.uv;
    if (uvAttr) {
      for (let i = 0; i < uvAttr.count; i++) {
        const u = uvAttr.getX(i);
        const v = uvAttr.getY(i);
        uvAttr.setXY(i, v, u);
      }
    }
    const rwyMesh = new THREE.Mesh(rwyGeo, this.materials.getRunwayMaterial(rwy.reinforced));
    rwyMesh.position.set(rwy.x, 0.055, rwy.z);
    rwyMesh.receiveShadow = true;
    this.pavementGroup.add(rwyMesh);
  }

  private syncStandsAndJetways(stands: StandEntity[]): void {
    const sig = stands.map((s) => `${s.id}:${s.hasJetway}`).join('|');
    if (sig !== this.standSignature) {
      this.standSignature = sig;
      while (this.standsGroup.children.length > 0) {
        this.standsGroup.remove(this.standsGroup.children.pop()!);
      }
      this.jetwayRigs.clear();

      for (const stand of stands) {
        const markings = createStandMarkingsGroup(stand);
        markings.position.y = 0.04;
        batchStaticGroup(markings);
        this.standsGroup.add(markings);

        if (stand.hasJetway) {
          const rig = createJetwayRig(stand);
          this.standsGroup.add(rig.group);
          this.jetwayRigs.set(stand.id, rig);
        }
      }
    }

    for (const stand of stands) {
      const rig = this.jetwayRigs.get(stand.id);
      if (rig) {
        rig.setExtension(stand.jetwayProgress);
      }
    }
  }

  private syncBuildings(snapshot: SimSnapshot): void {
    const aliveIds = new Set(snapshot.buildings.map((b) => b.id));
    for (const [id, vis] of this.buildingVisuals) {
      if (!aliveIds.has(id)) {
        this.buildingsGroup.remove(vis.group);
        this.buildingVisuals.delete(id);
      }
    }

    for (const b of snapshot.buildings) {
      if (!this.buildingVisuals.has(b.id)) {
        const vis = createBuildingMesh(b);
        const excludes = new Set<THREE.Object3D>();
        if (vis.roofGroup) {
          excludes.add(vis.roofGroup);
          batchStaticGroup(vis.roofGroup);
        }
        if (vis.radarDish) excludes.add(vis.radarDish);
        if (b.type !== 'metro_station') {
          batchStaticGroup(vis.group, excludes);
        }
        this.buildingsGroup.add(vis.group);
        this.buildingVisuals.set(b.id, vis);
      }
    }
  }

  private syncAircraftPool(snapshot: SimSnapshot): void {
    const aliveIds = new Set(snapshot.aircraft.map((a) => a.id));
    for (const [id, entry] of this.aircraftRigs) {
      if (!aliveIds.has(id)) {
        this.aircraftGroup.remove(entry.rig.root);
        this.aircraftRigs.delete(id);
      }
    }

    for (const ac of snapshot.aircraft) {
      let entry = this.aircraftRigs.get(ac.id);
      if (!entry) {
        const rig = createAircraftRig(ac.familyId, ac.airlineId);
        const excludes = new Set<THREE.Object3D>([
          rig.gearGroup,
          ...rig.propellers,
          ...rig.fanBlades,
          ...rig.reverserParts,
          ...rig.flapParts,
          ...rig.navLights,
          ...rig.strobeLights,
          ...rig.landingLightMeshes,
          ...rig.heatPlumes,
          ...rig.wingVapor,
        ]);
        for (const level of rig.lod.levels) {
          if (level.object instanceof THREE.Group) {
            batchStaticGroup(level.object, excludes);
          }
        }
        rig.root.userData.aircraftId = ac.id;
        rig.root.traverse((obj) => {
          obj.userData.aircraftId = ac.id;
        });
        this.aircraftGroup.add(rig.root);
        entry = { rig, lastState: ac.state };
        this.aircraftRigs.set(ac.id, entry);
      }

      // Spawn touchdown rubber smoke puff when aircraft enters rollout!
      if (entry.lastState !== 'rollout' && ac.state === 'rollout') {
        this.fx.spawnTouchdownSmoke(ac.x, 0.4, ac.z);
      }
      entry.lastState = ac.state;
    }
  }

  private syncGsePool(snapshot: SimSnapshot): void {
    const aliveIds = new Set(snapshot.gseVehicles.map((g) => g.id));
    for (const [id, vis] of this.gseVisuals) {
      if (!aliveIds.has(id)) {
        this.gseGroup.remove(vis.group);
        this.gseVisuals.delete(id);
      }
    }

    for (const g of snapshot.gseVehicles) {
      if (!this.gseVisuals.has(g.id)) {
        const vis = createGseVehicleMesh(g.type, g.electric);
        this.gseGroup.add(vis.group);
        this.gseVisuals.set(g.id, vis);
      }
    }
  }

  private syncPassengers(packed: Float32Array): void {
    const count = Math.min(MAX_PAX_INSTANCES, Math.floor(packed.length / 4));
    this.paxMesh.count = count;
    for (let i = 0; i < count; i++) {
      const o = i * 4;
      const x = packed[o]!;
      const y = packed[o + 1]!;
      const z = packed[o + 2]!;
      const mood = packed[o + 3]!;
      this.paxPos.set(x, y, z);
      this.paxMatrix.compose(this.paxPos, this.paxQuat, this.paxScale);
      this.paxMesh.setMatrixAt(i, this.paxMatrix);

      // Tasteful realistic traveler clothing tints subtly nudged by satisfaction
      if (mood > 0.72) this.paxColor.setHSL(0.58 + (i % 5) * 0.04, 0.35, 0.56);
      else if (mood > 0.45) this.paxColor.setHSL(0.11, 0.45, 0.58);
      else this.paxColor.setHSL(0.02, 0.68, 0.52);
      this.paxMesh.setColorAt(i, this.paxColor);
    }
    this.paxMesh.instanceMatrix.needsUpdate = true;
    if (this.paxMesh.instanceColor) this.paxMesh.instanceColor.needsUpdate = true;
  }

  public updateAndRender(
    dt: number,
    graphics: GraphicsSettings,
    photoState: PhotoModeState,
  ): void {
    this.elapsedSec += dt;
    const snap = this.latestSnapshot;

    // Interpolation factor between previous sim snapshot and latest snapshot (50ms worker interval)
    const alpha = Math.min(1, Math.max(0, (performance.now() - this.lastSnapshotTimeMs) / 50));

    let nightFactor = 0;
    if (snap) {
      const effectiveHours = photoState.active && photoState.timeOverride !== null ? photoState.timeOverride : snap.timeOfDayHours;
      const effectiveWeather: WeatherState =
        photoState.active && photoState.weatherOverride
          ? {
              ...snap.weather,
              type: photoState.weatherOverride,
              precipitation: photoState.weatherOverride === 'rain' || photoState.weatherOverride === 'storm' ? 0.88 : photoState.weatherOverride === 'snow' ? 0.8 : 0,
              runwayWetness: photoState.weatherOverride === 'rain' || photoState.weatherOverride === 'storm' ? 0.92 : snap.weather.runwayWetness,
              snowAccumulation: photoState.weatherOverride === 'snow' ? Math.max(0.6, snap.weather.snowAccumulation) : snap.weather.snowAccumulation,
            }
          : snap.weather;

      this.weatherOverride = effectiveWeather.type;

      // Update interpolated aircraft positions, animations, and follow camera
      let selectedObjPos: THREE.Vector3 | null = null;
      for (const ac of snap.aircraft) {
        const entry = this.aircraftRigs.get(ac.id);
        if (!entry) continue;
        const ix = ac.prevX + (ac.x - ac.prevX) * alpha;
        const iy = ac.prevY + (ac.y - ac.prevY) * alpha;
        const iz = ac.prevZ + (ac.z - ac.prevZ) * alpha;
        const iHead = lerpAngle(ac.prevHeading, ac.heading, alpha);
        const iPitch = ac.prevPitch + (ac.pitch - ac.prevPitch) * alpha;
        const iRoll = ac.prevRoll + (ac.roll - ac.prevRoll) * alpha;

        entry.rig.root.position.set(ix, iy, iz);
        entry.rig.root.rotation.set(iPitch, iHead, iRoll, 'YXZ');

        if (ac.id === this.selectedAircraftId) {
          selectedObjPos = new THREE.Vector3(ix, iy, iz);
        }
        if (ac.id === this.followingAircraftId) {
          this.desiredTarget.set(ix, Math.max(4, iy + 4), iz);
          this.desiredDistance = Math.min(this.desiredDistance, 95);
        }
      }

      this.updateCameraTransform(dt);

      // Update Sky, Sun/Moon shadows, dynamic PMREM, Volumetric Clouds, and Color Grading
      const skyRes = this.sky.update({
        timeOfDayHours: effectiveHours,
        weather: effectiveWeather,
        cameraTarget: this.targetPos,
        dt,
        cloudsEnabled: graphics.clouds,
      });
      nightFactor = skyRes.nightFactor;
      this.backend.setColorGrading(skyRes.grading);

      // Update PBR asphalt wetness / puddles / snow coverage
      this.materials.updateWeather(effectiveWeather.runwayWetness, effectiveWeather.snowAccumulation, nightFactor);

      // Update aircraft rig animations (props/fans/gear/reversers/lights/vapor)
      const humidity =
        effectiveWeather.type === 'rain' || effectiveWeather.type === 'storm' || effectiveWeather.type === 'fog'
          ? 0.92
          : 0.35;
      for (const ac of snap.aircraft) {
        const entry = this.aircraftRigs.get(ac.id);
        if (!entry) continue;
        entry.rig.setAnimationState({
          rpm: ac.engineRpm,
          gearDown: ac.gearDown,
          flaps: ac.flaps,
          reversers: ac.reversers,
          strobeOn: ac.strobeOn,
          landingLightsOn: ac.landingLightsOn,
          isNight: nightFactor > 0.35,
          humidity,
          speed: ac.speed,
          dt,
        });
      }

      // Update GSE vehicles with smooth interpolation
      for (const g of snap.gseVehicles) {
        const vis = this.gseVisuals.get(g.id);
        if (!vis) continue;
        const gx = g.prevX + (g.x - g.prevX) * alpha;
        const gz = g.prevZ + (g.z - g.prevZ) * alpha;
        const gh = lerpAngle(g.prevHeading, g.heading, alpha);
        vis.group.position.set(gx, 0.05, gz);
        vis.group.rotation.y = gh;
        vis.update(dt, g.state === 'working', nightFactor > 0.35);
      }

      // Update buildings (cutaway roofs, rotating tower radar, night interior glow)
      for (const vis of this.buildingVisuals.values()) {
        if (vis.roofGroup) {
          vis.roofGroup.visible = !graphics.terminalCutaway;
        }
        vis.update?.(dt, nightFactor, graphics.terminalCutaway);
      }

      // Update terrain (ocean waves, windsock, city night lights, snow tint)
      this.terrain.update(this.elapsedSec, nightFactor, effectiveWeather);

      // Update Airfield Lighting (ALS rabbit strobes, PAPI, runway/taxiway/stop-bar lights)
      this.lightingSystem?.update(this.elapsedSec, nightFactor, effectiveWeather.visibilityM, snap.runways);

      // Update Landside access traffic (cars, taxis, buses)
      const trafficDensity = Math.min(1, 0.35 + snap.phase * 0.14);
      this.landsideTraffic.update(dt, nightFactor, trafficDensity);

      // Update 3D Data Overlays & Weather FX
      this.overlays.update(snap, this.elapsedSec);
      this.fx.update(dt, this.camera.position, effectiveWeather, nightFactor);

      // Selection ring & active taxiway route ribbon
      if (selectedObjPos) {
        this.selectionRing.visible = true;
        this.selectionRing.position.set(selectedObjPos.x, Math.max(0.45, selectedObjPos.y + 0.2), selectedObjPos.z);
        const pulse = 1 + Math.sin(this.elapsedSec * 4) * 0.06;
        this.selectionRing.scale.set(pulse, 1, pulse);
        this.updateRouteRibbon(snap);
      } else {
        this.selectionRing.visible = false;
        this.clearRouteRibbon();
      }
    } else {
      this.updateCameraTransform(dt);
    }

    this.backend.render(this.scene, this.camera, photoState, graphics);
  }

  private updateRouteRibbon(snap: SimSnapshot): void {
    const ac = snap.aircraft.find((a) => a.id === this.selectedAircraftId);
    if (!ac || ac.routeNodeIds.length < 2) {
      this.clearRouteRibbon();
      return;
    }
    const nodeMap = new Map(snap.taxiNodes.map((n) => [n.id, n]));
    const pts: THREE.Vector3[] = [];
    for (let i = Math.max(0, ac.routeIndex); i < ac.routeNodeIds.length; i++) {
      const n = nodeMap.get(ac.routeNodeIds[i]!);
      if (n) pts.push(new THREE.Vector3(n.x, 0.65, n.z));
    }
    if (pts.length < 2) {
      this.clearRouteRibbon();
      return;
    }
    this.clearRouteRibbon();
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: 0x38a6d6 });
    this.routeLine = new THREE.Line(geo, mat);
    this.selectionGroup.add(this.routeLine);
  }

  private clearRouteRibbon(): void {
    if (this.routeLine) {
      this.selectionGroup.remove(this.routeLine);
      this.routeLine.geometry.dispose();
      (this.routeLine.material as THREE.Material).dispose();
      this.routeLine = null;
    }
  }

  private updateCameraTransform(dt: number): void {
    const damp = 1 - Math.exp(-8.5 * dt);
    this.targetPos.lerp(this.desiredTarget, damp);
    this.camYaw += (this.desiredYaw - this.camYaw) * damp;
    this.camPitch += (this.desiredPitch - this.camPitch) * damp;
    this.camDistance += (this.desiredDistance - this.camDistance) * damp;

    const horiz = Math.cos(this.camPitch) * this.camDistance;
    const x = this.targetPos.x + Math.sin(this.camYaw) * horiz;
    const y = Math.max(6, this.targetPos.y + Math.sin(this.camPitch) * this.camDistance);
    const z = this.targetPos.z + Math.cos(this.camYaw) * horiz;

    this.camera.position.set(x, y, z);
    this.camera.lookAt(this.targetPos);
  }

  public panCamera(dx: number, dz: number): void {
    this.followingAircraftId = null;
    const sin = Math.sin(this.camYaw);
    const cos = Math.cos(this.camYaw);
    const scale = this.camDistance * 0.0022;
    this.desiredTarget.x = Math.max(-340, Math.min(340, this.desiredTarget.x + (cos * dx + sin * dz) * scale));
    this.desiredTarget.z = Math.max(-280, Math.min(280, this.desiredTarget.z + (-sin * dx + cos * dz) * scale));
  }

  public resize(width: number, height: number): void {
    this.camera.aspect = Math.max(1, width) / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.backend.resize(width, height);
  }

  private bindCanvasEvents(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('pointerdown', (e) => {
      this.pointerDownX = e.clientX;
      this.pointerDownY = e.clientY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      if (e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey)) {
        this.isDraggingOrbit = true;
      } else if (e.button === 0) {
        this.isDraggingPan = true;
      }
    });

    window.addEventListener('pointermove', (e) => {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      if (this.isDraggingOrbit) {
        this.desiredYaw -= dx * 0.0055;
        this.desiredPitch = Math.max(0.14, Math.min(1.42, this.desiredPitch + dy * 0.0048));
      } else if (this.isDraggingPan && !this.activeBuildType) {
        this.panCamera(-dx, -dy);
      }

      if (this.activeBuildType) {
        const hit = this.raycastGround(e.clientX, e.clientY);
        if (hit) {
          this.buildGhost.position.x = Math.round(hit.x / 6) * 6;
          this.buildGhost.position.z = Math.round(hit.z / 6) * 6;
        }
      }
    });

    window.addEventListener('pointerup', (e) => {
      const moved = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
      const wasLeft = e.button === 0;
      this.isDraggingOrbit = false;
      this.isDraggingPan = false;

      if (wasLeft && moved < 6 && e.target === canvas) {
        if (this.activeBuildType) {
          const hit = this.raycastGround(e.clientX, e.clientY);
          if (hit) {
            this.onPlaceBuilding(this.activeBuildType, hit.x, hit.z);
          }
          return;
        }
        const pickedAc = this.raycastAircraft(e.clientX, e.clientY);
        if (pickedAc) {
          this.selectedAircraftId = pickedAc;
          this.onPickAircraft(pickedAc);
        }
      }
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.1 : 0.91;
        this.desiredDistance = Math.max(38, Math.min(680, this.desiredDistance * factor));
      },
      { passive: false },
    );
  }

  private raycastGround(clientX: number, clientY: number): THREE.Vector3 | null {
    const ndc = new THREE.Vector2(
      (clientX / window.innerWidth) * 2 - 1,
      -(clientY / window.innerHeight) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.groundPlane, out);
  }

  private raycastAircraft(clientX: number, clientY: number): string | null {
    const ndc = new THREE.Vector2(
      (clientX / window.innerWidth) * 2 - 1,
      -(clientY / window.innerHeight) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.aircraftGroup.children, true);
    for (const h of hits) {
      const id = h.object.userData.aircraftId as string | undefined;
      if (id) return id;
    }
    return null;
  }

  public getWeatherType(): WeatherState['type'] | null {
    return this.weatherOverride;
  }

  public dispose(): void {
    this.materials.dispose();
    this.sky.dispose();
    this.terrain.dispose();
    this.overlays.dispose();
    this.fx.dispose();
    this.lightingSystem?.dispose();
    this.clearRouteRibbon();
  }
}
