import type {
  ActiveEvent,
  AircraftEntity,
  AircraftFamilyId,
  AirlineContract,
  AirlineId,
  AirportPhase,
  BuildingEntity,
  BuildingType,
  CampaignObjective,
  EconomyState,
  GameMode,
  GseVehicleEntity,
  GseVehicleType,
  PassengerStats,
  PolicySettings,
  RadioMessage,
  RivalAirportState,
  RunwayEntity,
  ScenarioId,
  SimCommand,
  SimMetrics,
  SimSnapshot,
  SpecializationId,
  StaffMember,
  StaffRole,
  StaffTier,
  StandEntity,
  WeatherState,
  WeatherType,
} from '../core/types';
import { DeterministicRng } from '../core/rng';
import { AIRCRAFT_SPECS, computeEffectiveMinRunway } from '../data/aircraft';
import { AIRLINE_SPECS } from '../data/airlines';
import { BUILDING_CATALOG, PHASE_SPECS, SPECIALIZATION_SPECS, STAFF_COST } from '../data/phases';
import { createCampaignObjectives, SCENARIO_SPECS } from '../data/scenarios';
import { SYSTEMIC_EVENT_DEFS } from '../data/events';
import { CURRENT_SAVE_SCHEMA_VERSION, createSavePayload, parseSaveJson } from '../core/save';
import { TaxiGraph } from './taxiGraph';
import { PassengerFlowSystem } from './passengerFlow';
import { createInitialWeather, stepWeather } from './weather';
import {
  computeFlightRevenue,
  computePowerBalance,
  createInitialContracts,
  createInitialEconomy,
  createInitialRival,
  settleDailyEconomy,
  updateCreditRating,
} from './economy';
import { spawnSystemicEvent, stepSystemicEvents } from './eventsEngine';

export const FIXED_DT = 0.05; // 20 Hz deterministic tick

interface UndoAction {
  building: BuildingEntity;
  cost: number;
  standCreatedId?: string;
  runwayCreatedId?: string;
}

interface SerializedSimState {
  seed: number;
  scenarioId: ScenarioId;
  gameMode: GameMode;
  phase: AirportPhase;
  specializations: SpecializationId[];
  simTimeSec: number;
  timeOfDayHours: number;
  day: number;
  timeScale: 0 | 1 | 3 | 10;
  weather: WeatherState;
  economy: EconomyState;
  runways: RunwayEntity[];
  stands: StandEntity[];
  buildings: BuildingEntity[];
  aircraft: AircraftEntity[];
  gseVehicles: GseVehicleEntity[];
  staff: StaffMember[];
  contracts: AirlineContract[];
  rival: RivalAirportState;
  activeEvents: ActiveEvent[];
  radioLog: RadioMessage[];
  policies: PolicySettings;
  tutorial: SimSnapshot['tutorial'];
  campaignObjectives: CampaignObjective[];
  metrics: SimMetrics;
  servedTotal: number;
  nextEntityId: number;
}

const STAFF_NAMES = [
  'Elena Vargas', 'Marco Lindqvist', 'Sofia Benitez', 'Henrik Solberg',
  'Amina Al-Mansoor', 'Lucas Ferretti', 'Clara Mendoza', 'Kenji Takahashi',
  'Nadia Kovacs', 'Tomas Herrera', 'Ingrid Holm', 'Mateo Delgado',
];

export class SimEngine {
  private rng: DeterministicRng = new DeterministicRng(20260401);
  private seed = 20260401;
  private scenarioId: ScenarioId = 'valcumbres';
  private gameMode: GameMode = 'campaign';
  private phase: AirportPhase = 1;
  private specializations: SpecializationId[] = [];
  private simTimeSec = 0;
  private timeOfDayHours = 7.5;
  private day = 1;
  private timeScale: 0 | 1 | 3 | 10 = 1;
  private weatherOverride: WeatherType | null = null;

  private weather: WeatherState = createInitialWeather(SCENARIO_SPECS.valcumbres);
  private economy: EconomyState = createInitialEconomy(420000);
  private runways: RunwayEntity[] = [];
  private stands: StandEntity[] = [];
  private buildings: BuildingEntity[] = [];
  private aircraft: AircraftEntity[] = [];
  private gseVehicles: GseVehicleEntity[] = [];
  private staff: StaffMember[] = [];
  private contracts: AirlineContract[] = [];
  private rival: RivalAirportState = createInitialRival(SCENARIO_SPECS.valcumbres);
  private activeEvents: ActiveEvent[] = [];
  private radioLog: RadioMessage[] = [];
  private policies: PolicySettings = {
    autoTowerAtc: false,
    autoGroundAtc: false,
    autoRampOps: false,
    nightCurfewEnabled: false,
    noiseAbatementEnabled: false,
    prioritizeConnections: false,
    autoDeicing: true,
    autoMaintenance: false,
  };
  private tutorial: SimSnapshot['tutorial'] = {
    active: true,
    step: 0,
    completed: false,
    stepsDone: [false, false, false, false, false, false],
  };
  private campaignObjectives: CampaignObjective[] = [];
  private metrics: SimMetrics = {
    tickCount: 0,
    tickMs: 0,
    activeAircraft: 0,
    simulatedPassengers: 0,
    deadlocksResolved: 0,
    movementsToday: 0,
    movementsTotal: 0,
    onTimePercent: 94,
    noiseCompliancePercent: 98,
    safetyScore: 98,
    reputation: 58,
  };

  private readonly taxiGraph = new TaxiGraph();
  private readonly paxFlow = new PassengerFlowSystem();
  private passengerStats: PassengerStats = {
    totalInTerminal: 0,
    waitingCheckin: 0,
    waitingSecurity: 0,
    waitingCustoms: 0,
    atGates: 0,
    shopping: 0,
    baggageClaim: 0,
    connecting: 0,
    missedConnectionsToday: 0,
    avgSatisfaction: 80,
    avgWaitMin: 2.1,
    servedToday: 0,
    servedTotal: 0,
  };

  private undoStack: UndoAction[] = [];
  private redoStack: UndoAction[] = [];
  private nextEntityId = 1;
  private spawnCooldownSec = 10;
  private onTimeFlights = 18;
  private totalTrackedFlights = 19;

  constructor() {
    this.initGame('valcumbres', 'campaign', 20260401);
  }

  public initGame(
    scenarioId: ScenarioId,
    gameMode: GameMode,
    seed = 20260401,
    sandboxAllPhases = false,
    startingCashOverride?: number,
  ): void {
    this.seed = seed;
    this.rng = new DeterministicRng(seed);
    this.scenarioId = scenarioId;
    this.gameMode = gameMode;
    this.phase = gameMode === 'sandbox' && sandboxAllPhases ? 5 : 1;
    this.specializations = [];
    this.simTimeSec = 0;
    const spec = SCENARIO_SPECS[scenarioId];
    this.timeOfDayHours = spec.initialTimeHours;
    this.day = 1;
    this.timeScale = 1;
    this.weatherOverride = null;
    this.weather = createInitialWeather(spec);

    const startCash =
      startingCashOverride ??
      (gameMode === 'sandbox' ? Math.max(2500000, spec.startingCash * 4) : spec.startingCash);
    this.economy = createInitialEconomy(startCash);
    this.contracts = createInitialContracts();
    if (this.phase >= 4) {
      for (const c of this.contracts) c.active = true;
    }
    this.rival = createInitialRival(spec);
    this.activeEvents = [];
    this.radioLog = [];
    this.undoStack = [];
    this.redoStack = [];
    this.nextEntityId = 1;
    this.aircraft = [];
    this.gseVehicles = [];
    this.staff = [];
    this.paxFlow.reset();
    this.onTimeFlights = 18;
    this.totalTrackedFlights = 19;

    this.policies = {
      autoTowerAtc: false,
      autoGroundAtc: false,
      autoRampOps: false,
      nightCurfewEnabled: spec.nightCurfewStrict,
      noiseAbatementEnabled: spec.nightCurfewStrict,
      prioritizeConnections: false,
      autoDeicing: true,
      autoMaintenance: false,
    };

    this.tutorial = {
      active: gameMode === 'campaign' && scenarioId === 'valcumbres',
      step: 0,
      completed: !(gameMode === 'campaign' && scenarioId === 'valcumbres'),
      stepsDone: [false, false, false, false, false, false],
    };

    this.campaignObjectives = createCampaignObjectives(scenarioId);
    this.metrics = {
      tickCount: 0,
      tickMs: 0,
      activeAircraft: 0,
      simulatedPassengers: 0,
      deadlocksResolved: 0,
      movementsToday: 0,
      movementsTotal: 0,
      onTimePercent: 95,
      noiseCompliancePercent: 98,
      safetyScore: 99,
      reputation: 58,
    };

    this.setupStarterAirfield(spec, sandboxAllPhases);
    this.spawnInitialTraffic();

    this.pushRadio({
      sender: 'TOWER',
      callsign: spec.icao,
      textEs: `Torre ${spec.icao} activa. Pista 09/27 en servicio, viento ${Math.round(this.weather.windDirDeg)}° a ${Math.round(this.weather.windSpeedKt)} kt.`,
      textEn: `${spec.icao} Tower online. Runway 09/27 active, wind ${Math.round(this.weather.windDirDeg)}° at ${Math.round(this.weather.windSpeedKt)} kt.`,
      priority: 'normal',
    });
  }

  private setupStarterAirfield(spec: typeof SCENARIO_SPECS[ScenarioId], fullHub: boolean): void {
    const starterLength = spec.biome === 'desert' ? 1650 : fullHub ? 3200 : 1200;
    this.runways = [
      {
        id: 'rwy_1',
        name: '09/27',
        x: 0,
        z: -105,
        length: starterLength,
        width: fullHub ? 52 : 36,
        headingDeg: 90,
        activeEnd: 0,
        reinforced: fullHub,
        ilsCategory: fullHub ? 3 : 0,
        condition: 98,
        snowDepth: this.weather.snowAccumulation,
        wetness: this.weather.runwayWetness,
        occupiedBy: null,
        approachClearedBy: null,
        closed: false,
      },
    ];

    if (fullHub) {
      this.runways.push({
        id: 'rwy_2',
        name: '09R/27L',
        x: 0,
        z: -172,
        length: 3400,
        width: 56,
        headingDeg: 90,
        activeEnd: 0,
        reinforced: true,
        ilsCategory: 3,
        condition: 99,
        snowDepth: this.weather.snowAccumulation,
        wetness: this.weather.runwayWetness,
        occupiedBy: null,
        approachClearedBy: null,
        closed: false,
      });
    }

    this.stands = [
      this.makeStand('A1', -96, 42, 'small', false),
      this.makeStand('A2', -44, 42, 'small', false),
      this.makeStand('A3', 8, 42, 'small', false),
      this.makeStand('B1', 64, 44, 'medium', fullHub),
    ];

    if (fullHub) {
      this.stands.push(
        this.makeStand('B2', 114, 44, 'medium', true),
        this.makeStand('C1', -154, 34, 'large', true),
        this.makeStand('C2', 172, 42, 'large', true),
        this.makeStand('K1', -182, -16, 'cargo', false),
      );
    }

    this.buildings = [
      this.makeBuilding(fullHub ? 'terminal_mega' : 'terminal_small', -20, 88, 0),
      this.makeBuilding(fullHub ? 'tower_large' : 'tower_small', -152, 98, 0),
      this.makeBuilding('fuel_depot', 156, 86, 0),
      this.makeBuilding('fire_station', -172, -6, 0),
      this.makeBuilding('parking_lot', -48, 144, 0),
      this.makeBuilding('commercial_shop', 78, 92, 0),
    ];

    if (spec.biome === 'nordic' || fullHub) {
      this.buildings.push(
        this.makeBuilding('snowplow_depot', 166, -12, 0),
        this.makeBuilding('deicing_pad', 158, -72, 0),
      );
    }
    if (fullHub) {
      this.buildings.push(
        this.makeBuilding('duty_free', 108, 92, 0),
        this.makeBuilding('customs_hall', -108, 92, 0),
        this.makeBuilding('cargo_terminal', -184, 34, 0),
        this.makeBuilding('metro_station', 52, 144, 0),
        this.makeBuilding('solar_farm', 184, 134, 0),
        this.makeBuilding('ils_cat3', -195, -105, 0),
      );
    }

    // Spawn starter GSE fleet parked near service lanes
    const gseLayout: Array<{ type: GseVehicleType; x: number; z: number }> = [
      { type: 'pushback_tug', x: -72, z: 22 },
      { type: 'pushback_tug', x: 34, z: 22 },
      { type: 'fuel_truck', x: 112, z: 62 },
      { type: 'baggage_train', x: -16, z: 62 },
      { type: 'catering_truck', x: 18, z: 62 },
      { type: 'follow_me', x: -112, z: 14 },
      { type: 'fire_truck', x: -158, z: -12 },
      { type: 'snowplow', x: 150, z: -18 },
      { type: 'deicing_truck', x: 144, z: -56 },
    ];
    for (const g of gseLayout) {
      this.gseVehicles.push({
        id: `gse_${this.nextEntityId++}`,
        type: g.type,
        electric: fullHub,
        prevX: g.x,
        prevZ: g.z,
        prevHeading: 0,
        x: g.x,
        z: g.z,
        heading: 0,
        speed: 0,
        targetAircraftId: null,
        targetX: g.x,
        targetZ: g.z,
        homeX: g.x,
        homeZ: g.z,
        state: 'idle',
        workProgress: 0,
        beaconOn: true,
      });
    }

    this.taxiGraph.rebuildAirfieldNetwork(this.runways, this.stands);
    this.paxFlow.rebuildFlowFields(this.buildings, this.stands);
  }

