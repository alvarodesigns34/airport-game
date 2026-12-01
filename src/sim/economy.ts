import type {
  AirlineContract,
  AirportPhase,
  BuildingEntity,
  EconomyState,
  RivalAirportState,
  SpecializationId,
  StaffMember,
} from '../core/types';
import { AIRLINE_LIST, AIRLINE_SPECS } from '../data/airlines';
import { BUILDING_CATALOG } from '../data/phases';
import type { ScenarioSpec } from '../data/scenarios';
import type { DeterministicRng } from '../core/rng';

export function createInitialEconomy(startingCash: number): EconomyState {
  return {
    cash: startingCash,
    netWorth: startingCash,
    creditRating: 'A',
    landingFeeMultiplier: 1.0,
    passengerFee: 16,
    slotFee: 250,
    parkingFeePerHour: 140,
    fuelPriceIndex: 1.0,
    safEnabled: false,
    electricGseRatio: 0.2,
    solarOutputKw: 0,
    powerDemandKw: 120,
    powerOutageActive: false,
    unionMorale: 82,
    wageMultiplier: 1.0,
    revenueToday: {
      landing: 0,
      passenger: 0,
      slots: 0,
      parking: 0,
      retail: 0,
      dutyFree: 0,
      parkingLot: 0,
      carRental: 0,
      advertising: 0,
      hotel: 0,
      greenSubsidy: 0,
    },
    expensesToday: {
      staff: 0,
      maintenance: 0,
      energy: 0,
      loans: 0,
      fines: 0,
      deicingAndFuel: 0,
    },
    dailyHistory: [],
    loans: [],
  };
}

export function createInitialContracts(): AirlineContract[] {
  return AIRLINE_LIST.map((spec) => ({
    airlineId: spec.id,
    active: spec.id === 'SLR' || spec.id === 'BRX',
    flightsPerDay: spec.id === 'SLR' ? 8 : spec.id === 'BRX' ? 5 : spec.baseFlightsPerDay,
    landingFeeDiscount: 0,
    satisfaction: 74,
    onTimeRate: 90,
    warnings: 0,
    dailyRevenueEstimate: spec.baseFlightsPerDay * 2200,
    threatLeaving: false,
    bankrupt: false,
    allianceMember: spec.tier === 'alliance' || spec.tier === 'flagship',
  }));
}

export function createInitialRival(scenario: ScenarioSpec): RivalAirportState {
  return {
    name: scenario.rivalName,
    icao: scenario.rivalIcao,
    phase: 1,
    reputation: 58,
    landingFeeIndex: 0.96,
    marketShare: 0.48,
    activeAirlines: ['SLR', 'VLC'],
    dailyMovements: 18,
    lastActionEs: 'Operando vuelos regionales estándar.',
    lastActionEn: 'Operating standard regional schedule.',
  };
}

export function computePowerBalance(
  buildings: BuildingEntity[],
  timeOfDayHours: number,
  cloudCover: number,
): { demandKw: number; solarKw: number; hasBackup: boolean } {
  let demandKw = 40;
  let solarRated = 0;
  let hasBackup = false;

  for (const b of buildings) {
    if (!b.active) continue;
    const cat = BUILDING_CATALOG[b.type];
    if (cat.powerKw > 0) {
      demandKw += cat.powerKw;
    } else if (b.type === 'solar_farm') {
      solarRated += Math.abs(cat.powerKw);
    } else if (b.type === 'backup_generator') {
      hasBackup = true;
    }
  }

  // Sun angle factor for photovoltaic solar arrays
  const daylight = Math.max(0, Math.sin(((timeOfDayHours - 6) / 12) * Math.PI));
  const solarKw = Math.round(solarRated * daylight * (1 - cloudCover * 0.55));
  return { demandKw: Math.round(demandKw), solarKw, hasBackup };
}

