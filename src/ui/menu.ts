import { JIGS, LINES, LEADERS, brandName, type Jig, type StarliteColor, type Tier } from '../data/tackle';
import { SPECIES } from '../data/species';
import type { SaveData } from '../save';
import type { Catch } from '../sim/fishing';
import { GAME } from '../config/game';
import { egiSvg } from './egiArt';
import { speciesArt, trashArt } from './art';
import { COIN } from './icons';
import { PRICE, TRASH, catchReward, jigKey, ownedKeys, parseKey } from '../data/economy';
import type { SpeciesId } from '../data/species';

const coin = (n: number) => `<span class="price">${COIN}<b>${n.toLocaleString('es-ES')}</b></span>`;

const TIER_LABEL: Record<Tier, string> = { inicio: 'INICIO', estandar: 'ESTÁNDAR', premium: 'PREMIUM' };
const TYPE_LABEL: Record<Jig['type'], string> = { normal: 'Normal', shallow: 'Shallow', deep: 'Deep', tiprun: 'Tip run' };

export interface MenuActions {
  save: SaveData;
  onChange: () => void;
  onBuy?: (j: Jig, price: number) => void;
  onRecalibrate: () => void;
  onRestartTutorial: () => void;
  onSkipHour: () => void;
  canChangeTackle: () => boolean;
}

type Tab = 'caja' | 'tienda' | 'opciones' | 'cuaderno';
const TAB_LABEL: Record<Tab, string> = { caja: 'Caja', tienda: 'Tienda', opciones: 'Opciones', cuaderno: 'Cuaderno' };

export class Menu {
  private modal = document.getElementById('menu')!;
  private panel = document.getElementById('menuPanel')!;
  private tab: Tab = 'caja';
  /** Color elegido en la tienda para cada modelo. */
  private shopColor: Record<string, number> = {};

  constructor(private a: MenuActions) {
    this.modal.addEventListener('click', (e) => {
      if (e.target === this.modal) this.close();
    });
  }

  open(tab?: Tab) {
    if (tab) this.tab = tab;
    this.render();
    this.modal.classList.remove('hidden');
  }

  close() {
    this.modal.classList.add('hidden');
  }

  get isOpen() {
    return !this.modal.classList.contains('hidden');
  }

