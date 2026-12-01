export type Language = 'es' | 'en';
export type ColorblindMode = 'none' | 'protanopia' | 'deuteranopia' | 'tritanopia';
export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';
export type GameMode = 'campaign' | 'sandbox';
export type AirportPhase = 1 | 2 | 3 | 4 | 5;

export type ScenarioId =
  | 'valcumbres'
  | 'isla_brisa'
  | 'solis_mesa'
  | 'fjordvik'
  | 'puerto_metropoli';

export type SpecializationId =
  | 'connection_hub'
  | 'cargo_megahub'
  | 'low_cost_base'
  | 'premium_airport'
  | 'green_airport';

export type AircraftFamilyId =
  | 'light_prop'
  | 'regional_turboprop'
  | 'private_jet'
  | 'regional_jet'
  | 'narrowbody'
  | 'widebody'
  | 'freighter'
  | 'double_decker';

export type AirlineId = 'SLR' | 'BRX' | 'VLC' | 'MRD' | 'PCG' | 'KGV' | 'AEX' | 'VRD';

export type WeatherType =
  | 'clear'
  | 'partly_cloudy'
  | 'overcast'
  | 'rain'
  | 'storm'
  | 'fog'
  | 'snow';

export type DataOverlayMode =
  | 'none'
  | 'congestion'
  | 'passenger_flow'
  | 'satisfaction'
  | 'noise'
  | 'profitability';

export type ControlMode = 'overview' | 'tower' | 'ramp' | 'build' | 'photo';

export type BuildingType =
  | 'runway'
  | 'runway_reinforced'
  | 'taxiway'
  | 'stand_small'
  | 'stand_medium'
  | 'stand_large'
  | 'stand_cargo'
  | 'terminal_small'
  | 'terminal_regional'
  | 'terminal_international'
  | 'terminal_mega'
  | 'tower_small'
  | 'tower_large'
  | 'jetway'
  | 'security_checkpoint'
  | 'baggage_belt'
  | 'customs_hall'
  | 'duty_free'
  | 'commercial_shop'
  | 'vip_lounge'
  | 'cargo_terminal'
  | 'fuel_depot'
  | 'saf_plant'
  | 'solar_farm'
  | 'deicing_pad'
  | 'fire_station'
  | 'snowplow_depot'
  | 'parking_lot'
  | 'airport_hotel'
  | 'metro_station'
  | 'ils_cat1'
  | 'ils_cat3'
  | 'backup_generator';

export type AircraftState =
  | 'approaching'
  | 'holding_air'
  | 'landing'
  | 'rollout'
  | 'taxi_to_stand'
  | 'docked'
  | 'pushback'
  | 'taxi_to_runway'
  | 'holding_short'
  | 'lineup'
  | 'takeoff'
  | 'climbout'
  | 'go_around'
  | 'diverted';

export type GseVehicleType =
  | 'pushback_tug'
  | 'fuel_truck'
  | 'baggage_train'
  | 'catering_truck'
  | 'follow_me'
  | 'fire_truck'
  | 'snowplow'
  | 'deicing_truck';

export type StaffRole =
  | 'tower_atc'
  | 'ground_atc'
  | 'ramp_chief'
  | 'maintenance_crew'
  | 'security_team';

export type StaffTier = 'junior' | 'senior' | 'master';

export type SystemicEventType =
  | 'weather_front'
  | 'fog_bank'
  | 'thunderstorm'
  | 'blizzard'
  | 'wind_shift'
  | 'medical_diversion'
  | 'bird_strike'
  | 'engine_failure'
  | 'union_strike'
  | 'regulator_inspection'
  | 'major_event_surge'
  | 'fuel_crisis'
  | 'airline_bankruptcy'
  | 'power_outage'
  | 'baggage_failure';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TaxiNode {
  id: string;
  x: number;
  z: number;
  kind: 'runway_entry' | 'runway_exit' | 'runway_mid' | 'hold_short' | 'taxiway' | 'pushback' | 'stand';
  runwayId?: string;
  standId?: string;
  label?: string;
  reservedBy: string | null;
  waitQueue: string[];
}

export interface TaxiSegment {
  id: string;
  from: string;
  to: string;
  length: number;
  maxWingspan: number;
  isRunway: boolean;
  runwayId?: string;
  bidirectional: boolean;
  reservedBy: string | null;
  congestion: number; // 0..1 rolling traffic load
}

export interface RunwayEntity {
  id: string;
  name: string; // e.g., "09L/27R"
  x: number;
  z: number;
  length: number; // meters (900..3600)
  width: number; // meters (30..60)
  headingDeg: number; // 0..359
  activeEnd: 0 | 1; // 0 = low heading, 1 = reciprocal
  reinforced: boolean;
  ilsCategory: 0 | 1 | 3;
  condition: number; // 0..100
  snowDepth: number; // 0..1
  wetness: number; // 0..1
  occupiedBy: string | null;
  approachClearedBy: string | null;
  closed: boolean;
}

