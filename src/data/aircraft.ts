import type { AircraftFamilyId, AirportPhase } from '../core/types';

export interface AircraftSpec {
  id: AircraftFamilyId;
  code: string;
  name: string;
  manufacturer: string;
  unlockPhase: AirportPhase;
  standClass: 'small' | 'medium' | 'large' | 'cargo';
  wingspanM: number;
  lengthM: number;
  heightM: number;
  /** Visual scale multiplier relative to world meters (world uses 1 unit = 1 meter) */
  minRunwayM: number;
  needsReinforcedRunway: boolean;
  maxPassengers: number;
  maxCargoTonnes: number;
  mtowTonnes: number;
  approachSpeedMs: number;
  taxiSpeedMs: number;
  takeoffSpeedMs: number;
  baseLandingFee: number;
  baseTurnaroundSec: number;
  noiseDb: number;
  engineType: 'piston_prop' | 'turboprop' | 'twin_jet' | 'rear_jet' | 'quad_jet';
  doubleDeck: boolean;
  isCargo: boolean;
}

export const AIRCRAFT_SPECS: Record<AircraftFamilyId, AircraftSpec> = {
  light_prop: {
    id: 'light_prop',
    code: 'VA40',
    name: 'VA-40 Alondra',
    manufacturer: 'Valen Aero',
    unlockPhase: 1,
    standClass: 'small',
    wingspanM: 11.2,
    lengthM: 8.4,
    heightM: 2.8,
    minRunwayM: 600,
    needsReinforcedRunway: false,
    maxPassengers: 4,
    maxCargoTonnes: 0.2,
    mtowTonnes: 1.2,
    approachSpeedMs: 34,
    taxiSpeedMs: 8.5,
    takeoffSpeedMs: 36,
    baseLandingFee: 220,
    baseTurnaroundSec: 26,
    noiseDb: 64,
    engineType: 'piston_prop',
    doubleDeck: false,
    isCargo: false,
  },
  regional_turboprop: {
    id: 'regional_turboprop',
    code: 'N72B',
    name: 'N-72 Borealis',
    manufacturer: 'Nordvik',
    unlockPhase: 1,
    standClass: 'small',
    wingspanM: 27.0,
    lengthM: 27.2,
    heightM: 7.6,
    minRunwayM: 900,
    needsReinforcedRunway: false,
    maxPassengers: 72,
    maxCargoTonnes: 2.0,
    mtowTonnes: 23,
    approachSpeedMs: 54,
    taxiSpeedMs: 9.5,
    takeoffSpeedMs: 58,
    baseLandingFee: 680,
    baseTurnaroundSec: 36,
    noiseDb: 74,
    engineType: 'turboprop',
    doubleDeck: false,
    isCargo: false,
  },
  private_jet: {
    id: 'private_jet',
    code: 'V650',
    name: 'V-650 Sovereign',
    manufacturer: 'Vespera',
    unlockPhase: 2,
    standClass: 'small',
    wingspanM: 20.4,
    lengthM: 21.0,
    heightM: 6.2,
    minRunwayM: 1200,
    needsReinforcedRunway: false,
    maxPassengers: 14,
    maxCargoTonnes: 0.5,
    mtowTonnes: 28,
    approachSpeedMs: 64,
    taxiSpeedMs: 10.5,
    takeoffSpeedMs: 68,
    baseLandingFee: 1450,
    baseTurnaroundSec: 32,
    noiseDb: 76,
    engineType: 'rear_jet',
    doubleDeck: false,
    isCargo: false,
  },
  regional_jet: {
    id: 'regional_jet',
    code: 'C190',
    name: 'C-190 Ventus',
    manufacturer: 'Caelum Aerospace',
    unlockPhase: 2,
    standClass: 'medium',
    wingspanM: 28.7,
    lengthM: 36.2,
    heightM: 10.5,
    minRunwayM: 1450,
    needsReinforcedRunway: false,
    maxPassengers: 98,
    maxCargoTonnes: 3.5,
    mtowTonnes: 51,
    approachSpeedMs: 66,
    taxiSpeedMs: 10.0,
    takeoffSpeedMs: 70,
    baseLandingFee: 1200,
    baseTurnaroundSec: 44,
    noiseDb: 81,
    engineType: 'twin_jet',
    doubleDeck: false,
    isCargo: false,
  },
  narrowbody: {
    id: 'narrowbody',
    code: 'A225',
    name: 'A-225 Meridian',
    manufacturer: 'Aurelia Aviation',
    unlockPhase: 3,
    standClass: 'medium',
    wingspanM: 35.8,
    lengthM: 37.6,
    heightM: 11.8,
    minRunwayM: 1750,
    needsReinforcedRunway: false,
    maxPassengers: 186,
    maxCargoTonnes: 7.5,
    mtowTonnes: 78,
    approachSpeedMs: 70,
    taxiSpeedMs: 10.0,
    takeoffSpeedMs: 75,
    baseLandingFee: 2150,
    baseTurnaroundSec: 52,
    noiseDb: 85,
    engineType: 'twin_jet',
    doubleDeck: false,
    isCargo: false,
  },
  widebody: {
    id: 'widebody',
    code: 'A780',
    name: 'A-780 Stratos',
    manufacturer: 'Aurelia Aviation',
    unlockPhase: 4,
    standClass: 'large',
    wingspanM: 60.1,
    lengthM: 63.0,
    heightM: 17.0,
    minRunwayM: 2500,
    needsReinforcedRunway: true,
    maxPassengers: 310,
    maxCargoTonnes: 22.0,
    mtowTonnes: 254,
    approachSpeedMs: 74,
    taxiSpeedMs: 9.0,
    takeoffSpeedMs: 82,
    baseLandingFee: 4600,
    baseTurnaroundSec: 74,
    noiseDb: 91,
    engineType: 'twin_jet',
    doubleDeck: false,
    isCargo: false,
  },
  freighter: {
    id: 'freighter',
    code: 'K74F',
    name: 'K-74F Atlas',
    manufacturer: 'Kestrel Heavy',
    unlockPhase: 4,
    standClass: 'cargo',
    wingspanM: 64.4,
    lengthM: 70.6,
    heightM: 19.4,
    minRunwayM: 2650,
    needsReinforcedRunway: true,
    maxPassengers: 0,
    maxCargoTonnes: 110.0,
    mtowTonnes: 412,
    approachSpeedMs: 76,
    taxiSpeedMs: 8.5,
    takeoffSpeedMs: 84,
    baseLandingFee: 5400,
    baseTurnaroundSec: 82,
    noiseDb: 96,
    engineType: 'quad_jet',
    doubleDeck: false,
    isCargo: true,
  },
  double_decker: {
    id: 'double_decker',
    code: 'S880',
    name: 'S-880 Colossus',
    manufacturer: 'Sovereign Aero',
    unlockPhase: 5,
    standClass: 'large',
    wingspanM: 79.8,
    lengthM: 72.7,
    heightM: 24.1,
    minRunwayM: 2950,
    needsReinforcedRunway: true,
    maxPassengers: 540,
    maxCargoTonnes: 28.0,
    mtowTonnes: 575,
    approachSpeedMs: 73,
    taxiSpeedMs: 8.2,
    takeoffSpeedMs: 81,
    baseLandingFee: 8200,
    baseTurnaroundSec: 96,
    noiseDb: 94,
    engineType: 'quad_jet',
    doubleDeck: true,
    isCargo: false,
  },
};

export const AIRCRAFT_LIST: AircraftSpec[] = Object.values(AIRCRAFT_SPECS);

/**
 * Computes effective required runway length accounting for high desert heat (density altitude) and wet/snowy pavement.
 */
export function computeEffectiveMinRunway(
  spec: AircraftSpec,
  temperatureC: number,
  wetness: number,
  snowDepth: number,
): number {
  const heatFactor = temperatureC > 25 ? 1 + (temperatureC - 25) * 0.014 : 1;
  const surfaceFactor = 1 + wetness * 0.08 + snowDepth * 0.22;
  return Math.round(spec.minRunwayM * heatFactor * surfaceFactor);
}
