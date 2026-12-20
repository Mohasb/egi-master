/**
 * Ficha de captura con tres destinos (diseño, sección 5): Soltar, Lonja o Cocina del Capitán.
 * También el minijuego de cocina (cortar y sartén), la invitación del Capitán a Lobo de Mar,
 * el recetario (para el Cuaderno) y la chapa del efecto «barriga llena» junto a los doblones.
 */
import { tx, LOCALE } from '../i18n';
import { SPECIES } from '../data/species';
import { GAME } from '../config/game';
import { speciesArt } from './art';
import { CAPTAIN, COIN, ICON } from './icons';
import { RECIPES, RECIPE, recipeArt, type CatchX, type Recipe, type RecipeId } from '../data/recipes';
import { ensureDish, type Buff, type CatchOffer, type Cookbook, type CookSave, type Fate, type Outcome } from '../features/cooking';
import { CookGame, CUT_MARKS, HEAT_ZONE, BURN_AT, chefTip, type CookGrade } from '../features/cookGame';
import * as fx from './fx/epic';
import { line, sizeClass, cardQuip } from './fx/quips';
import '../styles/cook.css';
import { shareButton } from '../share';
import { catchShareSpec } from '../share/catch';
import { profile } from '../cloud/account';

const coinB = (n: number) => `<span class="price">${COIN}<b>${n.toLocaleString(LOCALE)}</b></span>`;
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/></svg>';
const PAN = `<svg viewBox="0 0 120 70" aria-hidden="true" class="ck-pan"><path d="M92 40 h26" stroke="#3a2416" stroke-width="8" stroke-linecap="round"/><ellipse cx="52" cy="42" rx="44" ry="22" fill="#20272e" stroke="#8a96a0" stroke-width="3"/><ellipse cx="52" cy="39" rx="34" ry="14" fill="#3a2a1c"/></svg>`;
/** Manto del calamar sobre la tabla (horizontal, cabeza y patas a la derecha). */
const SQUID_BODY = `<svg viewBox="0 0 200 60" preserveAspectRatio="none" aria-hidden="true" class="mg-body"><path d="M6 30 L26 12 Q90 8 150 16 Q162 30 150 44 Q90 52 26 48 Z" fill="#f2d7c4" stroke="#c99b86" stroke-width="2"/><path d="M14 30 L30 18 L30 42 Z" fill="#e8c2ae"/><ellipse cx="160" cy="30" rx="12" ry="11" fill="#efcfba" stroke="#c99b86" stroke-width="2"/><circle cx="163" cy="26" r="3" fill="#20272e"/><path d="M170 24 Q186 18 198 14 M171 28 Q188 26 198 24 M171 32 Q188 34 198 36 M170 36 Q186 42 198 46" stroke="#e6bba5" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`;
export const MODE_NAME = { arcade: tx('Grumete', 'Deckhand'), realista: tx('Lobo de Mar', 'Sea Dog') } as const;
const X15 = tx('×1,5', '×1.5');

/** Nombre del Capitán en el idioma actual. */
const captainName = () => tx(GAME.mentorName, GAME.mentorName.replace('Capitán', 'Captain'));

function starsHtml(n: number) {
  return `<span class="ck-stars" aria-label="${n} ${tx('estrellas', 'stars')}">${[1, 2, 3].map((i) => `<i class="${i <= n ? 'on' : ''}">${STAR}</i>`).join('')}</span>`;
}

/** Texto del botón Cocina para una receta. */
function cookSub(off: CatchOffer, r: Recipe | null, cookbook: Cookbook): { txt: string; gold: boolean } {
  if (off.small) return { txt: tx('demasiado pequeño', 'too small'), gold: false };
  if (!r) return { txt: tx('sin receta', 'no recipe'), gold: false };
  if (!off.dish.done && off.dish.recipe === r.id) return { txt: tx('Plato del día ×2', 'Dish of the day ×2'), gold: true };
  if (!cookbook[r.id]) return { txt: `${tx('Receta nueva', 'New recipe')}: ${r.name}`, gold: true };
  return { txt: `${tx('Barriga llena', 'Full belly')}: ${r.effect}`, gold: false };
}