  private makeStand(
    label: string,
    x: number,
    z: number,
    sizeClass: StandEntity['sizeClass'],
    hasJetway: boolean,
  ): StandEntity {
    const id = `stand_${label}`;
    const maxWingspan =
      sizeClass === 'small' ? 30 : sizeClass === 'medium' ? 42 : sizeClass === 'cargo' ? 72 : 82;
    return {
      id,
      label,
      x,
      z,
      headingDeg: 180,
      sizeClass,
      maxWingspan,
      hasJetway,
      jetwayProgress: 0,
      occupiedBy: null,
      reservedBy: null,
      terminalId: 'term_main',
      nodeId: `node_${id}`,
      pushbackNodeId: `pb_${id}`,
    };
  }

  private makeBuilding(type: BuildingType, x: number, z: number, rotationDeg: number): BuildingEntity {
    const cat = BUILDING_CATALOG[type];
    return {
      id: `bld_${this.nextEntityId++}`,
      type,
      x,
      z,
      width: cat.width,
      depth: cat.depth,
      rotationDeg,
      condition: 98,
      level: 1,
      active: true,
      profitPerHour: cat.retailPerPax * 40,
    };
  }

  private spawnInitialTraffic(): void {
    // 1) Parked aircraft at Stand A1 already in mid-turnaround so apron is immediately alive
    const standA1 = this.stands[0];
    if (standA1) {
      const docked = this.createAircraft('SLR', 'regional_turboprop', 'docked', standA1.x, 0, standA1.z);
      docked.heading = Math.PI;
      docked.prevHeading = Math.PI;
      docked.assignedStandId = standA1.id;
      docked.currentNodeId = standA1.nodeId;
      docked.turnaround.deboarding = 0.85;
      docked.turnaround.refueling = 0.55;
      docked.turnaround.baggage = 0.45;
      docked.turnaround.cleaning = 0.6;
      docked.turnaround.catering = 0.5;
      standA1.occupiedBy = docked.id;
      standA1.reservedBy = docked.id;
      this.aircraft.push(docked);

      // Populate initial terminal passengers so cutaway interiors look vibrant immediately!
      this.paxFlow.spawnBatch({
        count: 68,
        kind: 'departing',
        stand: standA1,
        terminalX: -20,
        terminalZ: 88,
        rng: this.rng,
      });
    }

    // 2) Second parked light aircraft at Stand A2
    const standA2 = this.stands[1];
    if (standA2) {
      const prop = this.createAircraft('SLR', 'light_prop', 'docked', standA2.x, 0, standA2.z);
      prop.heading = Math.PI;
      prop.prevHeading = Math.PI;
      prop.assignedStandId = standA2.id;
      prop.currentNodeId = standA2.nodeId;
      prop.turnaround.deboarding = 1;
      prop.turnaround.refueling = 1;
      prop.turnaround.catering = 1;
      prop.turnaround.cleaning = 1;
      prop.turnaround.baggage = 1;
      prop.turnaround.boarding = 1;
      prop.turnaround.complete = true;
      standA2.occupiedBy = prop.id;
      standA2.reservedBy = prop.id;
      this.aircraft.push(prop);
    }

    // 3) Inbound aircraft on approach waiting for landing clearance (ideal for Tutorial Step 0)
    const inbound = this.spawnApproachingAircraft('BRX', 'regional_turboprop');
    if (inbound) {
      inbound.x = -330;
      inbound.prevX = -330;
      inbound.y = 32;
      inbound.prevY = 32;
    }

    // In full hub sandbox, dock a rich mixed widebody/narrowbody/double-decker/cargo fleet + inbound wave
    if (this.phase >= 4) {
      const hubFleet: Array<{ standIdx: number; airline: AirlineId; family: AircraftFamilyId }> = [
        { standIdx: 3, airline: 'VLC', family: 'narrowbody' },
        { standIdx: 4, airline: 'MRD', family: 'narrowbody' },
        { standIdx: 5, airline: 'PCG', family: 'double_decker' },
        { standIdx: 6, airline: 'VRD', family: 'widebody' },
        { standIdx: 7, airline: 'KGV', family: 'freighter' },
      ];
      for (const item of hubFleet) {
        const st = this.stands[item.standIdx];
        if (!st || st.occupiedBy) continue;
        const jet = this.createAircraft(item.airline, item.family, 'docked', st.x, 0, st.z);
        jet.heading = Math.PI;
        jet.prevHeading = Math.PI;
        jet.assignedStandId = st.id;
        jet.currentNodeId = st.nodeId;
        jet.turnaround.deboarding = 0.7;
        jet.turnaround.refueling = 0.5;
        st.occupiedBy = jet.id;
        st.reservedBy = jet.id;
        st.jetwayProgress = st.hasJetway ? 1.0 : 0;
        this.aircraft.push(jet);
      }
      this.spawnBulkTraffic(5);
    }
  }

  private createAircraft(
    airlineId: AirlineId,
    familyId: AircraftFamilyId,
    state: AircraftEntity['state'],
    x: number,
    y: number,
    z: number,
  ): AircraftEntity {
    const spec = AIRCRAFT_SPECS[familyId];
    const flightNum = this.rng.int(104, 988);
    const paxLoad = spec.isCargo ? 0 : Math.round(spec.maxPassengers * this.rng.range(0.68, 0.96));
    const connectingRatio = this.phase >= 5 ? (this.specializations.includes('connection_hub') ? 0.36 : 0.22) : 0;
    const needsDeicing = this.weather.temperatureC < 1 || this.weather.type === 'snow';
    return {
      id: `ac_${this.nextEntityId++}`,
      callsign: `${airlineId}${flightNum}`,
      airlineId,
      familyId,
      state,
      prevX: x,
      prevY: y,
      prevZ: z,
      prevHeading: Math.PI / 2,
      prevPitch: 0,
      prevRoll: 0,
      x,
      y,
      z,
      heading: Math.PI / 2,
      pitch: 0,
      roll: 0,
      speed: state === 'docked' ? 0 : spec.approachSpeedMs,
      targetSpeed: state === 'docked' ? 0 : spec.approachSpeedMs,
      gearDown: 1,
      flaps: state === 'approaching' ? 0.7 : 0,
      reversers: 0,
      engineRpm: state === 'docked' ? 0.08 : 0.78,
      strobeOn: state !== 'docked',
      landingLightsOn: state === 'approaching' || state === 'landing' || state === 'takeoff',
      assignedRunwayId: this.runways[0]?.id ?? null,
      assignedStandId: null,
      routeNodeIds: [],
      routeIndex: 0,
      currentNodeId: null,
      currentSegmentId: null,
      waitTime: 0,
      clearanceLanding: false,
      clearanceTakeoff: false,
      clearanceTaxi: false,
      clearancePushback: false,
      emergency: 'none',
      passengersOnboard: paxLoad,
      connectingPassengers: Math.round(paxLoad * connectingRatio),
      cargoTonnes: spec.isCargo ? Math.round(spec.maxCargoTonnes * this.rng.range(0.75, 0.98)) : spec.maxCargoTonnes * 0.6,
      scheduledDepartureSec: this.simTimeSec + spec.baseTurnaroundSec + 95,
      delaySec: 0,
      fuelRemainingSec: 420,
      turnaround: {
        deboarding: 0,
        refueling: 0,
        catering: spec.maxPassengers < 20 ? 1 : 0,
        cleaning: 0,
        baggage: 0,
        deicing: needsDeicing ? 0 : 1,
        boarding: 0,
        needsDeicing,
        priority: false,
        complete: false,
      },
      manualOverride: false,
    };
  }

  private spawnApproachingAircraft(forceAirline?: AirlineId, forceFamily?: AircraftFamilyId): AircraftEntity | null {
    const activeContracts = this.contracts.filter((c) => c.active && !c.bankrupt);
    if (activeContracts.length === 0 || this.runways.length === 0) return null;

    const rwy = this.runways[this.rng.int(0, this.runways.length - 1)]!;
    const contract = forceAirline
      ? activeContracts.find((c) => c.airlineId === forceAirline) ?? this.rng.pick(activeContracts)
      : this.rng.pick(activeContracts);
    const airlineSpec = AIRLINE_SPECS[contract.airlineId];

    // Pick aircraft family unlocked in current phase that fits runway & available stands
    const eligibleFamilies = airlineSpec.fleet.filter((fid) => {
      const f = AIRCRAFT_SPECS[fid];
      if (f.unlockPhase > this.phase) return false;
      const reqLen = computeEffectiveMinRunway(f, this.weather.temperatureC, rwy.wetness, rwy.snowDepth);
      if (reqLen > rwy.length + 280) return false;
      if (f.needsReinforcedRunway && !rwy.reinforced) return false;
      return true;
    });

    const familyId = forceFamily ?? (eligibleFamilies.length > 0 ? this.rng.pick(eligibleFamilies) : 'light_prop');

    // Approach from west (activeEnd 0 -> landing east heading +X) or east (activeEnd 1 -> landing west -X)
    const dir = rwy.activeEnd === 0 ? 1 : -1;
    const startX = rwy.x - dir * 560;
    const startY = 62;
    const startZ = rwy.z;
    const ac = this.createAircraft(contract.airlineId, familyId, 'approaching', startX, startY, startZ);
    ac.assignedRunwayId = rwy.id;
    ac.heading = dir === 1 ? Math.PI / 2 : -Math.PI / 2;
    ac.prevHeading = ac.heading;
    ac.pitch = -0.055;
    ac.prevPitch = ac.pitch;

    // Pre-assign a compatible free stand if available
    const freeStand = this.findCompatibleStand(familyId);
    if (freeStand) {
      ac.assignedStandId = freeStand.id;
      freeStand.reservedBy = ac.id;
    }

    this.aircraft.push(ac);
    this.pushRadio({
      sender: ac.callsign,
      callsign: ac.callsign,
      textEs: `Torre, ${ac.callsign} (${AIRCRAFT_SPECS[familyId].code}) en aproximación final pista ${rwy.name.split('/')[rwy.activeEnd]}, solicita autorización para aterrizar.`,
      textEn: `Tower, ${ac.callsign} (${AIRCRAFT_SPECS[familyId].code}) on final runway ${rwy.name.split('/')[rwy.activeEnd]}, request clearance to land.`,
      priority: 'normal',
    });

    return ac;
  }

