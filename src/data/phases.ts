import type { AirportPhase, BuildingType, SpecializationId, StaffRole, StaffTier } from '../core/types';

export interface PhaseSpec {
  phase: AirportPhase;
  upgradeCost: number;
  minMovements: number;
  minReputation: number;
  minPassengersTotal: number;
  maxStandsRecommended: number;
  maxConcurrentAircraft: number;
}

export const PHASE_SPECS: Record<AirportPhase, PhaseSpec> = {
  1: {
    phase: 1,
    upgradeCost: 0,
    minMovements: 0,
    minReputation: 0,
    minPassengersTotal: 0,
    maxStandsRecommended: 4,
    maxConcurrentAircraft: 6,
  },
  2: {
    phase: 2,
    upgradeCost: 180000,
    minMovements: 12,
    minReputation: 52,
    minPassengersTotal: 160,
    maxStandsRecommended: 8,
    maxConcurrentAircraft: 14,
  },
  3: {
    phase: 3,
    upgradeCost: 480000,
    minMovements: 36,
    minReputation: 60,
    minPassengersTotal: 900,
    maxStandsRecommended: 14,
    maxConcurrentAircraft: 26,
  },
  4: {
    phase: 4,
    upgradeCost: 1100000,
    minMovements: 85,
    minReputation: 68,
    minPassengersTotal: 3200,
    maxStandsRecommended: 22,
    maxConcurrentAircraft: 44,
  },
  5: {
    phase: 5,
    upgradeCost: 2400000,
    minMovements: 160,
    minReputation: 76,
    minPassengersTotal: 8500,
    maxStandsRecommended: 32,
    maxConcurrentAircraft: 68,
  },
};

export interface SpecializationSpec {
  id: SpecializationId;
  unlockPhase: AirportPhase;
  conflictsWith: SpecializationId[];
  activationCost: number;
}

export const SPECIALIZATION_SPECS: Record<SpecializationId, SpecializationSpec> = {
  connection_hub: {
    id: 'connection_hub',
    unlockPhase: 3,
    conflictsWith: ['low_cost_base'],
    activationCost: 220000,
  },
  cargo_megahub: {
    id: 'cargo_megahub',
    unlockPhase: 4,
    conflictsWith: ['premium_airport', 'green_airport'],
    activationCost: 250000,
  },
  low_cost_base: {
    id: 'low_cost_base',
    unlockPhase: 3,
    conflictsWith: ['premium_airport', 'connection_hub'],
    activationCost: 160000,
  },
  premium_airport: {
    id: 'premium_airport',
    unlockPhase: 3,
    conflictsWith: ['low_cost_base', 'cargo_megahub'],
    activationCost: 280000,
  },
  green_airport: {
    id: 'green_airport',
    unlockPhase: 3,
    conflictsWith: ['cargo_megahub'],
    activationCost: 240000,
  },
};

export interface BuildingCatalogItem {
  type: BuildingType;
  category: 'airside' | 'terminal' | 'services' | 'landside';
  unlockPhase: AirportPhase;
  cost: number;
  dailyUpkeep: number;
  powerKw: number; // negative means generates power
  width: number;
  depth: number;
  paxCapacity: number;
  retailPerPax: number;
}

