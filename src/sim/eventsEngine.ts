import type {
  ActiveEvent,
  AircraftEntity,
  AirlineContract,
  AirportPhase,
  BuildingEntity,
  EconomyState,
  RadioMessage,
  SystemicEventType,
  WeatherState,
} from '../core/types';
import { SYSTEMIC_EVENT_DEFS } from '../data/events';
import type { DeterministicRng } from '../core/rng';
import type { ScenarioSpec } from '../data/scenarios';

let eventSeq = 1;

export function spawnSystemicEvent(
  type: SystemicEventType,
  impactSummary: string,
): ActiveEvent {
  const def = SYSTEMIC_EVENT_DEFS[type];
  return {
    id: `evt_${eventSeq++}`,
    type,
    severity: def.severity,
    titleKey: def.titleKey,
    descKey: def.descKey,
    remainingSec: def.durationSec,
    totalSec: def.durationSec,
    resolved: false,
    impactSummary,
  };
}

export interface EventTickContext {
  phase: AirportPhase;
  scenario: ScenarioSpec;
  weather: WeatherState;
  economy: EconomyState;
  buildings: BuildingEntity[];
  aircraft: AircraftEntity[];
  contracts: AirlineContract[];
  activeEvents: ActiveEvent[];
  simTimeSec: number;
  dt: number;
  rng: DeterministicRng;
  pushRadio: (msg: Omit<RadioMessage, 'id' | 'timeText' | 'timestampSec'>) => void;
}

/**
 * Evaluates causal systemic conditions and ticks active events.
 * Every event stems from readable operational/environmental causes, never arbitrary noise.
 */
