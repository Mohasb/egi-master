/**
 * Piezas de interfaz del barco que no son de navegar ni de pescar: el bocadillo del Capitán, el panel
 * de la salida (encargos, nevera y marcador contra los otros barcos), el astillero, el resumen al
 * volver a puerto, el botón de acción según dónde estés (virar nasa, foco, descargar...) y las
 * decisiones de los imprevistos (hélice enganchada).
 */
import { tx, LOCALE } from '../i18n';
import { CAPTAIN, COIN } from '../ui/icons';
import { GAME } from '../config/game';
import { UPGRADES, missionText, upgradePrice, type BoatSave, type UpgradeId } from './progress';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
};
const coins = (n: number) => `<span class="bm-coin">${COIN}<b>${n.toLocaleString(LOCALE)}</b></span>`;
const captain = () => tx(GAME.mentorName, GAME.mentorName.replace('Capitán', 'Captain'));

export interface Score {
  name: string;
  n: number;
  me?: boolean;
}

export class BoatExtras {
  private say: HTMLDivElement;
  private sayTxt: HTMLElement;
  private sayBtns: HTMLElement;
  private sayT = 0;
  private action: HTMLButtonElement;
  private actionCb: (() => void) | null = null;
  private actionKey = '';
  private goals: HTMLDivElement;
  private open = false;

  constructor(
    root: HTMLElement,
    private layer: HTMLElement = root,
  ) {
    this.say = el('div', 'bm-say bm-hidden', root);
    const av = el('div', 'bm-say-av', this.say);
    av.innerHTML = CAPTAIN;
    const body = el('div', 'bm-say-body', this.say);
    el('b', '', body, captain());
    this.sayTxt = el('p', '', body);
    this.sayBtns = el('div', 'bm-say-btns', body);
    this.say.addEventListener('click', (e) => {
      if (!(e.target as HTMLElement).closest('button') && !this.sayBtns.childElementCount) this.hideSay();
    });

    this.action = el('button', 'bm-btn bm-action bm-hidden', root);
    this.action.addEventListener('click', () => this.actionCb?.());

    this.goals = el('div', 'bm-panel bm-goals bm-hidden', root);
  }

  // ---------------------------------------------------------------- Capitán

