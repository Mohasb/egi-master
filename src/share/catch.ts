/**
 * Tarjeta de una captura: elige qué datos salen (especie, peso, talla, sitio, método, jibionera,
 * fecha, usuario), el sello de tamaño, el tema (normal, oro, kraken) y la guasa del Capitán.
 */
import { tx } from '../i18n';
import { SPECIES } from '../data/species';
import { speciesArt } from '../ui/art';
import { sizeClass } from '../ui/fx/quips';
import type { Catch } from '../sim/fishing';
import type { CardTheme } from './card';
import type { ShareSpec } from './index';
import { catchShareText, fmtWeight, fmtWhen, methodName, multiCount, multiName, shareFileName } from './text';

export interface CatchShareCtx {
  /** Nombre del sitio (si no viene, el guardado en la captura). */
  place?: string;
  /** Jibionera (si no viene, la guardada en la captura). */
  jig?: string;
  /** Usuario con sesión (solo el nombre de usuario, nunca email ni nombre real). */
  username?: string;
  /** Récord personal. */
  record?: boolean;
  /** Muy pequeña (solo se puede soltar). */
  small?: boolean;
}

/** Captura tal y como se guarda (con sitio y jibionera opcionales). */
export type SharedCatch = Catch & { spot?: string; jig?: string };

/** Frases del Capitán para presumir (en tercera persona: las lee quien recibe el mensaje). */
const BRAG: Record<string, () => string> = {
  tiny: () => tx('Lo han pescado con lupa. Pero lo han pescado.', 'Caught with a magnifying glass. But caught.'),
  snack: () => tx('Para una tapa da. Para presumir, por lo visto, también.', 'Enough for a bar snack. And for bragging, apparently.'),
  meal: () => tx('Cena para dos. Si no se la come por el camino.', 'Dinner for two. If it survives the walk home.'),
  beast: () => tx('Media escollera llora de envidia. La otra media miente.', 'Half the breakwater is crying with envy. The other half is lying.'),
  monster: () => tx('Esto no cabe ni en mi sartén. Y tengo sartén de pirata.', 'That will not fit in my pan. And I own a pirate-size pan.'),
  legend: () => tx('He visto krakens más pequeños. Bueno, no he visto ninguno.', 'I have seen smaller krakens. Well, I have never seen one.'),
  double: () => tx('Dos de una tacada. Esto ya es avaricia, grumete.', 'Two in one go. That is just greedy, deckhand.'),
  triple: () => tx('Tres a la vez. Voy a tener que esconder mi récord.', 'Three at once. I will have to hide my own record.'),
  record: () => tx('Récord personal. Ya no hay quien le aguante en el muelle.', 'Personal best. Nobody on the quay can stand them now.'),
};

/** Tema de la tarjeta según la captura. */
export function catchTheme(c: Pick<Catch, 'boss' | 'extra'>, clsId: string, record: boolean): CardTheme {
  if (c.boss) return 'kraken';
  if (record || multiCount(c) > 1 || clsId === 'monster' || clsId === 'beast') return 'gold';
  return 'sea';
}

/** Datos que salen en la tarjeta (máx. 6, en orden de importancia). */
export function catchStats(c: SharedCatch, ctx: CatchShareCtx): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  const n = multiCount(c);
  if (n > 1) {
    const total = c.weightG + (c.extra ?? []).reduce((a, b) => a + b, 0);
    out.push({ label: tx('Total', 'Total'), value: `${fmtWeight(total)} (${n})` });
    out.push({ label: tx('Los otros', 'The others'), value: (c.extra ?? []).map((w) => fmtWeight(w)).join(' + ') });
  }
  if (c.mantleCm > 0) out.push({ label: tx('Talla (manto)', 'Size (mantle)'), value: `${c.mantleCm.toFixed(1).replace('.', tx(',', '.'))} cm` });
  const place = ctx.place ?? c.spot;
  if (place) out.push({ label: tx('Sitio', 'Spot'), value: place });
  out.push({ label: tx('Método', 'Method'), value: methodName(c.method) });
  const jig = ctx.jig ?? c.jig;
  if (jig) out.push({ label: tx('Jibionera', 'Jig'), value: jig });
  const when = fmtWhen(c.time);
  if (when) out.push({ label: tx('Fecha', 'Date'), value: when });
  if (out.length < 6 && c.depth > 0) out.push({ label: tx('Profundidad', 'Depth'), value: `${c.depth.toFixed(1).replace('.', tx(',', '.'))} m` });
  return out.slice(0, 6);
}

/** Todo lo de la tarjeta y el mensaje para una captura. */
export function catchShareSpec(c: SharedCatch, ctx: CatchShareCtx = {}): ShareSpec {
  const sp = SPECIES[c.species];
  const cls = sizeClass(c.weightG, sp.weightG, !!ctx.small, c.boss);
  const n = multiCount(c);
  const record = !!ctx.record;
  const quoteKey = c.boss ? 'legend' : n >= 3 ? 'triple' : n === 2 ? 'double' : record ? 'record' : cls.id;
  const user = ctx.username?.trim();
  const title = c.boss ? tx('El Kraken del puerto', 'The Harbour Kraken') : sp.common;
  return {
    theme: catchTheme(c, cls.id, record),
    ribbon: c.boss ? tx('Kraken', 'Kraken') : n > 1 ? multiName(n) : record ? tx('Récord', 'Record') : undefined,
    // El Kraken, en rojo oscuro (la lámina del calamar teñida).
    art: c.boss ? speciesArt(c.species).replace(/#e8b8ac/gi, '#c2334f').replace(/#9a3b34/gi, '#4a0a1c') : speciesArt(c.species),
    rays: c.boss || record || n > 1 || cls.id === 'monster' || cls.id === 'beast',
    stamp: cls.name,
    kicker: user ? tx(`Captura de @${user}`, `Caught by @${user}`) : c.boss ? tx('Captura legendaria', 'Legendary catch') : tx('Nueva captura', 'New catch'),
    title,
    subtitle: sp.latin,
    big: fmtWeight(c.weightG),
    stats: catchStats(c, ctx),
    quote: (BRAG[quoteKey] ?? BRAG.meal)(),
    cta: c.boss ? tx('¿Te atreves? Juega gratis', 'Dare to try? Play free') : tx('¿Me superas? Juega gratis', 'Can you beat it? Play free'),
    text: catchShareText({ species: c.species, common: sp.common, weightG: c.weightG, place: ctx.place ?? c.spot, method: c.method, boss: c.boss, extra: c.extra, record }),
    filename: shareFileName(['egi-master', c.boss ? 'kraken' : sp.common, `${Math.round(c.weightG)}g`]),
  };
}
