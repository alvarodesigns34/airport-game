import type { WeatherState, WeatherType } from '../core/types';
import type { ScenarioSpec } from '../data/scenarios';
import type { DeterministicRng } from '../core/rng';

export function createInitialWeather(scenario: ScenarioSpec): WeatherState {
  const initial = scenario.initialWeather;
  const isRain = initial === 'rain' || initial === 'storm';
  const isSnow = initial === 'snow';
  return {
    type: initial,
    windDirDeg: scenario.biome === 'mountain' ? 145 : 90,
    windSpeedKt: scenario.baseWindKt,
    gustKt: scenario.baseWindKt + 4,
    visibilityM: initial === 'fog' ? 280 : isSnow ? 1800 : isRain ? 3200 : 10000,
    precipitation: isRain ? 0.7 : isSnow ? 0.65 : 0,
    cloudCover: initial === 'clear' ? 0.14 : initial === 'partly_cloudy' ? 0.42 : 0.85,
    temperatureC: scenario.baseTempC,
    snowAccumulation: isSnow ? 0.35 : 0,
    runwayWetness: isRain ? 0.68 : isSnow ? 0.3 : 0,
    lightningFlash: 0,
    pressureHpa: 1014,
    seasonDay: scenario.biome === 'island' ? 160 : 90,
    seasonMultiplier: 1.0,
    forecastNext: 'partly_cloudy',
    forecastEtaMin: 45,
  };
}

function targetParamsForWeather(type: WeatherType): {
  precip: number;
  cloud: number;
  vis: number;
  windBoost: number;
} {
  switch (type) {
    case 'clear':
      return { precip: 0, cloud: 0.12, vis: 10000, windBoost: 0 };
    case 'partly_cloudy':
      return { precip: 0, cloud: 0.42, vis: 9500, windBoost: 2 };
    case 'overcast':
      return { precip: 0.02, cloud: 0.82, vis: 6500, windBoost: 5 };
    case 'rain':
      return { precip: 0.72, cloud: 0.9, vis: 2600, windBoost: 9 };
    case 'storm':
      return { precip: 0.96, cloud: 0.98, vis: 1400, windBoost: 19 };
    case 'fog':
      return { precip: 0.05, cloud: 0.75, vis: 240, windBoost: -4 };
    case 'snow':
      return { precip: 0.78, cloud: 0.92, vis: 1500, windBoost: 11 };
  }
}

export function stepWeather(
  weather: WeatherState,
  scenario: ScenarioSpec,
  timeOfDayHours: number,
  dt: number,
  rng: DeterministicRng,
  weatherOverride: WeatherType | null,
  activeSnowplows: number,
): { windShiftedSignificantly: boolean } {
  let windShiftedSignificantly = false;

  if (weatherOverride) {
    weather.type = weatherOverride;
  } else {
    weather.forecastEtaMin -= dt * 0.45;
    if (weather.forecastEtaMin <= 0) {
      weather.type = weather.forecastNext;
      weather.forecastNext = pickNextWeather(scenario, rng);
      weather.forecastEtaMin = rng.range(32, 75);

      // Potential wind direction shift when weather front arrives
      if (rng.chance(0.32 + scenario.crosswindChance * 0.4)) {
        const delta = rng.chance(0.45) ? 180 : rng.range(-70, 70);
        weather.windDirDeg = (weather.windDirDeg + delta + 360) % 360;
        if (Math.abs(delta) >= 120) {
          windShiftedSignificantly = true;
        }
      }
    }
  }

  const target = targetParamsForWeather(weather.type);
  const lerp = Math.min(1, dt * 0.22);

  weather.precipitation += (target.precip - weather.precipitation) * lerp;
  weather.cloudCover += (target.cloud - weather.cloudCover) * lerp;
  weather.visibilityM += (target.vis - weather.visibilityM) * lerp;

  // Diurnal temperature cycle (warmest at 15:00, coolest at 04:00)
  const diurnal = Math.sin(((timeOfDayHours - 9) / 24) * Math.PI * 2);
  const seasonalCos = Math.cos(((weather.seasonDay - 190) / 365) * Math.PI * 2);
  const targetTemp =
    scenario.baseTempC +
    diurnal * scenario.tempSwingC * 0.55 +
    seasonalCos * (scenario.biome === 'nordic' ? 5 : 4) -
    (weather.type === 'snow' ? 4 : weather.type === 'rain' ? 2 : 0);
  weather.temperatureC += (targetTemp - weather.temperatureC) * Math.min(1, dt * 0.15);

  // Wind speed & gusts
  const targetWind = Math.max(2, scenario.baseWindKt + target.windBoost + Math.sin(weather.seasonDay * 0.3) * 2);
  weather.windSpeedKt += (targetWind - weather.windSpeedKt) * lerp;
  weather.gustKt = weather.windSpeedKt + (weather.type === 'storm' ? 14 : scenario.crosswindChance * 10);

  // Runway wetness & snow accumulation dynamics
  if (weather.type === 'rain' || weather.type === 'storm') {
    weather.runwayWetness = Math.min(1, weather.runwayWetness + dt * 0.045 * weather.precipitation);
  } else if (weather.type === 'snow') {
    weather.runwayWetness = Math.min(0.55, weather.runwayWetness + dt * 0.015);
  } else {
    const dryRate = weather.temperatureC > 25 ? 0.025 : 0.012;
    weather.runwayWetness = Math.max(0, weather.runwayWetness - dt * dryRate);
  }

  if (weather.type === 'snow') {
    const accumRate = 0.016 * weather.precipitation;
    const clearRate = activeSnowplows * 0.011;
    weather.snowAccumulation = Math.max(0, Math.min(1, weather.snowAccumulation + (accumRate - clearRate) * dt));
  } else {
    const meltRate = (weather.temperatureC > 2 ? 0.018 : 0.004) + activeSnowplows * 0.018;
    weather.snowAccumulation = Math.max(0, weather.snowAccumulation - meltRate * dt);
  }

  // Lightning pulse in storms
  if (weather.type === 'storm' && rng.chance(dt * 0.16)) {
    weather.lightningFlash = 1.0;
  } else {
    weather.lightningFlash = Math.max(0, weather.lightningFlash - dt * 3.8);
  }

  // Seasonality multiplier (dramatic on Isla Brisa, subtle elsewhere)
  weather.seasonMultiplier = Math.max(
    0.45,
    1.0 + seasonalCos * scenario.seasonalityAmplitude,
  );

  return { windShiftedSignificantly };
}

function pickNextWeather(scenario: ScenarioSpec, rng: DeterministicRng): WeatherType {
  const r = rng.next();
  if (r < scenario.snowChance * 0.65) return 'snow';
  if (r < scenario.snowChance * 0.65 + scenario.fogChance * 0.55) return 'fog';
  if (r < scenario.snowChance * 0.65 + scenario.fogChance * 0.55 + scenario.rainChance * 0.7) {
    return rng.chance(0.28) ? 'storm' : 'rain';
  }
  if (r < 0.72) return 'partly_cloudy';
  if (r < 0.85) return 'overcast';
  return 'clear';
}