  private findCompatibleStand(familyId: AircraftFamilyId): StandEntity | undefined {
    const spec = AIRCRAFT_SPECS[familyId];
    return this.stands.find((s) => {
      if (s.occupiedBy || s.reservedBy) return false;
      if (spec.isCargo) return s.sizeClass === 'cargo' || s.sizeClass === 'large';
      return s.maxWingspan >= spec.wingspanM;
    });
  }

  private spawnBulkTraffic(count: number): void {
    const maxCap = Math.max(PHASE_SPECS[this.phase].maxConcurrentAircraft, count + 6);
    for (let i = 0; i < count && this.aircraft.length < maxCap; i++) {
      const ac = this.spawnApproachingAircraft();
      if (ac) {
        const dir = ac.heading > 0 ? 1 : -1;
        ac.x -= dir * i * 90;
        ac.prevX = ac.x;
        ac.y += i * 9;
        ac.prevY = ac.y;
      }
    }
  }

  public applyCommand(cmd: SimCommand): string | null {
    switch (cmd.type) {
      case 'INIT_GAME':
        this.initGame(cmd.scenarioId, cmd.gameMode, cmd.seed ?? 20260401, cmd.sandboxAllPhases ?? false, cmd.startingCash);
        return null;

      case 'LOAD_SAVE':
        this.loadFromSave(cmd.saveJson);
        return null;

      case 'SET_TIME_SCALE':
        this.timeScale = cmd.timeScale;
        return null;

      case 'SET_TIME_OF_DAY':
        this.timeOfDayHours = ((cmd.hours % 24) + 24) % 24;
        return null;

      case 'SET_WEATHER_OVERRIDE':
        this.weatherOverride = cmd.weather;
        if (cmd.weather) {
          this.weather.type = cmd.weather;
          if (cmd.weather === 'rain' || cmd.weather === 'storm') {
            this.weather.precipitation = cmd.weather === 'storm' ? 0.95 : 0.82;
            this.weather.runwayWetness = 0.9;
            this.weather.cloudCover = 0.92;
            this.weather.visibilityM = cmd.weather === 'storm' ? 1400 : 2400;
          } else if (cmd.weather === 'snow') {
            this.weather.precipitation = 0.8;
            this.weather.snowAccumulation = Math.max(0.55, this.weather.snowAccumulation);
            this.weather.cloudCover = 0.9;
            this.weather.temperatureC = -4;
          } else if (cmd.weather === 'fog') {
            this.weather.visibilityM = 240;
            this.weather.cloudCover = 0.8;
          } else if (cmd.weather === 'clear') {
            this.weather.precipitation = 0;
            this.weather.runwayWetness = 0;
            this.weather.snowAccumulation = 0;
            this.weather.cloudCover = 0.14;
            this.weather.visibilityM = 10000;
          }
          for (const r of this.runways) {
            r.wetness = this.weather.runwayWetness;
            r.snowDepth = this.weather.snowAccumulation;
          }
        }
        return null;

      case 'TOWER_CLEAR_LANDING': {
        const ac = this.aircraft.find((a) => a.id === cmd.aircraftId);
        if (ac && (ac.state === 'approaching' || ac.state === 'holding_air')) {
          if (cmd.runwayId) ac.assignedRunwayId = cmd.runwayId;
          ac.clearanceLanding = true;
          ac.manualOverride = true;
          if (ac.state === 'holding_air') ac.state = 'approaching';
          this.completeTutorialStep(0);
          this.pushRadio({
            sender: 'TOWER',
            callsign: ac.callsign,
            textEs: `${ac.callsign}, autorizado a aterrizar pista ${this.getRunwayName(ac.assignedRunwayId)}.`,
            textEn: `${ac.callsign}, cleared to land runway ${this.getRunwayName(ac.assignedRunwayId)}.`,
            priority: 'normal',
          });
        }
        return null;
      }

      case 'TOWER_GO_AROUND': {
        const ac = this.aircraft.find((a) => a.id === cmd.aircraftId);
        if (ac && (ac.state === 'approaching' || ac.state === 'landing')) {
          ac.state = 'go_around';
          ac.clearanceLanding = false;
          ac.gearDown = 0;
          ac.pitch = 0.18;
          this.pushRadio({
            sender: 'TOWER',
            callsign: ac.callsign,
            textEs: `${ac.callsign}, motor y al aire (go-around), ascienda a 3.000 pies.`,
            textEn: `${ac.callsign}, go around, climb and maintain 3,000 feet.`,
            priority: 'caution',
          });
        }
        return null;
      }

      case 'TOWER_HOLD_AIR': {
        const ac = this.aircraft.find((a) => a.id === cmd.aircraftId);
        if (ac && ac.state === 'approaching') {
          ac.state = 'holding_air';
          ac.clearanceLanding = false;
          this.pushRadio({
            sender: 'TOWER',
            callsign: ac.callsign,
            textEs: `${ac.callsign}, entre en patrón de espera, espere aproximación.`,
            textEn: `${ac.callsign}, enter holding pattern, expect further clearance.`,
            priority: 'normal',
          });
        }
        return null;
      }

      case 'TOWER_CLEAR_TAXI': {
        const ac = this.aircraft.find((a) => a.id === cmd.aircraftId);
        if (ac) {
          ac.clearanceTaxi = true;
          ac.manualOverride = true;
          if (cmd.viaNodeIds && cmd.viaNodeIds.length > 1) {
            ac.routeNodeIds = cmd.viaNodeIds;
            ac.routeIndex = 0;
          }
          this.completeTutorialStep(1);
          this.pushRadio({
            sender: 'GROUND',
            callsign: ac.callsign,
            textEs: `${ac.callsign}, autorizado a rodar vía Alpha hacia destino.`,
            textEn: `${ac.callsign}, taxi via Alpha as cleared.`,
            priority: 'normal',
          });
        }
        return null;
      }

      case 'TOWER_HOLD_SHORT': {
        const ac = this.aircraft.find((a) => a.id === cmd.aircraftId);
        if (ac && (ac.state === 'taxi_to_stand' || ac.state === 'taxi_to_runway')) {
          ac.clearanceTaxi = false;
          ac.targetSpeed = 0;
          this.pushRadio({
            sender: 'GROUND',
            callsign: ac.callsign,
            textEs: `${ac.callsign}, mantenga posición (hold short).`,
            textEn: `${ac.callsign}, hold position.`,
            priority: 'caution',
          });
        }
        return null;
      }

      case 'TOWER_CLEAR_TAKEOFF': {
        const ac = this.aircraft.find((a) => a.id === cmd.aircraftId);
        if (ac && (ac.state === 'holding_short' || ac.state === 'lineup' || ac.state === 'taxi_to_runway')) {
          ac.clearanceTakeoff = true;
          ac.clearanceTaxi = true;
          ac.manualOverride = true;
          this.completeTutorialStep(3);
          this.pushRadio({
            sender: 'TOWER',
            callsign: ac.callsign,
            textEs: `${ac.callsign}, autorizado a despegar pista ${this.getRunwayName(ac.assignedRunwayId)}, viento ${Math.round(this.weather.windSpeedKt)} kt.`,
            textEn: `${ac.callsign}, cleared for takeoff runway ${this.getRunwayName(ac.assignedRunwayId)}, wind ${Math.round(this.weather.windSpeedKt)} kt.`,
            priority: 'normal',
          });
        }
        return null;
      }

      case 'TOWER_SWITCH_RUNWAY_END': {
        const rwy = this.runways.find((r) => r.id === cmd.runwayId);
        if (rwy) {
          rwy.activeEnd = rwy.activeEnd === 0 ? 1 : 0;
          this.pushRadio({
            sender: 'TOWER',
            callsign: 'ATIS',
            textEs: `Cambio de cabecera activa: pista ${rwy.name.split('/')[rwy.activeEnd]} en uso.`,
            textEn: `Active runway flipped: runway ${rwy.name.split('/')[rwy.activeEnd]} now in use.`,
            priority: 'normal',
          });
        }
        return null;
      }

      case 'RAMP_ASSIGN_STAND': {
        const ac = this.aircraft.find((a) => a.id === cmd.aircraftId);
        const stand = this.stands.find((s) => s.id === cmd.standId);
        if (ac && stand && !stand.occupiedBy && (!stand.reservedBy || stand.reservedBy === ac.id)) {
          if (ac.assignedStandId) {
            const old = this.stands.find((s) => s.id === ac.assignedStandId);
            if (old && old.reservedBy === ac.id) old.reservedBy = null;
          }
          ac.assignedStandId = stand.id;
          stand.reservedBy = ac.id;
          this.completeTutorialStep(2);
        }
        return null;
      }

      case 'RAMP_CLEAR_PUSHBACK': {
        const ac = this.aircraft.find((a) => a.id === cmd.aircraftId);
        if (ac && ac.state === 'docked') {
          ac.clearancePushback = true;
          ac.clearanceTaxi = true;
          this.completeTutorialStep(3);
          this.pushRadio({
            sender: 'RAMP',
            callsign: ac.callsign,
            textEs: `${ac.callsign}, push-back autorizado y puesta en marcha aprobada.`,
            textEn: `${ac.callsign}, pushback and start-up approved.`,
            priority: 'normal',
          });
        }
        return null;
      }

      case 'RAMP_PRIORITIZE_TURNAROUND': {
        const ac = this.aircraft.find((a) => a.id === cmd.aircraftId);
        if (ac) {
          ac.turnaround.priority = true;
          this.completeTutorialStep(2);
        }
        return null;
      }

      case 'RAMP_DISPATCH_DEICING': {
        const ac = this.aircraft.find((a) => a.id === cmd.aircraftId);
        if (ac) {
          ac.turnaround.deicing = Math.min(1, ac.turnaround.deicing + 0.5);
          this.dispatchGse('deicing_truck', ac);
        }
        return null;
      }

      case 'BUILD_STRUCTURE':
        this.handleBuildStructure(cmd.buildingType, cmd.x, cmd.z, cmd.rotationDeg ?? 0);
        return null;

      case 'DEMOLISH_STRUCTURE':
        this.handleDemolishStructure(cmd.buildingId);
        return null;

      case 'REPAIR_ALL': {
        let totalCost = 0;
        for (const r of this.runways) {
          totalCost += Math.round((100 - r.condition) * 420);
          r.condition = 100;
        }
        for (const b of this.buildings) {
          totalCost += Math.round((100 - b.condition) * 180);
          b.condition = 100;
        }
        this.economy.cash -= totalCost;
        this.economy.expensesToday.maintenance += totalCost;
        return null;
      }

      case 'UNDO':
        this.handleUndo();
        return null;

      case 'REDO':
        this.handleRedo();
        return null;

      case 'UPGRADE_PHASE':
        this.handleUpgradePhase();
        return null;

      case 'TOGGLE_SPECIALIZATION':
        this.handleToggleSpecialization(cmd.specId);
        return null;

      case 'HIRE_STAFF':
        this.handleHireStaff(cmd.role, cmd.tier);
        return null;

      case 'FIRE_STAFF':
        this.staff = this.staff.filter((s) => s.id !== cmd.staffId);
        return null;

      case 'SET_POLICY':
        this.policies[cmd.key] = cmd.value;
        return null;

      case 'NEGOTIATE_CONTRACT':
        this.handleNegotiateContract(cmd.airlineId, cmd.action);
        return null;

      case 'SET_FEES':
        if (cmd.landingFeeMultiplier !== undefined) {
          this.economy.landingFeeMultiplier = Math.max(0.6, Math.min(1.5, cmd.landingFeeMultiplier));
        }
        if (cmd.passengerFee !== undefined) {
          this.economy.passengerFee = Math.max(8, Math.min(35, cmd.passengerFee));
        }
        if (cmd.slotFee !== undefined) {
          this.economy.slotFee = Math.max(100, Math.min(1500, cmd.slotFee));
        }
        if (cmd.wageMultiplier !== undefined) {
          this.economy.wageMultiplier = Math.max(0.8, Math.min(1.4, cmd.wageMultiplier));
        }
        if (cmd.safEnabled !== undefined) {
          this.economy.safEnabled = cmd.safEnabled;
        }
        return null;

      case 'TAKE_LOAN': {
        const rate = cmd.kind === 'infra_bond' ? 0.045 : 0.085;
        const days = cmd.kind === 'infra_bond' ? 60 : 30;
        const totalRepay = cmd.amount * (1 + rate);
        this.economy.loans.push({
          id: `loan_${this.nextEntityId++}`,
          label: cmd.kind === 'infra_bond' ? `Bond $${Math.round(cmd.amount / 1000)}k` : `Loan $${Math.round(cmd.amount / 1000)}k`,
          kind: cmd.kind,
          principalRemaining: cmd.amount,
          originalPrincipal: cmd.amount,
          interestRateAnnual: rate,
          dailyPayment: Math.round(totalRepay / days),
          daysRemaining: days,
        });
        this.economy.cash += cmd.amount;
        updateCreditRating(this.economy);
        return null;
      }

      case 'REPAY_LOAN': {
        const idx = this.economy.loans.findIndex((l) => l.id === cmd.loanId);
        if (idx >= 0) {
          const loan = this.economy.loans[idx]!;
          if (this.economy.cash >= loan.principalRemaining) {
            this.economy.cash -= Math.round(loan.principalRemaining);
            this.economy.loans.splice(idx, 1);
            updateCreditRating(this.economy);
          }
        }
        return null;
      }

      case 'RESOLVE_EVENT': {
        const evt = this.activeEvents.find((e) => e.id === cmd.eventId && !e.resolved);
        if (evt) {
          const def = SYSTEMIC_EVENT_DEFS[evt.type];
          const cost = def.mitigationCost;
          this.economy.cash -= cost;
          this.economy.expensesToday.maintenance += cost;
          evt.resolved = true;
          if (evt.type === 'union_strike') {
            this.economy.unionMorale = Math.min(100, this.economy.unionMorale + 25);
          }
          if (evt.type === 'power_outage') {
            this.economy.powerOutageActive = false;
          }
          if (evt.type === 'medical_diversion' || evt.type === 'bird_strike' || evt.type === 'engine_failure') {
            const emgAc = this.aircraft.find((a) => a.emergency !== 'none');
            if (emgAc) {
              emgAc.clearanceLanding = true;
              this.dispatchGse('fire_truck', emgAc);
            }
          }
          this.metrics.reputation = Math.min(100, this.metrics.reputation + 1.5);
        }
        return null;
      }

      case 'DISMISS_TUTORIAL':
        this.tutorial.active = false;
        this.tutorial.completed = true;
        return null;

      case 'TRIGGER_TEST_TRAFFIC':
        this.spawnBulkTraffic(cmd.count);
        return null;

      case 'REQUEST_SAVE_SERIALIZE':
        return this.serializeSave(cmd.slotId, `${SCENARIO_SPECS[this.scenarioId].icao} Day ${this.day}`);
    }
  }

