import type { Conditions } from './conditions';
import type { Spot } from './spot';
import type { Species } from '../data/species';

/** Viento que entra de cara al spot (nudos efectivos). */
export function onshoreWind(c: Conditions, spot: Spot): number {
  const diff = ((c.windFrom - spot.facing + 540) % 360) - 180;
  const onshore = 0.6 + 0.4 * Math.max(0, Math.cos((diff * Math.PI) / 180));
  return c.windKn * spot.exposure * onshore;
}

/** Actividad de una especie en un spot con estas condiciones (≈ 0 .. 1.3). */
export function speciesActivity(sp: Species, c: Conditions, spot: Spot): number {
  const season = sp.seasonShore[c.month];
  // El calamar entra al atardecer y de noche; de día se queda profundo y apenas entra.
  const light = 0.22 + 0.78 * c.night + 0.45 * c.twilight;
  const moon = 1 - 0.2 * c.moonIllum * c.night;
  const w = onshoreWind(c, spot);
  const wind = w > 15 ? 0.5 : w > 10 ? 0.78 : 1;
  const turb = 0.55 + 0.45 * c.clarity;
  return season * light * moon * wind * turb;
}