  private render() {
    const t = this.tab;
    this.panel.innerHTML = `
      <h2>${GAME.name}</h2>
      <div class="tabs">
        ${(Object.keys(TAB_LABEL) as Tab[]).map((x) => `<button data-tab="${x}" class="${x === t ? 'on' : ''}">${TAB_LABEL[x]}</button>`).join('')}
      </div>
      <div id="tabBody"></div>
      <div class="close-row"><button id="menuClose">Volver a pescar</button></div>`;
    this.panel.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        this.tab = b.dataset.tab as Tab;
        this.render();
      }),
    );
    this.panel.querySelector('#menuClose')!.addEventListener('click', () => this.close());
    const body = this.panel.querySelector('#tabBody') as HTMLElement;
    if (t === 'caja') this.renderTackle(body);
    else if (t === 'tienda') this.renderShop(body);
    else if (t === 'opciones') this.renderOptions(body);
    else this.renderLog(body);
  }

  private renderTackle(body: HTMLElement) {
    const s = this.a.save;
    const locked = !this.a.canChangeTackle();
    const sel = s.tackle;
    const keys = ownedKeys(s.box);
    const curKey = jigKey(sel.jigId, sel.colorIdx);
    body.innerHTML = `
      ${locked ? '<p class="legal warn">Recoge primero la jibionera para cambiar de material.</p>' : ''}
      <div class="box-head"><span>Tu caja de jibioneras</span>${coin(s.doblones)}</div>
      ${keys.length ? '' : '<p class="legal warn">La caja está vacía. Compra jibioneras en la <b>Tienda</b>.</p>'}
      <div class="jig-list">
        ${keys
          .map((k) => {
            const { jigId, colorIdx } = parseKey(k);
            const j = JIGS.find((x) => x.id === jigId)!;
            const c = j.colors[Math.min(colorIdx, j.colors.length - 1)];
            return `<div class="jig ${k === curKey ? 'sel' : ''}" data-key="${k}">
              <div class="sw">${egiSvg(c.cloth, c.base)}</div>
              <div class="info"><b>${brandName(j.brand)} ${j.model}</b> ${j.size.toFixed(1)}
                <small>${c.name} · ${TYPE_LABEL[j.type]} · ${j.weightG} g · ${j.secPerMeter.toFixed(1)} s/m${j.rattle ? ' · sonajero' : ''}</small>
              </div>
              <span class="count">×${s.box[k]}</span>
            </div>`;
          })
          .join('')}
      </div>
      <p class="legal">Si la pierdes (enrocada, bajo roto, nudo en las anillas) se gasta una. Repón en la Tienda con doblones.</p>
      <h3>Línea y bajo</h3>
      <div class="opt">Línea madre <select id="selLine">${LINES.map((l) => `<option value="${l.id}" ${l.id === sel.lineId ? 'selected' : ''}>${l.name}</option>`).join('')}</select></div>
      <div class="opt">Bajo de línea <select id="selLeader">${LEADERS.map((l) => `<option value="${l.id}" ${l.id === sel.leaderId ? 'selected' : ''}>${l.name}</option>`).join('')}</select></div>
      <div class="opt">Largo del bajo: <b id="lenVal">${sel.leaderLen.toFixed(1)} m</b><input id="rngLen" type="range" min="1" max="3.5" step="0.1" value="${sel.leaderLen}"></div>
      <div class="opt">Starlite en el nudo <select id="selStar">${(['verde', 'amarillo', 'rojo', 'azul'] as StarliteColor[]).map((c) => `<option ${c === sel.starlite ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <p class="legal">El <b>freno</b> del carrete está junto al deslizador de recoger, para tocarlo en plena pelea. Para calamar, suave (0.5–1 kg): si lo aprietas mucho, se raja.</p>`;

    if (!locked) {
      body.querySelectorAll<HTMLElement>('[data-key]').forEach((el) =>
        el.addEventListener('click', () => {
          const { jigId, colorIdx } = parseKey(el.dataset.key!);
          sel.jigId = jigId;
          sel.colorIdx = colorIdx;
          this.changed();
        }),
      );
    }
    const bind = (id: string, fn: (v: string) => void, live = false) => {
      const el = body.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)!;
      el.disabled = locked;
      el.addEventListener(live ? 'input' : 'change', () => fn(el.value));
    };
    bind('selLine', (v) => ((sel.lineId = v), this.changed()));
    bind('selLeader', (v) => ((sel.leaderId = v), this.changed()));
    bind('selStar', (v) => ((sel.starlite = v as StarliteColor), this.changed(false)));
    bind('rngLen', (v) => {
      sel.leaderLen = Number(v);
      body.querySelector('#lenVal')!.textContent = `${sel.leaderLen.toFixed(1)} m`;
      this.a.onChange();
    }, true);
  }

  private renderShop(body: HTMLElement) {
    const s = this.a.save;
    const jigs = JIGS.filter((j) => j.type !== 'tiprun');
    const tiers: Tier[] = ['inicio', 'estandar', 'premium'];
    body.innerHTML = `
      <div class="box-head"><span>Tienda del puerto</span>${coin(s.doblones)}</div>
      <p class="legal">Los doblones se ganan pescando bien: cada captura, soltar las pequeñas y sacar basura del agua. Las <span class="badge premium">PREMIUM</span> pescan más y llegan más lejos, pero valen una fortuna.</p>
      ${tiers
        .map(
          (t) => `<h3>${TIER_LABEL[t]} · ${coin(PRICE[t])}</h3><div class="jig-list">${jigs
            .filter((j) => j.tier === t)
            .map((j) => {
              const ci = Math.min(this.shopColor[j.id] ?? 0, j.colors.length - 1);
              const c = j.colors[ci];
              const have = s.box[jigKey(j.id, ci)] ?? 0;
              const can = s.doblones >= PRICE[t];
              return `<div class="jig shop">
                <div class="sw">${egiSvg(c.cloth, c.base)}</div>
                <div class="info"><b>${brandName(j.brand)} ${j.model}</b> ${j.size.toFixed(1)}
                  <small>${TYPE_LABEL[j.type]} · ${j.weightG} g · ${j.secPerMeter.toFixed(1)} s/m${j.rattle ? ' · sonajero' : ''}${have ? ` · tienes ${have}` : ''}</small>
                  ${j.colors.length > 1 ? `<div class="colors">${j.colors.map((cc, i) => `<button data-shopcolor="${j.id}#${i}" class="${i === ci ? 'on' : ''}">${cc.name}</button>`).join('')}</div>` : ''}
                </div>
                <button class="small buy" data-buy="${j.id}#${ci}" ${can ? '' : 'disabled'}>Comprar</button>
              </div>`;
            })
            .join('')}</div>`,
        )
        .join('')}
      <p class="legal">Más adelante también se podrán conseguir con dinero real.</p>`;
    body.querySelectorAll<HTMLButtonElement>('[data-shopcolor]').forEach((b) =>
      b.addEventListener('click', () => {
        const { jigId, colorIdx } = parseKey(b.dataset.shopcolor!);
        this.shopColor[jigId] = colorIdx;
        this.render();
      }),
    );
    body.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) =>
      b.addEventListener('click', () => {
        const k = b.dataset.buy!;
        const j = JIGS.find((x) => x.id === parseKey(k).jigId)!;
        const price = PRICE[j.tier];
        if (s.doblones < price) return;
        s.doblones -= price;
        s.box[k] = (s.box[k] ?? 0) + 1;
        this.a.onBuy?.(j, price);
        this.changed();
      }),
    );
  }

  private changed(rerender = true) {
    this.a.onChange();
    if (rerender) this.render();
  }

  private renderOptions(body: HTMLElement) {
    const st = this.a.save.settings;
    /** Selector segmentado: varias opciones, una marcada. */
    const seg = (id: string, cur: string, opts: [string, string][]) =>
      `<div class="seg" data-seg="${id}">${opts.map(([v, l]) => `<button data-v="${v}" class="${v === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const sw = (id: string, label: string, on: boolean) =>
      `<label class="sw-row"><span>${label}</span><button class="switch ${on ? 'on' : ''}" data-switch="${id}" aria-pressed="${on}"><i></i></button></label>`;
    const modeHelp =
      st.mode === 'arcade'
        ? 'Acción: en cada lance hay calamar, se clava solo si llegas tarde y habrá minijuegos.'
        : 'Como en el muelle de verdad: hay que saber dónde, cuándo y cómo. Sin capturas garantizadas.';
    body.innerHTML = `
      <section class="opt-card">
        <h3>Cómo juegas</h3>
        <div class="opt-row"><span>Modo</span>${seg('mode', st.mode, [['arcade', 'Arcade'], ['realista', 'Realista']])}</div>
        <p class="opt-help">${modeHelp}</p>
        <div class="opt-row"><span>Mano</span>${seg('hand', st.hand, [['izquierda', 'Izquierda'], ['derecha', 'Derecha']])}</div>
        <p class="opt-help">Los controles se colocan en el lado de esa mano.</p>
        <div class="opt-row"><span>Controles</span>${seg('controls', st.controls, [['movimiento', 'Móvil'], ['tactil', 'Táctil']])}</div>
        <p class="opt-help">${st.controls === 'movimiento' ? 'Lanzas y das los tirones moviendo el móvil como una caña.' : 'Lanzas y das los tirones deslizando el dedo hacia arriba.'}</p>
        ${st.controls === 'movimiento' ? '<button id="btnCalib" class="small ghost wide">Calibrar la caña</button>' : ''}
      </section>
      <section class="opt-card">
        <h3>Pantalla y sonido</h3>
        <div class="opt-row"><span>Cámara</span>${seg('camera', st.camera, [['tercera', '3ª persona'], ['primera', '1ª persona']])}</div>
        <div class="opt-row"><span>Gráficos</span>${seg('quality', st.quality, [['alta', 'Altos'], ['baja', 'Ligeros']])}</div>
        <p class="opt-help">Los gráficos se aplican al recargar la página.</p>
        ${sw('music', 'Música', st.music)}
        ${sw('ambient', 'Sonido del puerto (olas, gaviotas...)', st.ambient)}
        ${sw('vibration', 'Vibración en las picadas', st.vibration)}
      </section>
      <section class="opt-card">
        <h3>Ayuda</h3>
        <button id="btnTut" class="small ghost wide">Repetir el tutorial</button>
      </section>
      <p class="legal">${GAME.name} v${GAME.version}</p>`;

    body.querySelectorAll<HTMLElement>('[data-seg]').forEach((g) =>
      g.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
        b.addEventListener('click', () => {
          const k = g.dataset.seg as 'mode' | 'hand' | 'controls' | 'camera' | 'quality';
          (st as unknown as Record<string, string>)[k] = b.dataset.v!;
          this.changed();
        }),
      ),
    );
    body.querySelectorAll<HTMLButtonElement>('[data-switch]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.preventDefault();
        const k = b.dataset.switch as 'music' | 'ambient' | 'vibration';
        st[k] = !st[k];
        this.changed();
      }),
    );
    body.querySelector('#btnCalib')?.addEventListener('click', () => (this.close(), this.a.onRecalibrate()));
    body.querySelector('#btnTut')!.addEventListener('click', () => (this.close(), this.a.onRestartTutorial()));
  }

  private renderLog(body: HTMLElement) {
    const sv = this.a.save;
    const c = sv.catches.filter((x) => !x.trash);
    if (!c.length) {
      body.innerHTML = `<p class="legal">Todavía no has sacado nada. ¡Al agua!</p>${sv.cleaned ? `<p class="legal">Puerto más limpio: has sacado <b>${sv.cleaned}</b> piezas de basura.</p>` : ''}`;
      return;
    }
    const best = c.reduce((a, b) => (b.weightG > a.weightG ? b : a));
    // Una lámina por especie capturada.
    const by = new Map<SpeciesId, Catch[]>();
    for (const x of c) by.set(x.species, [...(by.get(x.species) ?? []), x]);
    body.innerHTML = `
      <div class="stats">
        <div class="stat"><b>${c.length}</b><small>capturas</small></div>
        <div class="stat"><b>${best.weightG} g</b><small>mayor pieza</small></div>
        <div class="stat"><b>${sv.cleaned}</b><small>basura sacada</small></div>
      </div>
      <div class="plates">${[...by.entries()]
        .map(([id, list]) => {
          const sp = SPECIES[id];
          const top = list.reduce((a, b) => (b.weightG > a.weightG ? b : a));
          return `<div class="plate">${speciesArt(id)}<b>${sp.common}</b><i>${sp.latin}</i><small>${list.length} · récord ${top.weightG} g</small></div>`;
        })
        .join('')}</div>
      <div class="log">${[...c]
        .reverse()
        .slice(0, 60)
        .map((x) => `<div><b>${SPECIES[x.species].common}</b> · ${x.weightG} g · ${x.x.toFixed(0)} m / ${x.depth.toFixed(1)} m · ${new Date(x.time).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>`)
        .join('')}</div>`;
  }
}

/** Ficha de la captura: especie en latín, peso, normativa y la decisión del pescador. */
export function showCatchCard(c: Catch, onDecide: (keep: boolean) => void) {
  const modal = document.getElementById('catchCard')!;
  const panel = document.getElementById('catchPanel')!;
  const sp = SPECIES[c.species];
  const small = c.weightG < sp.goodPracticeMinG;
  const illegal = sp.legal.kind === 'weight' && sp.legal.value !== undefined && c.weightG < sp.legal.value;
  const rk = catchReward(c.weightG, true, small || illegal);
  const rr = catchReward(c.weightG, false, small || illegal);
  panel.innerHTML = `
    <div class="card-art">${speciesArt(c.species)}</div>
    <h2>${sp.common}</h2>
    <p class="latin">${sp.latin}</p>
    <div class="stats">
      <div class="stat"><b>${c.weightG} g</b><small>peso</small></div>
      <div class="stat"><b>${c.mantleCm.toFixed(1)} cm</b><small>manto</small></div>
      <div class="stat"><b>${c.x.toFixed(0)} m</b><small>distancia</small></div>
      <div class="stat"><b>${c.depth.toFixed(1)} m</b><small>profundidad</small></div>
    </div>
    <p class="legal ${small || illegal ? 'warn' : ''}">
      ${illegal ? '<b>Por debajo de la talla legal.</b> ' : small ? '<b>Es muy pequeño.</b> Lo suyo es devolverlo al agua. ' : ''}
      ${sp.legal.note}
    </p>
    <p class="legal">${sp.info}</p>
    <div class="row" style="margin-top:12px">
      <button id="btnRelease" class="ghost">Soltarlo ${coin(rr)}</button>
      <button id="btnKeep">Me lo quedo ${coin(rk)}</button>
    </div>`;
  modal.classList.remove('hidden');
  const done = (k: boolean) => {
    modal.classList.add('hidden');
    onDecide(k);
  };
  panel.querySelector('#btnKeep')!.addEventListener('click', () => done(true));
  panel.querySelector('#btnRelease')!.addEventListener('click', () => done(false));
}

/** Ficha de basura sacada del fondo: al contenedor y unos doblones por limpiar el puerto. */
export function showTrashCard(c: Catch, onDone: () => void) {
  const modal = document.getElementById('catchCard')!;
  const panel = document.getElementById('catchPanel')!;
  const t = TRASH[c.trash!];
  panel.innerHTML = `
    <div class="card-art">${trashArt(t.id)}</div>
    <h2>${t.name}</h2>
    <p class="latin">Basura del fondo</p>
    <p class="legal">${t.text}</p>
    <p class="legal">Sacarla del agua deja el puerto más limpio: el capitán te paga ${coin(t.reward)} y ganas reputación.</p>
    <div class="row" style="margin-top:12px"><button id="btnTrash">Al contenedor ${coin(t.reward)}</button></div>`;
  modal.classList.remove('hidden');
  panel.querySelector('#btnTrash')!.addEventListener('click', () => {
    modal.classList.add('hidden');
    onDone();
  });
}
