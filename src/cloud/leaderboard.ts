/**
 * Clasificación entre jugadores (Supabase, función egi_leaderboard de supabase/egi.sql): quién lleva
 * más calamares, quién ha sacado el más grande, más peso total y más capturas en barco, en la última
 * semana o desde siempre. Se calcula en la base de datos a partir de las partidas guardadas en la nube,
 * así que solo cuentan los jugadores con cuenta. Solo se enseña el nombre de usuario, nunca el email.
 */
import { tx, LOCALE } from '../i18n';
import { supabase } from './client';
import type { Catch } from '../sim/fishing';

export type BoardKind = 'count' | 'biggest' | 'weight' | 'boat';
export interface BoardRow {
  rank: number;
  username: string;
  value: number;
  is_me: boolean;
}

export const BOARD_KINDS: { id: BoardKind; label: () => string; unit: (v: number) => string }[] = [
  { id: 'count', label: () => tx('Más calamares', 'Most squid'), unit: (v) => `${v}` },
  { id: 'biggest', label: () => tx('El más grande', 'Biggest'), unit: (v) => `${Math.round(v).toLocaleString(LOCALE)} g` },
  { id: 'weight', label: () => tx('Peso total', 'Total weight'), unit: (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kg` : `${Math.round(v)} g`) },
  { id: 'boat', label: () => tx('En barco', 'By boat'), unit: (v) => `${v}` },
];

/** Lo mismo pero con las capturas de este móvil (para enseñar tu marca aunque no haya red). */
export function localValue(kind: BoardKind, catches: Catch[], days: number | null): number {
  const since = days ? Date.now() - days * 864e5 : 0;
  const c = catches.filter((x) => !x.trash && new Date(x.time).getTime() >= since);
  if (kind === 'count') return c.length;
  if (kind === 'boat') return c.filter((x) => x.method && x.method !== 'costa').length;
  if (kind === 'biggest') return c.reduce((a, x) => Math.max(a, x.weightG), 0);
  return c.reduce((a, x) => a + x.weightG, 0);
}

export async function fetchBoard(kind: BoardKind, days: number | null): Promise<BoardRow[]> {
  const sb = await supabase();
  const { data, error } = await sb.rpc('egi_leaderboard', { p_kind: kind, p_days: days });
  if (error) throw error;
  return (data ?? []) as BoardRow[];
}

/** Monta la clasificación (pestañas y lista) dentro de un elemento. */
export function mountLeaderboard(host: HTMLElement, catches: Catch[]) {
  let kind: BoardKind = 'count';
  let days: number | null = 7;
  host.innerHTML = `<div class="lb-tabs">${BOARD_KINDS.map((k) => `<button data-k="${k.id}">${k.label()}</button>`).join('')}</div>
    <div class="lb-period"><button data-d="7">${tx('Esta semana', 'This week')}</button><button data-d="0">${tx('Siempre', 'All time')}</button></div>
    <div class="lb-list"></div>`;
  const list = host.querySelector<HTMLElement>('.lb-list')!;
  let seq = 0;
  const paint = async () => {
    host.querySelectorAll<HTMLElement>('[data-k]').forEach((b) => b.classList.toggle('on', b.dataset.k === kind));
    host.querySelectorAll<HTMLElement>('[data-d]').forEach((b) => b.classList.toggle('on', +b.dataset.d! === (days ?? 0)));
    const def = BOARD_KINDS.find((k) => k.id === kind)!;
    const mine = localValue(kind, catches, days);
    list.innerHTML = `<p class="lb-note">${tx('Cargando...', 'Loading...')}</p>`;
    const my = ++seq;
    try {
      const rows = await fetchBoard(kind, days);
      if (my !== seq) return;
      const meIn = rows.some((r) => r.is_me);
      list.innerHTML = rows.length
        ? `<ol>${rows
            .map((r) => `<li class="${r.is_me ? 'me' : ''} ${r.rank <= 3 ? `top${r.rank}` : ''}"><span class="lb-pos">${r.rank}</span><b>${esc(r.username)}</b><span class="lb-v">${def.unit(Number(r.value))}</span></li>`)
            .join('')}</ol>${meIn ? '' : `<p class="lb-note">${tx('Tú', 'You')}: <b>${def.unit(mine)}</b> · ${tx('entra con tu cuenta para aparecer en la clasificación', 'sign in to appear in the ranking')}</p>`}`
        : `<p class="lb-note">${tx('Todavía no hay nadie: ¡sé el primero!', 'Nobody yet: be the first!')} ${tx('Tú', 'You')}: <b>${def.unit(mine)}</b></p>`;
    } catch {
      if (my !== seq) return;
      list.innerHTML = `<p class="lb-note">${tx('No se puede cargar la clasificación ahora (sin conexión o aún no activada).', 'The ranking cannot be loaded right now (offline or not enabled yet).')} ${tx('Tu marca', 'Your mark')}: <b>${def.unit(mine)}</b></p>`;
    }
  };
  host.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    if (b.dataset.k) kind = b.dataset.k as BoardKind;
    else if (b.dataset.d !== undefined) days = +b.dataset.d || null;
    else return;
    void paint();
  });
  void paint();
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