export const BUILDING_CATALOG: Record<BuildingType, BuildingCatalogItem> = {
  runway: { type: 'runway', category: 'airside', unlockPhase: 2, cost: 280000, dailyUpkeep: 3200, powerKw: 60, width: 45, depth: 180, paxCapacity: 0, retailPerPax: 0 },
  runway_reinforced: { type: 'runway_reinforced', category: 'airside', unlockPhase: 4, cost: 680000, dailyUpkeep: 6400, powerKw: 110, width: 60, depth: 240, paxCapacity: 0, retailPerPax: 0 },
  taxiway: { type: 'taxiway', category: 'airside', unlockPhase: 1, cost: 18000, dailyUpkeep: 200, powerKw: 4, width: 22, depth: 22, paxCapacity: 0, retailPerPax: 0 },
  stand_small: { type: 'stand_small', category: 'airside', unlockPhase: 1, cost: 34000, dailyUpkeep: 450, powerKw: 12, width: 32, depth: 32, paxCapacity: 0, retailPerPax: 0 },
  stand_medium: { type: 'stand_medium', category: 'airside', unlockPhase: 2, cost: 72000, dailyUpkeep: 900, powerKw: 22, width: 42, depth: 42, paxCapacity: 0, retailPerPax: 0 },
  stand_large: { type: 'stand_large', category: 'airside', unlockPhase: 4, cost: 165000, dailyUpkeep: 1850, powerKw: 40, width: 64, depth: 64, paxCapacity: 0, retailPerPax: 0 },
  stand_cargo: { type: 'stand_cargo', category: 'airside', unlockPhase: 4, cost: 145000, dailyUpkeep: 1500, powerKw: 35, width: 62, depth: 62, paxCapacity: 0, retailPerPax: 0 },
  terminal_small: { type: 'terminal_small', category: 'terminal', unlockPhase: 1, cost: 85000, dailyUpkeep: 1100, powerKw: 45, width: 48, depth: 24, paxCapacity: 240, retailPerPax: 4 },
  terminal_regional: { type: 'terminal_regional', category: 'terminal', unlockPhase: 2, cost: 210000, dailyUpkeep: 2800, powerKw: 110, width: 78, depth: 30, paxCapacity: 650, retailPerPax: 8 },
  terminal_international: { type: 'terminal_international', category: 'terminal', unlockPhase: 4, cost: 520000, dailyUpkeep: 6200, powerKw: 260, width: 112, depth: 38, paxCapacity: 1500, retailPerPax: 14 },
  terminal_mega: { type: 'terminal_mega', category: 'terminal', unlockPhase: 5, cost: 1150000, dailyUpkeep: 12500, powerKw: 520, width: 148, depth: 44, paxCapacity: 3200, retailPerPax: 20 },
  tower_small: { type: 'tower_small', category: 'airside', unlockPhase: 1, cost: 95000, dailyUpkeep: 1200, powerKw: 35, width: 18, depth: 18, paxCapacity: 0, retailPerPax: 0 },
  tower_large: { type: 'tower_large', category: 'airside', unlockPhase: 3, cost: 340000, dailyUpkeep: 3800, powerKw: 95, width: 24, depth: 24, paxCapacity: 0, retailPerPax: 0 },
  jetway: { type: 'jetway', category: 'terminal', unlockPhase: 3, cost: 68000, dailyUpkeep: 650, powerKw: 18, width: 12, depth: 26, paxCapacity: 0, retailPerPax: 2 },
  security_checkpoint: { type: 'security_checkpoint', category: 'terminal', unlockPhase: 2, cost: 42000, dailyUpkeep: 950, powerKw: 24, width: 18, depth: 14, paxCapacity: 320, retailPerPax: 0 },
  baggage_belt: { type: 'baggage_belt', category: 'terminal', unlockPhase: 2, cost: 38000, dailyUpkeep: 700, powerKw: 28, width: 22, depth: 14, paxCapacity: 350, retailPerPax: 0 },
  customs_hall: { type: 'customs_hall', category: 'terminal', unlockPhase: 4, cost: 140000, dailyUpkeep: 2100, powerKw: 48, width: 32, depth: 20, paxCapacity: 700, retailPerPax: 0 },
  duty_free: { type: 'duty_free', category: 'terminal', unlockPhase: 4, cost: 125000, dailyUpkeep: 1400, powerKw: 38, width: 26, depth: 18, paxCapacity: 0, retailPerPax: 18 },
  commercial_shop: { type: 'commercial_shop', category: 'terminal', unlockPhase: 1, cost: 32000, dailyUpkeep: 480, powerKw: 18, width: 18, depth: 14, paxCapacity: 0, retailPerPax: 9 },
  vip_lounge: { type: 'vip_lounge', category: 'terminal', unlockPhase: 3, cost: 115000, dailyUpkeep: 1600, powerKw: 32, width: 24, depth: 18, paxCapacity: 0, retailPerPax: 14 },
  cargo_terminal: { type: 'cargo_terminal', category: 'services', unlockPhase: 4, cost: 280000, dailyUpkeep: 3400, powerKw: 110, width: 58, depth: 30, paxCapacity: 0, retailPerPax: 0 },
  fuel_depot: { type: 'fuel_depot', category: 'services', unlockPhase: 1, cost: 52000, dailyUpkeep: 650, powerKw: 20, width: 24, depth: 20, paxCapacity: 0, retailPerPax: 0 },
  saf_plant: { type: 'saf_plant', category: 'services', unlockPhase: 3, cost: 195000, dailyUpkeep: 1900, powerKw: 65, width: 32, depth: 24, paxCapacity: 0, retailPerPax: 0 },
  solar_farm: { type: 'solar_farm', category: 'services', unlockPhase: 2, cost: 110000, dailyUpkeep: 420, powerKw: -260, width: 42, depth: 32, paxCapacity: 0, retailPerPax: 0 },
  deicing_pad: { type: 'deicing_pad', category: 'services', unlockPhase: 2, cost: 74000, dailyUpkeep: 900, powerKw: 30, width: 34, depth: 34, paxCapacity: 0, retailPerPax: 0 },
  fire_station: { type: 'fire_station', category: 'services', unlockPhase: 1, cost: 68000, dailyUpkeep: 1150, powerKw: 24, width: 28, depth: 20, paxCapacity: 0, retailPerPax: 0 },
  snowplow_depot: { type: 'snowplow_depot', category: 'services', unlockPhase: 2, cost: 64000, dailyUpkeep: 920, powerKw: 22, width: 26, depth: 20, paxCapacity: 0, retailPerPax: 0 },
  parking_lot: { type: 'parking_lot', category: 'landside', unlockPhase: 1, cost: 45000, dailyUpkeep: 420, powerKw: 18, width: 52, depth: 32, paxCapacity: 0, retailPerPax: 6 },
  airport_hotel: { type: 'airport_hotel', category: 'landside', unlockPhase: 3, cost: 320000, dailyUpkeep: 3200, powerKw: 120, width: 44, depth: 30, paxCapacity: 0, retailPerPax: 15 },
  metro_station: { type: 'metro_station', category: 'landside', unlockPhase: 5, cost: 580000, dailyUpkeep: 4800, powerKw: 180, width: 62, depth: 26, paxCapacity: 1400, retailPerPax: 5 },
  ils_cat1: { type: 'ils_cat1', category: 'airside', unlockPhase: 2, cost: 88000, dailyUpkeep: 750, powerKw: 20, width: 12, depth: 12, paxCapacity: 0, retailPerPax: 0 },
  ils_cat3: { type: 'ils_cat3', category: 'airside', unlockPhase: 4, cost: 240000, dailyUpkeep: 1800, powerKw: 45, width: 14, depth: 14, paxCapacity: 0, retailPerPax: 0 },
  backup_generator: { type: 'backup_generator', category: 'services', unlockPhase: 2, cost: 62000, dailyUpkeep: 500, powerKw: -140, width: 18, depth: 14, paxCapacity: 0, retailPerPax: 0 },
};