  /** El Capitán dice algo. Con botones, se queda hasta que eliges; si no, se va solo. */
  sayIt(text: string, opts: { secs?: number; btns?: { label: string; cls?: string; cb: () => void }[] } = {}) {
    this.sayTxt.innerHTML = text;
    this.sayBtns.innerHTML = '';
    for (const b of opts.btns ?? []) {
      const btn = el('button', `bm-btn ${b.cls ?? ''}`, this.sayBtns, b.label);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.hideSay();
        b.cb();
      });
    }
    this.say.classList.remove('bm-hidden');
    this.sayT = opts.btns?.length ? Infinity : (opts.secs ?? 5);
  }

  hideSay() {
    this.say.classList.add('bm-hidden');
    this.sayT = 0;
  }

  get saying() {
    return !this.say.classList.contains('bm-hidden');
  }

  tick(dt: number) {
    if (this.sayT !== Infinity && this.sayT > 0) {
      this.sayT -= dt;
      if (this.sayT <= 0) this.hideSay();
    }
  }

  // ---------------------------------------------------------------- botón de acción

  /** Botón según dónde estás (null lo quita). `key` evita repintar cada frame. */
  setAction(key: string | null, label = '', cb: (() => void) | null = null, gold = false) {
    if ((key ?? '') === this.actionKey) {
      this.actionCb = cb;
      return;
    }
    this.actionKey = key ?? '';
    this.actionCb = cb;
    this.action.textContent = label;
    this.action.classList.toggle('bm-hidden', !key);
    this.action.classList.toggle('bm-cta', gold);
  }

  // ---------------------------------------------------------------- panel de la salida

  /** Panel desplegable: encargos del día, nevera, marcador y astillero. */
  toggleGoals(force?: boolean) {
    this.open = force ?? !this.open;
    this.goals.classList.toggle('bm-hidden', !this.open);
  }

  get goalsOpen() {
    return this.open;
  }

  paintGoals(b: BoatSave, cooler: { n: number; cap: number }, score: Score[], port: boolean, onShipyard: () => void) {
    if (!this.open) return;
    const ms = b.missions
      .map((m, i) => {
        const p = Math.min(m.n, b.prog[i] ?? 0);
        const st = b.claimed[i] ? 'claimed' : p >= m.n ? 'done' : '';
        return `<li class="${st}"><span>${missionText(m)}</span><i style="--k:${(p / m.n) * 100}%"></i><em>${b.claimed[i] ? tx('cobrado', 'claimed') : p >= m.n ? tx('¡hecho!', 'done!') : `${p}/${m.n}`} · ${coins(m.reward)}</em></li>`;
      })
      .join('');
    const sc = [...score].sort((a, c) => c.n - a.n);
    this.goals.innerHTML = `
      <h4>${tx('Encargos del puerto', 'Harbour jobs')}</h4>
      <ul class="bm-ms">${ms}</ul>
      <p class="bm-note">${tx('Se cobran al volver a puerto.', 'Paid when you get back to port.')}</p>
      <h4>${tx('Nevera', 'Cool box')} <span>${cooler.n}/${cooler.cap}</span></h4>
      <div class="bm-cool"><i style="--k:${Math.min(100, (cooler.n / cooler.cap) * 100)}%"></i></div>
      <h4>${tx('Marcador de la salida', 'Outing scoreboard')}</h4>
      <ol class="bm-score">${sc.map((s) => `<li class="${s.me ? 'me' : ''}"><span>${s.name}</span><b>${s.n}</b></li>`).join('')}</ol>
      <button class="bm-btn ${port ? 'bm-cta' : ''}" data-yard ${port ? '' : 'disabled'}>${tx('Astillero', 'Shipyard')}${port ? '' : ` · ${tx('en puerto', 'in port')}`}</button>`;
    this.goals.querySelector('[data-yard]')?.addEventListener('click', onShipyard);
  }

  // ---------------------------------------------------------------- astillero

  openShipyard(b: BoatSave, money: () => number, buy: (id: UpgradeId) => boolean) {
    const m = el('div', 'bm-modal', this.layer);
    const paint = () => {
      m.innerHTML = `<div class="bm-panel bm-yard">
        <h3>${tx('Astillero del puerto', 'Harbour shipyard')}</h3>
        <p class="bm-note">${tx('Tienes', 'You have')} ${coins(money())}</p>
        ${UPGRADES.map((u) => {
          const lv = b.up[u.id];
          const price = upgradePrice(b, u.id);
          return `<div class="bm-up"><div><b>${u.name()}</b><small>${u.level[lv]()}</small>${price !== null ? `<small class="next">${tx('Siguiente', 'Next')}: ${u.level[lv + 1]()}</small>` : ''}<span class="bm-lv">${[0, 1, 2].map((i) => `<i class="${i <= lv ? 'on' : ''}"></i>`).join('')}</span></div>
          ${price !== null ? `<button class="bm-btn bm-cta" data-up="${u.id}" ${money() < price ? 'disabled' : ''}>${coins(price)}</button>` : `<em>${tx('Al máximo', 'Maxed')}</em>`}</div>`;
        }).join('')}
        <button class="bm-btn" data-close>${tx('Cerrar', 'Close')}</button></div>`;
      m.querySelectorAll<HTMLButtonElement>('[data-up]').forEach((btn) =>
        btn.addEventListener('click', () => {
          if (buy(btn.dataset.up as UpgradeId)) paint();
        }),
      );
      m.querySelector('[data-close]')!.addEventListener('click', () => m.remove());
    };
    paint();
  }

  // ---------------------------------------------------------------- resumen

  /** Resumen al volver a puerto: nevera, encargos, marcador y total. */
  showSummary(lines: { label: string; coins: number }[], score: Score[], onClose: () => void) {
    const m = el('div', 'bm-modal', this.layer);
    const total = lines.reduce((a, l) => a + l.coins, 0);
    const sc = [...score].sort((a, c) => c.n - a.n);
    const won = sc[0]?.me && sc[0].n > 0;
    m.innerHTML = `<div class="bm-panel bm-sum">
      <h3>${tx('De vuelta en puerto', 'Back in port')}</h3>
      ${won ? `<p class="bm-win">${tx('¡Has sido el mejor calamarero de la salida!', 'You were the best squid boat of the outing!')}</p>` : ''}
      <ul>${lines.map((l) => `<li><span>${l.label}</span>${coins(l.coins)}</li>`).join('')}</ul>
      <p class="bm-total">${tx('Total', 'Total')} ${coins(total)}</p>
      <ol class="bm-score">${sc.map((s) => `<li class="${s.me ? 'me' : ''}"><span>${s.name}</span><b>${s.n}</b></li>`).join('')}</ol>
      <button class="bm-btn bm-cta" data-close>${tx('Otra salida', 'New outing')}</button></div>`;
    m.querySelector('[data-close]')!.addEventListener('click', () => {
      m.remove();
      onClose();
    });
  }

  /** Modal genérico con opciones (imprevistos). */
  choose(title: string, text: string, opts: { label: string; cls?: string; disabled?: boolean; cb: () => void }[]) {
    const m = el('div', 'bm-modal', this.layer);
    m.innerHTML = `<div class="bm-panel bm-choice"><div class="bm-say-av">${CAPTAIN}</div><h3>${title}</h3><p>${text}</p><div class="bm-opts"></div></div>`;
    const box = m.querySelector('.bm-opts')!;
    for (const o of opts) {
      const b = el('button', `bm-btn ${o.cls ?? ''}`, box as HTMLElement);
      b.innerHTML = o.label;
      b.disabled = !!o.disabled;
      b.addEventListener('click', () => {
        m.remove();
        o.cb();
      });
    }
  }
}

export { coins as coinHtml };
