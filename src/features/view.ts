/**
 * Pantallas funcionales: Retos del día, Logros y Personalizar.
 * ui/features.ts pinta el marco (cabecera, capitán) y llama a estas funciones para el contenido.
 */
import { tx, LOCALE } from '../i18n';
import { COIN, ICON } from '../ui/icons';
import { writeSave, type SaveData } from '../save';
import { DEFAULT_LOOK, type AnglerLook } from '../render/angler';
import { ensureDay, nextMidnight } from './state';
import { ensureDish } from './cooking';
import { RECIPE, recipeArt } from '../data/recipes';
import { STREAK_DAYS, STREAK_REWARD, CHEST_REWARD, chestReward, claimChest, claimTask, dailyTasks, taskComplete, taskDone, type DailyTask } from './daily';
import { ACHIEVEMENTS, claimAchievement, syncAchievements, type Emblem, type Tier } from './achievements';
import { delegateShare, shareChip } from '../share';
import { achievementShareSpec } from '../share/more';
import { profile } from '../cloud/account';

export interface ViewCtx {
  save: SaveData;
  /** Vuelve a pintar la pantalla actual conservando el scroll. */
  rerender: () => void;
}

const t = (p: [string, string]) => tx(p[0], p[1]);
const coinN = (n: number) => `<span class="ft-coin">${COIN}<b>${n.toLocaleString(LOCALE)}</b></span>`;
const bar = (p: number) => `<span class="ft-bar"><i style="width:${Math.round(Math.max(0, Math.min(1, p)) * 100)}%"></i></span>`;
const CHECK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;

/** Título de sección con icono. */
export const featTitle = (icon: string, label: string, extra = '') => `<h3 class="ft-h3"><span class="ft-h3ic">${icon}</span>${label}${extra}</h3>`;

/** Tras cobrar: guarda, actualiza los doblones de la cabecera y avisa al puerto. */
function paid(ctx: ViewCtx, root: HTMLElement, n: number, from?: HTMLElement) {
  if (n <= 0) return;
  writeSave(ctx.save);
  const hc = root.closest('#feat')?.querySelector('.ft-coins b');
  if (hc) hc.textContent = ctx.save.doblones.toLocaleString(LOCALE);
  document.dispatchEvent(new Event('menu-closed'));
  const r = from?.getBoundingClientRect();
  ctx.rerender();
  if (r) {
    const pop = document.createElement('div');
    pop.className = 'ft-pop';
    pop.innerHTML = `${COIN}<b>+${n.toLocaleString(LOCALE)}</b>`;
    pop.style.left = `${r.left + r.width / 2}px`;
    pop.style.top = `${r.top}px`;
    document.body.appendChild(pop);
    setTimeout(() => pop.remove(), 1300);
  }
}

/* ================================================================ Retos del día */

const TASK_IC: Record<DailyTask['kind'], string> = {
  squid: ICON.target,
  catches: ICON.box,
  big: ICON.trophy,
  night: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M15 3.5a8.5 8.5 0 1 0 5.5 13 7 7 0 0 1-5.5-13z"/></svg>`,
  trash: ICON.wave,
  releaseSmall: ICON.hand,
  release: ICON.hand,
  zone: ICON.map,
};