export const STAFF_COST: Record<StaffRole, Record<StaffTier, { hireCost: number; dailySalary: number; skill: number }>> = {
  tower_atc: {
    junior: { hireCost: 12000, dailySalary: 1400, skill: 0.65 },
    senior: { hireCost: 26000, dailySalary: 2600, skill: 0.84 },
    master: { hireCost: 52000, dailySalary: 4400, skill: 0.97 },
  },
  ground_atc: {
    junior: { hireCost: 10000, dailySalary: 1200, skill: 0.66 },
    senior: { hireCost: 22000, dailySalary: 2200, skill: 0.85 },
    master: { hireCost: 44000, dailySalary: 3800, skill: 0.98 },
  },
  ramp_chief: {
    junior: { hireCost: 9000, dailySalary: 1100, skill: 0.68 },
    senior: { hireCost: 20000, dailySalary: 2050, skill: 0.86 },
    master: { hireCost: 40000, dailySalary: 3400, skill: 0.97 },
  },
  maintenance_crew: {
    junior: { hireCost: 8000, dailySalary: 950, skill: 0.68 },
    senior: { hireCost: 18000, dailySalary: 1750, skill: 0.85 },
    master: { hireCost: 34000, dailySalary: 2900, skill: 0.96 },
  },
  security_team: {
    junior: { hireCost: 8500, dailySalary: 1000, skill: 0.68 },
    senior: { hireCost: 18500, dailySalary: 1850, skill: 0.86 },
    master: { hireCost: 36000, dailySalary: 3100, skill: 0.97 },
  },
};
