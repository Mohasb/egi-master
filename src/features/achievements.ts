/**
 * Logros del perfil, calculados a partir del guardado. Una vez conseguido, un logro queda apuntado
 * aunque el dato baje (la reputación, por ejemplo) y su recompensa se cobra una sola vez.
 */
import { ensureStats, isNight, isSquid, ZONES, type FeatSave } from './state';

export type Bi = [string, string];
export type Tier = 'bronze' | 'silver' | 'gold';
export type Emblem = 'squid' | 'scale' | 'kraken' | 'release' | 'bottle' | 'star' | 'map' | 'moon' | 'book';

export interface Achievement {
  id: string;
  t: Bi;
  d: Bi;
  goal: number;
  reward: number;
  tier: Tier;
  emblem: Emblem;
  value: (s: FeatSave) => number;
}

/** Recetas distintas cocinadas. */
const cooked = (s: FeatSave) => Object.values(s.cookbook ?? {}).filter((e) => e && e.n > 0).length;
const fish = (s: FeatSave) => s.catches.filter((c) => !c.trash);
/** Calamares: los de la lista de capturas o el contador del vigía, lo que sea mayor (la lista se recorta a 300). */
const squidCount = (s: FeatSave) => Math.max(s.catches.filter(isSquid).length, s.fstats?.squid ?? 0);

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first', t: ['Primera tinta', 'First ink'], d: ['Tu primera captura', 'Your first catch'], goal: 1, reward: 50, tier: 'bronze', emblem: 'squid', value: (s) => fish(s).length },
  { id: 'squid10', t: ['Calamarero', 'Squidder'], d: ['Saca 10 calamares', 'Land 10 squid'], goal: 10, reward: 100, tier: 'bronze', emblem: 'squid', value: squidCount },
  { id: 'squid50', t: ['Manos de tinta', 'Inky hands'], d: ['Saca 50 calamares', 'Land 50 squid'], goal: 50, reward: 250, tier: 'silver', emblem: 'squid', value: squidCount },
  { id: 'squid100', t: ['Lonja llena', 'Full market'], d: ['Saca 100 calamares', 'Land 100 squid'], goal: 100, reward: 500, tier: 'gold', emblem: 'squid', value: squidCount },
  { id: 'kilo', t: ['Calamar de kilo', 'Kilo squid'], d: ['Un calamar de 1 kg o más', 'A squid of 1 kg or more'], goal: 1000, reward: 300, tier: 'silver', emblem: 'scale', value: (s) => fish(s).filter(isSquid).reduce((a, c) => Math.max(a, c.weightG), 0) },
  { id: 'kraken', t: ['El Kraken del puerto', 'The Harbour Kraken'], d: ['Saca el calamar gigante', 'Land the giant squid'], goal: 1, reward: 500, tier: 'gold', emblem: 'kraken', value: (s) => fish(s).filter((c) => c.boss).length },
  { id: 'release10', t: ['Guardián del mar', 'Sea guardian'], d: ['Suelta 10 pequeños', 'Release 10 small ones'], goal: 10, reward: 200, tier: 'silver', emblem: 'release', value: (s) => s.fstats?.releasedSmall ?? 0 },
  { id: 'trash10', t: ['Puerto limpio', 'Clean harbour'], d: ['Saca 10 basuras del fondo', 'Pull up 10 pieces of rubbish'], goal: 10, reward: 150, tier: 'bronze', emblem: 'bottle', value: (s) => s.cleaned },
  { id: 'legend', t: ['Leyenda del muelle', 'Legend of the quay'], d: ['Llega a 85 de reputación', 'Reach 85 reputation'], goal: 85, reward: 400, tier: 'gold', emblem: 'star', value: (s) => s.reputation },
  { id: 'zones', t: ['Trotacostas', 'Coast roamer'], d: ['Saca algo en los 3 sitios', 'Land something at all 3 spots'], goal: ZONES.length, reward: 200, tier: 'silver', emblem: 'map', value: (s) => s.fstats?.zones.length ?? 0 },
  { id: 'night20', t: ['Búho del muelle', 'Quay owl'], d: ['20 capturas de noche', '20 catches at night'], goal: 20, reward: 150, tier: 'bronze', emblem: 'moon', value: (s) => fish(s).filter(isNight).length },
  { id: 'chef1', t: ['Primera receta', 'First recipe'], d: ['Cocina un plato del recetario del Capitán', "Cook a dish from the Captain's recipe book"], goal: 1, reward: 80, tier: 'bronze', emblem: 'book', value: (s) => cooked(s) },
  { id: 'cookbook', t: ['Recetario completo', 'Full recipe book'], d: ['Las 9 recetas del Capitán', "All 9 of the Captain's recipes"], goal: 9, reward: 600, tier: 'gold', emblem: 'book', value: (s) => cooked(s) },
  { id: 'krakenChef', t: ['Cocinero del Kraken', 'Kraken chef'], d: ['Cocina el Kraken a la gallega', 'Cook the Kraken Galician style'], goal: 1, reward: 300, tier: 'gold', emblem: 'kraken', value: (s) => (s.cookbook?.kraken ? 1 : 0) },
  { id: 'species', t: ['Naturalista', 'Naturalist'], d: ['Calamar y chipirón en el cuaderno', 'Squid and little squid in the log'], goal: 2, reward: 100, tier: 'bronze', emblem: 'book', value: (s) => new Set(fish(s).filter(isSquid).map((c) => c.species)).size },
];

export interface AchView {
  a: Achievement;
  /** Valor actual (recortado a goal). */
  v: number;
  got: boolean;
  claimed: boolean;
}

/** Calcula todos los logros y apunta en el guardado los recién conseguidos. Devuelve si cambió algo. */
export function syncAchievements(s: FeatSave): { list: AchView[]; changed: boolean } {
  ensureStats(s);
  const st = (s.achievements ??= {});
  let changed = false;
  const list = ACHIEVEMENTS.map((a) => {
    const raw = a.value(s);
    if (!st[a.id] && raw >= a.goal) {
      st[a.id] = 'got';
      changed = true;
    }
    const got = !!st[a.id];
    return { a, v: got ? a.goal : Math.min(a.goal, raw), got, claimed: st[a.id] === 'claimed' };
  });
  return { list, changed };
}

/** Cobra la recompensa de un logro conseguido (una vez). Devuelve los doblones cobrados. */
export function claimAchievement(s: FeatSave, id: string): number {
  const { list } = syncAchievements(s);
  const it = list.find((x) => x.a.id === id);
  if (!it || !it.got || it.claimed) return 0;
  s.achievements![id] = 'claimed';
  s.doblones += it.a.reward;
  return it.a.reward;
}