export interface StandEntity {
  id: string;
  label: string; // e.g. "A1"
  x: number;
  z: number;
  headingDeg: number;
  sizeClass: 'small' | 'medium' | 'large' | 'cargo';
  maxWingspan: number;
  hasJetway: boolean;
  jetwayProgress: number; // 0 retracted .. 1 docked
  occupiedBy: string | null;
  reservedBy: string | null;
  terminalId: string | null;
  nodeId: string;
  pushbackNodeId: string;
}

export interface BuildingEntity {
  id: string;
  type: BuildingType;
  x: number;
  z: number;
  width: number;
  depth: number;
  rotationDeg: number;
  condition: number; // 0..100
  level: number;
  active: boolean;
  profitPerHour: number;
}

export interface TurnaroundState {
  deboarding: number; // 0..1
  refueling: number; // 0..1
  catering: number; // 0..1
  cleaning: number; // 0..1
  baggage: number; // 0..1
  deicing: number; // 0..1 (1 if not needed)
  boarding: number; // 0..1
  needsDeicing: boolean;
  priority: boolean;
  complete: boolean;
}

export interface AircraftEntity {
  id: string;
  callsign: string;
  airlineId: AirlineId;
  familyId: AircraftFamilyId;
  state: AircraftState;
  prevX: number;
  prevY: number;
  prevZ: number;
  prevHeading: number;
  prevPitch: number;
  prevRoll: number;
  x: number;
  y: number;
  z: number;
  heading: number; // radians
  pitch: number; // radians
  roll: number; // radians
  speed: number; // m/s
  targetSpeed: number;
  gearDown: number; // 0..1
  flaps: number; // 0..1
  reversers: number; // 0..1
  engineRpm: number; // 0..1
  strobeOn: boolean;
  landingLightsOn: boolean;
  assignedRunwayId: string | null;
  assignedStandId: string | null;
  routeNodeIds: string[];
  routeIndex: number;
  currentNodeId: string | null;
  currentSegmentId: string | null;
  waitTime: number;
  clearanceLanding: boolean;
  clearanceTakeoff: boolean;
  clearanceTaxi: boolean;
  clearancePushback: boolean;
  emergency: 'none' | 'medical' | 'bird_strike' | 'engine_failure';
  passengersOnboard: number;
  connectingPassengers: number;
  cargoTonnes: number;
  scheduledDepartureSec: number;
  delaySec: number;
  fuelRemainingSec: number;
  turnaround: TurnaroundState;
  manualOverride: boolean;
}

export interface GseVehicleEntity {
  id: string;
  type: GseVehicleType;
  electric: boolean;
  prevX: number;
  prevZ: number;
  prevHeading: number;
  x: number;
  z: number;
  heading: number;
  speed: number;
  targetAircraftId: string | null;
  targetX: number;
  targetZ: number;
  homeX: number;
  homeZ: number;
  state: 'idle' | 'enroute' | 'working' | 'returning';
  workProgress: number;
  beaconOn: boolean;
}

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  tier: StaffTier;
  skill: number; // 0.5..1.0
  fatigue: number; // 0..1
  salaryPerDay: number;
  active: boolean;
  autoDelegate: boolean;
}

export interface AirlineContract {
  airlineId: AirlineId;
  active: boolean;
  flightsPerDay: number;
  landingFeeDiscount: number; // -0.25..0.25
  satisfaction: number; // 0..100
  onTimeRate: number; // 0..100
  warnings: number;
  dailyRevenueEstimate: number;
  threatLeaving: boolean;
  bankrupt: boolean;
  allianceMember: boolean;
}

export interface LoanItem {
  id: string;
  label: string;
  kind: 'bank_loan' | 'infra_bond';
  principalRemaining: number;
  originalPrincipal: number;
  interestRateAnnual: number;
  dailyPayment: number;
  daysRemaining: number;
}

export interface EconomyState {
  cash: number;
  netWorth: number;
  creditRating: 'AAA' | 'AA' | 'A' | 'BBB' | 'BB' | 'B';
  landingFeeMultiplier: number; // 0.6..1.5
  passengerFee: number; // $8..$35
  slotFee: number; // $100..$1500
  parkingFeePerHour: number;
  fuelPriceIndex: number; // 0.8..2.2
  safEnabled: boolean;
  electricGseRatio: number; // 0..1
  solarOutputKw: number;
  powerDemandKw: number;
  powerOutageActive: boolean;
  unionMorale: number; // 0..100
  wageMultiplier: number; // 0.8..1.4
  revenueToday: {
    landing: number;
    passenger: number;
    slots: number;
    parking: number;
    retail: number;
    dutyFree: number;
    parkingLot: number;
    carRental: number;
    advertising: number;
    hotel: number;
    greenSubsidy: number;
  };
  expensesToday: {
    staff: number;
    maintenance: number;
    energy: number;
    loans: number;
    fines: number;
    deicingAndFuel: number;
  };
  dailyHistory: Array<{
    day: number;
    revenue: number;
    expenses: number;
    net: number;
    passengers: number;
    movements: number;
  }>;
  loans: LoanItem[];
}