  private handleBuildStructure(buildingType: BuildingType, rawX: number, rawZ: number, rotationDeg: number): void {
    const cat = BUILDING_CATALOG[buildingType];
    if (cat.unlockPhase > this.phase && this.gameMode !== 'sandbox') return;

    const spec = SCENARIO_SPECS[this.scenarioId];
    const greenPenalty = this.specializations.includes('green_airport') ? 1.3 : 1.0;
    const cost = Math.round(cat.cost * spec.landCostMultiplier * greenPenalty);
    if (this.economy.cash < cost && this.gameMode !== 'sandbox') return;

    // Grid snap to 6m increments for clean architectural alignment
    const x = Math.round(rawX / 6) * 6;
    const z = Math.round(rawZ / 6) * 6;

    const building = this.makeBuilding(buildingType, x, z, rotationDeg);
    this.buildings.push(building);
    this.economy.cash -= cost;

    const undoEntry: UndoAction = { building, cost };

    // Side effects for functional airfield infrastructure
    if (buildingType === 'runway' || buildingType === 'runway_reinforced') {
      const rwyNum = this.runways.length + 1;
      const newRwy: RunwayEntity = {
        id: `rwy_${rwyNum}`,
        name: rwyNum === 2 ? '09R/27L' : `09C/27C`,
        x: 0,
        z: -105 - (rwyNum - 1) * 68,
        length: buildingType === 'runway_reinforced' ? 3300 : 1950,
        width: buildingType === 'runway_reinforced' ? 56 : 42,
        headingDeg: 90,
        activeEnd: 0,
        reinforced: buildingType === 'runway_reinforced',
        ilsCategory: this.buildings.some((b) => b.type === 'ils_cat3') ? 3 : this.buildings.some((b) => b.type === 'ils_cat1') ? 1 : 0,
        condition: 100,
        snowDepth: this.weather.snowAccumulation,
        wetness: this.weather.runwayWetness,
        occupiedBy: null,
        approachClearedBy: null,
        closed: false,
      };
      this.runways.push(newRwy);
      undoEntry.runwayCreatedId = newRwy.id;
      this.taxiGraph.rebuildAirfieldNetwork(this.runways, this.stands);
    } else if (
      buildingType === 'stand_small' ||
      buildingType === 'stand_medium' ||
      buildingType === 'stand_large' ||
      buildingType === 'stand_cargo'
    ) {
      const sizeClass =
        buildingType === 'stand_small'
          ? 'small'
          : buildingType === 'stand_medium'
            ? 'medium'
            : buildingType === 'stand_cargo'
              ? 'cargo'
              : 'large';
      const prefix = sizeClass === 'small' ? 'A' : sizeClass === 'medium' ? 'B' : sizeClass === 'cargo' ? 'K' : 'C';
      const label = `${prefix}${this.stands.length + 1}`;
      const standZ = Math.max(28, Math.min(62, z));
      const newStand = this.makeStand(label, x, standZ, sizeClass, this.phase >= 3 && sizeClass !== 'cargo');
      this.stands.push(newStand);
      undoEntry.standCreatedId = newStand.id;
      this.taxiGraph.rebuildAirfieldNetwork(this.runways, this.stands);
    } else if (buildingType === 'jetway') {
      // Attach jetway to closest stand without one
      const target = this.stands
        .filter((s) => !s.hasJetway && s.sizeClass !== 'cargo')
        .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
      if (target) target.hasJetway = true;
    } else if (buildingType === 'ils_cat1' || buildingType === 'ils_cat3') {
      const catVal = buildingType === 'ils_cat3' ? 3 : 1;
      for (const r of this.runways) {
        r.ilsCategory = Math.max(r.ilsCategory, catVal) as 0 | 1 | 3;
      }
    } else if (buildingType === 'snowplow_depot') {
      this.gseVehicles.push({
        id: `gse_${this.nextEntityId++}`,
        type: 'snowplow',
        electric: this.specializations.includes('green_airport'),
        prevX: x,
        prevZ: z - 16,
        prevHeading: 0,
        x,
        z: z - 16,
        heading: 0,
        speed: 0,
        targetAircraftId: null,
        targetX: x,
        targetZ: z - 16,
        homeX: x,
        homeZ: z - 16,
        state: 'idle',
        workProgress: 0,
        beaconOn: true,
      });
    } else if (buildingType === 'saf_plant') {
      this.economy.safEnabled = true;
    }

    this.undoStack.push(undoEntry);
    if (this.undoStack.length > 30) this.undoStack.shift();
    this.redoStack = [];
    this.paxFlow.rebuildFlowFields(this.buildings, this.stands);
    this.completeTutorialStep(4);
  }

  private handleDemolishStructure(buildingId: string): void {
    const idx = this.buildings.findIndex((b) => b.id === buildingId);
    if (idx < 0) return;
    const bld = this.buildings[idx]!;
    const refund = Math.round(BUILDING_CATALOG[bld.type].cost * 0.5);
    this.buildings.splice(idx, 1);
    this.economy.cash += refund;
    this.paxFlow.rebuildFlowFields(this.buildings, this.stands);
  }

  private handleUndo(): void {
    const last = this.undoStack.pop();
    if (!last) return;
    this.buildings = this.buildings.filter((b) => b.id !== last.building.id);
    if (last.standCreatedId) {
      this.stands = this.stands.filter((s) => s.id !== last.standCreatedId);
    }
    if (last.runwayCreatedId) {
      this.runways = this.runways.filter((r) => r.id !== last.runwayCreatedId);
    }
    this.economy.cash += last.cost;
    this.redoStack.push(last);
    this.taxiGraph.rebuildAirfieldNetwork(this.runways, this.stands);
    this.paxFlow.rebuildFlowFields(this.buildings, this.stands);
  }

  private handleRedo(): void {
    const item = this.redoStack.pop();
    if (!item) return;
    this.handleBuildStructure(item.building.type, item.building.x, item.building.z, item.building.rotationDeg);
  }

  private handleUpgradePhase(): void {
    if (this.phase >= 5) return;
    const nextPhase = (this.phase + 1) as AirportPhase;
    const req = PHASE_SPECS[nextPhase];
    if (this.gameMode !== 'sandbox') {
      if (this.economy.cash < req.upgradeCost) return;
      if (this.metrics.movementsTotal < req.minMovements) return;
      if (this.metrics.reputation < req.minReputation) return;
    }
    this.economy.cash -= this.gameMode === 'sandbox' ? 0 : req.upgradeCost;
    this.phase = nextPhase;

    // Upgrade primary runway length/reinforcement cleanly with phase progression
    const mainRwy = this.runways[0];
    if (mainRwy) {
      if (this.phase === 2) {
        mainRwy.length = Math.max(mainRwy.length, 1850);
        mainRwy.ilsCategory = Math.max(mainRwy.ilsCategory, 1) as 0 | 1 | 3;
      } else if (this.phase === 3) {
        mainRwy.length = Math.max(mainRwy.length, 2300);
      } else if (this.phase === 4) {
        mainRwy.length = Math.max(mainRwy.length, 3000);
        mainRwy.reinforced = true;
        mainRwy.ilsCategory = 3;
      } else if (this.phase === 5) {
        mainRwy.length = Math.max(mainRwy.length, 3400);
        mainRwy.reinforced = true;
        mainRwy.ilsCategory = 3;
      }
    }

    this.pushRadio({
      sender: 'AUTHORITY',
      callsign: 'CERT',
      textEs: `Certificación aprobada: ¡Aeropuerto ascendido a Fase ${this.phase}! Nuevas aeronaves y sistemas desbloqueados.`,
      textEn: `Certification granted: Airport upgraded to Phase ${this.phase}! New aircraft families and systems unlocked.`,
      priority: 'normal',
    });
  }