export function dailyHtml(save: SaveData, now = new Date()): string {
  const d = ensureDay(save, now);
  const tasks = dailyTasks(d.day);
  const done = d.claimed.length;
  const chestReady = done >= 3 && !d.chest;
  // Racha mostrada: si hoy aún no se ha abierto el cofre, la de ayer sigue viva.
  const streak = d.streak;
  const inCycle = streak % STREAK_DAYS || (streak > 0 && d.chest ? STREAK_DAYS : 0);
  const nextChest = chestReward(d.chest ? streak : streak + 1);
  const rows = tasks
    .map((k, i) => {
      const v = taskDone(k, d.prog);
      const ok = taskComplete(k, d.prog);
      const claimed = d.claimed.includes(i);
      const prog = k.kind === 'big' ? `${d.prog.maxSquidG ? `${Math.min(d.prog.maxSquidG, 99999)} g` : '—'} / ${k.goal} g` : `${v}/${k.goal}`;
      const side = claimed
        ? `<span class="ft-paid">${CHECK}<small>${tx('Cobrado', 'Claimed')}</small></span>`
        : ok
          ? `<button class="ft-btn sm amber ft-claim" data-claim="${i}">${tx('Reclamar', 'Claim')}${coinN(k.reward)}</button>`
          : `<span class="ft-rv">${coinN(k.reward)}</span>`;
      return `<div class="ft-card ft-task ${ok ? 'done' : ''} ${claimed ? 'claimed' : ''}"><span class="ft-tic2">${claimed ? CHECK : TASK_IC[k.kind]}</span><span class="ft-rt"><b>${t(k.t)}</b>${bar(v / k.goal)}<small>${prog}</small></span>${side}</div>`;
    })
    .join('');
  const chestSide = d.chest
    ? `<span class="ft-paid">${CHECK}<small>${tx('Abierto', 'Opened')}</small></span>`
    : chestReady
      ? `<button class="ft-btn sm amber ft-claim" data-chest>${tx('Abrir', 'Open')}${coinN(nextChest)}</button>`
      : `<span class="ft-rv">${coinN(nextChest)}</span>`;
  return `
    <div class="ft-renew">${ICON.clock}<span>${tx('Se renuevan en', 'New ones in')}</span><b data-until="${nextMidnight(now)}">--:--:--</b></div>
    <div class="ft-list">${rows}</div>
    ${(() => {
      // Plato del día (WP3): lo pide el Capitán; se cocina desde la ficha de captura y paga el doble de la lonja.
      const dish = ensureDish(save, now);
      const r = RECIPE[dish.recipe];
      return `<div class="ft-card ft-task ${dish.done ? 'done claimed' : ''}"><span class="ft-tic2">${dish.done ? CHECK : recipeArt(r)}</span><span class="ft-rt"><b>${tx('Plato del día', 'Dish of the day')}: ${r.name}</b><small>${r.text} · ${tx('cocínalo desde la ficha: paga el doble de la lonja y +2 de reputación', 'cook it from the catch card: pays double the market and +2 reputation')}</small></span>${dish.done ? `<span class="ft-paid">${CHECK}<small>${tx('Servido', 'Served')}</small></span>` : `<span class="ft-rv">×2</span>`}</div>`;
    })()}
    <div class="ft-card ft-chest ${chestReady ? 'ready' : ''} ${d.chest ? 'claimed' : ''}"><span class="ft-chestic">${d.chest ? ICON.gift : ICON.chest}</span><span class="ft-rt"><b>${tx('Cofre del día', 'Daily chest')}</b><small>${tx('Cobra los 3 encargos', 'Claim all 3 jobs')} · ${done}/3</small>${bar(done / 3)}</span>${chestSide}</div>
    <div class="ft-card ft-streak"><b>${tx('Racha', 'Streak')}: ${streak} ${streak === 1 ? tx('día', 'day') : tx('días', 'days')}</b>
      <div class="ft-dots">${Array.from({ length: STREAK_DAYS }, (_, i) => `<i class="${i < inCycle ? 'on' : ''} ${i === STREAK_DAYS - 1 ? 'big' : ''}">${i === STREAK_DAYS - 1 ? ICON.gift : i + 1}</i>`).join('')}</div>
      <small class="ft-streakn">${tx(`Abre el cofre ${STREAK_DAYS} días seguidos: el séptimo vale ${STREAK_REWARD} en vez de ${CHEST_REWARD}.`, `Open the chest ${STREAK_DAYS} days in a row: the seventh is worth ${STREAK_REWARD} instead of ${CHEST_REWARD}.`)}</small>
    </div>
    <p class="ft-note">${tx('Cuenta lo que pescas a partir de hoy. Las sueltas se apuntan al devolver la pieza al agua.', 'Counts what you catch from today on. Releases count when you put the catch back.')}</p>`;
}

export function bindDaily(root: HTMLElement, ctx: ViewCtx) {
  root.querySelectorAll<HTMLButtonElement>('[data-claim]').forEach((b) =>
    b.addEventListener('click', () => paid(ctx, root, claimTask(ctx.save, Number(b.dataset.claim)), b)),
  );
  root.querySelector<HTMLButtonElement>('[data-chest]')?.addEventListener('click', (e) => paid(ctx, root, claimChest(ctx.save), e.currentTarget as HTMLElement));
  // A medianoche, retos nuevos (si la pantalla sigue abierta).
  const ms = nextMidnight() - Date.now() + 1000;
  const tm = window.setTimeout(() => {
    if (root.isConnected && root.querySelector('.ft-task')) ctx.rerender();
  }, Math.min(ms, 2 ** 31 - 1));
  // Si el progreso cambia con la pantalla abierta (no debería: es una pantalla del puerto), no pasa nada.
  void tm;
}

/* ================================================================ Logros */