export interface WeatherState {
  type: WeatherType;
  windDirDeg: number; // direction wind blows FROM
  windSpeedKt: number;
  gustKt: number;
  visibilityM: number; // 150..10000
  precipitation: number; // 0..1
  cloudCover: number; // 0..1
  temperatureC: number; // -15..48
  snowAccumulation: number; // 0..1
  runwayWetness: number; // 0..1
  lightningFlash: number; // 0..1 transient
  pressureHpa: number;
  seasonDay: number; // 0..364
  seasonMultiplier: number; // demand seasonality
  forecastNext: WeatherType;
  forecastEtaMin: number;
}

export interface ActiveEvent {
  id: string;
  type: SystemicEventType;
  severity: 'info' | 'warning' | 'critical';
  titleKey: string;
  descKey: string;
  remainingSec: number;
  totalSec: number;
  resolved: boolean;
  impactSummary: string;
}

export interface RadioMessage {
  id: string;
  timeText: string;
  sender: string;
  callsign: string;
  textEs: string;
  textEn: string;
  priority: 'normal' | 'caution' | 'emergency';
  timestampSec: number;
}

export interface RivalAirportState {
  name: string;
  icao: string;
  phase: AirportPhase;
  reputation: number; // 0..100
  landingFeeIndex: number; // 0.7..1.3
  marketShare: number; // 0..1
  activeAirlines: AirlineId[];
  dailyMovements: number;
  lastActionEs: string;
  lastActionEn: string;
}

export interface PassengerStats {
  totalInTerminal: number;
  waitingCheckin: number;
  waitingSecurity: number;
  waitingCustoms: number;
  atGates: number;
  shopping: number;
  baggageClaim: number;
  connecting: number;
  missedConnectionsToday: number;
  avgSatisfaction: number; // 0..100
  avgWaitMin: number;
  servedToday: number;
  servedTotal: number;
}

export interface TutorialState {
  active: boolean;
  step: number; // 0..6
  completed: boolean;
  stepsDone: boolean[];
}

export interface CampaignObjective {
  id: string;
  labelKey: string;
  current: number;
  target: number;
  completed: boolean;
}

export interface PolicySettings {
  autoTowerAtc: boolean;
  autoGroundAtc: boolean;
  autoRampOps: boolean;
  nightCurfewEnabled: boolean;
  noiseAbatementEnabled: boolean;
  prioritizeConnections: boolean;
  autoDeicing: boolean;
  autoMaintenance: boolean;
}

export interface SimMetrics {
  tickCount: number;
  tickMs: number;
  activeAircraft: number;
  simulatedPassengers: number;
  deadlocksResolved: number;
  movementsToday: number;
  movementsTotal: number;
  onTimePercent: number;
  noiseCompliancePercent: number;
  safetyScore: number;
  reputation: number; // 0..100
}

export interface OverlayGridData {
  width: number;
  height: number;
  cellSize: number;
  originX: number;
  originZ: number;
  noiseField: Float32Array;
  paxFlowField: Float32Array;
  satisfactionField: Float32Array;
  profitField: Float32Array;
}

export interface SimSnapshot {
  schemaVersion: number;
  seed: number;
  scenarioId: ScenarioId;
  gameMode: GameMode;
  phase: AirportPhase;
  specializations: SpecializationId[];
  simTimeSec: number; // total elapsed sim seconds
  timeOfDayHours: number; // 0..24
  day: number;
  timeScale: 0 | 1 | 3 | 10;
  weather: WeatherState;
  economy: EconomyState;
  runways: RunwayEntity[];
  stands: StandEntity[];
  buildings: BuildingEntity[];
  taxiNodes: TaxiNode[];
  taxiSegments: TaxiSegment[];
  aircraft: AircraftEntity[];
  gseVehicles: GseVehicleEntity[];
  staff: StaffMember[];
  contracts: AirlineContract[];
  rival: RivalAirportState;
  activeEvents: ActiveEvent[];
  radioLog: RadioMessage[];
  passengers: PassengerStats;
  /** Packed [x, y, z, mood01, x, y, z, mood01, ...] for InstancedMesh rendering */
  passengerPositions: Float32Array;
  tutorial: TutorialState;
  campaignObjectives: CampaignObjective[];
  policies: PolicySettings;
  metrics: SimMetrics;
  canUndo: boolean;
  canRedo: boolean;
}