  private handleToggleSpecialization(specId: SpecializationId): void {
    const spec = SPECIALIZATION_SPECS[specId];
    if (this.specializations.includes(specId)) {
      this.specializations = this.specializations.filter((s) => s !== specId);
      return;
    }
    if (this.phase < spec.unlockPhase && this.gameMode !== 'sandbox') return;
    if (this.specializations.length >= 2) return;
    for (const conflict of spec.conflictsWith) {
      if (this.specializations.includes(conflict)) return;
    }
    if (this.economy.cash < spec.activationCost && this.gameMode !== 'sandbox') return;
    this.economy.cash -= this.gameMode === 'sandbox' ? 0 : spec.activationCost;
    this.specializations.push(specId);

    if (specId === 'green_airport') {
      this.economy.safEnabled = true;
      this.economy.electricGseRatio = 1.0;
      for (const g of this.gseVehicles) g.electric = true;
    }
  }

  private handleHireStaff(role: StaffRole, tier: StaffTier): void {
    const info = STAFF_COST[role][tier];
    if (this.economy.cash < info.hireCost && this.gameMode !== 'sandbox') return;
    this.economy.cash -= info.hireCost;
    const member: StaffMember = {
      id: `stf_${this.nextEntityId++}`,
      name: this.rng.pick(STAFF_NAMES),
      role,
      tier,
      skill: info.skill,
      fatigue: 0.05,
      salaryPerDay: info.dailySalary,
      active: true,
      autoDelegate: true,
    };
    this.staff.push(member);
    if (role === 'tower_atc') this.policies.autoTowerAtc = true;
    if (role === 'ground_atc') this.policies.autoGroundAtc = true;
    if (role === 'ramp_chief') this.policies.autoRampOps = true;
  }

  private handleNegotiateContract(airlineId: AirlineId, action: 'sign' | 'expand' | 'discount' | 'cancel'): void {
    const contract = this.contracts.find((c) => c.airlineId === airlineId);
    if (!contract || contract.bankrupt) return;
    const spec = AIRLINE_SPECS[airlineId];
    if (action === 'sign') {
      if (spec.unlockPhase > this.phase && this.gameMode !== 'sandbox') return;
      contract.active = true;
      contract.satisfaction = Math.max(72, contract.satisfaction);
      contract.threatLeaving = false;
      this.rival.activeAirlines = this.rival.activeAirlines.filter((id) => id !== airlineId);
    } else if (action === 'expand' && contract.active) {
      contract.flightsPerDay = Math.min(28, contract.flightsPerDay + 3);
      contract.dailyRevenueEstimate = contract.flightsPerDay * 2400;
    } else if (action === 'discount' && contract.active) {
      contract.landingFeeDiscount = Math.min(0.2, Number((contract.landingFeeDiscount + 0.05).toFixed(2)));
      contract.satisfaction = Math.min(100, contract.satisfaction + 12);
      contract.threatLeaving = false;
    } else if (action === 'cancel') {
      contract.active = false;
    }
  }

  public completeTutorialStep(stepIndex: number): void {
    if (!this.tutorial.active || this.tutorial.completed) return;
    if (stepIndex >= 0 && stepIndex < this.tutorial.stepsDone.length) {
      this.tutorial.stepsDone[stepIndex] = true;
      const next = this.tutorial.stepsDone.findIndex((done) => !done);
      if (next === -1) {
        this.tutorial.completed = true;
        this.tutorial.active = false;
      } else {
        this.tutorial.step = next;
      }
    }
  }

  /**
   * Advances simulation by one exact deterministic step (FIXED_DT = 0.05 s).
   */
  public step(dt = FIXED_DT): void {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const scenario = SCENARIO_SPECS[this.scenarioId];
    this.simTimeSec += dt;
    this.metrics.tickCount++;

    // Advance in-game clock: 1 real second at 1x = 1 in-game minute (24 real mins = 1 full day)
    const hoursDelta = (dt * 60) / 3600;
    const prevHours = this.timeOfDayHours;
    this.timeOfDayHours = (this.timeOfDayHours + hoursDelta) % 24;
    if (this.timeOfDayHours < prevHours) {
      this.onNewDay(scenario);
    }

    // Power balance
    const power = computePowerBalance(this.buildings, this.timeOfDayHours, this.weather.cloudCover);
    this.economy.powerDemandKw = power.demandKw;
    this.economy.solarOutputKw = power.solarKw;

    // Weather & wind dynamics
    const activeSnowplows = this.gseVehicles.filter((g) => g.type === 'snowplow' && g.state === 'working').length;
    const weatherRes = stepWeather(
      this.weather,
      scenario,
      this.timeOfDayHours,
      dt,
      this.rng,
      this.weatherOverride,
      activeSnowplows,
    );
    for (const rwy of this.runways) {
      rwy.wetness = this.weather.runwayWetness;
      rwy.snowDepth = this.weather.snowAccumulation;
      rwy.condition = Math.max(25, rwy.condition - dt * 0.004 * (1 + rwy.snowDepth));
    }
    if (weatherRes.windShiftedSignificantly && !this.activeEvents.some((e) => e.type === 'wind_shift')) {
      this.activeEvents.push(spawnSystemicEvent('wind_shift', `Wind ${Math.round(this.weather.windDirDeg)}°`));
      this.pushRadio({
        sender: 'METEO',
        callsign: 'WIND',
        textEs: `Giro de viento a ${Math.round(this.weather.windDirDeg)}° (${Math.round(this.weather.windSpeedKt)} kt). Considera invertir la cabecera activa.`,
        textEn: `Wind shifted to ${Math.round(this.weather.windDirDeg)}° (${Math.round(this.weather.windSpeedKt)} kt). Consider switching active runway end.`,
        priority: 'caution',
      });
    }

    // Systemic events
    const evtRes = stepSystemicEvents({
      phase: this.phase,
      scenario,
      weather: this.weather,
      economy: this.economy,
      buildings: this.buildings,
      aircraft: this.aircraft,
      contracts: this.contracts,
      activeEvents: this.activeEvents,
      simTimeSec: this.simTimeSec,
      dt,
      rng: this.rng,
      pushRadio: (m) => this.pushRadio(m),
    });

    // Staff fatigue & AI delegation capabilities
    const towerAiSkill = this.getAiRoleSkill('tower_atc', this.policies.autoTowerAtc);
    const groundAiSkill = this.getAiRoleSkill('ground_atc', this.policies.autoGroundAtc);
    const rampAiSkill = this.getAiRoleSkill('ramp_chief', this.policies.autoRampOps);
    for (const s of this.staff) {
      if (s.active) {
        const load = Math.min(1, this.aircraft.length / 24);
        s.fatigue = Math.max(0.05, Math.min(0.95, s.fatigue + (load * 0.002 - 0.0008) * dt));
      }
    }

    // Auto maintenance if enabled & crew hired
    if (this.policies.autoMaintenance && this.staff.some((s) => s.role === 'maintenance_crew')) {
      for (const r of this.runways) r.condition = Math.min(100, r.condition + dt * 0.08);
      for (const b of this.buildings) b.condition = Math.min(100, b.condition + dt * 0.08);
    }

    // Traffic spawning paced by phase, active contracts, seasonality, and events
    this.stepTrafficSpawner(dt, scenario, evtRes.demandMultiplier);

    // Step all aircraft (approach, landing, rollout, A* taxi with anti-deadlock reservations, turnaround, pushback, takeoff)
    this.stepAircraft(dt, scenario, towerAiSkill, groundAiSkill, rampAiSkill, evtRes.strikeActive);

    // Step GSE vehicles (including snowplow clearing when snow accumulates!)
    this.stepGseVehicles(dt);

    // Decay taxiway congestion
    this.taxiGraph.decayCongestion(dt);

    // Step 2D Flow-Field Passengers
    const secCount = Math.max(1, this.buildings.filter((b) => b.type === 'security_checkpoint').length);
    const custCount = this.buildings.filter((b) => b.type === 'customs_hall').length;
    const staffSecBonus = this.staff.filter((s) => s.role === 'security_team').length * 0.35;
    const avgCond =
      this.buildings.length > 0
        ? this.buildings.reduce((s, b) => s + b.condition, 0) / (this.buildings.length * 100)
        : 0.9;

    this.passengerStats = this.paxFlow.step(dt, {
      securityThroughput: Math.min(1.6, 0.55 + secCount * 0.3 + staffSecBonus),
      customsEnabled: this.phase >= 4 && custCount > 0,
      customsThroughput: Math.min(1.5, 0.6 + custCount * 0.45),
      baggageWorking: evtRes.baggageWorking,
      terminalQuality: avgCond,
      powerOutage: this.economy.powerOutageActive,
      rng: this.rng,
    });

    // Update metrics & campaign objectives
    this.metrics.activeAircraft = this.aircraft.length;
    this.metrics.simulatedPassengers = this.passengerStats.totalInTerminal;
    this.metrics.onTimePercent = Math.round((this.onTimeFlights / Math.max(1, this.totalTrackedFlights)) * 100);
    this.updateCampaignObjectives();

    if (typeof performance !== 'undefined') {
      this.metrics.tickMs = Number((performance.now() - t0).toFixed(3));
    }
  }

  private getAiRoleSkill(role: StaffRole, policyEnabled: boolean): number {
    if (!policyEnabled) return 0;
    const matching = this.staff.filter((s) => s.role === role && s.active && s.autoDelegate);
    if (matching.length === 0) return 0;
    const best = matching.reduce((max, s) => Math.max(max, s.skill * (1 - s.fatigue * 0.25)), 0);
    return best;
  }

  private stepTrafficSpawner(dt: number, scenario: typeof SCENARIO_SPECS[ScenarioId], eventDemandMult: number): void {
    this.spawnCooldownSec -= dt;
    if (this.spawnCooldownSec > 0) return;

    const phaseSpec = PHASE_SPECS[this.phase];
    const maxConcurrent = Math.min(
      phaseSpec.maxConcurrentAircraft,
      Math.max(4, this.stands.length * 2 + this.runways.length * 4),
    );

    const isNight = this.timeOfDayHours >= 23 || this.timeOfDayHours < 5.5;
    const nightCurfewActive = this.policies.nightCurfewEnabled && isNight;

    // Count total contracted flights/day
    const contractedDaily = this.contracts.filter((c) => c.active && !c.bankrupt).reduce((s, c) => s + c.flightsPerDay, 0);
    const lowCostBoost = this.specializations.includes('low_cost_base') ? 1.35 : 1.0;
    const megacityBoost = scenario.biome === 'megacity' ? 1.35 : 1.0;
    const rateFactor =
      Math.max(0.5, contractedDaily / 14) *
      this.weather.seasonMultiplier *
      eventDemandMult *
      lowCostBoost *
      megacityBoost *
      (nightCurfewActive ? 0.22 : isNight ? 0.55 : 1.0);

    const baseInterval = Math.max(5.5, 36 / Math.max(0.5, rateFactor));
    this.spawnCooldownSec = this.rng.range(baseInterval * 0.75, baseInterval * 1.25);

    if (this.aircraft.length < maxConcurrent) {
      // Under fog without CAT III, incoming flights may divert unless ILS CAT III is installed
      const hasCat3 = this.runways.some((r) => r.ilsCategory >= 3);
      if (this.weather.visibilityM < 320 && !hasCat3 && this.rng.chance(0.55)) {
        this.metrics.reputation = Math.max(10, this.metrics.reputation - 0.6);
        return;
      }
      // Under night curfew, only cargo (KargoVant) spawns unless curfew disabled
      if (nightCurfewActive) {
        if (this.contracts.some((c) => c.airlineId === 'KGV' && c.active)) {
          this.spawnApproachingAircraft('KGV');
        }
        return;
      }
      this.spawnApproachingAircraft();
    }
  }