export interface CatchCardOpts {
  offer: CatchOffer;
  cookbook: Cookbook;
  /** Aplica la decisión y devuelve lo cobrado (game.ts suma doblones y reputación). */
  onDecide: (fate: Fate, recipe?: RecipeId) => Outcome;
  /** La ficha se ha cerrado (tras soltar, vender o cerrar la tarjeta de cocina). */
  onDone: (o: Outcome) => void;
  /** Sonido de la sartén (opcional: audio.sizzle si existe). */
  onSizzle?: () => void;
  /** Resultado del minijuego de cocina: propina en doblones y si ha salido perfecto (+1 uso del efecto). */
  onCookBonus?: (coins: number, perfect: boolean) => void;
  /** Capturas que ya lleva (con pocas, la ficha explica los destinos; luego habla el Capitán). */
  seen?: number;
  /** Sonidos de la ficha (sello, fanfarria, monedas, chapuzón). */
  sfx?: (k: 'stamp' | 'fanfare' | 'coins' | 'splash') => void;
}

/** Ficha de la captura: sellos, peso animado, estrellas, normativa y los tres destinos. */
export function showCatchCard(c: CatchX, o: CatchCardOpts) {
  const modal = document.getElementById('catchCard')!;
  const panel = document.getElementById('catchPanel')!;
  const sp = SPECIES[c.species];
  const off = o.offer;
  const illegal = sp.legal.kind === 'weight' && sp.legal.value !== undefined && c.weightG < sp.legal.value;
  let recipe = off.recipe;
  const seals: string[] = [];
  if (c.boss) seals.push(`<span class="legend-tag">${tx('Captura legendaria', 'Legendary catch')}</span>`);
  if (off.clean) seals.push(`<span class="ck-seal gold">${tx('Captura limpia', 'Clean catch')}</span>`);
  if (off.record.isRecord && off.record.prevG > 0) seals.push(`<span class="ck-seal rec">${tx('Récord personal', 'Personal best')} +${c.weightG - off.record.prevG} g</span>`);
  if (off.mode === 'realista') seals.push(`<span class="ck-seal mode">${MODE_NAME.realista} ${X15}</span>`);
  const multi = off.recipes.length > 1;
  // Clase de la captura (sello con guasa) y lo que opina el Capitán.
  const cls = sizeClass(c.weightG, sp.weightG, off.small, c.boss);
  const record = off.record.isRecord && off.record.prevG > 0;
  const epic = record || !!c.boss || cls.id === 'monster' || cls.id === 'beast';
  const help = (o.seen ?? 0) < 3;
  panel.classList.add('ck-panel');
  panel.innerHTML = `<div class="ck-left">
    ${seals.length ? `<div class="ck-seals">${seals.join('')}</div>` : ''}
    <div class="ck-artwrap">${epic ? '<i class="ck-rays"></i>' : ''}<div class="card-art ${c.boss ? 'boss' : ''}">${speciesArt(c.species)}</div><span class="ck-class c-${cls.id}">${cls.name}</span></div>
    <h2 class="ck-name">${c.boss ? tx('El Kraken del puerto', 'The Harbour Kraken') : sp.common}</h2>
    <p class="latin">${sp.latin}</p>
    <div class="ck-weight"><b id="ckW">0</b><span>g</span>${starsHtml(off.stars)}${off.combo > 0 ? `<em class="ck-combo">x${off.combo}</em>` : ''}</div>
    <div class="ck-mini">
      <span><b>${c.mantleCm.toFixed(1)} cm</b>${tx('manto', 'mantle')}</span>
      <span><b>${c.x.toFixed(0)} m</b>${tx('distancia', 'distance')}</span>
      <span><b>${c.depth.toFixed(1)} m</b>${tx('profundidad', 'depth')}</span>
    </div><div class="ck-share-row"></div></div><div class="ck-right">
    <p class="legal ${off.small ? 'warn' : ''}">${illegal ? tx('<b>Por debajo de la talla legal:</b> solo se puede soltar. ', '<b>Below the legal size:</b> it can only be released. ') : off.small ? tx('<b>Es muy pequeño:</b> solo se puede soltar. ', '<b>It is very small:</b> it can only be released. ') : ''}${sp.legal.note}</p>
    ${multi ? `<div class="ck-recipes" role="radiogroup" aria-label="${tx('Receta', 'Recipe')}">${off.recipes.map((r) => `<button data-rcp="${r.id}" class="${r.id === recipe?.id ? 'on' : ''}">${r.name}</button>`).join('')}</div>` : ''}
    <div class="ck-fates">
      <button id="ckRelease" class="ck-fate rel ${off.small ? 'hl' : ''}">${ICON.wave}<b>${tx('Soltar', 'Release')}</b><small>${off.release.delta >= 0 ? '+' : ''}${off.release.delta} ${tx('reputación', 'reputation')}</small></button>
      <button id="ckSell" class="ck-fate sell" ${off.small ? 'disabled' : ''}>${ICON.shop}<b>${tx('Lonja', 'Market')}</b><small>${off.small ? tx('demasiado pequeño', 'too small') : `+${coinB(off.sell)}`}</small></button>
      <button id="ckCook" class="ck-fate cook" ${off.small || !recipe ? 'disabled' : ''}>${ICON.gift}<b>${tx('Cocina', 'Cook')}</b><small id="ckCookSub"></small></button>
    </div>
    ${help ? `<p class="legal deal-help">${tx('Soltar sube tu reputación. La lonja paga doblones. En la cocina del Capitán completas el recetario y te llevas un efecto para las siguientes capturas.', "Releasing raises your reputation. The market pays doubloons. In the Captain's kitchen you fill the recipe book and get a boost for your next catches.")}</p>` : `<div class="ck-say"><span class="ck-say-av">${CAPTAIN}</span><p>${record && !c.boss ? line('record') : cardQuip(cls.id)}</p></div>`}</div>`;
  modal.classList.remove('hidden');
  fx.hideQuip(); // en la ficha ya habla el Capitán
  // Compartir la captura (imagen con datos para WhatsApp): sirve en costa y en barco.
  panel.querySelector('.ck-share-row')?.appendChild(
    shareButton(() => catchShareSpec(c, { record, small: off.small, username: profile()?.username }), { delay: 900 }),
  );
  // Entrada: la ficha sube con un pequeño rebote; con récord o pieza gorda, confeti y fanfarria.
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) panel.animate([{ transform: 'translateY(40px) scale(.94)', opacity: 0 }, { transform: 'translateY(-4px) scale(1.01)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'ease-out' });
  const art = panel.querySelector<HTMLElement>('.ck-artwrap')!;
  if (epic) {
    setTimeout(() => {
      if (!art.isConnected) return;
      const [x, y] = fx.centerOf(art);
      fx.burst(x, y, record || c.boss ? 'confetti' : 'star', record || c.boss ? 24 : 12, 170);
      if (record || c.boss) o.sfx?.('fanfare');
    }, 250);
  }
  // Sello de la clase cuando termina de contar el peso.
  const stampEl = panel.querySelector<HTMLElement>('.ck-class')!;
  setTimeout(() => {
    if (!stampEl.isConnected) return;
    stampEl.classList.add('in');
    o.sfx?.('stamp');
    if (cls.id === 'monster' || c.boss) fx.shake(1);
  }, 650);

  const cookBtn = panel.querySelector<HTMLButtonElement>('#ckCook')!;
  const paintCook = () => {
    const s = cookSub(off, recipe, o.cookbook);
    panel.querySelector('#ckCookSub')!.textContent = s.txt;
    cookBtn.classList.toggle('gold', s.gold);
  };
  paintCook();
  panel.querySelectorAll<HTMLButtonElement>('[data-rcp]').forEach((b) =>
    b.addEventListener('click', () => {
      recipe = RECIPE[b.dataset.rcp as RecipeId];
      panel.querySelectorAll('[data-rcp]').forEach((x) => x.classList.toggle('on', x === b));
      paintCook();
    }),
  );

  // Peso con contador animado de 0 a g en 600 ms.
  const wEl = panel.querySelector<HTMLElement>('#ckW')!;
  const t0 = performance.now();
  const tick = (t: number) => {
    const k = Math.min(1, (t - t0) / 600);
    wEl.textContent = Math.round(c.weightG * (1 - (1 - k) ** 3)).toLocaleString(LOCALE);
    if (k < 1 && wEl.isConnected) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  let decided = false;
  const close = (out: Outcome) => {
    modal.classList.add('hidden');
    panel.classList.remove('ck-panel');
    o.onDone(out);
  };
  const decide = (fate: Fate) => {
    if (decided) return;
    decided = true;
    const out = o.onDecide(fate, fate === 'cook' ? recipe?.id : undefined);
    if (out.fate === 'cook' && out.recipe) return cookMoment(panel, out, c.weightG, o.onSizzle, o.onCookBonus, () => close(out));
    // Salida con gracia: al soltarlo, el bicho se va nadando con un chapuzón; al venderlo, lluvia de monedas.
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let wait = 0;
    if (out.fate === 'release') {
      o.sfx?.('splash');
      const a = panel.querySelector<HTMLElement>('.card-art svg, .card-art');
      if (a && !reduced) {
        const [x, y] = fx.centerOf(a);
        a.animate([{ transform: 'none' }, { transform: 'translate(-12px, 6px) rotate(-8deg)', offset: 0.25 }, { transform: 'translate(160px, -40px) rotate(10deg) scale(.6)', opacity: 0 }], { duration: 480, easing: 'ease-in', fill: 'forwards' });
        fx.burst(x, y, 'drop', 14, 120);
        fx.burst(x, y, 'bubble', 8, 70);
        wait = 460;
      }
      fx.quip(line(off.small ? 'releaseSmall' : 'release'), { mood: 'proud', gap: 40000 });
    } else if (out.fate === 'sell') {
      o.sfx?.('coins');
      const b = panel.querySelector('#ckSell');
      if (!reduced) {
        const [x, y] = fx.centerOf(b);
        fx.burst(x, y, 'coin', 12, 110);
        wait = 380;
      }
      fx.quip(line(cls.id === 'snack' ? 'sellTiny' : 'sell'), { mood: 'laugh', gap: 40000 });
    }
    if (wait) setTimeout(() => close(out), wait);
    else close(out);
  };
  panel.querySelector('#ckRelease')!.addEventListener('click', () => decide('release'));
  panel.querySelector('#ckSell')!.addEventListener('click', () => decide('sell'));
  cookBtn.addEventListener('click', () => decide('cook'));
}

const GRADE_TXT: Record<CookGrade, string> = {
  perfecto: tx('¡Perfecto!', 'Perfect!'),
  bien: tx('Bien hecho', 'Well done'),
  pasado: tx('Se te ha pasado', 'Overcooked'),
};

/**
 * Minijuego de cocina (unos 15 s, con un dedo): cortar el calamar en 3 marcas al paso del cuchillo
 * y luego llevar la sartén con el fuego en la zona dorada, dándole la vuelta cuando lo pida.
 * Al acabar sale la nota y la propina del Capitán, y luego la receta como antes.
 */
function cookMoment(panel: HTMLElement, out: Outcome, weightG: number, sizzle: (() => void) | undefined, bonus: CatchCardOpts['onCookBonus'], done: () => void) {
  const r = out.recipe!;
  const g = new CookGame();
  const marks = CUT_MARKS.map((m) => `<i class="mg-mark" style="left:${m * 100}%"></i>`).join('');
  panel.innerHTML = `
    <div class="ck-mg">
      <div class="mg-head"><small>${tx('Cocina del Capitán', "The Captain's kitchen")} · ${r.name}</small><b id="mgTitle">${tx('Corta el calamar', 'Slice the squid')}</b><span id="mgHelp">${tx('Toca cuando el cuchillo pase por cada marca', 'Tap as the knife passes each mark')}</span></div>
      <div class="mg-board" id="mgBoard">
        <div class="mg-squid">${SQUID_BODY}${marks}<i class="mg-cuts" id="mgCuts"></i></div>
        <i class="mg-knife" id="mgKnife"></i>
      </div>
      <div class="mg-fry hidden" id="mgFry">
        <div class="mg-pan">${PAN}<i class="mg-rings" id="mgRings"></i><i class="ck-sz s1"></i><i class="ck-sz s2"></i><i class="ck-sz s3"></i></div>
        <div class="mg-heat"><i class="mg-zone" style="bottom:${HEAT_ZONE[0] * 100}%;height:${(HEAT_ZONE[1] - HEAT_ZONE[0]) * 100}%"></i><i class="mg-burn" style="bottom:${BURN_AT * 100}%"></i><i class="mg-needle" id="mgNeedle"></i></div>
        <div class="mg-prog"><i id="mgProg"></i></div>
      </div>
      <b class="mg-pop" id="mgPop"></b>
    </div>`;
  const box = panel.querySelector<HTMLElement>('.ck-mg')!;
  const $ = (id: string) => panel.querySelector<HTMLElement>('#' + id)!;
  const knife = $('mgKnife'), cuts = $('mgCuts'), title = $('mgTitle'), help = $('mgHelp'), pop = $('mgPop');
  const needle = $('mgNeedle'), prog = $('mgProg'), rings = $('mgRings'), pan = panel.querySelector<HTMLElement>('.mg-pan')!;
  const say = (txt: string, cls: string) => {
    pop.textContent = txt;
    pop.className = `mg-pop show ${cls}`;
    void pop.offsetWidth;
  };
  const down = (e: PointerEvent) => {
    e.preventDefault();
    g.holding = true;
    g.tap();
  };
  const up = () => (g.holding = false);
  box.addEventListener('pointerdown', down);
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
  box.addEventListener('pointerleave', up);
  let last = performance.now();
  const loop = (t: number) => {
    if (!box.isConnected) return;
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    for (const ev of g.update(dt)) {
      if (ev.type === 'cut') {
        cuts.insertAdjacentHTML('beforeend', `<i class="mg-cut ${ev.hit}" style="left:${g.knife * 100}%"></i>`);
        say(ev.hit === 'perfect' ? tx('¡Limpio!', 'Clean!') : ev.hit === 'good' ? tx('Bien', 'Good') : tx('Torcido', 'Crooked'), ev.hit);
      } else if (ev.type === 'fry') {
        g.holding = false;
        setTimeout(() => {
          $('mgBoard').classList.add('hidden');
          $('mgFry').classList.remove('hidden');
          title.textContent = tx('A la sartén', 'Into the pan');
          help.textContent = tx('Mantén pulsado para subir el fuego. Tenlo en la zona dorada', 'Hold to raise the heat. Keep it in the golden zone');
          sizzle?.();
        }, 350);
      } else if (ev.type === 'flipNow') {
        say(tx('¡Dale la vuelta! Toca', 'Flip it! Tap'), 'flip');
        pan.classList.add('ask');
      } else if (ev.type === 'flip') {
        pan.classList.remove('ask');
        if (ev.ok) pan.classList.add('flip');
        say(ev.ok ? tx('¡Vuelta!', 'Flipped!') : tx('Se ha pegado', 'It stuck'), ev.ok ? 'perfect' : 'miss');
      } else if (ev.type === 'burning') {
        say(tx('¡Que se quema!', "It's burning!"), 'miss');
      } else if (ev.type === 'done') {
        finish();
        return;
      }
    }
    knife.style.left = `calc(14px + ${g.knife.toFixed(4)} * (100% - 28px))`;
    needle.style.bottom = `${g.heat * 100}%`;
    needle.classList.toggle('hot', g.heat > BURN_AT);
    prog.style.width = `${Math.min(1, g.done) * 100}%`;
    rings.style.opacity = String(0.25 + g.heat * 0.75);
    rings.style.filter = `sepia(1) saturate(${1 + g.done * 2}) brightness(${1.15 - g.done * 0.35 - g.burn * 0.2})`;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  const finish = () => {
    box.removeEventListener('pointerdown', down);
    const tip = chefTip(g.grade, weightG);
    const perfect = g.grade === 'perfecto';
    bonus?.(tip, perfect);
    setTimeout(() => result(out, g.grade, tip, perfect), 500);
  };

  const result = (out: Outcome, grade: CookGrade, tip: number, perfect: boolean) => {
  const lines: string[] = [];
  if (out.isNew) lines.push(`<b class="ck-new">${tx('¡Nueva receta!', 'New recipe!')}</b>`);
  if (out.dish) lines.push(`<b class="ck-new">${tx('¡Plato del día!', 'Dish of the day!')}</b>`);
  const pay = out.firstCoins + out.dishCoins;
  const buff = out.buff;
  const gradeLine = `<p class="mg-grade ${grade}"><b>${GRADE_TXT[grade]}</b>${tip > 0 ? ` · ${tx('propina del Capitán', "the Captain's tip")} +${coinB(tip)}` : ''}${perfect && buff ? ` · ${tx('+1 de barriga llena', '+1 full belly')}` : ''}</p>`;
  panel.innerHTML = `
    <div class="ck-cook">
      <div class="ck-stage">
        ${PAN}
        <i class="ck-sz s1"></i><i class="ck-sz s2"></i><i class="ck-sz s3"></i><i class="ck-sz s4"></i>
        <div class="ck-page"><div class="ck-page-art">${recipeArt(r)}</div><b>${r.name}</b></div>
      </div>
      <div class="ck-res">
        ${lines.join(' ')}
        <h2>${r.name}</h2>
        ${gradeLine}
        <p>${pay > 0 ? `+${coinB(pay)} ` : ''}${out.dish ? `· +2 ${tx('reputación', 'reputation')}` : ''}</p>
        ${buff ? `<p class="ck-buffline">${tx('Barriga llena', 'Full belly')}: ${r.effect} (${buff.left})</p>` : ''}
        <small class="ck-tap">${tx('Toca para seguir', 'Tap to continue')}</small>
      </div>
    </div>`;
  const card = panel.querySelector<HTMLElement>('.ck-cook')!;
  if (perfect || out.isNew) {
    const [x, y] = fx.centerOf(panel.querySelector('.ck-page'));
    fx.burst(x, y, perfect ? 'star' : 'confetti', 16, 140);
  }
  let ready = false;
  setTimeout(() => {
    card.classList.add('done');
    ready = true;
  }, 1200);
  card.addEventListener('click', () => {
    if (ready) done();
  });
  };
}

/** Invitación del Capitán a Lobo de Mar (una sola vez). */
export function showProInvite(onTry: () => void, onLater: () => void) {
  const modal = document.getElementById('catchCard')!;
  const panel = document.getElementById('catchPanel')!;
  panel.classList.add('ck-panel');
  panel.innerHTML = `
    <div class="ck-invite">
      <div class="ck-cap">${CAPTAIN}</div>
      <b>${captainName()}</b>
      <p>${tx('Pescas como un lobo de mar, grumete. En la lonja pagan más al que no necesita ayuda...', 'You fish like a sea dog, deckhand. The market pays more to those who need no help...')}</p>
      <p class="legal">${tx(`Lobo de Mar: avisos más cortos, recogida con el pulgar y freno a tu gusto. Paga ${X15} doblones y ${X15} de reputación al soltar.`, `Sea Dog: shorter warnings, thumb-speed reeling and your own drag. Pays ${X15} doubloons and ${X15} reputation on release.`)}</p>
      <div class="ck-fates two">
        <button id="ckLater" class="ghost">${tx('Ahora no', 'Not now')}</button>
        <button id="ckTry" class="gold">${tx('Probar Lobo de Mar', 'Try Sea Dog')}</button>
      </div>
    </div>`;
  modal.classList.remove('hidden');
  const close = (f: () => void) => {
    modal.classList.add('hidden');
    panel.classList.remove('ck-panel');
    f();
  };
  panel.querySelector('#ckTry')!.addEventListener('click', () => close(onTry));
  panel.querySelector('#ckLater')!.addEventListener('click', () => close(onLater));
}

/** Recetario del Capitán para el Cuaderno: Plato del día, efecto activo y las 9 láminas. */
export function recipeBookHtml(s: CookSave): string {
  const book = s.cookbook ?? {};
  const dish = ensureDish(s);
  const got = RECIPES.filter((r) => book[r.id]).length;
  const dr = RECIPE[dish.recipe];
  const b = s.buff;
  return `<section class="ck-book">
    <h3>${tx('Recetario del Capitán', "The Captain's recipe book")} <span class="ck-count">${got}/${RECIPES.length}</span></h3>
    ${book.kraken ? `<div class="ck-seal gold ck-title">${tx('Cocinero del Kraken', 'Kraken chef')}</div>` : ''}
    <div class="ck-dish ${dish.done ? 'done' : ''}"><span class="ck-dish-art">${recipeArt(dr)}</span><span><small>${tx('Plato del día', 'Dish of the day')}${dish.done ? ` · ${tx('servido', 'served')}` : ''}</small><b>${dr.name}</b><small>${dr.text} · ${tx('paga el doble de la lonja', 'pays double the market')}</small></span></div>
    ${b ? `<p class="legal ck-active">${tx('Barriga llena', 'Full belly')}: <b>${RECIPE[b.recipe].effect}</b> · ${tx('quedan', 'left')} ${b.left}</p>` : ''}
    <div class="ck-plates">${RECIPES.map((r) => {
      const e = book[r.id];
      return `<div class="ck-plate ${e ? '' : 'locked'}">${recipeArt(r, !e)}<b>${e ? r.name : '?'}</b><small>${r.text}</small>${e ? `<small class="ck-eff">${r.effect} · x${e.n}</small>` : `<small class="ck-eff">${COIN}${r.firstReward}</small>`}</div>`;
    }).join('')}</div>
  </section>`;
}

/** Chapa pequeña junto a los doblones con el efecto activo y las capturas que le quedan. */
export function syncBuffChip(buff: Buff | null | undefined) {
  const coins = document.getElementById('coins');
  if (!coins) return;
  let chip = document.getElementById('buffChip');
  if (!buff) {
    chip?.remove();
    return;
  }
  if (!chip) {
    chip = document.createElement('span');
    chip.id = 'buffChip';
    chip.className = 'buff-chip';
    coins.insertAdjacentElement('afterend', chip);
  }
  const r = RECIPE[buff.recipe];
  chip.title = `${tx('Barriga llena', 'Full belly')}: ${r.effect}`;
  chip.innerHTML = `<span class="bc-ic">${recipeArt(r)}</span><b>${buff.left}</b>`;
}