export function updateCreditRating(economy: EconomyState): void {
  const totalDebt = economy.loans.reduce((sum, l) => sum + l.principalRemaining, 0);
  const ratio = economy.cash / Math.max(100000, totalDebt + 100000);
  if (ratio >= 2.2 && economy.cash > 1200000) economy.creditRating = 'AAA';
  else if (ratio >= 1.5 && economy.cash > 500000) economy.creditRating = 'AA';
  else if (ratio >= 0.9 && economy.cash > 150000) economy.creditRating = 'A';
  else if (ratio >= 0.45 && economy.cash > 0) economy.creditRating = 'BBB';
  else if (economy.cash > -150000) economy.creditRating = 'BB';
  else economy.creditRating = 'B';
}

export function settleDailyEconomy(params: {
  day: number;
  economy: EconomyState;
  buildings: BuildingEntity[];
  staff: StaffMember[];
  contracts: AirlineContract[];
  rival: RivalAirportState;
  specializations: SpecializationId[];
  phase: AirportPhase;
  reputation: number;
  passengersServedToday: number;
  movementsToday: number;
  avgSatisfaction: number;
  scenario: ScenarioSpec;
  rng: DeterministicRng;
}): void {
  const {
    day,
    economy,
    buildings,
    staff,
    contracts,
    rival,
    specializations,
    phase,
    reputation,
    passengersServedToday,
    movementsToday,
    avgSatisfaction,
    scenario,
    rng,
  } = params;

  const isLowCost = specializations.includes('low_cost_base');
  const isPremium = specializations.includes('premium_airport');
  const isGreen = specializations.includes('green_airport');
  const isHub = specializations.includes('connection_hub');

  // Non-aeronautical daily streams (parking lot, car rental, advertising, hotel, green subsidies)
  const parkingCount = buildings.filter((b) => b.type === 'parking_lot').length;
  const hotelCount = buildings.filter((b) => b.type === 'airport_hotel').length;
  const shopCount = buildings.filter((b) => b.type === 'commercial_shop').length;
  const dutyFreeCount = buildings.filter((b) => b.type === 'duty_free').length;
  const vipCount = buildings.filter((b) => b.type === 'vip_lounge').length;

  const retailMult = (isPremium ? 1.5 : 1.0) * (isLowCost ? 0.7 : 1.0) * (0.65 + (avgSatisfaction / 100) * 0.55);
  const paxFactor = Math.max(15, passengersServedToday);

  const parkingLotRev = Math.round(parkingCount * paxFactor * 3.8);
  const carRentalRev = Math.round((parkingCount > 0 ? 1 : 0.3) * paxFactor * 2.4);
  const advertisingRev = Math.round((800 + paxFactor * 2.1) * (0.7 + phase * 0.25));
  const hotelRev = Math.round(hotelCount * (4200 + paxFactor * 6.5) * (isPremium ? 1.35 : 1.0));
  const shopRev = Math.round((shopCount * 5.2 + vipCount * 8.5) * paxFactor * retailMult);
  const dutyFreeRev = Math.round(dutyFreeCount * 11.5 * paxFactor * retailMult);
  const greenSubsidy = isGreen ? Math.round((economy.solarOutputKw * 18 + movementsToday * 180) * 1.2) : 0;

  economy.revenueToday.parkingLot += parkingLotRev;
  economy.revenueToday.carRental += carRentalRev;
  economy.revenueToday.advertising += advertisingRev;
  economy.revenueToday.hotel += hotelRev;
  economy.revenueToday.retail += shopRev;
  economy.revenueToday.dutyFree += dutyFreeRev;
  economy.revenueToday.greenSubsidy += greenSubsidy;

  const extraRev = parkingLotRev + carRentalRev + advertisingRev + hotelRev + shopRev + dutyFreeRev + greenSubsidy;
  economy.cash += extraRev;

  // Daily expenses: staff, building upkeep, energy, loans
  let staffCost = 0;
  for (const s of staff) {
    if (s.active) staffCost += s.salaryPerDay * economy.wageMultiplier;
  }
  let upkeepCost = 0;
  for (const b of buildings) {
    if (b.active) {
      upkeepCost += BUILDING_CATALOG[b.type].dailyUpkeep * (isLowCost && b.type.startsWith('terminal_') ? 0.75 : 1.0);
    }
  }
  const netPowerKw = Math.max(0, economy.powerDemandKw - economy.solarOutputKw);
  const energyCost = Math.round(netPowerKw * (isGreen ? 7.5 : 11.5));

  let loanPaymentTotal = 0;
  for (const loan of economy.loans) {
    if (loan.daysRemaining > 0) {
      const pay = Math.min(loan.principalRemaining + loan.dailyPayment * 0.15, loan.dailyPayment);
      loanPaymentTotal += pay;
      loan.principalRemaining = Math.max(0, loan.principalRemaining - loan.dailyPayment * 0.85);
      loan.daysRemaining--;
    }
  }
  economy.loans = economy.loans.filter((l) => l.daysRemaining > 0 && l.principalRemaining > 50);

  staffCost = Math.round(staffCost);
  upkeepCost = Math.round(upkeepCost);
  loanPaymentTotal = Math.round(loanPaymentTotal);

  economy.expensesToday.staff += staffCost;
  economy.expensesToday.maintenance += upkeepCost;
  economy.expensesToday.energy += energyCost;
  economy.expensesToday.loans += loanPaymentTotal;

  const totalExtraCost = staffCost + upkeepCost + energyCost + loanPaymentTotal;
  economy.cash -= totalExtraCost;

  // Record daily history
  const revTotal = Object.values(economy.revenueToday).reduce((a, b) => a + b, 0);
  const expTotal = Object.values(economy.expensesToday).reduce((a, b) => a + b, 0);
  economy.dailyHistory.push({
    day,
    revenue: Math.round(revTotal),
    expenses: Math.round(expTotal),
    net: Math.round(revTotal - expTotal),
    passengers: passengersServedToday,
    movements: movementsToday,
  });
  if (economy.dailyHistory.length > 60) {
    economy.dailyHistory.shift();
  }

  // Reset daily accumulators
  for (const key of Object.keys(economy.revenueToday) as Array<keyof EconomyState['revenueToday']>) {
    economy.revenueToday[key] = 0;
  }
  for (const key of Object.keys(economy.expensesToday) as Array<keyof EconomyState['expensesToday']>) {
    economy.expensesToday[key] = 0;
  }

  // Net worth & credit rating
  const assetsValue = buildings.reduce((sum, b) => sum + BUILDING_CATALOG[b.type].cost * 0.65, 0);
  const totalDebt = economy.loans.reduce((sum, l) => sum + l.principalRemaining, 0);
  economy.netWorth = Math.round(economy.cash + assetsValue - totalDebt);
  updateCreditRating(economy);

  // Union morale tracks wageMultiplier & average staff fatigue
  const avgFatigue = staff.length > 0 ? staff.reduce((s, m) => s + m.fatigue, 0) / staff.length : 0.2;
  const moraleDelta = (economy.wageMultiplier - 0.96) * 24 - avgFatigue * 12;
  economy.unionMorale = Math.max(15, Math.min(100, Math.round(economy.unionMorale + moraleDelta)));

  // Evaluate airline contract satisfaction & rival airport competitive dynamics
  const hasJetway = buildings.some((b) => b.type === 'jetway');
  const hasCustoms = buildings.some((b) => b.type === 'customs_hall');
  const hasCargo = buildings.some((b) => b.type === 'cargo_terminal');

  for (const contract of contracts) {
    if (!contract.active || contract.bankrupt) continue;
    const spec = AIRLINE_SPECS[contract.airlineId];
    let delta = 0;
    const effectiveFee = economy.landingFeeMultiplier * (1 - contract.landingFeeDiscount);
    if (effectiveFee > 1.08) delta -= (effectiveFee - 1.0) * 18 * spec.feeSensitivity;
    else if (effectiveFee < 0.95) delta += 3.5;

    if (spec.requiresJetway && !hasJetway) delta -= 5;
    if (spec.requiresCustoms && !hasCustoms) delta -= 6;
    if (spec.requiresCargoTerminal && !hasCargo) delta -= 7;
    if (spec.prefersSaf && economy.safEnabled) delta += 5;
    if (isHub && contract.allianceMember) delta += 3;
    if (contract.onTimeRate > 82) delta += 2.5;
    else if (contract.onTimeRate < 65) delta -= 5.5;

    // Rival undercutting pressure
    if (rival.landingFeeIndex + 0.08 < effectiveFee) {
      delta -= 2.2 * scenario.rivalAggression;
    }

    contract.satisfaction = Math.max(10, Math.min(100, Math.round(contract.satisfaction + delta)));
    contract.threatLeaving = contract.satisfaction < 36;
    if (contract.satisfaction < 22) {
      contract.warnings++;
      if (contract.warnings >= 3 && contracts.filter((c) => c.active).length > 1) {
        contract.active = false;
        contract.threatLeaving = false;
        if (!rival.activeAirlines.includes(contract.airlineId)) {
          rival.activeAirlines.push(contract.airlineId);
        }
        rival.lastActionEs = `Captó a ${spec.name} con tasas más competitivas.`;
        rival.lastActionEn = `Poached ${spec.name} with lower landing fees.`;
      }
    } else if (contract.satisfaction > 60) {
      contract.warnings = Math.max(0, contract.warnings - 1);
    }
  }

  // Update AI Rival Airport growth & market share
  if (day % 6 === 0 && rival.phase < Math.min(5, phase + 1) && rng.chance(0.45 * scenario.rivalAggression)) {
    rival.phase = (rival.phase + 1) as AirportPhase;
    rival.reputation = Math.min(94, rival.reputation + 5);
    rival.lastActionEs = `Amplió sus instalaciones a Fase ${rival.phase}.`;
    rival.lastActionEn = `Expanded terminal infrastructure to Phase ${rival.phase}.`;
  } else if (day % 3 === 0) {
    const undercut = rng.chance(0.5);
    rival.landingFeeIndex = Number((undercut ? Math.max(0.75, economy.landingFeeMultiplier - 0.06) : Math.min(1.15, rival.landingFeeIndex + 0.03)).toFixed(2));
    rival.lastActionEs = undercut
      ? `Bajó sus tasas de aterrizaje (${Math.round(rival.landingFeeIndex * 100)}%) para atraer aerolíneas.`
      : `Lanzó campaña comercial regional (${rival.reputation} rep.).`;
    rival.lastActionEn = undercut
      ? `Cut landing fees (${Math.round(rival.landingFeeIndex * 100)}%) to lure regional carriers.`
      : `Launched regional route incentive campaign (${rival.reputation} rep.).`;
  }

  const playerScore = reputation + phase * 12 + (1.2 - economy.landingFeeMultiplier) * 20;
  const rivalScore = rival.reputation + rival.phase * 12 + (1.2 - rival.landingFeeIndex) * 20;
  rival.marketShare = Number(Math.max(0.12, Math.min(0.85, rivalScore / (playerScore + rivalScore))).toFixed(2));
  rival.dailyMovements = Math.round(14 + rival.phase * 16 + rival.marketShare * 35);
}

