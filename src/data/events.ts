import type { AirportPhase, SystemicEventType } from '../core/types';

export interface SystemicEventDefinition {
  type: SystemicEventType;
  minPhase: AirportPhase;
  severity: 'info' | 'warning' | 'critical';
  durationSec: number;
  titleKey: string;
  descKey: string;
  mitigationCost: number;
}

export const SYSTEMIC_EVENT_DEFS: Record<SystemicEventType, SystemicEventDefinition> = {
  weather_front: {
    type: 'weather_front',
    minPhase: 1,
    severity: 'info',
    durationSec: 180,
    titleKey: 'event.weather_front.title',
    descKey: 'event.weather_front.desc',
    mitigationCost: 0,
  },
  fog_bank: {
    type: 'fog_bank',
    minPhase: 2,
    severity: 'warning',
    durationSec: 150,
    titleKey: 'event.fog_bank.title',
    descKey: 'event.fog_bank.desc',
    mitigationCost: 8000,
  },
  thunderstorm: {
    type: 'thunderstorm',
    minPhase: 1,
    severity: 'warning',
    durationSec: 140,
    titleKey: 'event.thunderstorm.title',
    descKey: 'event.thunderstorm.desc',
    mitigationCost: 5000,
  },
  blizzard: {
    type: 'blizzard',
    minPhase: 1,
    severity: 'critical',
    durationSec: 210,
    titleKey: 'event.blizzard.title',
    descKey: 'event.blizzard.desc',
    mitigationCost: 12000,
  },
  wind_shift: {
    type: 'wind_shift',
    minPhase: 1,
    severity: 'warning',
    durationSec: 120,
    titleKey: 'event.wind_shift.title',
    descKey: 'event.wind_shift.desc',
    mitigationCost: 0,
  },
  medical_diversion: {
    type: 'medical_diversion',
    minPhase: 1,
    severity: 'critical',
    durationSec: 95,
    titleKey: 'event.medical_diversion.title',
    descKey: 'event.medical_diversion.desc',
    mitigationCost: 4500,
  },
  bird_strike: {
    type: 'bird_strike',
    minPhase: 1,
    severity: 'critical',
    durationSec: 90,
    titleKey: 'event.bird_strike.title',
    descKey: 'event.bird_strike.desc',
    mitigationCost: 6000,
  },
  engine_failure: {
    type: 'engine_failure',
    minPhase: 2,
    severity: 'critical',
    durationSec: 110,
    titleKey: 'event.engine_failure.title',
    descKey: 'event.engine_failure.desc',
    mitigationCost: 9000,
  },
  union_strike: {
    type: 'union_strike',
    minPhase: 3,
    severity: 'critical',
    durationSec: 220,
    titleKey: 'event.union_strike.title',
    descKey: 'event.union_strike.desc',
    mitigationCost: 28000,
  },
  regulator_inspection: {
    type: 'regulator_inspection',
    minPhase: 2,
    severity: 'warning',
    durationSec: 130,
    titleKey: 'event.regulator_inspection.title',
    descKey: 'event.regulator_inspection.desc',
    mitigationCost: 10000,
  },
  major_event_surge: {
    type: 'major_event_surge',
    minPhase: 1,
    severity: 'info',
    durationSec: 260,
    titleKey: 'event.major_event_surge.title',
    descKey: 'event.major_event_surge.desc',
    mitigationCost: 0,
  },
  fuel_crisis: {
    type: 'fuel_crisis',
    minPhase: 2,
    severity: 'warning',
    durationSec: 240,
    titleKey: 'event.fuel_crisis.title',
    descKey: 'event.fuel_crisis.desc',
    mitigationCost: 15000,
  },
  airline_bankruptcy: {
    type: 'airline_bankruptcy',
    minPhase: 3,
    severity: 'warning',
    durationSec: 160,
    titleKey: 'event.airline_bankruptcy.title',
    descKey: 'event.airline_bankruptcy.desc',
    mitigationCost: 0,
  },
  power_outage: {
    type: 'power_outage',
    minPhase: 2,
    severity: 'critical',
    durationSec: 135,
    titleKey: 'event.power_outage.title',
    descKey: 'event.power_outage.desc',
    mitigationCost: 14000,
  },
  baggage_failure: {
    type: 'baggage_failure',
    minPhase: 2,
    severity: 'warning',
    durationSec: 120,
    titleKey: 'event.baggage_failure.title',
    descKey: 'event.baggage_failure.desc',
    mitigationCost: 7500,
  },
};
