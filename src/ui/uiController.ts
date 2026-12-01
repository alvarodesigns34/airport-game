import type {
  BuildingType,
  ControlMode,
  DataOverlayMode,
  GameMode,
  GraphicsPreset,
  Language,
  PhotoModeState,
  ScenarioId,
  SimCommand,
  SimSnapshot,
  StaffRole,
  StaffTier,
  UserSettings,
  WeatherType,
} from '../core/types';
import { t } from '../core/i18n';
import { AIRCRAFT_SPECS } from '../data/aircraft';
import { AIRLINE_SPECS } from '../data/airlines';
import { BUILDING_CATALOG, PHASE_SPECS, SPECIALIZATION_SPECS, STAFF_COST } from '../data/phases';
import { SCENARIO_ORDER, SCENARIO_SPECS } from '../data/scenarios';
import { listSaveSlots, loadSaveSlotJson, deleteSaveSlot } from '../core/save';

export type DrawerTab =
  | 'none'
  | 'tower'
  | 'ramp'
  | 'build'
  | 'photo'
  | 'economy'
  | 'airlines'
  | 'staff'
  | 'phases'
  | 'saves';

export interface UiCallbacks {
  sendCommand: (cmd: SimCommand) => void;
  onSelectAircraft: (id: string | null) => void;
  onFollowAircraft: (id: string | null) => void;
  onSetControlMode: (mode: ControlMode) => void;
  onSetOverlayMode: (mode: DataOverlayMode) => void;
  onSelectBuildType: (type: BuildingType | null) => void;
  onUpdateSettings: (settings: UserSettings) => void;
  onUpdatePhotoMode: (photo: PhotoModeState) => void;
  onCapturePhoto: () => void;
  onSaveToSlot: (slotId: string) => void;
  onExportSave: () => void;
  onImportSave: (json: string) => void;
}

export interface DevMetricsData {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  backendType: string;
}