const TIER: Record<Tier, { a: string; b: string; r1: string; r2: string }> = {
  bronze: { a: '#d99a5b', b: '#8a5226', r1: '#c0392b', r2: '#2c6fbb' },
  silver: { a: '#e3eaee', b: '#7d8a93', r1: '#2c6fbb', r2: '#e8eef2' },
  gold: { a: '#ffd25e', b: '#a06d10', r1: '#c0392b', r2: '#f2b33d' },
};

const EMBLEM: Record<Emblem, string> = {
  squid: '<path d="M0-11c4.5 3 6 8.5 4.6 14H-4.6C-6-2.5-4.5-8 0-11z"/><path d="M-4.6-1l-3 2.5M4.6-1l3 2.5" /><path d="M-3.5 3l-2 7M-1.2 3l-.6 8M1.2 3l.6 8M3.5 3l2 7"/><circle cx="-1.8" cy="-1" r=".9" class="fill"/><circle cx="1.8" cy="-1" r=".9" class="fill"/>',
  scale: '<path d="M-8 9h16l-3.2-12.5h-9.6z"/><path d="M-3-3.5a3 3 0 1 1 6 0"/><path d="M-1.5 1.5l2-1.8V7"/>',
  kraken: '<path d="M0-7c5 2.5 6.5 7 5.5 11H-5.5C-6.5-0-5-4.5 0-7z"/><path d="M-5 4c-3 1-5 4-4 7M-2 4c-1 3 0 6 2 7M2 4c1 3 0 6-2 7M5 4c3 1 5 4 4 7"/><path d="M-5-8l2.5-4 2.5 3 2.5-3 2.5 4"/><circle cx="-2" cy="0" r=".9" class="fill"/><circle cx="2" cy="0" r=".9" class="fill"/>',
  release: '<path d="M0-11v12M-4.5-3.5L0 1l4.5-4.5"/><path d="M-10 6c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2"/><path d="M-8 10.5c2 0 2-1.5 4-1.5s2 1.5 4 1.5 2-1.5 4-1.5 2 1.5 4 1.5"/>',
  bottle: '<path d="M-2-11h4v4.5c3 1.5 4 3.5 4 6V9a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2V-.5c0-2.5 1-4.5 4-6z"/><path d="M-6 1h12"/>',
  star: '<path d="M0-10.5l3 6.4 7 .8-5.2 4.8 1.4 7L0 5 -6.2 8.5l1.4-7L-10-3.3l7-.8z"/>',
  map: '<path d="M-10-6l6.5-3 7 3 6.5-3v15l-6.5 3-7-3-6.5 3z"/><path d="M-3.5-9v15M3.5-6v15"/>',
  moon: '<path d="M3.5-10A10 10 0 1 0 9 4 8 8 0 0 1 3.5-10z"/><path d="M-4-6l.7 1.6 1.6.7-1.6.7L-4-1.4l-.7-1.6-1.6-.7 1.6-.7z" class="fill"/>',
  book: '<path d="M0-6c-3-2-6.5-2-10-1v14c3.5-1 7-1 10 1 3-2 6.5-2 10-1V-7c-3.5-1-7-1-10 1z"/><path d="M0-6V8"/>',
};

/** Medalla dibujada: cinta, disco del metal del nivel y emblema. Bloqueada: gris con candado. */
export function medalSvg(tier: Tier, emblem: Emblem, locked: boolean) {
  const c = locked ? { a: '#5d6b75', b: '#36414a', r1: '#46525b', r2: '#5d6b75' } : TIER[tier];
  const ink = locked ? '#26303a' : '#2a1606';
  return `<svg viewBox="0 0 48 58" aria-hidden="true">
    <path d="M13 2h9l5 16h-9z" fill="${c.r1}" stroke="#05070d" stroke-width="2" stroke-linejoin="round"/>
    <path d="M35 2h-9l-5 16h9z" fill="${c.r2}" stroke="#05070d" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="24" cy="37" r="18" fill="${c.b}" stroke="#05070d" stroke-width="2.4"/>
    <circle cx="24" cy="37" r="14.5" fill="${c.a}" stroke="${c.b}" stroke-width="1.6"/>
    ${locked ? '' : `<path d="M13.5 30a12 12 0 0 1 8-7" stroke="#fff" stroke-opacity=".7" stroke-width="2" fill="none" stroke-linecap="round"/>`}
    <g transform="translate(24 37) scale(0.92)" fill="none" stroke="${ink}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" opacity="${locked ? 0.55 : 1}" class="ft-emb">${EMBLEM[emblem].replace(/class="fill"/g, `fill="${ink}" stroke="none"`)}</g>
    ${locked ? `<g transform="translate(33 46)"><rect x="-6" y="-3" width="12" height="9" rx="2" fill="#e8eef2" stroke="#05070d" stroke-width="1.8"/><path d="M-3.5-3v-2.2a3.5 3.5 0 0 1 7 0V-3" fill="none" stroke="#05070d" stroke-width="1.8"/></g>` : ''}
  </svg>`;
}

