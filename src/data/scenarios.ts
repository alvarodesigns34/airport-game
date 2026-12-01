import type { AirportPhase, CampaignObjective, ScenarioId, WeatherType } from '../core/types';

export interface ScenarioSpec {
  id: ScenarioId;
  icao: string;
  biome: 'mountain' | 'island' | 'desert' | 'nordic' | 'megacity';
  startingCash: number;
  landCostMultiplier: number;
  noiseFineMultiplier: number;
  nightCurfewStrict: boolean;
  baseTempC: number;
  tempSwingC: number;
  baseWindKt: number;
  crosswindChance: number;
  snowChance: number;
  rainChance: number;
  fogChance: number;
  seasonalityAmplitude: number; // 0.15 normal .. 0.75 brutal island
  elevationM: number;
  rivalName: string;
  rivalIcao: string;
  rivalAggression: number;
  initialWeather: WeatherType;
  initialTimeHours: number;
  campaignTargets: {
    phase: AirportPhase;
    movements: number;
    passengers: number;
    reputation: number;
    cash: number;
  };
}

export const SCENARIO_SPECS: Record<ScenarioId, ScenarioSpec> = {
  valcumbres: {
    id: 'valcumbres',
    icao: 'LEVC',
    biome: 'mountain',
    startingCash: 420000,
    landCostMultiplier: 1.0,
    noiseFineMultiplier: 0.7,
    nightCurfewStrict: false,
    baseTempC: 12,
    tempSwingC: 8,
    baseWindKt: 14,
    crosswindChance: 0.45,
    snowChance: 0.18,
    rainChance: 0.25,
    fogChance: 0.22,
    seasonalityAmplitude: 0.25,
    elevationM: 1120,
    rivalName: 'Aeropuerto Sierra Norte',
    rivalIcao: 'LESN',
    rivalAggression: 0.55,
    initialWeather: 'partly_cloudy',
    initialTimeHours: 7.5,
    campaignTargets: {
      phase: 2,
      movements: 40,
      passengers: 1200,
      reputation: 68,
      cash: 650000,
    },
  },
  isla_brisa: {
    id: 'isla_brisa',
    icao: 'LEIB',
    biome: 'island',
    startingCash: 480000,
    landCostMultiplier: 1.45,
    noiseFineMultiplier: 1.0,
    nightCurfewStrict: false,
    baseTempC: 26,
    tempSwingC: 5,
    baseWindKt: 11,
    crosswindChance: 0.25,
    snowChance: 0.0,
    rainChance: 0.15,
    fogChance: 0.08,
    seasonalityAmplitude: 0.75,
    elevationM: 14,
    rivalName: 'Cala Palma Internacional',
    rivalIcao: 'LECP',
    rivalAggression: 0.68,
    initialWeather: 'clear',
    initialTimeHours: 10.0,
    campaignTargets: {
      phase: 3,
      movements: 80,
      passengers: 3800,
      reputation: 72,
      cash: 1200000,
    },
  },
  solis_mesa: {
    id: 'solis_mesa',
    icao: 'LESM',
    biome: 'desert',
    startingCash: 550000,
    landCostMultiplier: 0.85,
    noiseFineMultiplier: 0.4,
    nightCurfewStrict: false,
    baseTempC: 42,
    tempSwingC: 11,
    baseWindKt: 9,
    crosswindChance: 0.2,
    snowChance: 0.0,
    rainChance: 0.05,
    fogChance: 0.04,
    seasonalityAmplitude: 0.2,
    elevationM: 860,
    rivalName: 'Oasis Cargo Hub',
    rivalIcao: 'LEOC',
    rivalAggression: 0.72,
    initialWeather: 'clear',
    initialTimeHours: 15.5,
    campaignTargets: {
      phase: 4,
      movements: 110,
      passengers: 6500,
      reputation: 75,
      cash: 1800000,
    },
  },
  fjordvik: {
    id: 'fjordvik',
    icao: 'ENFV',
    biome: 'nordic',
    startingCash: 560000,
    landCostMultiplier: 1.15,
    noiseFineMultiplier: 0.9,
    nightCurfewStrict: false,
    baseTempC: -3,
    tempSwingC: 6,
    baseWindKt: 16,
    crosswindChance: 0.35,
    snowChance: 0.62,
    rainChance: 0.15,
    fogChance: 0.25,
    seasonalityAmplitude: 0.3,
    elevationM: 42,
    rivalName: 'Skagen Nord Hub',
    rivalIcao: 'ENSK',
    rivalAggression: 0.75,
    initialWeather: 'snow',
    initialTimeHours: 9.0,
    campaignTargets: {
      phase: 4,
      movements: 120,
      passengers: 7500,
      reputation: 78,
      cash: 2200000,
    },
  },
  puerto_metropoli: {
    id: 'puerto_metropoli',
    icao: 'LEPM',
    biome: 'megacity',
    startingCash: 680000,
    landCostMultiplier: 2.1,
    noiseFineMultiplier: 2.4,
    nightCurfewStrict: true,
    baseTempC: 19,
    tempSwingC: 6,
    baseWindKt: 10,
    crosswindChance: 0.22,
    snowChance: 0.04,
    rainChance: 0.28,
    fogChance: 0.24,
    seasonalityAmplitude: 0.18,
    elevationM: 8,
    rivalName: 'Metrópoli Sur Internacional',
    rivalIcao: 'LEMS',
    rivalAggression: 0.9,
    initialWeather: 'partly_cloudy',
    initialTimeHours: 8.5,
    campaignTargets: {
      phase: 5,
      movements: 200,
      passengers: 18000,
      reputation: 84,
      cash: 4000000,
    },
  },
};

export const SCENARIO_ORDER: ScenarioId[] = [
  'valcumbres',
  'isla_brisa',
  'solis_mesa',
  'fjordvik',
  'puerto_metropoli',
];

export function createCampaignObjectives(scenarioId: ScenarioId): CampaignObjective[] {
  const target = SCENARIO_SPECS[scenarioId].campaignTargets;
  return [
    { id: 'phase', labelKey: 'obj.phase', current: 1, target: target.phase, completed: false },
    { id: 'movements', labelKey: 'obj.movements', current: 0, target: target.movements, completed: false },
    { id: 'passengers', labelKey: 'obj.passengers', current: 0, target: target.passengers, completed: false },
    { id: 'reputation', labelKey: 'obj.reputation', current: 55, target: target.reputation, completed: false },
    { id: 'cash', labelKey: 'obj.cash', current: 0, target: target.cash, completed: false },
  ];
}