function fmtMoney(n: number): string {
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(Math.round(n));
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}$${Math.round(abs / 1000)}k`;
  return `${sign}$${abs.toLocaleString('en-US')}`;
}

function fmtClock(hours: number): string {
  const h = Math.floor(hours).toString().padStart(2, '0');
  const m = Math.floor((hours % 1) * 60).toString().padStart(2, '0');
  return `${h}:${m}Z`;
}

export class UiController {
  private readonly root: HTMLElement;
  private readonly callbacks: UiCallbacks;
  private settings: UserSettings;
  private photoState: PhotoModeState;

  private controlMode: ControlMode = 'overview';
  private drawerTab: DrawerTab = 'none';
  private overlayMode: DataOverlayMode = 'none';
  private selectedAircraftId: string | null = null;
  private followingAircraftId: string | null = null;
  private selectedBuildType: BuildingType | null = null;
  private buildCategory: 'airside' | 'terminal' | 'services' | 'landside' = 'airside';

  private showMainMenu = true;
  private menuMode: GameMode = 'campaign';
  private menuScenario: ScenarioId = 'valcumbres';
  private menuAllPhases = false;
  private menuStartingCash = 2500000;
  private showSettingsModal = false;
  private rebindingKey: keyof UserSettings['keyBindings'] | null = null;

  private lastSnapshot: SimSnapshot | null = null;
  private devMetrics: DevMetricsData = { fps: 60, frameMs: 16.6, drawCalls: 0, triangles: 0, backendType: 'webgl2' };
  private lastRenderMs = 0;
  private readonly slots: Record<string, HTMLElement>;
  private readonly slotHtml: Record<string, string> = {};

  constructor(
    root: HTMLElement,
    settings: UserSettings,
    photoState: PhotoModeState,
    callbacks: UiCallbacks,
  ) {
    this.root = root;
    this.settings = settings;
    this.photoState = photoState;
    this.callbacks = callbacks;

    this.root.innerHTML = `
      <header class="hud-topbar" data-testid="hud-topbar" style="display:none">
        <div class="hud-group" data-slot="topbar-kpis"></div>
        <div class="hud-group">
          <div class="hud-group" data-slot="topbar-metar"></div>
          <div class="hud-group" data-slot="topbar-actions"></div>
        </div>
      </header>
      <div data-slot="dev"></div>
      <div data-slot="left"></div>
      <div data-slot="radio"></div>
      <div data-slot="drawer"></div>
      <div data-slot="dock"></div>
      <div data-slot="modals"></div>
    `;
    this.slots = {
      topbar: this.root.querySelector<HTMLElement>('.hud-topbar')!,
      topbarKpis: this.root.querySelector<HTMLElement>('[data-slot="topbar-kpis"]')!,
      topbarMetar: this.root.querySelector<HTMLElement>('[data-slot="topbar-metar"]')!,
      topbarActions: this.root.querySelector<HTMLElement>('[data-slot="topbar-actions"]')!,
      dev: this.root.querySelector<HTMLElement>('[data-slot="dev"]')!,
      left: this.root.querySelector<HTMLElement>('[data-slot="left"]')!,
      radio: this.root.querySelector<HTMLElement>('[data-slot="radio"]')!,
      drawer: this.root.querySelector<HTMLElement>('[data-slot="drawer"]')!,
      dock: this.root.querySelector<HTMLElement>('[data-slot="dock"]')!,
      modals: this.root.querySelector<HTMLElement>('[data-slot="modals"]')!,
    };

    this.applyRootAttributes();
    this.bindGlobalDelegation();
    this.renderNow();
  }

  private setSlot(key: string, html: string): void {
    if (this.slotHtml[key] === html) return;
    this.slotHtml[key] = html;
    const el = this.slots[key];
    if (el) el.innerHTML = html;
  }

  public setShowMainMenu(show: boolean): void {
    this.showMainMenu = show;
    this.renderNow();
  }

  public getControlMode(): ControlMode {
    return this.controlMode;
  }

  public isMainMenuOpen(): boolean {
    return this.showMainMenu;
  }

  public setSelectedAircraft(id: string | null): void {
    this.selectedAircraftId = id;
    if (id && this.drawerTab === 'none') {
      this.drawerTab = 'tower';
      this.controlMode = 'tower';
      this.callbacks.onSetControlMode('tower');
    }
    this.renderNow();
  }

  public setControlMode(mode: ControlMode): void {
    this.controlMode = mode;
    if (mode === 'tower') this.drawerTab = 'tower';
    else if (mode === 'ramp') this.drawerTab = 'ramp';
    else if (mode === 'build') this.drawerTab = 'build';
    else if (mode === 'photo') {
      this.drawerTab = 'photo';
      this.photoState = { ...this.photoState, active: true };
      this.callbacks.onUpdatePhotoMode(this.photoState);
    } else {
      if (this.photoState.active) {
        this.photoState = { ...this.photoState, active: false, hideUi: false };
        this.callbacks.onUpdatePhotoMode(this.photoState);
      }
      this.drawerTab = 'none';
      this.selectedBuildType = null;
      this.callbacks.onSelectBuildType(null);
    }
    this.callbacks.onSetControlMode(mode);
    this.renderNow();
  }

  public toggleSettingsModal(): void {
    this.showSettingsModal = !this.showSettingsModal;
    this.rebindingKey = null;
    this.renderNow();
  }

  public setSettings(settings: UserSettings): void {
    this.settings = settings;
    this.applyRootAttributes();
    this.renderNow();
  }

  public setPhotoState(photo: PhotoModeState): void {
    this.photoState = photo;
    this.renderNow();
  }

  public handleKeyCapture(code: string): boolean {
    if (!this.rebindingKey) return false;
    const next: UserSettings = {
      ...this.settings,
      keyBindings: {
        ...this.settings.keyBindings,
        [this.rebindingKey]: code,
      },
    };
    this.rebindingKey = null;
    this.settings = next;
    this.callbacks.onUpdateSettings(next);
    this.renderNow();
    return true;
  }

  public update(snapshot: SimSnapshot, devMetrics: DevMetricsData): void {
    const wasNull = this.lastSnapshot === null;
    this.lastSnapshot = snapshot;
    this.devMetrics = devMetrics;
    if (this.showMainMenu || this.showSettingsModal) {
      if (wasNull) this.renderNow();
      return;
    }
    const now = performance.now();
    if (wasNull || now - this.lastRenderMs > 450) {
      this.renderNow();
    }
  }

  private applyRootAttributes(): void {
    document.documentElement.style.setProperty('--ui-scale', String(this.settings.uiScale));
    document.documentElement.setAttribute('data-colorblind', this.settings.colorblindMode);
    document.documentElement.lang = this.settings.language;
  }

  private renderNow(): void {
    this.lastRenderMs = performance.now();
    const snap = this.lastSnapshot;
    const lang = this.settings.language;

    this.root.classList.toggle('ui-hidden', this.photoState.active && this.photoState.hideUi);

    if (!snap) {
      this.setSlot('modals', this.renderMainMenuModal(lang));
      return;
    }

    const topbarEl = this.slots.topbar;
    if (topbarEl && topbarEl.style.display === 'none') {
      topbarEl.style.display = 'flex';
    }

    const hideBtnHtml =
      this.photoState.active && this.photoState.hideUi
        ? `<div class="photo-restore-pill"><button class="btn primary" data-act="photo-show-ui">${t(lang, 'photo.hideUi')}</button></div>`
        : '';

    this.setSlot('topbarKpis', this.renderTopBarKpis(snap, lang));
    this.setSlot('topbarMetar', this.renderTopBarMetar(snap, lang));
    this.setSlot('topbarActions', this.renderTopBarActions(snap, lang));
    this.setSlot('dev', this.settings.graphics.showDevMetrics ? this.renderDevMetrics(snap) : '');
    this.setSlot('left', this.renderLeftStack(snap, lang));
    this.setSlot('radio', this.settings.audio.subtitlesEnabled ? this.renderRadioTicker(snap, lang) : '');
    this.setSlot('drawer', this.drawerTab !== 'none' ? this.renderDrawer(snap, lang) : '');
    this.setSlot('dock', this.renderDock(snap, lang));
    this.setSlot(
      'modals',
      `${this.showMainMenu ? this.renderMainMenuModal(lang) : ''}${this.showSettingsModal ? this.renderSettingsModal(lang) : ''}${hideBtnHtml}`,
    );
  }

  private renderTopBarKpis(snap: SimSnapshot, lang: Language): string {
    const spec = SCENARIO_SPECS[snap.scenarioId];
    const cashClass = snap.economy.cash >= 0 ? 'positive' : 'negative';
    return `
      <div class="hud-brand">
        <button class="btn sm" data-act="open-menu" title="Menu">☰</button>
        <span class="icao-badge mono">${spec.icao}</span>
        <span class="phase-badge">F${snap.phase} · ${t(lang, `phase.${snap.phase}.name`)}</span>
      </div>
      <div class="kpi-pill">
        <span class="kpi-label">${t(lang, 'hud.cash')}</span>
        <span class="kpi-value mono ${cashClass}" data-testid="hud-cash">${fmtMoney(snap.economy.cash)}</span>
      </div>
      <div class="kpi-pill">
        <span class="kpi-label">${t(lang, 'hud.pax')}</span>
        <span class="kpi-value mono">${snap.passengers.totalInTerminal}</span>
      </div>
      <div class="kpi-pill">
        <span class="kpi-label">${t(lang, 'hud.movements')}</span>
        <span class="kpi-value mono">${snap.metrics.movementsTotal}</span>
      </div>
      <div class="kpi-pill">
        <span class="kpi-label">${t(lang, 'hud.reputation')}</span>
        <span class="kpi-value mono amber">${Math.round(snap.metrics.reputation)}%</span>
      </div>
    `;
  }

  private renderTopBarMetar(snap: SimSnapshot, lang: Language): string {
    return `
      <div class="kpi-pill mono" title="METAR">
        <span>${t(lang, `weather.${snap.weather.type}`)}</span>
        <span style="color:var(--text-secondary)">|</span>
        <span>${Math.round(snap.weather.windDirDeg)}°/${Math.round(snap.weather.windSpeedKt)}kt</span>
        <span style="color:var(--text-secondary)">|</span>
        <span>${Math.round(snap.weather.temperatureC)}°C</span>
        ${snap.weather.snowAccumulation > 0.05 ? `<span class="kpi-value amber">❄${Math.round(snap.weather.snowAccumulation * 100)}%</span>` : ''}
      </div>
      <div class="kpi-pill mono">
        <span>${t(lang, 'hud.day')} ${snap.day}</span>
        <span class="kpi-value">${fmtClock(snap.timeOfDayHours)}</span>
      </div>
    `;
  }

  private renderTopBarActions(snap: SimSnapshot, lang: Language): string {
    return `
      <div class="speed-group">
        <button class="btn sm ${snap.timeScale === 0 ? 'active' : ''}" data-act="speed" data-val="0">⏸</button>
        <button class="btn sm ${snap.timeScale === 1 ? 'active' : ''}" data-act="speed" data-val="1">1×</button>
        <button class="btn sm ${snap.timeScale === 3 ? 'active' : ''}" data-act="speed" data-val="3">3×</button>
        <button class="btn sm ${snap.timeScale === 10 ? 'active' : ''}" data-act="speed" data-val="10">10×</button>
      </div>
      <button class="btn sm" data-act="undo" ${snap.canUndo ? '' : 'disabled'} title="${t(lang, 'hud.undo')}">↶</button>
      <button class="btn sm" data-act="redo" ${snap.canRedo ? '' : 'disabled'} title="${t(lang, 'hud.redo')}">↷</button>
      <button class="btn sm ${this.settings.graphics.terminalCutaway ? 'active' : ''}" data-act="toggle-cutaway" title="${t(lang, 'hud.cutaway')}">⬒</button>
      <button class="btn sm" data-act="open-settings" title="${t(lang, 'settings.title')}">⚙</button>
    `;
  }

  private renderDevMetrics(snap: SimSnapshot): string {
    return `
      <div class="dev-metrics mono" data-testid="dev-metrics">
        <span>BACKEND: ${this.devMetrics.backendType.toUpperCase()}</span>
        <span>FPS: ${Math.round(this.devMetrics.fps)} (${this.devMetrics.frameMs.toFixed(1)}ms)</span>
        <span>DC: ${this.devMetrics.drawCalls}</span>
        <span>TRIS: ${(this.devMetrics.triangles / 1000).toFixed(1)}k</span>
        <span>AC: ${snap.aircraft.length}</span>
        <span>PAX: ${snap.passengers.totalInTerminal}</span>
        <span>SIM: ${snap.metrics.tickMs.toFixed(2)}ms</span>
        <span>DL-FIX: ${snap.metrics.deadlocksResolved}</span>
      </div>
    `;
  }

  private renderLeftStack(snap: SimSnapshot, lang: Language): string {
    const tutHtml =
      snap.tutorial.active && !snap.tutorial.completed
        ? `
          <div class="tutorial-card" data-testid="tutorial-card">
            <div class="row-between">
              <span class="drawer-title" style="font-size:0.8em">${t(lang, 'tut.title')}</span>
              <button class="btn sm" data-act="dismiss-tutorial">${t(lang, 'tut.skip')}</button>
            </div>
            ${snap.tutorial.stepsDone
              .map(
                (done, idx) =>
                  `<div class="tut-step ${done ? 'done' : idx === snap.tutorial.step ? 'current' : ''}">${t(lang, `tut.step.${idx}`)}</div>`,
              )
              .join('')}
          </div>
        `
        : '';

    const eventsHtml = snap.activeEvents
      .map(
        (evt) => `
          <div class="alert-card ${evt.severity}">
            <div class="row-between">
              <strong style="font-size:0.85em">${t(lang, evt.titleKey)}</strong>
              <span class="mono" style="font-size:0.78em;color:var(--text-secondary)">${Math.ceil(evt.remainingSec)}s</span>
            </div>
            <div style="font-size:0.8em;color:var(--text-secondary)">${t(lang, evt.descKey)}</div>
            <div class="row-between">
              <span class="mono" style="font-size:0.76em;color:var(--accent-amber)">${evt.impactSummary}</span>
              <button class="btn sm primary" data-act="resolve-event" data-id="${evt.id}">
                ${lang === 'es' ? 'Actuar' : 'Mitigate'}
              </button>
            </div>
          </div>
        `,
      )
      .join('');

    const campHtml =
      snap.gameMode === 'campaign' && !snap.tutorial.active
        ? `
          <div class="alert-card info">
            <div class="section-label"><span>${lang === 'es' ? 'Objetivos Campaña' : 'Campaign Objectives'}</span></div>
            ${snap.campaignObjectives
              .map(
                (o) => `
                  <div class="row-between" style="font-size:0.79em">
                    <span style="color:${o.completed ? 'var(--accent-emerald)' : 'var(--text-secondary)'}">${o.completed ? '✓ ' : ''}${t(lang, o.labelKey)}</span>
                    <span class="mono">${o.id === 'cash' ? `${fmtMoney(o.current)}/${fmtMoney(o.target)}` : `${o.current}/${o.target}`}</span>
                  </div>
                `,
              )
              .join('')}
          </div>
        `
        : '';

    return `<div class="left-stack">${tutHtml}${eventsHtml}${campHtml}</div>`;
  }

  private renderRadioTicker(snap: SimSnapshot, lang: Language): string {
    const items = snap.radioLog.slice(0, 3);
    if (items.length === 0) return '';
    return `
      <div class="radio-ticker" data-testid="radio-ticker">
        ${items
          .map(
            (r) => `
              <div class="radio-line ${r.priority}">
                <span class="radio-tag mono">[${r.timeText} ${r.sender}]</span>
                <span>${lang === 'es' ? r.textEs : r.textEn}</span>
              </div>
            `,
          )
          .join('')}
      </div>
    `;
  }

  private renderDock(snap: SimSnapshot, lang: Language): string {
    const overlays: DataOverlayMode[] = ['none', 'congestion', 'passenger_flow', 'satisfaction', 'noise', 'profitability'];
    return `
      <nav class="hud-dock" data-testid="hud-dock">
        <button class="btn ${this.drawerTab === 'tower' ? 'active' : ''}" data-act="mode" data-val="tower" data-testid="btn-mode-tower">🗼 ${t(lang, 'mode.tower')}</button>
        <button class="btn ${this.drawerTab === 'ramp' ? 'active' : ''}" data-act="mode" data-val="ramp" data-testid="btn-mode-ramp">🚜 ${t(lang, 'mode.ramp')}</button>
        <button class="btn ${this.drawerTab === 'build' ? 'active' : ''}" data-act="mode" data-val="build" data-testid="btn-mode-build">🏗 ${t(lang, 'mode.build')}</button>
        <div class="dock-sep"></div>
        <button class="btn ${this.drawerTab === 'economy' ? 'active' : ''}" data-act="tab" data-val="economy">${t(lang, 'tab.economy')}</button>
        <button class="btn ${this.drawerTab === 'airlines' ? 'active' : ''}" data-act="tab" data-val="airlines">${lang === 'es' ? 'Aerolíneas' : 'Airlines'}</button>
        <button class="btn ${this.drawerTab === 'staff' ? 'active' : ''}" data-act="tab" data-val="staff">${lang === 'es' ? 'Personal IA' : 'Staff AI'}</button>
        <button class="btn ${this.drawerTab === 'phases' ? 'active' : ''}" data-act="tab" data-val="phases">${lang === 'es' ? `Fase ${snap.phase}` : `Phase ${snap.phase}`}</button>
        <button class="btn ${this.drawerTab === 'saves' ? 'active' : ''}" data-act="tab" data-val="saves">${lang === 'es' ? 'Guardar' : 'Saves'}</button>
        <div class="dock-sep"></div>
        <select class="form-select" data-act="overlay-select" aria-label="Data Overlay">
          ${overlays
            .map(
              (ov) => `<option value="${ov}" ${this.overlayMode === ov ? 'selected' : ''}>${t(lang, `overlay.${ov}`)}</option>`,
            )
            .join('')}
        </select>
        <button class="btn ${this.drawerTab === 'photo' ? 'active' : ''}" data-act="mode" data-val="photo" data-testid="btn-mode-photo">📷 ${lang === 'es' ? 'Foto' : 'Photo'}</button>
      </nav>
    `;
  }

  private renderDrawer(snap: SimSnapshot, lang: Language): string {
    let title = '';
    let content = '';
    switch (this.drawerTab) {
      case 'tower':
        title = t(lang, 'tower.title');
        content = this.renderTowerPanel(snap, lang);
        break;
      case 'ramp':
        title = t(lang, 'ramp.title');
        content = this.renderRampPanel(snap, lang);
        break;
      case 'build':
        title = t(lang, 'mode.build');
        content = this.renderBuildPanel(snap, lang);
        break;
      case 'photo':
        title = t(lang, 'photo.title');
        content = this.renderPhotoPanel(snap, lang);
        break;
      case 'economy':
        title = t(lang, 'tab.economy');
        content = this.renderEconomyPanel(snap, lang);
        break;
      case 'airlines':
        title = t(lang, 'tab.airlines');
        content = this.renderAirlinesPanel(snap, lang);
        break;
      case 'staff':
        title = t(lang, 'tab.staff');
        content = this.renderStaffPanel(snap, lang);
        break;
      case 'phases':
        title = t(lang, 'tab.phases');
        content = this.renderPhasesPanel(snap, lang);
        break;
      case 'saves':
        title = t(lang, 'tab.saves');
        content = this.renderSavesPanel(lang);
        break;
      default:
        return '';
    }

    return `
      <aside class="ops-drawer" data-testid="ops-drawer">
        <div class="drawer-header">
          <span class="drawer-title">${title}</span>
          <button class="btn sm" data-act="close-drawer">✕</button>
        </div>
        <div class="drawer-body">${content}</div>
      </aside>
    `;
  }

  private renderTowerPanel(snap: SimSnapshot, lang: Language): string {
    const selected = snap.aircraft.find((a) => a.id === this.selectedAircraftId) ?? snap.aircraft[0] ?? null;
    if (selected && !this.selectedAircraftId) this.selectedAircraftId = selected.id;

    const runwayHtml = snap.runways
      .map(
        (r) => `
          <div class="row-between">
            <span class="mono"><strong>RWY ${r.name.split('/')[r.activeEnd]}</strong> (${r.length}m · ILS ${r.ilsCategory > 0 ? `CAT ${r.ilsCategory}` : 'VFR'})</span>
            <button class="btn sm" data-act="flip-runway" data-id="${r.id}">${t(lang, 'tower.switchRunway')}</button>
          </div>
        `,
      )
      .join('');

    const selectedHtml = selected
      ? `
        <div class="panel-section">
          <div class="row-between">
            <strong class="mono" style="font-size:1.05em;color:var(--accent-amber)">${selected.callsign} · ${AIRCRAFT_SPECS[selected.familyId].name}</strong>
            <button class="btn sm cyan" data-act="follow-aircraft" data-id="${this.followingAircraftId === selected.id ? '' : selected.id}">
              ${this.followingAircraftId === selected.id ? t(lang, 'hud.freeCam') : t(lang, 'hud.followCam')}
            </button>
          </div>
          <div class="strip-meta mono">
            <span>${t(lang, `ac.state.${selected.state}`)}</span>
            <span>PAX: ${selected.passengersOnboard} · ${Math.round(selected.speed * 1.94)} kt</span>
          </div>
          <div class="action-grid">
            <button class="btn emerald" data-act="clear-landing" data-id="${selected.id}">${t(lang, 'tower.clearLanding')}</button>
            <button class="btn emerald" data-act="clear-takeoff" data-id="${selected.id}">${t(lang, 'tower.clearTakeoff')}</button>
            <button class="btn cyan" data-act="clear-taxi" data-id="${selected.id}">${t(lang, 'tower.clearTaxi')}</button>
            <button class="btn" data-act="hold-short" data-id="${selected.id}">${t(lang, 'tower.holdShort')}</button>
            <button class="btn" data-act="hold-air" data-id="${selected.id}">${t(lang, 'tower.holdAir')}</button>
            <button class="btn danger" data-act="go-around" data-id="${selected.id}">${t(lang, 'tower.goAround')}</button>
          </div>
        </div>
      `
      : `<div class="panel-section"><span style="color:var(--text-secondary)">${t(lang, 'tower.noSelection')}</span></div>`;

    const stripsHtml = snap.aircraft
      .map(
        (ac) => `
          <div class="flight-strip ${ac.id === selected?.id ? 'selected' : ''} ${ac.emergency !== 'none' ? 'emergency' : ''}" data-act="select-aircraft" data-id="${ac.id}">
            <div class="strip-top">
              <span class="strip-callsign mono">${ac.callsign} <span style="color:var(--text-secondary);font-weight:400">${AIRCRAFT_SPECS[ac.familyId].code}</span></span>
              <span class="strip-state">${t(lang, `ac.state.${ac.state}`)}</span>
            </div>
            <div class="strip-meta mono">
              <span>${AIRLINE_SPECS[ac.airlineId].name}</span>
              <span>${ac.assignedStandId ? ac.assignedStandId.replace('stand_', 'GATE ') : 'NO GATE'}</span>
            </div>
          </div>
        `,
      )
      .join('');

    return `
      <div class="panel-section">
        <div class="section-label"><span>${lang === 'es' ? 'Pistas Activas' : 'Active Runways'}</span></div>
        ${runwayHtml}
      </div>
      ${selectedHtml}
      <div class="section-label"><span>${lang === 'es' ? 'Vuelos Activos' : 'Active Flight Strips'} (${snap.aircraft.length})</span></div>
      ${stripsHtml}
    `;
  }

  private renderRampPanel(snap: SimSnapshot, lang: Language): string {
    const docked = snap.aircraft.filter((a) => a.state === 'docked' || a.state === 'taxi_to_stand' || a.state === 'pushback');
    const freeStands = snap.stands.filter((s) => !s.occupiedBy && !s.reservedBy);

    if (docked.length === 0) {
      return `<div class="panel-section"><span style="color:var(--text-secondary)">${lang === 'es' ? 'No hay aeronaves en plataforma ahora.' : 'No aircraft currently on apron.'}</span></div>`;
    }

    return docked
      .map((ac) => {
        const tr = ac.turnaround;
        const pct = Math.round(
          ((tr.deboarding + tr.refueling + tr.catering + tr.cleaning + tr.baggage + tr.deicing + tr.boarding) / 7) * 100,
        );
        return `
          <div class="panel-section">
            <div class="row-between">
              <strong class="mono">${ac.callsign} (${ac.assignedStandId?.replace('stand_', '') ?? '—'})</strong>
              <span class="mono" style="color:var(--accent-emerald)">${pct}%</span>
            </div>
            <div class="progress-bar"><div class="progress-fill ${tr.complete ? '' : 'amber'}" style="width:${pct}%"></div></div>
            <div class="strip-meta mono">
              <span>FUEL ${Math.round(tr.refueling * 100)}% · BAG ${Math.round(tr.baggage * 100)}% · PAX ${Math.round(tr.boarding * 100)}%</span>
              ${tr.needsDeicing ? `<span style="color:var(--accent-cyan)">DEICE ${Math.round(tr.deicing * 100)}%</span>` : ''}
            </div>
            <div class="action-grid">
              <button class="btn sm emerald" data-act="clear-pushback" data-id="${ac.id}">${t(lang, 'ramp.clearPushback')}</button>
              <button class="btn sm" data-act="prioritize-turn" data-id="${ac.id}">${t(lang, 'ramp.prioritize')}</button>
              ${tr.needsDeicing ? `<button class="btn sm cyan" data-act="dispatch-deicing" data-id="${ac.id}">${t(lang, 'ramp.deicing')}</button>` : ''}
              ${
                freeStands.length > 0 && ac.state !== 'docked'
                  ? `<button class="btn sm" data-act="assign-stand" data-id="${ac.id}" data-stand="${freeStands[0]!.id}">${t(lang, 'ramp.assignStand')} ${freeStands[0]!.label}</button>`
                  : ''
              }
            </div>
          </div>
        `;
      })
      .join('');
  }

  private renderBuildPanel(snap: SimSnapshot, lang: Language): string {
    const cats: Array<'airside' | 'terminal' | 'services' | 'landside'> = ['airside', 'terminal', 'services', 'landside'];
    const items = (Object.keys(BUILDING_CATALOG) as BuildingType[])
      .map((k) => BUILDING_CATALOG[k])
      .filter((b) => b.category === this.buildCategory);
    const landMult = SCENARIO_SPECS[snap.scenarioId].landCostMultiplier;
    const greenMult = snap.specializations.includes('green_airport') ? 1.3 : 1.0;

    return `
      <div class="panel-section">
        <div class="row-between" style="flex-wrap:wrap;gap:4px">
          ${cats
            .map(
              (c) => `<button class="btn sm ${this.buildCategory === c ? 'active' : ''}" data-act="build-cat" data-val="${c}">${c.toUpperCase()}</button>`,
            )
            .join('')}
        </div>
        <div style="font-size:0.8em;color:var(--text-secondary)">
          ${lang === 'es' ? 'Selecciona una estructura y haz clic en el terreno (ajuste inteligente a rejilla 6m) o pulsa Construir Aquí.' : 'Select a structure and click the airfield (6m smart grid snap) or press Quick Build.'}
        </div>
      </div>
      <div class="build-grid">
        ${items
          .map((item) => {
            const locked = item.unlockPhase > snap.phase && snap.gameMode !== 'sandbox';
            const cost = Math.round(item.cost * landMult * greenMult);
            const isSel = this.selectedBuildType === item.type;
            return `
              <div class="build-item ${locked ? 'locked' : ''} ${isSel ? 'active' : ''}" data-act="${locked ? '' : 'select-build'}" data-val="${item.type}">
                <div>
                  <div style="font-weight:600">${t(lang, `bld.${item.type}`)}</div>
                  <div class="mono" style="font-size:0.78em;color:var(--text-secondary)">
                    F${item.unlockPhase} · ${item.powerKw >= 0 ? `${item.powerKw}kW` : `+${Math.abs(item.powerKw)}kW`} · ${fmtMoney(item.dailyUpkeep)}/d
                  </div>
                </div>
                <div style="text-align:right">
                  <div class="mono" style="color:var(--accent-amber);font-weight:700">${fmtMoney(cost)}</div>
                  ${!locked ? `<button class="btn sm primary" data-act="quick-build" data-val="${item.type}" style="margin-top:3px">+</button>` : ''}
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
      <button class="btn" data-act="repair-all">${lang === 'es' ? 'Reparar Pistas y Edificios' : 'Repair All Infrastructure'}</button>
    `;
  }

  private renderPhotoPanel(snap: SimSnapshot, lang: Language): string {
    const weathers: WeatherType[] = ['clear', 'partly_cloudy', 'overcast', 'rain', 'storm', 'fog', 'snow'];
    const curHour = this.photoState.timeOverride ?? snap.timeOfDayHours;
    return `
      <div class="panel-section">
        <div class="row-between">
          <span>${t(lang, 'photo.time')}</span>
          <span class="mono">${fmtClock(curHour)}</span>
        </div>
        <input class="form-range" type="range" min="0" max="23.9" step="0.1" value="${curHour.toFixed(1)}" data-act="photo-time" />
        <div class="action-grid">
          <button class="btn sm" data-act="photo-preset" data-time="6.25" data-weather="clear">🌅 06:15</button>
          <button class="btn sm" data-act="photo-preset" data-time="13.0" data-weather="partly_cloudy">☀ 13:00</button>
          <button class="btn sm" data-act="photo-preset" data-time="18.75" data-weather="partly_cloudy">🌇 18:45</button>
          <button class="btn sm" data-act="photo-preset" data-time="22.5" data-weather="rain">🌧 22:30</button>
        </div>
      </div>
      <div class="panel-section">
        <div class="row-between">
          <span>${t(lang, 'photo.weather')}</span>
          <select class="form-select" data-act="photo-weather">
            <option value="">Auto</option>
            ${weathers.map((w) => `<option value="${w}" ${this.photoState.weatherOverride === w ? 'selected' : ''}>${t(lang, `weather.${w}`)}</option>`).join('')}
          </select>
        </div>
        <label class="row-between">
          <span>${t(lang, 'photo.dof')}</span>
          <input type="checkbox" ${this.photoState.dofEnabled ? 'checked' : ''} data-act="photo-dof" />
        </label>
        <div class="row-between">
          <span>${t(lang, 'photo.tiltShift')}</span>
          <span class="mono">${Math.round(this.photoState.tiltShift * 100)}%</span>
        </div>
        <input class="form-range" type="range" min="0" max="1" step="0.05" value="${this.photoState.tiltShift}" data-act="photo-tilt" />
      </div>
      <div class="action-grid">
        <button class="btn primary" data-act="photo-capture">📸 ${t(lang, 'photo.capture')}</button>
        <button class="btn" data-act="photo-hide-ui">${t(lang, 'photo.hideUi')}</button>
      </div>
    `;
  }

  private renderEconomyPanel(snap: SimSnapshot, lang: Language): string {
    const rev = snap.economy.revenueToday;
    const exp = snap.economy.expensesToday;
    const revSum = Object.values(rev).reduce((a, b) => a + b, 0);
    const expSum = Object.values(exp).reduce((a, b) => a + b, 0);
    return `
      <div class="panel-section mono">
        <div class="section-label"><span>${lang === 'es' ? 'Balance Hoy' : "Today's Ledger"}</span><span>Rating: ${snap.economy.creditRating}</span></div>
        <div class="row-between"><span>${lang === 'es' ? 'Ingresos Aeronáuticos' : 'Aero Revenue'}</span><span class="positive">${fmtMoney(rev.landing + rev.passenger + rev.slots + rev.parking)}</span></div>
        <div class="row-between"><span>${lang === 'es' ? 'Comercio / DutyFree / Hotel' : 'Non-Aero Revenue'}</span><span class="positive">${fmtMoney(rev.retail + rev.dutyFree + rev.parkingLot + rev.carRental + rev.advertising + rev.hotel + rev.greenSubsidy)}</span></div>
        <div class="row-between"><span>${lang === 'es' ? 'Gastos Operativos' : 'Operating Costs'}</span><span class="negative">-${fmtMoney(expSum)}</span></div>
        <div class="row-between" style="border-top:1px solid var(--border-subtle);padding-top:4px">
          <strong>${lang === 'es' ? 'Neto Hoy' : 'Net Today'}</strong>
          <strong class="${revSum - expSum >= 0 ? 'positive' : 'negative'}">${fmtMoney(revSum - expSum)}</strong>
        </div>
        <div class="row-between"><span>${lang === 'es' ? 'Energía Solar / Demanda' : 'Solar / Demand'}</span><span>${snap.economy.solarOutputKw} / ${snap.economy.powerDemandKw} kW</span></div>
        <div class="row-between"><span>${lang === 'es' ? 'Moral Sindical' : 'Union Morale'}</span><span class="amber">${snap.economy.unionMorale}%</span></div>
      </div>

      <div class="panel-section">
        <div class="section-label"><span>${lang === 'es' ? 'Tasas y Salarios' : 'Fees & Wages'}</span></div>
        <div class="row-between"><span>${lang === 'es' ? 'Tasas Aterrizaje' : 'Landing Fee'}</span><span class="mono">${Math.round(snap.economy.landingFeeMultiplier * 100)}%</span></div>
        <input class="form-range" type="range" min="0.6" max="1.5" step="0.05" value="${snap.economy.landingFeeMultiplier}" data-act="fee-landing" />
        <div class="row-between"><span>${lang === 'es' ? 'Tasa Pasajero' : 'Passenger Fee'}</span><span class="mono">$${snap.economy.passengerFee}</span></div>
        <input class="form-range" type="range" min="8" max="35" step="1" value="${snap.economy.passengerFee}" data-act="fee-pax" />
        <div class="row-between"><span>${lang === 'es' ? 'Salarios Personal' : 'Staff Wages'}</span><span class="mono">${Math.round(snap.economy.wageMultiplier * 100)}%</span></div>
        <input class="form-range" type="range" min="0.8" max="1.4" step="0.05" value="${snap.economy.wageMultiplier}" data-act="fee-wage" />
      </div>

      <div class="panel-section">
        <div class="section-label"><span>${lang === 'es' ? 'Préstamos y Bonos' : 'Loans & Bonds'}</span></div>
        <div class="action-grid">
          <button class="btn sm" data-act="take-loan" data-kind="bank_loan" data-amt="250000">+ $250k Loan</button>
          <button class="btn sm cyan" data-act="take-loan" data-kind="infra_bond" data-amt="600000">+ $600k Bond</button>
        </div>
        ${snap.economy.loans
          .map(
            (l) => `
              <div class="row-between mono" style="font-size:0.8em">
                <span>${l.label} (${l.daysRemaining}d)</span>
                <button class="btn sm" data-act="repay-loan" data-id="${l.id}">${lang === 'es' ? 'Amortizar' : 'Repay'} ${fmtMoney(l.principalRemaining)}</button>
              </div>
            `,
          )
          .join('')}
      </div>
    `;
  }

  private renderAirlinesPanel(snap: SimSnapshot, lang: Language): string {
    const rival = snap.rival;
    return `
      <div class="panel-section">
        <div class="section-label"><span>${lang === 'es' ? 'Aeropuerto Rival IA' : 'AI Rival Airport'}</span><span class="mono">${rival.icao} · F${rival.phase}</span></div>
        <div class="row-between"><strong>${rival.name}</strong><span class="mono amber">${Math.round(rival.marketShare * 100)}% share</span></div>
        <div style="font-size:0.8em;color:var(--text-secondary)">${lang === 'es' ? rival.lastActionEs : rival.lastActionEn}</div>
        <div class="strip-meta mono"><span>REP: ${rival.reputation}%</span><span>FEES: ${Math.round(rival.landingFeeIndex * 100)}%</span><span>MOV/D: ${rival.dailyMovements}</span></div>
      </div>
      ${snap.contracts
        .map((c) => {
          const spec = AIRLINE_SPECS[c.airlineId];
          const locked = spec.unlockPhase > snap.phase && snap.gameMode !== 'sandbox';
          return `
            <div class="panel-section" style="border-left:3px solid ${spec.secondaryColor};opacity:${locked || c.bankrupt ? 0.52 : 1}">
              <div class="row-between">
                <strong>${spec.name} <span class="mono" style="color:var(--text-secondary)">${c.airlineId}</span></strong>
                <span class="mono ${c.threatLeaving ? 'negative' : 'positive'}">${c.bankrupt ? 'BANKRUPT' : c.active ? `${c.satisfaction}%` : `F${spec.unlockPhase}`}</span>
              </div>
              <div style="font-size:0.79em;color:var(--text-secondary)">${lang === 'es' ? spec.descEs : spec.descEn}</div>
              ${
                c.active
                  ? `
                    <div class="strip-meta mono"><span>${c.flightsPerDay} flt/d · OT ${c.onTimeRate}%</span><span>Disc ${Math.round(c.landingFeeDiscount * 100)}%</span></div>
                    <div class="action-grid">
                      <button class="btn sm emerald" data-act="contract" data-id="${c.airlineId}" data-op="expand">+3 Flt/d</button>
                      <button class="btn sm" data-act="contract" data-id="${c.airlineId}" data-op="discount">-5% Fee</button>
                    </div>
                  `
                  : `<button class="btn sm primary" data-act="contract" data-id="${c.airlineId}" data-op="sign" ${locked || c.bankrupt ? 'disabled' : ''}>${lang === 'es' ? 'Firmar Contrato' : 'Sign Contract'}</button>`
              }
            </div>
          `;
        })
        .join('')}
    `;
  }

  private renderStaffPanel(snap: SimSnapshot, lang: Language): string {
    const roles: StaffRole[] = ['tower_atc', 'ground_atc', 'ramp_chief', 'maintenance_crew', 'security_team'];
    const tiers: StaffTier[] = ['junior', 'senior', 'master'];
    return `
      <div class="panel-section">
        <div class="section-label"><span>${lang === 'es' ? 'Políticas de Delegación IA' : 'AI Delegation & Policies'}</span></div>
        ${(
          [
            ['autoTowerAtc', lang === 'es' ? 'Delegar Torre ATC a IA' : 'Delegate Tower ATC to AI'],
            ['autoGroundAtc', lang === 'es' ? 'Delegar Rodaje a IA' : 'Delegate Ground Taxi to AI'],
            ['autoRampOps', lang === 'es' ? 'Delegar Rampa y Push-Back' : 'Delegate Ramp & Push-Back'],
            ['noiseAbatementEnabled', lang === 'es' ? 'Procedimientos Anti-Ruido' : 'Noise Abatement Procedures'],
            ['nightCurfewEnabled', lang === 'es' ? 'Toque de Queda Nocturno' : 'Night Noise Curfew'],
            ['autoMaintenance', lang === 'es' ? 'Mantenimiento Automático' : 'Auto Infrastructure Upkeep'],
          ] as Array<[keyof SimSnapshot['policies'], string]>
        )
          .map(
            ([k, label]) => `
              <label class="row-between" style="font-size:0.84em;cursor:pointer">
                <span>${label}</span>
                <input type="checkbox" ${snap.policies[k] ? 'checked' : ''} data-act="policy" data-key="${k}" />
              </label>
            `,
          )
          .join('')}
      </div>

      <div class="panel-section">
        <div class="section-label"><span>${lang === 'es' ? 'Contratar Especialistas' : 'Hire Specialists'}</span></div>
        ${roles
          .map(
            (role) => `
              <div style="display:flex;flex-direction:column;gap:4px">
                <span style="font-size:0.82em;font-weight:600">${t(lang, `staff.${role}`)}</span>
                <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px">
                  ${tiers
                    .map(
                      (tier) =>
                        `<button class="btn sm" data-act="hire-staff" data-role="${role}" data-tier="${tier}">${t(lang, `staff.tier.${tier}`)} ${fmtMoney(STAFF_COST[role][tier].hireCost)}</button>`,
                    )
                    .join('')}
                </div>
              </div>
            `,
          )
          .join('')}
      </div>

      <div class="panel-section">
        <div class="section-label"><span>${lang === 'es' ? 'Plantilla Activa' : 'Active Staff'} (${snap.staff.length})</span></div>
        ${snap.staff
          .map(
            (s) => `
              <div class="row-between" style="font-size:0.8em">
                <span>${s.name} · <strong>${t(lang, `staff.${s.role}`)}</strong> (${t(lang, `staff.tier.${s.tier}`)})</span>
                <button class="btn sm danger" data-act="fire-staff" data-id="${s.id}">✕</button>
              </div>
            `,
          )
          .join('')}
      </div>
    `;
  }

  private renderPhasesPanel(snap: SimSnapshot, lang: Language): string {
    const nextPhase = snap.phase < 5 ? ((snap.phase + 1) as 2 | 3 | 4 | 5) : null;
    const req = nextPhase ? PHASE_SPECS[nextPhase] : null;
    const canUpgrade =
      nextPhase !== null &&
      req !== null &&
      (snap.gameMode === 'sandbox' ||
        (snap.economy.cash >= req.upgradeCost &&
          snap.metrics.movementsTotal >= req.minMovements &&
          snap.metrics.reputation >= req.minReputation));

    return `
      <div class="panel-section">
        <div class="section-label"><span>${lang === 'es' ? 'Progresión Aeroportuaria' : 'Airport Progression'}</span><span class="mono">F${snap.phase}/5</span></div>
        <div style="font-weight:700">${t(lang, `phase.${snap.phase}.name`)}</div>
        <div style="font-size:0.81em;color:var(--text-secondary)">${t(lang, `phase.${snap.phase}.desc`)}</div>
        ${
          nextPhase && req
            ? `
              <div class="strip-meta mono" style="margin-top:4px">
                <span>${fmtMoney(req.upgradeCost)} · ${req.minMovements} mov · ${req.minReputation}% rep</span>
              </div>
              <button class="btn primary" data-act="upgrade-phase" ${canUpgrade ? '' : 'disabled'}>
                ${t(lang, 'phase.upgrade')} ${nextPhase}: ${t(lang, `phase.${nextPhase}.name`)}
              </button>
            `
            : `<div class="positive" style="font-weight:600">${t(lang, 'phase.maxed')}</div>`
        }
      </div>

      <div class="panel-section">
        <div class="section-label"><span>${lang === 'es' ? 'Especializaciones (Máx. 2)' : 'Specializations (Max 2)'}</span><span class="mono">${snap.specializations.length}/2</span></div>
        ${Object.values(SPECIALIZATION_SPECS)
          .map((sp) => {
            const active = snap.specializations.includes(sp.id);
            const conflict = sp.conflictsWith.some((c) => snap.specializations.includes(c));
            const locked = sp.unlockPhase > snap.phase && snap.gameMode !== 'sandbox';
            return `
              <div style="background:#131a23;border:1px solid ${active ? 'var(--accent-amber)' : 'var(--border-subtle)'};padding:7px 8px;border-radius:2px;opacity:${conflict || locked ? 0.5 : 1}">
                <div class="row-between">
                  <strong>${t(lang, `spec.${sp.id}.name`)}</strong>
                  <button class="btn sm ${active ? 'active' : ''}" data-act="toggle-spec" data-id="${sp.id}" ${(!active && (conflict || locked)) ? 'disabled' : ''}>
                    ${active ? '✓' : fmtMoney(sp.activationCost)}
                  </button>
                </div>
                <div style="font-size:0.78em;color:var(--text-secondary);margin-top:3px">${t(lang, `spec.${sp.id}.desc`)}</div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  private renderSavesPanel(lang: Language): string {
    const slots = listSaveSlots();
    return `
      <div class="panel-section">
        <div class="action-grid">
          <button class="btn primary" data-act="save-slot" data-id="slot_1">${lang === 'es' ? 'Guardar Ranura 1' : 'Save Slot 1'}</button>
          <button class="btn" data-act="save-slot" data-id="slot_2">${lang === 'es' ? 'Guardar Ranura 2' : 'Save Slot 2'}</button>
          <button class="btn cyan" data-act="export-save">${lang === 'es' ? 'Exportar JSON' : 'Export JSON'}</button>
          <label class="btn" style="justify-content:center;cursor:pointer">
            ${lang === 'es' ? 'Importar JSON' : 'Import JSON'}
            <input type="file" accept=".json" style="display:none" data-act="import-save" />
          </label>
        </div>
      </div>
      <div class="panel-section">
        <div class="section-label"><span>${lang === 'es' ? 'Partidas Guardadas' : 'Saved Airports'}</span></div>
        ${
          slots.length === 0
            ? `<div style="font-size:0.8em;color:var(--text-secondary)">${lang === 'es' ? 'Sin guardados aún (autoguardado activo cada 60s).' : 'No saves yet (autosave runs every 60s).'}</div>`
            : slots
                .map(
                  (s) => `
                    <div class="row-between" style="font-size:0.8em;padding:4px 0;border-bottom:1px solid var(--border-subtle)">
                      <div>
                        <strong>${s.label}</strong>
                        <div class="mono" style="color:var(--text-secondary)">F${s.phase} · D${s.day} · ${fmtMoney(s.cash)}</div>
                      </div>
                      <div class="hud-group">
                        <button class="btn sm emerald" data-act="load-slot" data-id="${s.slotId}">${lang === 'es' ? 'Cargar' : 'Load'}</button>
                        <button class="btn sm danger" data-act="delete-slot" data-id="${s.slotId}">✕</button>
                      </div>
                    </div>
                  `,
                )
                .join('')
        }
      </div>
    `;
  }

  private renderMainMenuModal(lang: Language): string {
    return `
      <div class="modal-backdrop" data-testid="main-menu">
        <div class="modal-window">
          <div class="modal-header">
            <div class="brand-hero">
              <div class="brand-title">${t(lang, 'app.title')}</div>
              <div class="brand-sub">${t(lang, 'app.subtitle')}</div>
            </div>
            <div class="hud-group">
              <button class="btn sm ${lang === 'es' ? 'active' : ''}" data-act="set-lang" data-val="es">ES</button>
              <button class="btn sm ${lang === 'en' ? 'active' : ''}" data-act="set-lang" data-val="en">EN</button>
              <button class="btn sm" data-act="close-menu">${t(lang, 'menu.continue')}</button>
            </div>
          </div>
          <div class="modal-body">
            <div class="hud-group">
              <button class="btn ${this.menuMode === 'campaign' ? 'active' : ''}" data-act="menu-mode" data-val="campaign">${t(lang, 'menu.campaign')}</button>
              <button class="btn ${this.menuMode === 'sandbox' ? 'active' : ''}" data-act="menu-mode" data-val="sandbox">${t(lang, 'menu.sandbox')}</button>
            </div>

            <div class="scenario-grid">
              ${SCENARIO_ORDER.map((id) => {
                const sc = SCENARIO_SPECS[id];
                return `
                  <div class="scenario-card ${this.menuScenario === id ? 'selected' : ''}" data-act="menu-scenario" data-val="${id}">
                    <span class="scenario-tag">${t(lang, `scenario.${id}.tag`)} · ${sc.icao}</span>
                    <strong>${t(lang, `scenario.${id}.name`)}</strong>
                    <div class="scenario-desc">${t(lang, `scenario.${id}.desc`)}</div>
                  </div>
                `;
              }).join('')}
            </div>

            ${
              this.menuMode === 'sandbox'
                ? `
                  <div class="panel-section">
                    <label class="row-between" style="cursor:pointer">
                      <span>${t(lang, 'menu.sandboxAllPhases')}</span>
                      <input type="checkbox" ${this.menuAllPhases ? 'checked' : ''} data-act="menu-all-phases" />
                    </label>
                    <div class="row-between">
                      <span>${t(lang, 'menu.startingCash')}</span>
                      <span class="mono">${fmtMoney(this.menuStartingCash)}</span>
                    </div>
                    <input class="form-range" type="range" min="500000" max="10000000" step="250000" value="${this.menuStartingCash}" data-act="menu-cash" />
                  </div>
                `
                : ''
            }

            <div class="row-between">
              <button class="btn" data-act="open-settings">⚙ ${t(lang, 'menu.settings')}</button>
              <button class="btn primary" data-act="start-game" data-testid="btn-start-game">✈ ${t(lang, 'menu.start')}</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private renderSettingsModal(lang: Language): string {
    const s = this.settings;
    const presets: GraphicsPreset[] = ['low', 'medium', 'high', 'ultra'];
    return `
      <div class="modal-backdrop" data-testid="settings-modal">
        <div class="modal-window" style="width:min(620px,92vw)">
          <div class="modal-header">
            <span class="drawer-title">${t(lang, 'settings.title')}</span>
            <button class="btn sm" data-act="close-settings">✕</button>
          </div>
          <div class="modal-body">
            <div class="panel-section">
              <div class="row-between">
                <span>${t(lang, 'settings.language')}</span>
                <div class="hud-group">
                  <button class="btn sm ${s.language === 'es' ? 'active' : ''}" data-act="set-lang" data-val="es">Español</button>
                  <button class="btn sm ${s.language === 'en' ? 'active' : ''}" data-act="set-lang" data-val="en">English</button>
                </div>
              </div>
              <div class="row-between">
                <span>${t(lang, 'settings.uiScale')} (${Math.round(s.uiScale * 100)}%)</span>
                <input class="form-range" type="range" min="0.85" max="1.3" step="0.05" value="${s.uiScale}" data-act="set-ui-scale" />
              </div>
              <div class="row-between">
                <span>${t(lang, 'settings.colorblind')}</span>
                <select class="form-select" data-act="set-colorblind">
                  <option value="none" ${s.colorblindMode === 'none' ? 'selected' : ''}>Off</option>
                  <option value="protanopia" ${s.colorblindMode === 'protanopia' ? 'selected' : ''}>Protanopia</option>
                  <option value="deuteranopia" ${s.colorblindMode === 'deuteranopia' ? 'selected' : ''}>Deuteranopia</option>
                  <option value="tritanopia" ${s.colorblindMode === 'tritanopia' ? 'selected' : ''}>Tritanopia</option>
                </select>
              </div>
            </div>

            <div class="panel-section">
              <div class="row-between">
                <span>${t(lang, 'settings.graphics')}</span>
                <div class="hud-group">
                  ${presets.map((p) => `<button class="btn sm ${s.graphics.preset === p ? 'active' : ''}" data-act="set-preset" data-val="${p}">${p.toUpperCase()}</button>`).join('')}
                </div>
              </div>
              <label class="row-between">
                <span>${t(lang, 'settings.devMetrics')}</span>
                <input type="checkbox" ${s.graphics.showDevMetrics ? 'checked' : ''} data-act="toggle-dev-metrics" />
              </label>
            </div>

            <div class="panel-section">
              <div class="row-between"><span>${t(lang, 'settings.masterVol')}</span><input class="form-range" type="range" min="0" max="1" step="0.05" value="${s.audio.masterVolume}" data-act="audio-master" /></div>
              <div class="row-between"><span>${t(lang, 'settings.sfxVol')}</span><input class="form-range" type="range" min="0" max="1" step="0.05" value="${s.audio.sfxVolume}" data-act="audio-sfx" /></div>
              <div class="row-between"><span>${t(lang, 'settings.radioVol')}</span><input class="form-range" type="range" min="0" max="1" step="0.05" value="${s.audio.radioVolume}" data-act="audio-radio" /></div>
              <div class="row-between"><span>${t(lang, 'settings.musicVol')}</span><input class="form-range" type="range" min="0" max="1" step="0.05" value="${s.audio.musicVolume}" data-act="audio-music" /></div>
              <label class="row-between">
                <span>${t(lang, 'settings.subtitles')}</span>
                <input type="checkbox" ${s.audio.subtitlesEnabled ? 'checked' : ''} data-act="audio-subtitles" />
              </label>
            </div>

            <div class="panel-section">
              <div class="section-label"><span>${t(lang, 'settings.keybinds')}</span></div>
              <div class="action-grid">
                ${(Object.keys(s.keyBindings) as Array<keyof UserSettings['keyBindings']>)
                  .map(
                    (k) => `
                      <button class="btn sm ${this.rebindingKey === k ? 'active' : ''}" data-act="rebind-key" data-key="${k}">
                        ${k}: <span class="mono">${this.rebindingKey === k ? '...' : s.keyBindings[k]}</span>
                      </button>
                    `,
                  )
                  .join('')}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private bindGlobalDelegation(): void {
    this.root.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-act]');
      if (!target) return;
      const act = target.dataset.act;
      if (!act) return;

      switch (act) {
        case 'open-menu':
          this.showMainMenu = true;
          this.renderNow();
          break;
        case 'close-menu':
          this.showMainMenu = false;
          this.renderNow();
          break;
        case 'menu-mode':
          this.menuMode = target.dataset.val as GameMode;
          this.renderNow();
          break;
        case 'menu-scenario':
          this.menuScenario = target.dataset.val as ScenarioId;
          this.renderNow();
          break;
        case 'start-game':
          this.showMainMenu = false;
          this.callbacks.sendCommand({
            type: 'INIT_GAME',
            scenarioId: this.menuScenario,
            gameMode: this.menuMode,
            sandboxAllPhases: this.menuAllPhases,
            startingCash: this.menuMode === 'sandbox' ? this.menuStartingCash : undefined,
          });
          this.renderNow();
          break;
        case 'speed':
          this.callbacks.sendCommand({ type: 'SET_TIME_SCALE', timeScale: Number(target.dataset.val) as 0 | 1 | 3 | 10 });
          break;
        case 'undo':
          this.callbacks.sendCommand({ type: 'UNDO' });
          break;
        case 'redo':
          this.callbacks.sendCommand({ type: 'REDO' });
          break;
        case 'toggle-cutaway':
          this.settings = {
            ...this.settings,
            graphics: { ...this.settings.graphics, terminalCutaway: !this.settings.graphics.terminalCutaway },
          };
          this.callbacks.onUpdateSettings(this.settings);
          this.renderNow();
          break;
        case 'open-settings':
          this.showSettingsModal = true;
          this.renderNow();
          break;
        case 'close-settings':
          this.showSettingsModal = false;
          this.rebindingKey = null;
          this.renderNow();
          break;
        case 'mode': {
          const val = target.dataset.val as ControlMode;
          this.setControlMode(this.drawerTab === val ? 'overview' : val);
          break;
        }
        case 'tab': {
          const val = target.dataset.val as DrawerTab;
          this.drawerTab = this.drawerTab === val ? 'none' : val;
          this.renderNow();
          break;
        }
        case 'close-drawer':
          this.setControlMode('overview');
          break;
        case 'select-aircraft':
          this.selectedAircraftId = target.dataset.id ?? null;
          this.callbacks.onSelectAircraft(this.selectedAircraftId);
          this.renderNow();
          break;
        case 'follow-aircraft':
          this.followingAircraftId = target.dataset.id || null;
          this.callbacks.onFollowAircraft(this.followingAircraftId);
          this.renderNow();
          break;
        case 'clear-landing':
          this.callbacks.sendCommand({ type: 'TOWER_CLEAR_LANDING', aircraftId: target.dataset.id! });
          break;
        case 'clear-takeoff':
          this.callbacks.sendCommand({ type: 'TOWER_CLEAR_TAKEOFF', aircraftId: target.dataset.id! });
          break;
        case 'clear-taxi':
          this.callbacks.sendCommand({ type: 'TOWER_CLEAR_TAXI', aircraftId: target.dataset.id! });
          break;
        case 'hold-short':
          this.callbacks.sendCommand({ type: 'TOWER_HOLD_SHORT', aircraftId: target.dataset.id! });
          break;
        case 'hold-air':
          this.callbacks.sendCommand({ type: 'TOWER_HOLD_AIR', aircraftId: target.dataset.id! });
          break;
        case 'go-around':
          this.callbacks.sendCommand({ type: 'TOWER_GO_AROUND', aircraftId: target.dataset.id! });
          break;
        case 'flip-runway':
          this.callbacks.sendCommand({ type: 'TOWER_SWITCH_RUNWAY_END', runwayId: target.dataset.id! });
          break;
        case 'clear-pushback':
          this.callbacks.sendCommand({ type: 'RAMP_CLEAR_PUSHBACK', aircraftId: target.dataset.id! });
          break;
        case 'prioritize-turn':
          this.callbacks.sendCommand({ type: 'RAMP_PRIORITIZE_TURNAROUND', aircraftId: target.dataset.id! });
          break;
        case 'dispatch-deicing':
          this.callbacks.sendCommand({ type: 'RAMP_DISPATCH_DEICING', aircraftId: target.dataset.id! });
          break;
        case 'assign-stand':
          this.callbacks.sendCommand({
            type: 'RAMP_ASSIGN_STAND',
            aircraftId: target.dataset.id!,
            standId: target.dataset.stand!,
          });
          break;
        case 'build-cat':
          this.buildCategory = target.dataset.val as 'airside' | 'terminal' | 'services' | 'landside';
          this.renderNow();
          break;
        case 'select-build':
          this.selectedBuildType = target.dataset.val as BuildingType;
          this.callbacks.onSelectBuildType(this.selectedBuildType);
          this.renderNow();
          break;
        case 'quick-build': {
          e.stopPropagation();
          const bt = target.dataset.val as BuildingType;
          const count = this.lastSnapshot?.buildings.length ?? 0;
          const x = -110 + ((count * 38) % 240);
          const z = bt.startsWith('stand_') ? 44 : bt.startsWith('terminal_') ? 88 : 118;
          this.callbacks.sendCommand({ type: 'BUILD_STRUCTURE', buildingType: bt, x, z });
          break;
        }
        case 'repair-all':
          this.callbacks.sendCommand({ type: 'REPAIR_ALL' });
          break;
        case 'upgrade-phase':
          this.callbacks.sendCommand({ type: 'UPGRADE_PHASE' });
          break;
        case 'toggle-spec':
          this.callbacks.sendCommand({ type: 'TOGGLE_SPECIALIZATION', specId: target.dataset.id as never });
          break;
        case 'hire-staff':
          this.callbacks.sendCommand({
            type: 'HIRE_STAFF',
            role: target.dataset.role as StaffRole,
            tier: target.dataset.tier as StaffTier,
          });
          break;
        case 'fire-staff':
          this.callbacks.sendCommand({ type: 'FIRE_STAFF', staffId: target.dataset.id! });
          break;
        case 'contract':
          this.callbacks.sendCommand({
            type: 'NEGOTIATE_CONTRACT',
            airlineId: target.dataset.id as never,
            action: target.dataset.op as 'sign' | 'expand' | 'discount' | 'cancel',
          });
          break;
        case 'take-loan':
          this.callbacks.sendCommand({
            type: 'TAKE_LOAN',
            kind: target.dataset.kind as 'bank_loan' | 'infra_bond',
            amount: Number(target.dataset.amt),
          });
          break;
        case 'repay-loan':
          this.callbacks.sendCommand({ type: 'REPAY_LOAN', loanId: target.dataset.id! });
          break;
        case 'resolve-event':
          this.callbacks.sendCommand({ type: 'RESOLVE_EVENT', eventId: target.dataset.id!, action: 'mitigate' });
          break;
        case 'dismiss-tutorial':
          this.callbacks.sendCommand({ type: 'DISMISS_TUTORIAL' });
          break;
        case 'save-slot':
          this.callbacks.onSaveToSlot(target.dataset.id!);
          break;
        case 'load-slot': {
          const json = loadSaveSlotJson(target.dataset.id!);
          if (json) this.callbacks.sendCommand({ type: 'LOAD_SAVE', saveJson: json });
          break;
        }
        case 'delete-slot':
          deleteSaveSlot(target.dataset.id!);
          this.renderNow();
          break;
        case 'export-save':
          this.callbacks.onExportSave();
          break;
        case 'photo-preset': {
          const hr = Number(target.dataset.time);
          const wx = target.dataset.weather as WeatherType;
          this.photoState = { ...this.photoState, timeOverride: hr, weatherOverride: wx };
          this.callbacks.onUpdatePhotoMode(this.photoState);
          this.callbacks.sendCommand({ type: 'SET_TIME_OF_DAY', hours: hr });
          this.callbacks.sendCommand({ type: 'SET_WEATHER_OVERRIDE', weather: wx });
          this.renderNow();
          break;
        }
        case 'photo-capture':
          this.callbacks.onCapturePhoto();
          break;
        case 'photo-hide-ui':
          this.photoState = { ...this.photoState, hideUi: true };
          this.callbacks.onUpdatePhotoMode(this.photoState);
          this.renderNow();
          break;
        case 'photo-show-ui':
          this.photoState = { ...this.photoState, hideUi: false };
          this.callbacks.onUpdatePhotoMode(this.photoState);
          this.renderNow();
          break;
        case 'set-lang':
          this.settings = { ...this.settings, language: target.dataset.val as Language };
          this.applyRootAttributes();
          this.callbacks.onUpdateSettings(this.settings);
          this.renderNow();
          break;
        case 'set-preset': {
          const preset = target.dataset.val as GraphicsPreset;
          this.settings = {
            ...this.settings,
            graphics: {
              ...this.settings.graphics,
              preset,
              shadows: preset !== 'low',
              bloom: preset !== 'low',
              ao: preset === 'high' || preset === 'ultra',
              clouds: preset !== 'low',
              reflections: preset === 'high' || preset === 'ultra',
              pixelRatioCap: preset === 'low' ? 1 : preset === 'medium' ? 1.25 : preset === 'high' ? 1.5 : 2,
            },
          };
          this.callbacks.onUpdateSettings(this.settings);
          this.renderNow();
          break;
        }
        case 'rebind-key':
          this.rebindingKey = target.dataset.key as keyof UserSettings['keyBindings'];
          this.renderNow();
          break;
      }
    });

    this.root.addEventListener('change', (e) => {
      const target = e.target as HTMLInputElement | HTMLSelectElement;
      const act = target.dataset.act;
      if (!act) return;

      switch (act) {
        case 'overlay-select':
          this.overlayMode = target.value as DataOverlayMode;
          this.callbacks.onSetOverlayMode(this.overlayMode);
          break;
        case 'policy':
          this.callbacks.sendCommand({
            type: 'SET_POLICY',
            key: target.dataset.key as keyof SimSnapshot['policies'],
            value: (target as HTMLInputElement).checked,
          });
          break;
        case 'menu-all-phases':
          this.menuAllPhases = (target as HTMLInputElement).checked;
          break;
        case 'photo-weather': {
          const wx = (target.value || null) as WeatherType | null;
          this.photoState = { ...this.photoState, weatherOverride: wx };
          this.callbacks.onUpdatePhotoMode(this.photoState);
          this.callbacks.sendCommand({ type: 'SET_WEATHER_OVERRIDE', weather: wx });
          break;
        }
        case 'photo-dof':
          this.photoState = { ...this.photoState, dofEnabled: (target as HTMLInputElement).checked };
          this.callbacks.onUpdatePhotoMode(this.photoState);
          break;
        case 'set-colorblind':
          this.settings = { ...this.settings, colorblindMode: target.value as UserSettings['colorblindMode'] };
          this.applyRootAttributes();
          this.callbacks.onUpdateSettings(this.settings);
          break;
        case 'toggle-dev-metrics':
          this.settings = {
            ...this.settings,
            graphics: { ...this.settings.graphics, showDevMetrics: (target as HTMLInputElement).checked },
          };
          this.callbacks.onUpdateSettings(this.settings);
          this.renderNow();
          break;
        case 'audio-subtitles':
          this.settings = {
            ...this.settings,
            audio: { ...this.settings.audio, subtitlesEnabled: (target as HTMLInputElement).checked },
          };
          this.callbacks.onUpdateSettings(this.settings);
          this.renderNow();
          break;
        case 'import-save': {
          const file = (target as HTMLInputElement).files?.[0];
          if (file) {
            file.text().then((txt) => this.callbacks.onImportSave(txt));
          }
          break;
        }
      }
    });

    this.root.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement;
      const act = target.dataset.act;
      if (!act) return;
      const val = Number(target.value);

      switch (act) {
        case 'menu-cash':
          this.menuStartingCash = val;
          this.renderNow();
          break;
        case 'photo-time':
          this.photoState = { ...this.photoState, timeOverride: val };
          this.callbacks.onUpdatePhotoMode(this.photoState);
          this.callbacks.sendCommand({ type: 'SET_TIME_OF_DAY', hours: val });
          break;
        case 'photo-tilt':
          this.photoState = { ...this.photoState, tiltShift: val };
          this.callbacks.onUpdatePhotoMode(this.photoState);
          break;
        case 'fee-landing':
          this.callbacks.sendCommand({ type: 'SET_FEES', landingFeeMultiplier: val });
          break;
        case 'fee-pax':
          this.callbacks.sendCommand({ type: 'SET_FEES', passengerFee: val });
          break;
        case 'fee-wage':
          this.callbacks.sendCommand({ type: 'SET_FEES', wageMultiplier: val });
          break;
        case 'set-ui-scale':
          this.settings = { ...this.settings, uiScale: val };
          this.applyRootAttributes();
          this.callbacks.onUpdateSettings(this.settings);
          break;
        case 'audio-master':
          this.settings = { ...this.settings, audio: { ...this.settings.audio, masterVolume: val } };
          this.callbacks.onUpdateSettings(this.settings);
          break;
        case 'audio-sfx':
          this.settings = { ...this.settings, audio: { ...this.settings.audio, sfxVolume: val } };
          this.callbacks.onUpdateSettings(this.settings);
          break;
        case 'audio-radio':
          this.settings = { ...this.settings, audio: { ...this.settings.audio, radioVolume: val } };
          this.callbacks.onUpdateSettings(this.settings);
          break;
        case 'audio-music':
          this.settings = { ...this.settings, audio: { ...this.settings.audio, musicVolume: val } };
          this.callbacks.onUpdateSettings(this.settings);
          break;
      }
    });
  }
}
