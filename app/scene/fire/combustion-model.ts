export const COMBUSTION_STEP = 1 / 15;

export const HEAT = {
  ignition: 0.92,
  extinction: 0.57,
  pyrolysis: 0.63,
  kindlingStart: 1.28,
  maxTemperature: 2.6,
  hotAir: 0.21,
  convection: 0.83,
  conduction: 0.14,
  cooling: 0.23,
  outsideCooling: 0.64,
  burningHeat: 0.95,
  radiationLimit: 2.2,
  airSampleOffset: 0.08,
  gasFeedOffset: 0.1,
};
export const RADIATION = {
  rangeSquared: 1.15 ** 2,
  falloffBias: 0.085,
  transfer: 0.05,
  maxSources: 24,
  distanceEpsilon: 1e-6,
};
export const FUEL = {
  fadeFactor: 18,
  maxTemperatureFactor: 1.5,
  airHeat: 1.15,
  burningGas: 2.5,
  heatedGas: 0.45,
  airFeedRampSeconds: 3,
};
export const LIGHT = { maxPower: 1.35, response: 0.042 };
export const WOOD_PROFILES = {
  small: { sections: 3, capacity: 0.75, burn: 0.018, power: 0.46 },
  medium: { sections: 5, capacity: 1.55, burn: 0.005, power: 0.75 },
  large: { sections: 6, capacity: 2.3, burn: 0.003, power: 1 },
};

export function availableFuel(fuel: number): number {
  return Math.min(1, fuel * FUEL.fadeFactor);
}

export function nextSurfaceHeat(
  patch: { temperature: number; burning: boolean },
  capacity: number,
  airHeat: number,
  radiation: number,
  conduction: number,
): number {
  return Math.max(
    0,
    patch.temperature +
      (COMBUSTION_STEP / capacity) *
        (Math.min(HEAT.radiationLimit, radiation) +
          HEAT.convection * (airHeat - patch.temperature) +
          HEAT.conduction * conduction -
          HEAT.cooling * patch.temperature +
          (patch.burning ? HEAT.burningHeat : 0)),
  );
}