export function achievementsHtml(save: SaveData): string {
  const { list, changed } = syncAchievements(save);
  if (changed) writeSave(save);
  const got = list.filter((x) => x.got).length;
  const cards = list
    .map(({ a, v, got: g, claimed }) => {
      const foot = claimed
        ? `<span class="ft-paid">${CHECK}<small>${tx('Cobrado', 'Claimed')}</small></span>`
        : g
          ? `<button class="ft-btn sm amber ft-claim" data-ach="${a.id}">${coinN(a.reward)}</button>`
          : `<span class="ft-achp">${bar(v / a.goal)}<small>${v.toLocaleString(LOCALE)}/${a.goal.toLocaleString(LOCALE)}${a.id === 'kilo' ? ' g' : ''}</small></span>`;
      return `<div class="ft-medal ${g ? 'got' : 'locked'} ${claimed ? 'claimed' : ''} ${g && !claimed ? 'ready' : ''}"><span class="ft-msvg">${medalSvg(a.tier, a.emblem, !g)}</span><b>${t(a.t)}</b><small>${t(a.d)}</small>${foot}${g ? shareChip('shach', a.id, tx('Compartir', 'Share'), false) : ''}</div>`;
    })
    .join('');
  return `<p class="ft-achsum"><b>${got}/${list.length}</b> ${tx('conseguidos', 'unlocked')}</p><div class="ft-medals ft-achs">${cards}</div>`;
}

/* ================================================================ Personalizar */

type LookKey = keyof AnglerLook;
export const PALETTES: { k: LookKey; l: [string, string]; c: string[] }[] = [
  { k: 'cap', l: ['Gorra', 'Cap'], c: ['#c9472b', '#2c6fbb', '#1f1d24', '#3f9a6e', '#f2b33d', '#e8eef2'] },
  { k: 'vest', l: ['Chaleco', 'Vest'], c: ['#6b6f3a', '#f2b33d', '#e86a5a', '#2f8f6a', '#e8eef2', '#1f1d24'] },
  { k: 'jacket', l: ['Ropa', 'Clothes'], c: ['#2f5d7c', '#3a2a22', '#5a6470', '#7a3b6b', '#b53a2c', '#2d6b3a'] },
  { k: 'pants', l: ['Pantalón', 'Trousers'], c: ['#3b3f46', '#1f2a44', '#5a4a36', '#6b6f3a', '#2a2a2a', '#8a8f96'] },
  { k: 'boots', l: ['Botas', 'Boots'], c: ['#2a2a2a', '#f2b33d', '#3a5a2a', '#7a3b22', '#e8eef2', '#2c6fbb'] },
  { k: 'skin', l: ['Piel', 'Skin'], c: ['#f1c7a5', '#d9a47e', '#b97f57', '#8d5a3b', '#5e3b26'] },
];