export type SimCommand =
  | { type: 'INIT_GAME'; scenarioId: ScenarioId; gameMode: GameMode; seed?: number; sandboxAllPhases?: boolean; startingCash?: number }
  | { type: 'LOAD_SAVE'; saveJson: string }
  | { type: 'SET_TIME_SCALE'; timeScale: 0 | 1 | 3 | 10 }
  | { type: 'SET_TIME_OF_DAY'; hours: number }
  | { type: 'SET_WEATHER_OVERRIDE'; weather: WeatherType | null }
  | { type: 'TOWER_CLEAR_LANDING'; aircraftId: string; runwayId?: string }
  | { type: 'TOWER_CLEAR_TAKEOFF'; aircraftId: string }
  | { type: 'TOWER_GO_AROUND'; aircraftId: string }
  | { type: 'TOWER_HOLD_AIR'; aircraftId: string }
  | { type: 'TOWER_CLEAR_TAXI'; aircraftId: string; viaNodeIds?: string[] }
  | { type: 'TOWER_HOLD_SHORT'; aircraftId: string }
  | { type: 'TOWER_SWITCH_RUNWAY_END'; runwayId: string }
  | { type: 'RAMP_ASSIGN_STAND'; aircraftId: string; standId: string }
  | { type: 'RAMP_CLEAR_PUSHBACK'; aircraftId: string }
  | { type: 'RAMP_PRIORITIZE_TURNAROUND'; aircraftId: string }
  | { type: 'RAMP_DISPATCH_DEICING'; aircraftId: string }
  | { type: 'BUILD_STRUCTURE'; buildingType: BuildingType; x: number; z: number; rotationDeg?: number }
  | { type: 'DEMOLISH_STRUCTURE'; buildingId: string }
  | { type: 'REPAIR_ALL' }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'UPGRADE_PHASE' }
  | { type: 'TOGGLE_SPECIALIZATION'; specId: SpecializationId }
  | { type: 'HIRE_STAFF'; role: StaffRole; tier: StaffTier }
  | { type: 'FIRE_STAFF'; staffId: string }
  | { type: 'SET_POLICY'; key: keyof PolicySettings; value: boolean }
  | { type: 'NEGOTIATE_CONTRACT'; airlineId: AirlineId; action: 'sign' | 'expand' | 'discount' | 'cancel' }
  | { type: 'SET_FEES'; landingFeeMultiplier?: number; passengerFee?: number; slotFee?: number; wageMultiplier?: number; safEnabled?: boolean }
  | { type: 'TAKE_LOAN'; kind: 'bank_loan' | 'infra_bond'; amount: number }
  | { type: 'REPAY_LOAN'; loanId: string }
  | { type: 'RESOLVE_EVENT'; eventId: string; action: 'mitigate' | 'negotiate' | 'deploy_emergency' }
  | { type: 'DISMISS_TUTORIAL' }
  | { type: 'TRIGGER_TEST_TRAFFIC'; count: number }
  | { type: 'REQUEST_SAVE_SERIALIZE'; slotId: string };

export interface GraphicsSettings {
  preset: GraphicsPreset;
  shadows: boolean;
  bloom: boolean;
  ao: boolean;
  clouds: boolean;
  reflections: boolean;
  pixelRatioCap: number;
  terminalCutaway: boolean;
  showDevMetrics: boolean;
}

export interface AudioSettings {
  masterVolume: number;
  sfxVolume: number;
  radioVolume: number;
  musicVolume: number;
  muted: boolean;
  subtitlesEnabled: boolean;
}

export interface KeyBindings {
  pause: string;
  speed1: string;
  speed3: string;
  speed10: string;
  towerMode: string;
  rampMode: string;
  buildMode: string;
  photoMode: string;
  cutawayToggle: string;
  undo: string;
  redo: string;
  devMetrics: string;
}

export interface UserSettings {
  language: Language;
  uiScale: number; // 0.85..1.3
  colorblindMode: ColorblindMode;
  graphics: GraphicsSettings;
  audio: AudioSettings;
  keyBindings: KeyBindings;
}

export interface PhotoModeState {
  active: boolean;
  dofEnabled: boolean;
  dofFocus: number;
  dofAperture: number;
  tiltShift: number;
  timeOverride: number | null;
  weatherOverride: WeatherType | null;
  hideUi: boolean;
}

export interface SaveFileV1 {
  schemaVersion: 1;
  savedAtIso: string;
  slotId: string;
  label: string;
  rngState: number;
  state: unknown;
}
