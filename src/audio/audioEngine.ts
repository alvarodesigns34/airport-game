import type {
  AircraftEntity,
  AudioSettings,
  RadioMessage,
  SimSnapshot,
  Vec3,
  WeatherState,
} from '../core/types';
import { AIRCRAFT_SPECS } from '../data/aircraft';

export interface AudioFrameInput {
  cameraPos: Vec3;
  cameraForward: Vec3;
  cameraUp: Vec3;
  aircraft: AircraftEntity[];
  weather: WeatherState;
  passengersInTerminal: number;
  tension01: number; // 0..1 driven by traffic load & emergencies
  dt: number;
}

/**
 * Procedural 3D Spatialized Web Audio Engine for AIRSIDE ARCHITECT.
 *
 * Lazily initializes on first user gesture and fails gracefully in headless/automated browsers.
 * Provides:
 * - 3D HRTF-spatialized jet turbine spool/roar and propeller hum locked to nearest active aircraft
 * - Terminal murmur ambience + distant airport PA chime
 * - Dynamic weather audio bed (rain, wind gust resonator, procedural thunder clap)
 * - VHF ATC radio squelch & bandpass chime on incoming RadioMessage events
 * - Adaptive minimalist C-minor / Eb-major Rhodes & pad score that responds to traffic tension
 * - Dedicated master / SFX / radio / music gain buses and UI feedback cues
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private initialized = false;
  private disposed = false;

  private settings: AudioSettings = {
    masterVolume: 0.75,
    sfxVolume: 0.8,
    radioVolume: 0.85,
    musicVolume: 0.5,
    muted: false,
    subtitlesEnabled: true,
  };

  // Gain Buses
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private radioGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  // Spatialized Jet Engine Rig
  private jetPanner: PannerNode | null = null;
  private jetGain: GainNode | null = null;
  private jetRoarFilter: BiquadFilterNode | null = null;
  private jetWhineOscA: OscillatorNode | null = null;
  private jetWhineOscB: OscillatorNode | null = null;
  private jetWhineGain: GainNode | null = null;

  // Spatialized Propeller Engine Rig
  private propPanner: PannerNode | null = null;
  private propGain: GainNode | null = null;
  private propOscA: OscillatorNode | null = null;
  private propOscB: OscillatorNode | null = null;
  private propFilter: BiquadFilterNode | null = null;

  // Weather Bed (Rain + Wind)
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;

  // Terminal Ambience Bed
  private terminalGain: GainNode | null = null;

  // Adaptive Ambient Score Bus
  private musicFilter: BiquadFilterNode | null = null;
  private padOscs: OscillatorNode[] = [];
  private padGain: GainNode | null = null;

  // Noise Buffers (shared)
  private whiteNoiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;

  // Runtime state trackers
  private lastLightningFlash = 0;
  private paChimeCooldown = 14;
  private musicStepTimer = 0;
  private musicStepIndex = 0;
  private chordIndex = 0;
  private seenRadioIds = new Set<string>();
  private windGustPhase = 0;

  // C minor / Eb major tasteful harmonic palette (Hz)
  private static readonly CHORDS: ReadonlyArray<readonly number[]> = [
    [130.81, 155.56, 196.0, 233.08, 293.66], // Cm9 (C3, Eb3, G3, Bb3, D4)
    [103.83, 155.56, 196.0, 246.94, 311.13], // Abmaj9-ish voicing (Ab2, Eb3, G3, C4->B3/C4)
    [155.56, 196.0, 233.08, 293.66, 349.23], // EbMaj9 (Eb3, G3, Bb3, D4, F4)
    [174.61, 207.65, 261.63, 311.13, 392.0], // Fm11 (F3, Ab3, C4, Eb4, G4)
  ];

  // Rhodes arpeggio scale tones in C Dorian / Eb Major
  private static readonly PULSE_NOTES: ReadonlyArray<number> = [
    261.63, 293.66, 311.13, 392.0, 466.16, 523.25, 392.0, 311.13,
  ];

  /**
   * Call on first pointerdown / keydown user gesture to unlock Web Audio safely.
   */
  public unlock(): void {
    if (this.disposed) return;
    if (!this.initialized) {
      this.initAudioGraph();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Ignore autoplay policy rejection until next gesture
      });
    }
  }

  public isReady(): boolean {
    return this.initialized && this.ctx !== null && !this.disposed;
  }

  public applySettings(settings: AudioSettings): void {
    this.settings = { ...settings };
    this.syncBusVolumes();
  }

  private initAudioGraph(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Master + submix buses
      this.masterGain = ctx.createGain();
      this.sfxGain = ctx.createGain();
      this.radioGain = ctx.createGain();
      this.musicGain = ctx.createGain();

      // Gentle master limiter/compressor prevents clipping during storms + jet takeoffs
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.008;
      compressor.release.value = 0.18;

      this.sfxGain.connect(this.masterGain);
      this.radioGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      // Generate reusable procedural white & pink noise buffers
      this.whiteNoiseBuf = this.createNoiseBuffer(ctx, 3.0, false);
      this.pinkNoiseBuf = this.createNoiseBuffer(ctx, 4.0, true);

      this.buildJetRig(ctx);
      this.buildPropRig(ctx);
      this.buildWeatherRig(ctx);
      this.buildTerminalAmbience(ctx);
      this.buildAdaptiveMusicBed(ctx);

      this.initialized = true;
      this.syncBusVolumes();
    } catch {
      // Headless or audio-restricted browser environment: stay gracefully silent
      this.ctx = null;
      this.initialized = false;
    }
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number, pink: boolean): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    if (!pink) {
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      return buffer;
    }

    // Paul Kellet's pink noise filter approximation
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  private createSpatialPanner(ctx: AudioContext, refDist: number, maxDist: number): PannerNode {
    const p = ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = refDist;
    p.maxDistance = maxDist;
    p.rolloffFactor = 1.15;
    return p;
  }

  private buildJetRig(ctx: AudioContext): void {
    if (!this.sfxGain || !this.pinkNoiseBuf) return;

    const panner = this.createSpatialPanner(ctx, 55, 950);
    const masterJetGain = ctx.createGain();
    masterJetGain.gain.value = 0.0001;

    // Broadband jet exhaust roar (filtered pink noise)
    const roarSrc = ctx.createBufferSource();
    roarSrc.buffer = this.pinkNoiseBuf;
    roarSrc.loop = true;

    const roarFilter = ctx.createBiquadFilter();
    roarFilter.type = 'lowpass';
    roarFilter.frequency.value = 260;
    roarFilter.Q.value = 1.2;

    roarSrc.connect(roarFilter);
    roarFilter.connect(masterJetGain);
    roarSrc.start();

    // High-bypass turbofan N1 harmonic whine
    const whineGain = ctx.createGain();
    whineGain.gain.value = 0.06;

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 210;

    const oscB = ctx.createOscillator();
    oscB.type = 'sine';
    oscB.frequency.value = 425;

    const whineBand = ctx.createBiquadFilter();
    whineBand.type = 'bandpass';
    whineBand.frequency.value = 780;
    whineBand.Q.value = 3.2;

    oscA.connect(whineBand);
    oscB.connect(whineBand);
    whineBand.connect(whineGain);
    whineGain.connect(masterJetGain);
    oscA.start();
    oscB.start();

    masterJetGain.connect(panner);
    panner.connect(this.sfxGain);

    this.jetPanner = panner;
    this.jetGain = masterJetGain;
    this.jetRoarFilter = roarFilter;
    this.jetWhineOscA = oscA;
    this.jetWhineOscB = oscB;
    this.jetWhineGain = whineGain;
  }

  private buildPropRig(ctx: AudioContext): void {
    if (!this.sfxGain) return;

    const panner = this.createSpatialPanner(ctx, 40, 700);
    const propGain = ctx.createGain();
    propGain.gain.value = 0.0001;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 220;
    filter.Q.value = 2.1;

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 68;

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.value = 136;

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(propGain);
    propGain.connect(panner);
    panner.connect(this.sfxGain);

    oscA.start();
    oscB.start();

    this.propPanner = panner;
    this.propGain = propGain;
    this.propOscA = oscA;
    this.propOscB = oscB;
    this.propFilter = filter;
  }

  private buildWeatherRig(ctx: AudioContext): void {
    if (!this.sfxGain || !this.whiteNoiseBuf || !this.pinkNoiseBuf) return;

    // Rain shimmer & patter bed
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = this.whiteNoiseBuf;
    rainSrc.loop = true;

    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1850;
    rainFilter.Q.value = 0.65;

    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.0001;

    rainSrc.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(this.sfxGain);
    rainSrc.start();

    // Wind gust resonator bed
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.pinkNoiseBuf;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 2.8;

    const windGain = ctx.createGain();
    windGain.gain.value = 0.0001;

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.sfxGain);
    windSrc.start();

    this.rainGain = rainGain;
    this.rainFilter = rainFilter;
    this.windGain = windGain;
    this.windFilter = windFilter;
  }

  private buildTerminalAmbience(ctx: AudioContext): void {
    if (!this.sfxGain || !this.pinkNoiseBuf) return;

    const murmurSrc = ctx.createBufferSource();
    murmurSrc.buffer = this.pinkNoiseBuf;
    murmurSrc.loop = true;

    const murmurFilter = ctx.createBiquadFilter();
    murmurFilter.type = 'bandpass';
    murmurFilter.frequency.value = 520;
    murmurFilter.Q.value = 1.1;

    const terminalGain = ctx.createGain();
    terminalGain.gain.value = 0.0001;

    murmurSrc.connect(murmurFilter);
    murmurFilter.connect(terminalGain);
    terminalGain.connect(this.sfxGain);
    murmurSrc.start();

    this.terminalGain = terminalGain;
  }

  private buildAdaptiveMusicBed(ctx: AudioContext): void {
    if (!this.musicGain) return;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 460;
    filter.Q.value = 0.8;

    const padGain = ctx.createGain();
    padGain.gain.value = 0.085;

    const initialChord = AudioEngine.CHORDS[0]!;
    this.padOscs = [];
    for (let i = 0; i < 4; i++) {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.value = initialChord[i] ?? 130.81;
      osc.detune.value = (i - 1.5) * 4.5;
      osc.connect(padGain);
      osc.start();
      this.padOscs.push(osc);
    }

    padGain.connect(filter);
    filter.connect(this.musicGain);

    this.musicFilter = filter;
    this.padGain = padGain;
  }

  private syncBusVolumes(): void {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.radioGain || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const master = this.settings.muted ? 0 : Math.max(0, Math.min(1, this.settings.masterVolume));
    this.masterGain.gain.setTargetAtTime(master, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(Math.max(0, Math.min(1, this.settings.sfxVolume)), now, 0.04);
    this.radioGain.gain.setTargetAtTime(Math.max(0, Math.min(1, this.settings.radioVolume)), now, 0.04);
    this.musicGain.gain.setTargetAtTime(Math.max(0, Math.min(1, this.settings.musicVolume)) * 0.45, now, 0.08);
  }

  /**
   * Syncs Web Audio 3D AudioListener position & orientation with the active Three.js camera.
   */
  public updateListener(pos: Vec3, forward: Vec3, up: Vec3): void {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const now = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(pos.x, now, 0.03);
      l.positionY.setTargetAtTime(pos.y, now, 0.03);
      l.positionZ.setTargetAtTime(pos.z, now, 0.03);
      l.forwardX.setTargetAtTime(forward.x, now, 0.03);
      l.forwardY.setTargetAtTime(forward.y, now, 0.03);
      l.forwardZ.setTargetAtTime(forward.z, now, 0.03);
      l.upX.setTargetAtTime(up.x, now, 0.03);
      l.upY.setTargetAtTime(up.y, now, 0.03);
      l.upZ.setTargetAtTime(up.z, now, 0.03);
    } else if (typeof l.setPosition === 'function') {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }
  }

  /**
   * High-level convenience hook directly driven from a SimSnapshot each animation frame.
   */
  public updateFromSnapshot(
    snapshot: SimSnapshot,
    cameraPos: Vec3,
    cameraForward: Vec3,
    cameraUp: Vec3,
    dt: number,
  ): void {
    // Trigger VHF radio cues for newly arrived radio log messages
    if (snapshot.radioLog.length > 0) {
      const newest = snapshot.radioLog[snapshot.radioLog.length - 1];
      if (newest && !this.seenRadioIds.has(newest.id)) {
        this.seenRadioIds.add(newest.id);
        if (this.seenRadioIds.size > 200) {
          this.seenRadioIds.clear();
          this.seenRadioIds.add(newest.id);
        }
        this.playRadioCue(newest);
      }
    }

    const emergencyCount = snapshot.aircraft.filter((a) => a.emergency !== 'none').length;
    const tension = Math.min(
      1,
      snapshot.aircraft.length / 32 + emergencyCount * 0.4 + snapshot.activeEvents.length * 0.2,
    );

    this.update({
      cameraPos,
      cameraForward,
      cameraUp,
      aircraft: snapshot.aircraft,
      weather: snapshot.weather,
      passengersInTerminal: snapshot.passengers.totalInTerminal,
      tension01: tension,
      dt,
    });
  }

  /**
   * Per-frame audio spatialization, weather modulation, and adaptive score tick.
   */
  public update(input: AudioFrameInput): void {
    if (!this.ctx || !this.initialized || this.disposed) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const dt = Math.min(0.1, Math.max(0, input.dt));

    this.updateListener(input.cameraPos, input.cameraForward, input.cameraUp);

    // 1. Track nearest active jet & nearest active prop aircraft
    let nearestJet: AircraftEntity | null = null;
    let nearestJetDistSq = Infinity;
    let nearestProp: AircraftEntity | null = null;
    let nearestPropDistSq = Infinity;

    for (const ac of input.aircraft) {
      if (ac.engineRpm < 0.04) continue;
      const dx = ac.x - input.cameraPos.x;
      const dy = ac.y - input.cameraPos.y;
      const dz = ac.z - input.cameraPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      const spec = AIRCRAFT_SPECS[ac.familyId];
      if (spec.engineType === 'piston_prop' || spec.engineType === 'turboprop') {
        if (distSq < nearestPropDistSq) {
          nearestPropDistSq = distSq;
          nearestProp = ac;
        }
      } else if (distSq < nearestJetDistSq) {
        nearestJetDistSq = distSq;
        nearestJet = ac;
      }
    }

    // Modulate 3D Spatialized Jet Turbine
    if (
      this.jetPanner &&
      this.jetGain &&
      this.jetRoarFilter &&
      this.jetWhineOscA &&
      this.jetWhineOscB &&
      this.jetWhineGain
    ) {
      if (nearestJet && nearestJetDistSq < 950 * 950) {
        const rpm = Math.max(0.05, Math.min(1, nearestJet.engineRpm));
        const revBoost = nearestJet.reversers * 0.25;
        this.setPannerPos(this.jetPanner, nearestJet.x, nearestJet.y + 3, nearestJet.z, now);
        this.jetGain.gain.setTargetAtTime(0.06 + (rpm + revBoost) * 0.26, now, 0.08);
        this.jetRoarFilter.frequency.setTargetAtTime(180 + (rpm + revBoost) * 1450, now, 0.08);
        this.jetWhineOscA.frequency.setTargetAtTime(165 + rpm * 520, now, 0.08);
        this.jetWhineOscB.frequency.setTargetAtTime(340 + rpm * 1080, now, 0.08);
        this.jetWhineGain.gain.setTargetAtTime(0.03 + rpm * 0.12, now, 0.08);
      } else {
        this.jetGain.gain.setTargetAtTime(0.0001, now, 0.25);
      }
    }

    // Modulate 3D Spatialized Propeller Hum
    if (this.propPanner && this.propGain && this.propOscA && this.propOscB && this.propFilter) {
      if (nearestProp && nearestPropDistSq < 700 * 700) {
        const rpm = Math.max(0.05, Math.min(1, nearestProp.engineRpm));
        this.setPannerPos(this.propPanner, nearestProp.x, nearestProp.y + 2, nearestProp.z, now);
        this.propGain.gain.setTargetAtTime(0.04 + rpm * 0.14, now, 0.08);
        this.propOscA.frequency.setTargetAtTime(48 + rpm * 82, now, 0.08);
        this.propOscB.frequency.setTargetAtTime(96 + rpm * 164, now, 0.08);
        this.propFilter.frequency.setTargetAtTime(140 + rpm * 460, now, 0.08);
      } else {
        this.propGain.gain.setTargetAtTime(0.0001, now, 0.25);
      }
    }

    // 2. Dynamic Weather Bed (Rain, Wind Gusts, Thunder Clap on Lightning)
    if (this.rainGain && this.rainFilter && this.windGain && this.windFilter) {
      const isRain = input.weather.type === 'rain' || input.weather.type === 'storm';
      const rainLevel = isRain ? Math.max(0.15, input.weather.precipitation) : 0;
      this.rainGain.gain.setTargetAtTime(rainLevel * 0.22, now, 0.35);
      this.rainFilter.frequency.setTargetAtTime(1400 + rainLevel * 1200, now, 0.35);

      this.windGustPhase += dt * (0.45 + input.weather.gustKt * 0.02);
      const gustWave = 0.72 + Math.sin(this.windGustPhase) * 0.28;
      const windNorm = Math.min(1, (input.weather.windSpeedKt + input.weather.gustKt * 0.4) / 40);
      this.windGain.gain.setTargetAtTime(windNorm * 0.16 * gustWave, now, 0.25);
      this.windFilter.frequency.setTargetAtTime(220 + windNorm * 420 * gustWave, now, 0.25);
    }

    if (input.weather.lightningFlash > 0.55 && this.lastLightningFlash <= 0.55) {
      this.triggerThunderClap();
    }
    this.lastLightningFlash = input.weather.lightningFlash;

    // 3. Terminal Ambience Murmur & Distant PA Chime
    if (this.terminalGain) {
      const camAltFactor = Math.max(0, 1 - input.cameraPos.y / 220);
      const crowdFactor = Math.min(1, input.passengersInTerminal / 280);
      this.terminalGain.gain.setTargetAtTime(0.006 + camAltFactor * crowdFactor * 0.055, now, 0.3);

      this.paChimeCooldown -= dt;
      if (this.paChimeCooldown <= 0 && crowdFactor > 0.12 && camAltFactor > 0.35) {
        this.triggerPaChime(0.035 * camAltFactor);
        this.paChimeCooldown = 26 + Math.random() * 24;
      }
    }

    // 4. Adaptive Minimalist Score (Harmonic Progression + Tension Pulse)
    this.tickAdaptiveMusic(dt, input.tension01);
  }

  private setPannerPos(panner: PannerNode, x: number, y: number, z: number, now: number): void {
    if (panner.positionX) {
      panner.positionX.setTargetAtTime(x, now, 0.04);
      panner.positionY.setTargetAtTime(y, now, 0.04);
      panner.positionZ.setTargetAtTime(z, now, 0.04);
    } else if (typeof panner.setPosition === 'function') {
      panner.setPosition(x, y, z);
    }
  }

  private tickAdaptiveMusic(dt: number, tension01: number): void {
    if (!this.ctx || !this.musicFilter || !this.padGain) return;
    const now = this.ctx.currentTime;
    const tension = Math.max(0, Math.min(1, tension01));

    // Dynamically open pad filter as traffic & tension rise
    this.musicFilter.frequency.setTargetAtTime(420 + tension * 1450, now, 0.4);
    this.padGain.gain.setTargetAtTime(0.075 + tension * 0.04, now, 0.4);

    // Step rhythmic Rhodes / soft pulse notes (0.625s eighth-note grid @ 96 BPM)
    const stepInterval = 0.625;
    this.musicStepTimer += dt;
    if (this.musicStepTimer < stepInterval) return;
    this.musicStepTimer -= stepInterval;

    this.musicStepIndex++;

    // Advance lush chord voicing every 16 steps (~10s)
    if (this.musicStepIndex % 16 === 0) {
      this.chordIndex = (this.chordIndex + 1) % AudioEngine.CHORDS.length;
      const chord = AudioEngine.CHORDS[this.chordIndex]!;
      for (let i = 0; i < this.padOscs.length; i++) {
        const osc = this.padOscs[i];
        const freq = chord[i];
        if (osc && freq) {
          osc.frequency.setTargetAtTime(freq, now, 0.55);
        }
      }
    }

    // Minimalist electric-piano Rhodes chime on downbeats / sparse accents
    if (this.musicStepIndex % 4 === 0 || (tension > 0.45 && this.musicStepIndex % 2 === 0)) {
      const noteIdx = (this.musicStepIndex + this.chordIndex * 2) % AudioEngine.PULSE_NOTES.length;
      const freq = AudioEngine.PULSE_NOTES[noteIdx] ?? 261.63;
      const gainLevel = this.musicStepIndex % 4 === 0 ? 0.075 : 0.045 * tension;
      this.playRhodesNote(freq, gainLevel, 1.35);
    }

    // Soft rhythmic low pulse layer enters smoothly when traffic/emergencies rise
    if (tension > 0.35 && this.musicStepIndex % 2 === 1) {
      const bassFreq = (AudioEngine.CHORDS[this.chordIndex]?.[0] ?? 130.81) * 0.5;
      this.playRhodesNote(bassFreq, 0.06 * (tension - 0.3), 0.32);
    }
  }

  private playRhodesNote(freq: number, peakGain: number, durationSec: number): void {
    if (!this.ctx || !this.musicFilter) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    // Subtle bell-like Rhodes tine overtone
    const tine = this.ctx.createOscillator();
    tine.type = 'triangle';
    tine.frequency.setValueAtTime(freq * 2, now);

    const tineGain = this.ctx.createGain();
    tineGain.gain.setValueAtTime(peakGain * 0.28, now);
    tineGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + 0.025);
    env.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(env);
    tine.connect(tineGain);
    tineGain.connect(env);
    env.connect(this.musicFilter);

    osc.start(now);
    tine.start(now);
    osc.stop(now + durationSec + 0.05);
    tine.stop(now + 0.22);
  }

  private triggerThunderClap(): void {
    if (!this.ctx || !this.sfxGain || !this.pinkNoiseBuf) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuf;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, now);
    lp.frequency.exponentialRampToValueAtTime(65, now + 2.8);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.45, now + 0.08);
    env.gain.exponentialRampToValueAtTime(0.16, now + 0.7);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);

    src.connect(lp);
    lp.connect(env);
    env.connect(this.sfxGain);

    src.start(now);
    src.stop(now + 3.3);
  }

  private triggerPaChime(level: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    // Classic 3-tone airport terminal PA chime (C5 -> E5 -> G5)
    const freqs = [523.25, 659.25, 783.99];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const start = now + idx * 0.24;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, start);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(level, start + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);

      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(start);
      osc.stop(start + 0.7);
    });
  }

  /**
   * Triggers an authentic VHF ATC radio squelch burst + bandpass radio chirp for new messages.
   */
  public playRadioCue(message: RadioMessage): void {
    if (!this.ctx || !this.radioGain || !this.whiteNoiseBuf || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // 1. Short VHF static squelch burst through 1.8 kHz aviation bandpass
    const squelch = this.ctx.createBufferSource();
    squelch.buffer = this.whiteNoiseBuf;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1850, now);
    bp.Q.setValueAtTime(2.6, now);

    const sqEnv = this.ctx.createGain();
    sqEnv.gain.setValueAtTime(0.0001, now);
    sqEnv.gain.linearRampToValueAtTime(0.16, now + 0.012);
    sqEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    squelch.connect(bp);
    bp.connect(sqEnv);
    sqEnv.connect(this.radioGain);
    squelch.start(now);
    squelch.stop(now + 0.13);

    // 2. Priority radio Roger/Alert chirp
    const tones =
      message.priority === 'emergency'
        ? [1320, 990, 1320]
        : message.priority === 'caution'
          ? [1046, 880]
          : [1180];

    tones.forEach((freq, i) => {
      if (!this.ctx || !this.radioGain) return;
      const t0 = now + 0.04 + i * 0.095;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(message.priority === 'emergency' ? 0.15 : 0.09, t0 + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);

      osc.connect(env);
      env.connect(this.radioGain);
      osc.start(t0);
      osc.stop(t0 + 0.09);
    });
  }

  /**
   * Crisp tactile avionics button click feedback.
   */
  public playUiClick(): void {
    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.04);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.09, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  /**
   * Satisfying structural placement confirmation cue for Build Mode.
   */
  public playBuildConfirm(): void {
    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const notes = [392.0, 523.25];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const start = now + i * 0.065;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.001, start);
      env.gain.linearRampToValueAtTime(0.11, start + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);

      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(start);
      osc.stop(start + 0.2);
    });
  }

  /**
   * Cockpit-style master caution / warning audio cue.
   */
  public playAlert(severity: 'info' | 'warning' | 'critical'): void {
    if (!this.ctx || !this.radioGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const seq =
      severity === 'critical' ? [880, 660, 880, 660] : severity === 'warning' ? [740, 587] : [660];
    seq.forEach((freq, idx) => {
      if (!this.ctx || !this.radioGain) return;
      const start = now + idx * 0.12;
      const osc = this.ctx.createOscillator();
      osc.type = severity === 'critical' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800;

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.001, start);
      env.gain.linearRampToValueAtTime(0.11, start + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.11);

      osc.connect(lp);
      lp.connect(env);
      env.connect(this.radioGain);
      osc.start(start);
      osc.stop(start + 0.12);
    });
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const osc of this.padOscs) {
      try {
        osc.stop();
      } catch {
        // already stopped
      }
    }
    this.padOscs = [];
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
  }
}