/** Pescador de cuerpo entero con los colores del guardado. */
export function lookSvg(l: AnglerLook) {
  const s = 'stroke="#05070d" stroke-width="2.2" stroke-linejoin="round"';
  return `<svg viewBox="0 0 80 120" aria-hidden="true">
    <ellipse cx="40" cy="114" rx="22" ry="3.5" fill="rgba(0,0,0,.3)"/>
    <path d="M28.5 78h11v28h-11zM40.5 78h11v28h-11z" fill="${l.pants}" ${s}/>
    <path d="M26 103h14v9H24.5c0-4 .3-7 1.5-9zM40 103h14c1.2 2 1.5 5 1.5 9H40z" fill="${l.boots}" ${s}/>
    <path d="M22.5 52l-8 24 6 2.2 8-18M57.5 52l8 24-6 2.2-8-18" fill="${l.jacket}" ${s}/>
    <circle cx="17.5" cy="78" r="3.6" fill="${l.skin}" ${s}/><circle cx="62.5" cy="78" r="3.6" fill="${l.skin}" ${s}/>
    <path d="M23 50c5-3 11-4.5 17-4.5s12 1.5 17 4.5l1.5 31h-37z" fill="${l.jacket}" ${s}/>
    <path d="M28 49c3.5-1.6 7.5-2.4 12-2.4s8.5.8 12 2.4l1 32H27z" fill="${l.vest}" ${s}/>
    <path d="M40 48v33M30.5 62h6.5v6h-6.5zM43 62h6.5v6H43z" fill="none" stroke="#05070d" stroke-width="1.8"/>
    <path d="M35 44h10v5c-3 1.5-7 1.5-10 0z" fill="${l.skin}" ${s}/>
    <circle cx="40" cy="33" r="12.5" fill="${l.skin}" ${s}/>
    <path d="M27.5 30.5c0-8.5 5.2-13.5 12.5-13.5s12.5 5 12.5 13.5z" fill="${l.cap}" ${s}/>
    <path d="M50 28.5c5.5 0 9 .8 11 2.8-3.5 1.8-8 1.8-12.5.9z" fill="${l.cap}" ${s}/>
    <circle cx="35.5" cy="35" r="1.6" fill="#05070d"/><circle cx="44.5" cy="35" r="1.6" fill="#05070d"/>
    <path d="M36 40.5c2.6 1.6 5.4 1.6 8 0" stroke="#05070d" stroke-width="1.8" fill="none" stroke-linecap="round"/>
  </svg>`;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function customizeHtml(save: SaveData): string {
  const l = save.look;
  const rows = PALETTES.map(
    (p) =>
      `<div class="ft-copt"><span>${t(p.l)}</span><span class="ft-sws" role="radiogroup" aria-label="${t(p.l)}">${p.c
        .map((c) => `<button type="button" class="${same(c, l[p.k]) ? 'on' : ''}" style="--c:${c}" data-look="${p.k}" data-c="${c}" role="radio" aria-checked="${same(c, l[p.k])}" aria-label="${t(p.l)} ${c}"></button>`)
        .join('')}</span></div>`,
  ).join('');
  return `<div class="ft-custom live"><div class="ft-cav" id="ftLookPrev">${lookSvg(l)}</div><div class="ft-copts">${rows}
      <button type="button" class="ft-btn sm ft-lookreset" data-look-reset>${tx('Como venía', 'Default')}</button></div></div>
    <p class="ft-note left ft-looknote">${ICON.anchor}<span>${tx('Se guarda al momento. <b>Se verá en el muelle la próxima vez que entres.</b>', 'Saved instantly. <b>You will see it on the quay next time you come in.</b>')}</span></p>`;
}

export function bindProfile(root: HTMLElement, ctx: ViewCtx, onLook?: (l: AnglerLook) => void) {
  root.querySelectorAll<HTMLButtonElement>('[data-ach]').forEach((b) => b.addEventListener('click', () => paid(ctx, root, claimAchievement(ctx.save, b.dataset.ach!), b)));
  // Compartir un logro conseguido (tarjeta con la medalla).
  root.querySelectorAll<HTMLButtonElement>('[data-shach]').forEach((b) =>
    delegateShare(b, 'shach', (id) => {
      const a = ACHIEVEMENTS.find((x) => x.id === id);
      if (!a) return null;
      const { list } = syncAchievements(ctx.save);
      return achievementShareSpec({ title: t(a.t), desc: t(a.d), tier: a.tier, art: medalSvg(a.tier, a.emblem, false), username: profile()?.username, got: list.filter((x) => x.got).length, total: list.length });
    }),
  );
  const prev = root.querySelector('#ftLookPrev');
  const refresh = () => {
    if (prev) prev.innerHTML = lookSvg(ctx.save.look);
    root.querySelectorAll<HTMLButtonElement>('[data-look]').forEach((x) => {
      const on = same(x.dataset.c!, ctx.save.look[x.dataset.look as LookKey]);
      x.classList.toggle('on', on);
      x.setAttribute('aria-checked', String(on));
    });
    writeSave(ctx.save);
    onLook?.(ctx.save.look);
  };
  root.querySelectorAll<HTMLButtonElement>('[data-look]').forEach((b) =>
    b.addEventListener('click', () => {
      ctx.save.look[b.dataset.look as LookKey] = b.dataset.c!;
      refresh();
    }),
  );
  root.querySelector('[data-look-reset]')?.addEventListener('click', () => {
    Object.assign(ctx.save.look, DEFAULT_LOOK);
    refresh();
  });
}

/** Retrato del perfil (busto) con los colores del guardado. */
export const lookBust = (l: AnglerLook) => lookSvg(l).replace('viewBox="0 0 80 120"', 'viewBox="10 12 60 62"');