export function computeFlightRevenue(params: {
  baseLandingFee: number;
  passengers: number;
  connectingPassengers: number;
  cargoTonnes: number;
  economy: EconomyState;
  contract: AirlineContract | undefined;
  specializations: SpecializationId[];
}): { landing: number; passenger: number; slot: number; parking: number } {
  const { baseLandingFee, passengers, connectingPassengers, cargoTonnes, economy, contract, specializations } = params;
  const discount = contract ? contract.landingFeeDiscount : 0;
  const isCargoHub = specializations.includes('cargo_megahub');
  const isConnHub = specializations.includes('connection_hub');
  const isPremium = specializations.includes('premium_airport');

  const landing = Math.round(
    baseLandingFee *
      economy.landingFeeMultiplier *
      (1 - discount) *
      (cargoTonnes > 30 && isCargoHub ? 1.6 : 1.0),
  );
  const paxMult = (isPremium ? 1.25 : 1.0) * (isConnHub && connectingPassengers > 0 ? 1.25 : 1.0);
  const passenger = Math.round((passengers + connectingPassengers * 0.85) * economy.passengerFee * paxMult);
  const slot = Math.round(economy.slotFee * (contract?.allianceMember && isConnHub ? 1.25 : 1.0));
  const parking = Math.round(economy.parkingFeePerHour * (0.6 + cargoTonnes * 0.04));

  return { landing, passenger, slot, parking };
}