export function stepSystemicEvents(ctx: EventTickContext): {
  demandMultiplier: number;
  baggageWorking: boolean;
  strikeActive: boolean;
  emergencyAircraftTriggered: boolean;
} {
  let demandMultiplier = 1.0;
  let baggageWorking = true;
  let strikeActive = false;
  let emergencyAircraftTriggered = false;

  // Tick existing active events
  for (const evt of ctx.activeEvents) {
    if (evt.resolved) continue;
    evt.remainingSec -= ctx.dt;
    if (evt.remainingSec <= 0) {
      evt.resolved = true;
      if (evt.type === 'fuel_crisis') {
        ctx.economy.fuelPriceIndex = 1.0;
      }
      if (evt.type === 'power_outage') {
        ctx.economy.powerOutageActive = false;
      }
      continue;
    }

    switch (evt.type) {
      case 'major_event_surge':
        demandMultiplier *= 1.75;
        break;
      case 'baggage_failure':
        baggageWorking = false;
        break;
      case 'union_strike':
        strikeActive = true;
        break;
      case 'fuel_crisis':
        ctx.economy.fuelPriceIndex = ctx.economy.safEnabled ? 1.25 : 1.65;
        break;
      case 'power_outage': {
        const hasBackup = ctx.buildings.some((b) => b.type === 'backup_generator' && b.active);
        const solarCovers = ctx.economy.solarOutputKw >= ctx.economy.powerDemandKw * 0.7;
        ctx.economy.powerOutageActive = !(hasBackup || solarCovers);
        break;
      }
      default:
        break;
    }
  }

  // Prune resolved events
  for (let i = ctx.activeEvents.length - 1; i >= 0; i--) {
    if (ctx.activeEvents[i]!.resolved) {
      ctx.activeEvents.splice(i, 1);
    }
  }

  const hasEvent = (t: SystemicEventType) => ctx.activeEvents.some((e) => e.type === t && !e.resolved);

  // 1. Weather-driven causal events
  if (ctx.weather.type === 'fog' && ctx.phase >= 2 && !hasEvent('fog_bank')) {
    ctx.activeEvents.push(spawnSystemicEvent('fog_bank', 'VIS < 300 m (CAT III)'));
    ctx.pushRadio({
      sender: 'ATIS',
      callsign: 'INFO',
      textEs: 'ATIS: Banco de niebla densa sobre el aeródromo. Visibilidad reducida, operaciones CAT III requeridas.',
      textEn: 'ATIS: Dense fog bank over airfield. Low visibility; CAT III procedures required.',
      priority: 'caution',
    });
  }
  if (ctx.weather.type === 'storm' && !hasEvent('thunderstorm')) {
    ctx.activeEvents.push(spawnSystemicEvent('thunderstorm', 'Lightning / Ramp Slowdown'));
    ctx.pushRadio({
      sender: 'METEO',
      callsign: 'WARN',
      textEs: 'Aviso tormenta eléctrica en aproximación. Precaución en plataforma.',
      textEn: 'Electrical storm warning on approach. Ramp operations slowed.',
      priority: 'caution',
    });
  }
  if (ctx.weather.type === 'snow' && ctx.weather.snowAccumulation > 0.35 && !hasEvent('blizzard')) {
    ctx.activeEvents.push(spawnSystemicEvent('blizzard', 'Runway Snow / De-Icing Required'));
    ctx.pushRadio({
      sender: 'OPS',
      callsign: 'SNOW',
      textEs: 'Acumulación de nieve en pista. Quitanieves y deshielo obligatorios.',
      textEn: 'Runway snow accumulation detected. Snowplows and de-icing required.',
      priority: 'caution',
    });
  }

  // 2. Union strike caused directly by low union morale (< 42)
  if (ctx.phase >= 3 && ctx.economy.unionMorale < 42 && !hasEvent('union_strike') && ctx.rng.chance(ctx.dt * 0.012)) {
    ctx.activeEvents.push(spawnSystemicEvent('union_strike', 'Turnaround -40% / Morale Critical'));
    ctx.pushRadio({
      sender: 'OPS',
      callsign: 'UNION',
      textEs: 'Sindicato convoca paros parciales por salarios y fatiga. Negocia para restaurar el servicio.',
      textEn: 'Staff union announces partial strike over wages and fatigue. Negotiate to restore full ops.',
      priority: 'emergency',
    });
  }

  // 3. Periodic systemic events (limited to max 3 concurrent so player can read & react)
  if (ctx.activeEvents.length < 3 && ctx.simTimeSec > 45 && ctx.rng.chance(ctx.dt * 0.0045)) {
    const roll = ctx.rng.next();
    if (roll < 0.22) {
      // In-flight emergency on an approaching aircraft
      const approaching = ctx.aircraft.find((a) => a.state === 'approaching' && a.emergency === 'none');
      if (approaching) {
        const kinds: Array<{ ac: AircraftEntity['emergency']; evt: SystemicEventType }> = [
          { ac: 'medical', evt: 'medical_diversion' },
          { ac: 'bird_strike', evt: 'bird_strike' },
          ...(ctx.phase >= 2 ? [{ ac: 'engine_failure' as const, evt: 'engine_failure' as const }] : []),
        ];
        const chosen = ctx.rng.pick(kinds);
        if (!hasEvent(chosen.evt)) {
          approaching.emergency = chosen.ac;
          emergencyAircraftTriggered = true;
          ctx.activeEvents.push(spawnSystemicEvent(chosen.evt, `${approaching.callsign} PAN-PAN`));
          ctx.pushRadio({
            sender: approaching.callsign,
            callsign: approaching.callsign,
            textEs: `PAN-PAN, ${approaching.callsign} declara emergencia (${chosen.ac.replace('_', ' ')}). Solicita prioridad inmediata de aterrizaje.`,
            textEn: `PAN-PAN, ${approaching.callsign} declaring ${chosen.ac.replace('_', ' ')} emergency. Requesting immediate priority landing.`,
            priority: 'emergency',
          });
        }
      }
    } else if (roll < 0.38 && !hasEvent('major_event_surge')) {
      ctx.activeEvents.push(spawnSystemicEvent('major_event_surge', '+75% Demand Surge'));
    } else if (roll < 0.52 && ctx.phase >= 2 && !hasEvent('regulator_inspection')) {
      ctx.activeEvents.push(spawnSystemicEvent('regulator_inspection', 'Safety & Noise Audit'));
    } else if (roll < 0.66 && ctx.phase >= 2 && !hasEvent('fuel_crisis')) {
      ctx.activeEvents.push(spawnSystemicEvent('fuel_crisis', 'Fuel +65%'));
    } else if (roll < 0.80 && ctx.phase >= 2 && !hasEvent('power_outage')) {
      ctx.activeEvents.push(spawnSystemicEvent('power_outage', 'External Grid Down'));
    } else if (roll < 0.92 && ctx.phase >= 2 && !hasEvent('baggage_failure')) {
      ctx.activeEvents.push(spawnSystemicEvent('baggage_failure', 'Baggage Belts Slowed'));
    } else if (ctx.phase >= 3 && !hasEvent('airline_bankruptcy')) {
      const candidate = ctx.contracts.find((c) => c.active && !c.bankrupt && c.satisfaction < 45 && ctx.contracts.filter((x) => x.active).length > 2);
      if (candidate) {
        candidate.active = false;
        candidate.bankrupt = true;
        ctx.activeEvents.push(spawnSystemicEvent('airline_bankruptcy', `${candidate.airlineId} Ceased Ops`));
      }
    }
  }

  return { demandMultiplier, baggageWorking, strikeActive, emergencyAircraftTriggered };
}