  private stepAircraft(
    dt: number,
    scenario: typeof SCENARIO_SPECS[ScenarioId],
    towerAiSkill: number,
    groundAiSkill: number,
    rampAiSkill: number,
    strikeActive: boolean,
  ): void {
    const stormSlowdown = this.weather.type === 'storm' ? 0.55 : 1.0;
    const strikeSlowdown = strikeActive ? 0.58 : 1.0;
    const lowCostTurnBoost = this.specializations.includes('low_cost_base') ? 1.28 : 1.0;

    for (let i = this.aircraft.length - 1; i >= 0; i--) {
      const ac = this.aircraft[i]!;
      const spec = AIRCRAFT_SPECS[ac.familyId];

      // Save previous transform for smooth render interpolation
      ac.prevX = ac.x;
      ac.prevY = ac.y;
      ac.prevZ = ac.z;
      ac.prevHeading = ac.heading;
      ac.prevPitch = ac.pitch;
      ac.prevRoll = ac.roll;

      const rwy = this.runways.find((r) => r.id === ac.assignedRunwayId) ?? this.runways[0];
      if (!rwy) continue;
      const dir = rwy.activeEnd === 0 ? 1 : -1;
      const halfLen = Math.min(200, Math.max(120, rwy.length * 0.085));
      const thresholdX = rwy.x - dir * halfLen;
      const rolloutEndX = rwy.x + dir * (halfLen * 0.35);

      switch (ac.state) {
        case 'approaching': {
          ac.landingLightsOn = true;
          ac.strobeOn = true;
          ac.flaps = 0.85;
          ac.gearDown = 1;
          ac.engineRpm = 0.62;
          ac.fuelRemainingSec -= dt;

          // AI Tower clearance if delegated
          if (!ac.clearanceLanding && towerAiSkill > 0 && rwy.occupiedBy === null && (!rwy.approachClearedBy || rwy.approachClearedBy === ac.id)) {
            if (this.rng.chance(dt * (1.2 + towerAiSkill * 3.0))) {
              ac.clearanceLanding = true;
              rwy.approachClearedBy = ac.id;
            }
          }

          const distToThreshold = (thresholdX - ac.x) * dir;
          const speed = spec.approachSpeedMs * 0.88;
          ac.x += dir * speed * dt;
          ac.z += (rwy.z - ac.z) * Math.min(1, dt * 2.5);
          ac.heading = dir === 1 ? Math.PI / 2 : -Math.PI / 2;

          // Glideslope descent toward runway threshold
          const targetAlt = Math.max(0, distToThreshold * 0.11);
          ac.y += (targetAlt - ac.y) * Math.min(1, dt * 2.2);
          ac.pitch = distToThreshold > 25 ? -0.05 : 0.04; // flare right before touchdown!

          if (distToThreshold <= 45) {
            if (!ac.clearanceLanding || (rwy.occupiedBy !== null && rwy.occupiedBy !== ac.id)) {
              // Missed approach / auto safety go-around if runway occupied or not cleared!
              if (ac.fuelRemainingSec < 120 || ac.emergency !== 'none') {
                // Emergency landing forced
                ac.clearanceLanding = true;
              } else if (distToThreshold <= 18) {
                ac.state = 'go_around';
                ac.clearanceLanding = false;
                this.pushRadio({
                  sender: ac.callsign,
                  callsign: ac.callsign,
                  textEs: `${ac.callsign} iniciando go-around (pista sin autorización o ocupada).`,
                  textEn: `${ac.callsign} going around (runway occupied or no clearance).`,
                  priority: 'caution',
                });
                break;
              }
            }
            if (distToThreshold <= 0 && ac.clearanceLanding) {
              ac.state = 'landing';
              rwy.occupiedBy = ac.id;
              rwy.approachClearedBy = null;
            }
          }
          break;
        }

        case 'holding_air': {
          // Orbit smoothly in a racetrack holding pattern above the airfield
          ac.fuelRemainingSec -= dt;
          ac.delaySec += dt;
          const orbitSpeed = 0.24;
          const angle = Math.atan2(ac.z - (rwy.z - 110), ac.x - (rwy.x - dir * 320)) + orbitSpeed * dt;
          const radius = 95;
          ac.x = rwy.x - dir * 320 + Math.cos(angle) * radius;
          ac.z = rwy.z - 110 + Math.sin(angle) * radius;
          ac.y += (68 - ac.y) * Math.min(1, dt * 1.5);
          ac.heading = Math.atan2(ac.x - ac.prevX, ac.z - ac.prevZ);
          ac.roll = 0.24;

          if (towerAiSkill > 0 && rwy.occupiedBy === null && !rwy.approachClearedBy) {
            ac.state = 'approaching';
            ac.clearanceLanding = true;
            rwy.approachClearedBy = ac.id;
            ac.x = rwy.x - dir * 420;
            ac.z = rwy.z;
            ac.y = 48;
            ac.roll = 0;
          }
          break;
        }

        case 'go_around': {
          ac.engineRpm = 1.0;
          ac.pitch = 0.16;
          ac.gearDown = Math.max(0, ac.gearDown - dt * 0.5);
          ac.flaps = Math.max(0.2, ac.flaps - dt * 0.3);
          ac.x += dir * spec.takeoffSpeedMs * 0.9 * dt;
          ac.y += 14 * dt;
          ac.delaySec += dt;
          if (Math.abs(ac.x - rwy.x) > 480 || ac.y > 95) {
            // Re-enter approach sequence cleanly
            ac.state = 'approaching';
            ac.x = rwy.x - dir * 560;
            ac.z = rwy.z;
            ac.y = 64;
            ac.pitch = -0.05;
            ac.gearDown = 1;
            ac.flaps = 0.8;
          }
          break;
        }

        case 'landing': {
          ac.y = Math.max(0, ac.y - 6 * dt);
          ac.x += dir * spec.approachSpeedMs * 0.62 * dt;
          ac.pitch = Math.max(0, ac.pitch - dt * 0.25);
          if (ac.y <= 0.1) {
            ac.y = 0;
            ac.pitch = 0;
            ac.state = 'rollout';
            ac.reversers = 1.0;
            ac.speed = spec.approachSpeedMs * 0.62;
            this.onLandingTouchdown(ac, scenario);
          }
          break;
        }

        case 'rollout': {
          const brakingPenalty = 1 - rwy.wetness * 0.22 - rwy.snowDepth * 0.35;
          const decel = Math.max(4.5, 11.5 * brakingPenalty);
          ac.speed = Math.max(spec.taxiSpeedMs, ac.speed - decel * dt);
          ac.x += dir * ac.speed * dt;
          ac.reversers = ac.speed > 20 ? 1 : Math.max(0, ac.reversers - dt * 2.5);
          ac.flaps = Math.max(0, ac.flaps - dt * 0.35);
          ac.engineRpm = 0.32;

          const reachedExit = dir === 1 ? ac.x >= rolloutEndX : ac.x <= rolloutEndX;
          if (reachedExit || Math.abs(ac.x - rwy.x) > halfLen - 12) {
            // Vacate runway onto exit taxiway node
            const exitNodeId = dir === 1 ? `${rwy.id}_exit_R` : `${rwy.id}_exit_L`;
            const exitHoldId = dir === 1 ? `${rwy.id}_exithold_R` : `${rwy.id}_exithold_L`;
            rwy.occupiedBy = null;
            ac.reversers = 0;
            ac.landingLightsOn = false;
            ac.state = 'taxi_to_stand';
            ac.currentNodeId = exitNodeId;

            // Ensure stand assignment
            if (!ac.assignedStandId) {
              const s = this.findCompatibleStand(ac.familyId);
              if (s) {
                ac.assignedStandId = s.id;
                s.reservedBy = ac.id;
              }
            }
            const stand = this.stands.find((s) => s.id === ac.assignedStandId) ?? this.stands[0];
            if (stand) {
              const route = this.taxiGraph.findRoute(exitHoldId, stand.nodeId, spec.wingspanM, ac.id, true);
              ac.routeNodeIds = route ? [exitNodeId, ...route.nodeIds] : [exitNodeId, exitHoldId, stand.nodeId];
              ac.routeIndex = 0;
            }
            // Ground AI or emergency automatically clears taxi off runway; in manual Phase 1 player can also click Clear Taxi
            ac.clearanceTaxi = groundAiSkill > 0 || ac.emergency !== 'none';
            if (!ac.clearanceTaxi) {
              this.pushRadio({
                sender: ac.callsign,
                callsign: ac.callsign,
                textEs: `${ac.callsign} pista libre. Solicita rodaje a stand ${stand?.label ?? 'A1'}.`,
                textEn: `${ac.callsign} runway vacated. Request taxi to stand ${stand?.label ?? 'A1'}.`,
                priority: 'normal',
              });
            }
          }
          break;
        }

        case 'taxi_to_stand': {
          // Always allow vacating off the active runway node onto the adjacent taxiway even before full taxi clearance
          if (!ac.clearanceTaxi && ac.routeIndex >= 1) {
            if (groundAiSkill > 0) {
              ac.clearanceTaxi = true;
            } else {
              ac.waitTime += dt;
              ac.delaySec += dt;
              ac.engineRpm = 0.2;
              break;
            }
          }

          const arrived = this.advanceAlongTaxiRoute(ac, spec.taxiSpeedMs, dt);
          if (arrived) {
            ac.state = 'docked';
            ac.speed = 0;
            ac.engineRpm = 0.08;
            ac.strobeOn = false;
            ac.heading = Math.PI;
            ac.emergency = 'none';
            this.taxiGraph.releaseAllForAircraft(ac.id);
            const stand = this.stands.find((s) => s.id === ac.assignedStandId);
            if (stand) {
              stand.occupiedBy = ac.id;
              ac.x = stand.x;
              ac.z = stand.z;
              // Spawn arriving & connecting passengers into terminal flow field!
              const term = this.buildings.find((b) => b.type.startsWith('terminal_'));
              const tx = term?.x ?? -20;
              const tz = term?.z ?? 88;
              if (ac.passengersOnboard > 0) {
                const arrivingCount = Math.min(95, Math.max(4, Math.round(ac.passengersOnboard * 0.45)));
                this.paxFlow.spawnBatch({ count: arrivingCount, kind: 'arriving', stand, terminalX: tx, terminalZ: tz, rng: this.rng });
                if (ac.connectingPassengers > 0) {
                  this.paxFlow.spawnBatch({
                    count: Math.min(40, Math.round(ac.connectingPassengers * 0.5)),
                    kind: 'connecting',
                    stand,
                    terminalX: tx,
                    terminalZ: tz,
                    rng: this.rng,
                  });
                }
                // Also spawn next wave of departing passengers heading to check-in
                this.paxFlow.spawnBatch({ count: arrivingCount, kind: 'departing', stand, terminalX: tx, terminalZ: tz, rng: this.rng });
              }
            }
            // Dispatch GSE ground crew vehicles automatically to docked aircraft!
            this.dispatchGse('fuel_truck', ac);
            this.dispatchGse('baggage_train', ac);
            if (spec.maxPassengers >= 40) this.dispatchGse('catering_truck', ac);
            if (ac.turnaround.needsDeicing && this.policies.autoDeicing) {
              this.dispatchGse('deicing_truck', ac);
            }
          }
          break;
        }

        case 'docked': {
          const stand = this.stands.find((s) => s.id === ac.assignedStandId);
          if (stand && stand.hasJetway) {
            const targetExt = ac.turnaround.complete ? 0 : 1;
            stand.jetwayProgress += (targetExt - stand.jetwayProgress) * Math.min(1, dt * 1.8);
          }

          const tr = ac.turnaround;
          const speedMult =
            (tr.priority ? 1.45 : 1.0) *
            stormSlowdown *
            strikeSlowdown *
            lowCostTurnBoost *
            (rampAiSkill > 0 ? 1 + rampAiSkill * 0.25 : 1.0) *
            (this.economy.powerOutageActive ? 0.55 : 1.0);
          const taskRate = (dt / Math.max(12, spec.baseTurnaroundSec * 0.34)) * speedMult;

          if (tr.deboarding < 1) {
            tr.deboarding = Math.min(1, tr.deboarding + taskRate * 1.35);
          } else {
            tr.refueling = Math.min(1, tr.refueling + taskRate);
            tr.catering = Math.min(1, tr.catering + taskRate * 1.15);
            tr.cleaning = Math.min(1, tr.cleaning + taskRate * 1.2);
            tr.baggage = Math.min(1, tr.baggage + taskRate * 0.95);
            if (tr.needsDeicing && this.policies.autoDeicing) {
              tr.deicing = Math.min(1, tr.deicing + taskRate * 0.85);
            }
            if (tr.refueling >= 0.6 && tr.cleaning >= 0.7) {
              tr.boarding = Math.min(1, tr.boarding + taskRate * 1.1);
            }
          }

          tr.complete =
            tr.deboarding >= 1 &&
            tr.refueling >= 1 &&
            tr.catering >= 1 &&
            tr.cleaning >= 1 &&
            tr.baggage >= 1 &&
            tr.deicing >= 1 &&
            tr.boarding >= 1;

          if (tr.complete) {
            if (!ac.clearancePushback && rampAiSkill > 0) {
              ac.clearancePushback = true;
              ac.clearanceTaxi = true;
            }
            if (ac.clearancePushback && (!stand?.hasJetway || stand.jetwayProgress < 0.15)) {
              ac.state = 'pushback';
              ac.strobeOn = true;
              ac.engineRpm = 0.28;
              this.dispatchGse('pushback_tug', ac);
              if (stand) {
                stand.occupiedBy = null;
                stand.reservedBy = null;
              }
            } else {
              ac.waitTime += dt;
              if (this.simTimeSec > ac.scheduledDepartureSec) ac.delaySec += dt;
            }
          }
          break;
        }

        case 'pushback': {
          const stand = this.stands.find((s) => s.id === ac.assignedStandId);
          const pbNode = stand ? this.taxiGraph.getNode(stand.pushbackNodeId) : undefined;
          if (!pbNode) {
            ac.state = 'taxi_to_runway';
            break;
          }
          const dx = pbNode.x - ac.x;
          const dz = pbNode.z - ac.z;
          const dist = Math.hypot(dx, dz);
          const pbSpeed = 3.8;
          if (dist > 1.2) {
            ac.x += (dx / dist) * Math.min(dist, pbSpeed * dt);
            ac.z += (dz / dist) * Math.min(dist, pbSpeed * dt);
          } else {
            ac.x = pbNode.x;
            ac.z = pbNode.z;
            ac.state = 'taxi_to_runway';
            ac.currentNodeId = pbNode.id;
            const holdNodeId = `${rwy.id}_hold_${rwy.activeEnd}`;
            const route = this.taxiGraph.findRoute(pbNode.id, holdNodeId, spec.wingspanM, ac.id, true);
            ac.routeNodeIds = route ? route.nodeIds : [pbNode.id, holdNodeId];
            ac.routeIndex = 0;
            ac.clearanceTaxi = groundAiSkill > 0 || ac.clearanceTaxi;
          }
          break;
        }

        case 'taxi_to_runway': {
          if (!ac.clearanceTaxi) {
            if (groundAiSkill > 0) {
              ac.clearanceTaxi = true;
            } else {
              ac.waitTime += dt;
              ac.delaySec += dt;
              break;
            }
          }
          const arrived = this.advanceAlongTaxiRoute(ac, spec.taxiSpeedMs, dt);
          if (arrived) {
            ac.state = 'holding_short';
            ac.speed = 0;
            ac.engineRpm = 0.25;
            if (!ac.clearanceTakeoff && towerAiSkill === 0) {
              this.pushRadio({
                sender: ac.callsign,
                callsign: ac.callsign,
                textEs: `Torre, ${ac.callsign} en punto de espera pista ${rwy.name.split('/')[rwy.activeEnd]}, listo para despegue.`,
                textEn: `Tower, ${ac.callsign} holding short runway ${rwy.name.split('/')[rwy.activeEnd]}, ready for departure.`,
                priority: 'normal',
              });
            }
          }
          break;
        }

        case 'holding_short': {
          ac.waitTime += dt;
          if (this.simTimeSec > ac.scheduledDepartureSec) ac.delaySec += dt;
          if (!ac.clearanceTakeoff && towerAiSkill > 0 && rwy.occupiedBy === null && !rwy.approachClearedBy) {
            if (this.rng.chance(dt * (1.2 + towerAiSkill * 3.0))) {
              ac.clearanceTakeoff = true;
            }
          }
          if (ac.clearanceTakeoff && rwy.occupiedBy === null) {
            rwy.occupiedBy = ac.id;
            this.taxiGraph.releaseAllForAircraft(ac.id);
            ac.state = 'lineup';
            ac.landingLightsOn = true;
            ac.flaps = 0.45;
          }
          break;
        }

        case 'lineup': {
          const entryX = thresholdX + dir * 12;
          const dx = entryX - ac.x;
          const dz = rwy.z - ac.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 1.5) {
            const stepDist = Math.min(dist, 9 * dt);
            ac.x += (dx / dist) * stepDist;
            ac.z += (dz / dist) * stepDist;
            ac.heading = Math.atan2(dx, dz);
          } else {
            ac.x = entryX;
            ac.z = rwy.z;
            ac.heading = dir === 1 ? Math.PI / 2 : -Math.PI / 2;
            ac.state = 'takeoff';
            ac.speed = 4;
            ac.engineRpm = 1.0;
          }
          break;
        }

        case 'takeoff': {
          // High desert temperature reduces takeoff acceleration!
          const heatFactor = this.weather.temperatureC > 30 ? 0.84 : 1.0;
          const accel = 9.5 * heatFactor;
          ac.speed = Math.min(spec.takeoffSpeedMs, ac.speed + accel * dt);
          ac.x += dir * ac.speed * dt;
          ac.engineRpm = 1.0;
          if (ac.speed >= spec.takeoffSpeedMs * 0.86 || Math.abs(ac.x - rwy.x) > halfLen * 0.55) {
            ac.state = 'climbout';
            ac.pitch = 0.19;
            rwy.occupiedBy = null;
            this.onDepartureLiftoff(ac, scenario);
          }
          break;
        }

        case 'climbout': {
          ac.x += dir * spec.takeoffSpeedMs * 1.05 * dt;
          ac.y += 17 * dt;
          ac.gearDown = Math.max(0, ac.gearDown - dt * 0.45);
          ac.flaps = Math.max(0, ac.flaps - dt * 0.25);
          if (Math.abs(ac.x) > 720 || ac.y > 165) {
            this.taxiGraph.releaseAllForAircraft(ac.id);
            this.aircraft.splice(i, 1);
          }
          break;
        }

        case 'diverted': {
          this.taxiGraph.releaseAllForAircraft(ac.id);
          this.aircraft.splice(i, 1);
          break;
        }
      }
    }
  }

  private advanceAlongTaxiRoute(ac: AircraftEntity, taxiSpeed: number, dt: number): boolean {
    if (ac.routeNodeIds.length === 0 || ac.routeIndex >= ac.routeNodeIds.length - 1) {
      return true;
    }

    const fromId = ac.routeNodeIds[ac.routeIndex]!;
    const toId = ac.routeNodeIds[ac.routeIndex + 1]!;
    const targetNode = this.taxiGraph.getNode(toId);
    if (!targetNode) return true;

    // Reserve next segment & node exclusively; break deadlocks cleanly after 5s wait
    const allowBreak = ac.waitTime > 5.0 || ac.emergency !== 'none';
    const reserved = this.taxiGraph.tryReserveNext(ac.id, fromId, toId, allowBreak);
    if (!reserved) {
      ac.waitTime += dt;
      ac.speed = 0;
      ac.engineRpm = 0.22;
      return false;
    }

    if (allowBreak && ac.waitTime > 5.0) {
      this.metrics.deadlocksResolved++;
      ac.waitTime = 0;
    } else {
      ac.waitTime = Math.max(0, ac.waitTime - dt * 2);
    }

    const dx = targetNode.x - ac.x;
    const dz = targetNode.z - ac.z;
    const dist = Math.hypot(dx, dz);
    const speed = taxiSpeed * (this.weather.snowAccumulation > 0.4 ? 0.72 : 1.0);
    ac.speed = speed;
    ac.engineRpm = 0.34;

    if (dist <= speed * dt + 0.8) {
      ac.x = targetNode.x;
      ac.z = targetNode.z;
      this.taxiGraph.releaseNodeAndSegment(ac.id, fromId, ac.currentSegmentId);
      ac.currentNodeId = toId;
      const seg = this.taxiGraph.getSegmentBetween(fromId, toId);
      ac.currentSegmentId = seg?.id ?? null;
      ac.routeIndex++;
      return ac.routeIndex >= ac.routeNodeIds.length - 1;
    }

    ac.x += (dx / dist) * speed * dt;
    ac.z += (dz / dist) * speed * dt;
    const desiredHeading = Math.atan2(dx, dz);
    const diff = Math.atan2(Math.sin(desiredHeading - ac.heading), Math.cos(desiredHeading - ac.heading));
    ac.heading += diff * Math.min(1, dt * 6.5);
    return false;
  }

  private onLandingTouchdown(ac: AircraftEntity, scenario: typeof SCENARIO_SPECS[ScenarioId]): void {
    const spec = AIRCRAFT_SPECS[ac.familyId];
    const contract = this.contracts.find((c) => c.airlineId === ac.airlineId);
    const rev = computeFlightRevenue({
      baseLandingFee: spec.baseLandingFee,
      passengers: ac.passengersOnboard,
      connectingPassengers: ac.connectingPassengers,
      cargoTonnes: ac.cargoTonnes,
      economy: this.economy,
      contract,
      specializations: this.specializations,
    });

    this.economy.revenueToday.landing += rev.landing;
    this.economy.revenueToday.passenger += rev.passenger;
    this.economy.revenueToday.slots += rev.slot;
    this.economy.revenueToday.parking += rev.parking;
    this.economy.cash += rev.landing + rev.passenger + rev.slot + rev.parking;

    this.metrics.movementsToday++;
    this.metrics.movementsTotal++;

    // Night noise check
    const isNight = this.timeOfDayHours >= 23 || this.timeOfDayHours < 6;
    if (isNight && spec.noiseDb > 80 && !this.policies.noiseAbatementEnabled) {
      const fine = Math.round((spec.noiseDb - 78) * 190 * scenario.noiseFineMultiplier);
      this.economy.cash -= fine;
      this.economy.expensesToday.fines += fine;
      this.metrics.noiseCompliancePercent = Math.max(40, this.metrics.noiseCompliancePercent - 1.5);
    }
  }

  private onDepartureLiftoff(ac: AircraftEntity, scenario: typeof SCENARIO_SPECS[ScenarioId]): void {
    const spec = AIRCRAFT_SPECS[ac.familyId];
    const contract = this.contracts.find((c) => c.airlineId === ac.airlineId);
    this.metrics.movementsToday++;
    this.metrics.movementsTotal++;
    this.totalTrackedFlights++;

    const delayed = ac.delaySec > 90;
    if (!delayed) {
      this.onTimeFlights++;
      this.metrics.reputation = Math.min(100, Number((this.metrics.reputation + 0.35).toFixed(2)));
    } else if (contract) {
      const penalty = AIRLINE_SPECS[ac.airlineId].penaltyPerDelayedFlight;
      this.economy.cash -= penalty;
      this.economy.expensesToday.fines += penalty;
      contract.onTimeRate = Math.max(30, contract.onTimeRate - 3);
      this.metrics.reputation = Math.max(10, Number((this.metrics.reputation - 0.4).toFixed(2)));
    }

    // Fuel / de-icing operational cost
    const fuelCost = Math.round(spec.mtowTonnes * 3.2 * this.economy.fuelPriceIndex + (ac.turnaround.needsDeicing ? 420 : 0));
    this.economy.cash -= fuelCost;
    this.economy.expensesToday.deicingAndFuel += fuelCost;

    // Night noise check on departure
    const isNight = this.timeOfDayHours >= 23 || this.timeOfDayHours < 6;
    if (isNight && spec.noiseDb > 78 && scenario.noiseFineMultiplier >= 1.0) {
      const fine = Math.round((spec.noiseDb - 75) * 240 * scenario.noiseFineMultiplier * (this.policies.noiseAbatementEnabled ? 0.35 : 1));
      this.economy.cash -= fine;
      this.economy.expensesToday.fines += fine;
    }
  }

  private dispatchGse(type: GseVehicleType, ac: AircraftEntity): void {
    const vehicle = this.gseVehicles.find((g) => g.type === type && g.state === 'idle');
    if (!vehicle) return;
    vehicle.targetAircraftId = ac.id;
    const offset =
      type === 'fuel_truck'
        ? { x: 11, z: -2 }
        : type === 'baggage_train'
          ? { x: -11, z: 3 }
          : type === 'catering_truck'
            ? { x: 9, z: 7 }
            : type === 'pushback_tug'
              ? { x: 0, z: -13 }
              : { x: -13, z: -6 };
    vehicle.targetX = ac.x + offset.x;
    vehicle.targetZ = ac.z + offset.z;
    vehicle.state = 'enroute';
    vehicle.workProgress = 0;
  }

  private stepGseVehicles(dt: number): void {
    const needsSnowClear = this.weather.snowAccumulation > 0.12;
    const mainRwy = this.runways[0];

    for (const g of this.gseVehicles) {
      g.prevX = g.x;
      g.prevZ = g.z;
      g.prevHeading = g.heading;

      // Snowplows automatically patrol active runways whenever snow accumulates!
      if (g.type === 'snowplow' && mainRwy && needsSnowClear && g.state === 'idle') {
        g.state = 'working';
        g.targetX = mainRwy.x - 140;
        g.targetZ = mainRwy.z;
      }

      if (g.type === 'snowplow' && g.state === 'working' && mainRwy) {
        if (!needsSnowClear) {
          g.state = 'returning';
          g.targetX = g.homeX;
          g.targetZ = g.homeZ;
        } else {
          const dx = g.targetX - g.x;
          const dz = g.targetZ - g.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 4) {
            g.targetX = g.targetX < 0 ? mainRwy.x + 140 : mainRwy.x - 140;
            g.targetZ = mainRwy.z;
          } else {
            const spd = 13.5;
            g.x += (dx / dist) * spd * dt;
            g.z += (dz / dist) * spd * dt;
            g.heading = Math.atan2(dx, dz);
            g.speed = spd;
          }
        }
        continue;
      }

      if (g.state === 'idle') {
        g.speed = 0;
        continue;
      }

      if (g.state === 'enroute' || g.state === 'returning') {
        const dx = g.targetX - g.x;
        const dz = g.targetZ - g.z;
        const dist = Math.hypot(dx, dz);
        const spd = g.type === 'fire_truck' ? 18 : 11.5;
        if (dist > 1.8) {
          g.x += (dx / dist) * Math.min(dist, spd * dt);
          g.z += (dz / dist) * Math.min(dist, spd * dt);
          g.heading = Math.atan2(dx, dz);
          g.speed = spd;
        } else {
          g.speed = 0;
          if (g.state === 'enroute') {
            g.state = 'working';
            g.workProgress = 0;
          } else {
            g.state = 'idle';
            g.targetAircraftId = null;
          }
        }
      } else if (g.state === 'working') {
        g.workProgress += dt * 0.08;
        const targetAc = this.aircraft.find((a) => a.id === g.targetAircraftId);
        if (!targetAc || (targetAc.state !== 'docked' && targetAc.state !== 'pushback') || g.workProgress >= 1) {
          g.state = 'returning';
          g.targetX = g.homeX;
          g.targetZ = g.homeZ;
          g.targetAircraftId = null;
        }
      }
    }
  }

  private onNewDay(scenario: typeof SCENARIO_SPECS[ScenarioId]): void {
    this.day++;
    this.weather.seasonDay = (this.weather.seasonDay + 1) % 365;
    settleDailyEconomy({
      day: this.day - 1,
      economy: this.economy,
      buildings: this.buildings,
      staff: this.staff,
      contracts: this.contracts,
      rival: this.rival,
      specializations: this.specializations,
      phase: this.phase,
      reputation: this.metrics.reputation,
      passengersServedToday: this.passengerStats.servedToday,
      movementsToday: this.metrics.movementsToday,
      avgSatisfaction: this.passengerStats.avgSatisfaction,
      scenario,
      rng: this.rng,
    });
    this.metrics.movementsToday = 0;
    this.paxFlow.resetDailyCounters();
  }

  private updateCampaignObjectives(): void {
    for (const obj of this.campaignObjectives) {
      if (obj.id === 'phase') obj.current = this.phase;
      else if (obj.id === 'movements') obj.current = this.metrics.movementsTotal;
      else if (obj.id === 'passengers') obj.current = this.passengerStats.servedTotal;
      else if (obj.id === 'reputation') obj.current = Math.round(this.metrics.reputation);
      else if (obj.id === 'cash') obj.current = Math.round(this.economy.cash);
      obj.completed = obj.current >= obj.target;
    }
  }

  private getRunwayName(runwayId: string | null): string {
    const r = this.runways.find((rw) => rw.id === runwayId) ?? this.runways[0];
    if (!r) return '09';
    return r.name.split('/')[r.activeEnd] ?? r.name;
  }

  private pushRadio(msg: Omit<RadioMessage, 'id' | 'timeText' | 'timestampSec'>): void {
    const h = Math.floor(this.timeOfDayHours).toString().padStart(2, '0');
    const m = Math.floor((this.timeOfDayHours % 1) * 60).toString().padStart(2, '0');
    this.radioLog.unshift({
      ...msg,
      id: `rad_${this.nextEntityId++}`,
      timeText: `${h}:${m}Z`,
      timestampSec: this.simTimeSec,
    });
    if (this.radioLog.length > 24) {
      this.radioLog.length = 24;
    }
  }

  public getTimeScale(): 0 | 1 | 3 | 10 {
    return this.timeScale;
  }

  public getSnapshot(): SimSnapshot {
    return {
      schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
      seed: this.seed,
      scenarioId: this.scenarioId,
      gameMode: this.gameMode,
      phase: this.phase,
      specializations: [...this.specializations],
      simTimeSec: this.simTimeSec,
      timeOfDayHours: this.timeOfDayHours,
      day: this.day,
      timeScale: this.timeScale,
      weather: { ...this.weather },
      economy: {
        ...this.economy,
        revenueToday: { ...this.economy.revenueToday },
        expensesToday: { ...this.economy.expensesToday },
        dailyHistory: [...this.economy.dailyHistory],
        loans: this.economy.loans.map((l) => ({ ...l })),
      },
      runways: this.runways.map((r) => ({ ...r })),
      stands: this.stands.map((s) => ({ ...s })),
      buildings: this.buildings.map((b) => ({ ...b })),
      taxiNodes: Array.from(this.taxiGraph.nodes.values()).map((n) => ({ ...n, waitQueue: [...n.waitQueue] })),
      taxiSegments: Array.from(this.taxiGraph.segments.values()).map((s) => ({ ...s })),
      aircraft: this.aircraft.map((a) => ({
        ...a,
        routeNodeIds: [...a.routeNodeIds],
        turnaround: { ...a.turnaround },
      })),
      gseVehicles: this.gseVehicles.map((g) => ({ ...g })),
      staff: this.staff.map((s) => ({ ...s })),
      contracts: this.contracts.map((c) => ({ ...c })),
      rival: { ...this.rival, activeAirlines: [...this.rival.activeAirlines] },
      activeEvents: this.activeEvents.map((e) => ({ ...e })),
      radioLog: this.radioLog.slice(0, 12),
      passengers: { ...this.passengerStats },
      passengerPositions: new Float32Array(this.paxFlow.packRenderPositions()),
      tutorial: { ...this.tutorial, stepsDone: [...this.tutorial.stepsDone] },
      campaignObjectives: this.campaignObjectives.map((o) => ({ ...o })),
      policies: { ...this.policies },
      metrics: { ...this.metrics },
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
    };
  }

  public serializeSave(slotId: string, label: string): string {
    const state: SerializedSimState = {
      seed: this.seed,
      scenarioId: this.scenarioId,
      gameMode: this.gameMode,
      phase: this.phase,
      specializations: [...this.specializations],
      simTimeSec: this.simTimeSec,
      timeOfDayHours: this.timeOfDayHours,
      day: this.day,
      timeScale: this.timeScale,
      weather: this.weather,
      economy: this.economy,
      runways: this.runways,
      stands: this.stands,
      buildings: this.buildings,
      aircraft: this.aircraft,
      gseVehicles: this.gseVehicles,
      staff: this.staff,
      contracts: this.contracts,
      rival: this.rival,
      activeEvents: this.activeEvents,
      radioLog: this.radioLog,
      policies: this.policies,
      tutorial: this.tutorial,
      campaignObjectives: this.campaignObjectives,
      metrics: this.metrics,
      servedTotal: this.paxFlow.getServedTotal(),
      nextEntityId: this.nextEntityId,
    };
    return JSON.stringify(createSavePayload(slotId, label, this.rng.getState(), state));
  }

  public loadFromSave(saveJson: string): void {
    const parsed = parseSaveJson(saveJson);
    const s = parsed.state as SerializedSimState;
    this.seed = s.seed ?? 20260401;
    this.rng.setState(parsed.rngState);
    this.scenarioId = s.scenarioId;
    this.gameMode = s.gameMode;
    this.phase = s.phase;
    this.specializations = s.specializations ?? [];
    this.simTimeSec = s.simTimeSec ?? 0;
    this.timeOfDayHours = s.timeOfDayHours ?? 8;
    this.day = s.day ?? 1;
    this.timeScale = s.timeScale ?? 1;
    this.weather = s.weather;
    this.economy = s.economy;
    this.runways = s.runways ?? [];
    this.stands = s.stands ?? [];
    this.buildings = s.buildings ?? [];
    this.aircraft = s.aircraft ?? [];
    this.gseVehicles = s.gseVehicles ?? [];
    this.staff = s.staff ?? [];
    this.contracts = s.contracts ?? createInitialContracts();
    this.rival = s.rival ?? createInitialRival(SCENARIO_SPECS[this.scenarioId]);
    this.activeEvents = s.activeEvents ?? [];
    this.radioLog = s.radioLog ?? [];
    this.policies = s.policies;
    this.tutorial = s.tutorial;
    this.campaignObjectives = s.campaignObjectives ?? createCampaignObjectives(this.scenarioId);
    this.metrics = s.metrics;
    this.nextEntityId = s.nextEntityId ?? 500;
    this.paxFlow.reset();
    this.paxFlow.setServedTotal(s.servedTotal ?? 0);
    this.taxiGraph.rebuildAirfieldNetwork(this.runways, this.stands);
    this.paxFlow.rebuildFlowFields(this.buildings, this.stands);
  }
}
