import { safeReload } from '../gfxRecovery';
import { setGfxManual } from '../device';
import { JIGS, brandName, type Jig, type StarliteColor, type Tier } from '../data/tackle';
import { tx, LOCALE, LANG } from '../i18n';
import { SPECIES } from '../data/species';
import type { SaveData } from '../save';
import type { Catch, CatchMethod } from '../sim/fishing';
import { GAME, versionLabel } from '../config/game';
import { egiSvg } from './egiArt';
import { speciesArt, trashArt, relicArt } from './art';
import { RELICS, RELIC_ORDER, CHEST_JACKPOT, bottleNote } from '../data/relics';
import { CAPTAIN, COIN, ICON } from './icons';
import { installState, promptInstall } from './install';
import '../styles/menu.css';
import { TRASH, jigKey, ownedKeys, parseKey, priceFor, repDiscount } from '../data/economy';
import { MODE_NAME, recipeBookHtml } from './catchCard';
import type { SpeciesId } from '../data/species';
import { TRASH_JOKE } from './fx/quips';
import { burst as fxBurst, centerOf as fxCenter, hideQuip as fxHideQuip } from './fx/epic';
import { delegateShare, shareChip } from '../share';
import { catchShareSpec } from '../share/catch';
import { profile } from '../cloud/account';
import { shopNav, renderShopSection, type ShopSec } from './shopBoat';
import { ownedLines, ownedLeaders } from '../data/gear';

const coin = (n: number) => `<span class="price">${COIN}<b>${n.toLocaleString(LOCALE)}</b></span>`;

const TIER_LABEL: Record<Tier, string> = { inicio: tx('INICIO', 'STARTER'), estandar: tx('ESTÁNDAR', 'STANDARD'), premium: 'PREMIUM' };
const STAR_NAME: Record<StarliteColor, string> = { verde: tx('verde', 'green'), amarillo: tx('amarillo', 'yellow'), rojo: tx('rojo', 'red'), azul: tx('azul', 'blue') };
const TYPE_LABEL: Record<Jig['type'], string> = { normal: 'Normal', shallow: 'Shallow', deep: 'Deep', tiprun: 'Tip run' };

export interface MenuActions {
  save: SaveData;
  onChange: () => void;
  onBuy?: (j: Jig, price: number) => void;
  onRecalibrate: () => void;
  onRestartTutorial: () => void;
  onSkipHour: () => void;
  canChangeTackle: () => boolean;
  /** Volver al menú principal (desde la partida). */
  onHome?: () => void;
  /** Aviso corto (toast) del juego. */
  toast?: (msg: string) => void;
}

type Tab = 'caja' | 'tienda' | 'opciones' | 'cuaderno';
/** Mismo orden que la barra de pestañas del puerto. */
const TABS: Tab[] = ['tienda', 'caja', 'cuaderno', 'opciones'];
const TAB_LABEL: Record<Tab, string> = { caja: tx('Caja', 'Tackle'), tienda: tx('Tienda', 'Shop'), opciones: tx('Ajustes', 'Settings'), cuaderno: tx('Cuaderno', 'Logbook') };
const TAB_ICON: Record<Tab, string> = { caja: ICON.chest, tienda: ICON.shop, opciones: ICON.gear, cuaderno: ICON.book };
const CHEVRON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const STAR_HEX: Record<StarliteColor, string> = { verde: '#5dff8a', amarillo: '#ffe45c', rojo: '#ff5a5a', azul: '#5ab8ff' };

export class Menu {
  private modal = document.getElementById('menu')!;
  private panel = document.getElementById('menuPanel')!;
  private tab: Tab = 'caja';
  /** Color elegido en la tienda para cada modelo. */
  private shopColor: Record<string, number> = {};
  /** Sección de la tienda (el barco, lo primero). */
  private shopSec: ShopSec = 'hulls';
  /** Abierto desde el menú principal (no hay partida detrás). */
  private fromHome = false;
  /** Quita los oyentes de compartir del cuaderno anterior. */
  private unshare?: () => void;

  constructor(private a: MenuActions) {
    this.panel.classList.add('gmenu');
    this.modal.addEventListener('click', (e) => {
      if (e.target === this.modal) this.close();
    });
  }

  /** Desde la partida, sin pestaña pedida, abre la Caja; siempre arriba del todo. */
  open(tab?: Tab, fromHome = false) {
    this.tab = tab ?? 'caja';
    this.fromHome = fromHome;
    this.render(false);
    this.modal.classList.remove('hidden');
  }

  close() {
    this.modal.classList.add('hidden');
    // El menú principal escucha esto para refrescar doblones y reputación.
    document.dispatchEvent(new Event('menu-closed'));
  }

  get isOpen() {
    return !this.modal.classList.contains('hidden');
  }

  /** keepScroll: al repintar la misma pestaña (comprar, elegir) no se pierde la posición. */
  private render(keepScroll = true) {
    const t = this.tab;
    const prevScroll = keepScroll ? (this.panel.querySelector('#tabBody')?.scrollTop ?? 0) : 0;
    this.panel.classList.toggle('from-home', this.fromHome);
    this.panel.innerHTML = `
      <header class="menu-head">
        <span class="mh-ic">${TAB_ICON[t]}</span>
        <div class="menu-title"><small>${GAME.name}</small><b>${TAB_LABEL[t]}</b></div>
        <div class="mh-coins" aria-label="${tx('Doblones', 'Doubloons')}">${COIN}<b>${this.a.save.doblones.toLocaleString(LOCALE)}</b></div>
        <button id="menuX" class="mh-x" aria-label="${tx('Cerrar', 'Close')}">${ICON.close}</button>
      </header>
      <nav class="gtabs mtabs">
        ${TABS.map((x) => `<button data-tab="${x}" class="${x === t ? 'on' : ''}"><span class="ti">${TAB_ICON[x]}</span><span class="tl">${TAB_LABEL[x]}</span></button>`).join('')}
      </nav>
      <div id="tabBody" class="mbody tab-${t}"></div>
      ${this.fromHome ? '' : `<footer class="mfoot"><button id="menuHome" class="mbtn">${ICON.anchor}<span>${tx('Menú principal', 'Main menu')}</span></button><button id="menuClose" class="mbtn go">${ICON.reelIn}<span>${tx('Volver a pescar', 'Back to fishing')}</span></button></footer>`}`;
    this.panel.querySelector('#menuHome')?.addEventListener('click', () => {
      this.close();
      this.a.onHome?.();
    });
    this.panel.querySelector('#menuX')!.addEventListener('click', () => this.close());
    this.panel.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        if (b.dataset.tab === this.tab) return;
        this.tab = b.dataset.tab as Tab;
        this.render(false);
      }),
    );
    this.panel.querySelector('#menuClose')?.addEventListener('click', () => this.close());
    const body = this.panel.querySelector('#tabBody') as HTMLElement;
    if (t === 'caja') this.renderTackle(body);
    else if (t === 'tienda') this.renderShop(body);
    else if (t === 'opciones') this.renderOptions(body);
    else this.renderLog(body);
    body.scrollTop = prevScroll;
  }

  private renderTackle(body: HTMLElement) {
    const s = this.a.save;
    const locked = !this.a.canChangeTackle();
    const sel = s.tackle;
    const keys = ownedKeys(s.box);
    const curKey = jigKey(sel.jigId, sel.colorIdx);
    /** Selector propio: el nombre se lee entero (los <select> nativos lo cortaban). */
    const pick = (id: string, label: string, cur: string, opts: [string, string, string][]) => {
      const c = opts.find((o) => o[0] === cur) ?? opts[0];
      return `<div class="pick" data-pick="${id}">
        <button class="pick-btn" ${locked ? 'disabled' : ''} aria-expanded="false"><span class="pk-txt"><small>${label}</small><b>${c[1]}</b></span><span class="pk-chev">${CHEVRON}</span></button>
        <div class="pick-list">${opts.map(([v, n, d]) => `<button data-v="${v}" class="${v === cur ? 'on' : ''}"><b>${n}</b><small>${d}</small></button>`).join('')}</div>
      </div>`;
    };
    body.innerHTML = `
      ${locked ? tx('<p class="legal warn">Recoge primero la jibionera para cambiar de material.</p>', '<p class="legal warn">Reel in the jig first to change your tackle.</p>') : ''}
      <div class="box-head"><span>${tx("Tu caja de jibioneras", "Your jig box")}</span>${coin(s.doblones)}</div>
      ${keys.length ? '' : tx('<p class="legal warn">La caja está vacía. Compra jibioneras en la <b>Tienda</b>.</p>', '<p class="legal warn">Your box is empty. Buy jigs in the <b>Shop</b>.</p>')}
      <div class="jig-list">
        ${keys
          .map((k) => {
            const { jigId, colorIdx } = parseKey(k);
            const j = JIGS.find((x) => x.id === jigId)!;
            const c = j.colors[Math.min(colorIdx, j.colors.length - 1)];
            return `<div class="jig ${k === curKey ? 'sel' : ''}" data-key="${k}">
              <div class="sw">${egiSvg(c.cloth, c.base)}</div>
              <div class="info"><b>${brandName(j.brand)} ${j.model}</b> ${j.size.toFixed(1)}
                <small>${c.name} · ${TYPE_LABEL[j.type]} · ${j.weightG} g · ${j.secPerMeter.toFixed(1)} s/m${j.rattle ? tx(' · sonajero', ' · rattle') : ''}</small>
              </div>
              <span class="count">×${s.box[k]}</span>
            </div>`;
          })
          .join('')}
      </div>
      <p class="legal">${tx("Si la pierdes (enrocada o con el bajo roto) se gasta una. Repón en la Tienda con doblones.", "If you lose one (snagged or leader snapped) it is gone. Restock in the Shop with doubloons.")}</p>
      <h3>${tx("Línea y bajo", "Line and leader")}</h3>
      ${pick('line', tx('Línea madre', 'Main line'), sel.lineId, ownedLines(s).map((l) => [l.id, l.name, `${tx('Resiste', 'Breaks at')} ${l.breakKg.toFixed(1)} kg`]))}
      ${pick('leader', tx('Bajo de línea', 'Leader'), sel.leaderId, ownedLeaders(s).map((l) => [l.id, l.name, `${tx('Resiste', 'Breaks at')} ${l.breakKg.toFixed(1)} kg`]))}
      <div class="mrange">
        <div class="mr-top"><span>${tx('Largo del bajo', 'Leader length')}</span><b id="lenVal">${sel.leaderLen.toFixed(1)} m</b></div>
        <input id="rngLen" type="range" min="1" max="3.5" step="0.1" value="${sel.leaderLen}" style="--p:${(((sel.leaderLen - 1) / 2.5) * 100).toFixed(1)}%">
        <div class="mr-ends"><span>1 m</span><span>3.5 m</span></div>
      </div>
      <div class="mstar">
        <div class="mr-top"><span>${tx('Starlite en el nudo', 'Starlite on the knot')}</span><b>${STAR_NAME[sel.starlite]}</b></div>
        <div class="stars">${(['verde', 'amarillo', 'rojo', 'azul'] as StarliteColor[]).map((c) => `<button data-star="${c}" class="${c === sel.starlite ? 'on' : ''}" style="--c:${STAR_HEX[c]}" aria-label="${STAR_NAME[c]}" ${locked ? 'disabled' : ''}><i></i><span>${STAR_NAME[c]}</span></button>`).join('')}</div>
      </div>
      <p class="legal">${tx("El <b>freno</b> del carrete está junto al deslizador de recoger, para tocarlo en plena pelea. Para calamar, suave (0.5–1 kg): si lo aprietas mucho, se raja.", "The reel <b>drag</b> is on the reel pad itself: slide your finger sideways, even mid-fight. For squid keep it light (0.5–1 kg): too tight and it tears.")}</p>`;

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
    body.querySelectorAll<HTMLElement>('[data-pick]').forEach((p) => {
      const btn = p.querySelector<HTMLButtonElement>('.pick-btn')!;
      btn.addEventListener('click', () => {
        const open = !p.classList.contains('open');
        body.querySelectorAll('.pick.open').forEach((o) => o.classList.remove('open'));
        p.classList.toggle('open', open);
        btn.setAttribute('aria-expanded', String(open));
      });
      p.querySelectorAll<HTMLButtonElement>('.pick-list button').forEach((o) =>
        o.addEventListener('click', () => {
          if (p.dataset.pick === 'line') sel.lineId = o.dataset.v!;
          else sel.leaderId = o.dataset.v!;
          this.changed();
        }),
      );
    });
    body.querySelectorAll<HTMLButtonElement>('[data-star]').forEach((b) =>
      b.addEventListener('click', () => {
        sel.starlite = b.dataset.star as StarliteColor;
        this.changed();
      }),
    );
    const rng = body.querySelector<HTMLInputElement>('#rngLen')!;
    rng.disabled = locked;
    rng.addEventListener('input', () => {
      sel.leaderLen = Number(rng.value);
      rng.style.setProperty('--p', `${(((sel.leaderLen - 1) / 2.5) * 100).toFixed(1)}%`);
      body.querySelector('#lenVal')!.textContent = `${sel.leaderLen.toFixed(1)} m`;
      this.a.onChange();
    });
  }

  private renderShop(body: HTMLElement) {
    const s = this.a.save;
    const head = `<div class="box-head"><span>${tx("Tienda del puerto", "Harbour shop")}</span>${coin(s.doblones)}</div>${shopNav(this.shopSec)}`;
    const wireNav = () =>
      body.querySelectorAll<HTMLButtonElement>('[data-shopsec]').forEach((b) =>
        b.addEventListener('click', () => {
          if (b.dataset.shopsec === this.shopSec) return;
          this.shopSec = b.dataset.shopsec as ShopSec;
          this.render(false);
        }),
      );
    if (this.shopSec !== 'jigs') {
      body.innerHTML = head;
      renderShopSection(body, this.shopSec, {
        save: s,
        done: (msg) => {
          if (msg) this.a.toast?.(msg);
          this.changed();
        },
      }, this.a.canChangeTackle());
      wireNav();
      return;
    }
    const jigs = JIGS.filter((j) => j.type !== 'tiprun');
    const tiers: Tier[] = ['inicio', 'estandar', 'premium'];
    body.innerHTML = `
      ${head}
      ${(() => {
        const d = repDiscount(s.reputation);
        return `<p class="legal rep-deal ${d > 0 ? 'good' : d < 0 ? 'bad' : ''}">${d > 0 ? tx(`Tu reputación te da un <b>${Math.round(d * 100)} % de descuento</b>.`, `Your reputation gets you a <b>${Math.round(d * 100)}% discount</b>.`) : d < 0 ? tx(`Con tu fama en el muelle te cobran un <b>${Math.round(-d * 100)} % más</b>. Suelta calamares para mejorarla.`, `With your reputation on the quay they charge you <b>${Math.round(-d * 100)}% more</b>. Release squid to improve it.`) : tx('Con más reputación (soltando calamares) te harán descuento.', 'With more reputation (by releasing squid) you will get a discount.')}</p>`;
      })()}
      <p class="legal">${tx("Los doblones se ganan vendiendo en la lonja lo que te quedas y sacando basura del agua. Las ", "You earn doubloons by selling what you keep at the fish market and by pulling rubbish out of the water. ")}<span class="badge premium">PREMIUM</span>${tx(" pescan más y llegan más lejos, pero valen una fortuna.", " jigs catch more and cast further, but cost a fortune.")}</p>
      ${tiers
        .map(
          (t) => `<h3>${TIER_LABEL[t]} · ${coin(priceFor(t, s.reputation))}</h3><div class="jig-list">${jigs
            .filter((j) => j.tier === t)
            .map((j) => {
              const ci = Math.min(this.shopColor[j.id] ?? 0, j.colors.length - 1);
              const c = j.colors[ci];
              const have = s.box[jigKey(j.id, ci)] ?? 0;
              const price = priceFor(t, s.reputation);
              const can = s.doblones >= price;
              return `<div class="jig shop">
                <div class="sw">${egiSvg(c.cloth, c.base)}</div>
                <div class="info"><b>${brandName(j.brand)} ${j.model}</b> ${j.size.toFixed(1)}
                  <small>${TYPE_LABEL[j.type]} · ${j.weightG} g · ${j.secPerMeter.toFixed(1)} s/m${j.rattle ? tx(' · sonajero', ' · rattle') : ''}${have ? tx(` · tienes ${have}`, ` · you have ${have}`) : ''}</small>
                  ${j.colors.length > 1 ? `<div class="colors">${j.colors.map((cc, i) => `<button data-shopcolor="${j.id}#${i}" class="${i === ci ? 'on' : ''}">${cc.name}</button>`).join('')}</div>` : ''}
                </div>
                <button class="buy ${can ? '' : 'locked'}" data-buy="${j.id}#${ci}" ${can ? '' : `disabled aria-label="${tx('Te faltan doblones', 'Not enough doubloons')}"`}><span class="by-l">${can ? tx('Comprar', 'Buy') : `${ICON.lock}`}</span><span class="by-p">${COIN}<b>${price.toLocaleString(LOCALE)}</b></span></button>
              </div>`;
            })
            .join('')}</div>`,
        )
        .join('')}`;
    wireNav();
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
        const price = priceFor(j.tier, s.reputation);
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
    const modeLocked = !this.a.canChangeTackle();
    /** Selector de modo en dos tarjetas: Grumete (arcade) y Lobo de Mar (realista). Mismas claves guardadas. */
    const modeCards = `<div class="mode-cards" data-mode-cards>
        <button data-gmode="arcade" class="mode-card ${st.mode === 'arcade' ? 'on' : ''}" aria-pressed="${st.mode === 'arcade'}"><span class="mode-tag">${tx('Recomendado', 'Recommended')}</span><b>${MODE_NAME.arcade}</b><small>${tx('Relajado: un calamar en cada lance y ayuda en la pelea', 'Relaxed: a squid on every cast and help in the fight')}</small></button>
        <button data-gmode="realista" class="mode-card ${st.mode === 'realista' ? 'on' : ''}" aria-pressed="${st.mode === 'realista'}"><span class="mode-tag gold">${tx('×1,5 doblones', '×1.5 doubloons')}</span><b>${MODE_NAME.realista}</b><small>${tx('Como en el muelle de verdad. Más difícil, paga más', 'Like the real quay. Harder, pays more')}</small></button>
      </div>`;
    body.innerHTML = `
      <section class="opt-card">
        <h3>${tx("Cómo juegas", "How you play")}</h3>
        <div class="opt-row"><span>${tx('Modo', 'Mode')}</span></div>
        ${modeCards}
        <p class="opt-help">${modeLocked ? tx('Recoge la jibionera para cambiar de modo.', 'Reel in the jig to change mode.') : tx('Lobo de Mar paga ×1,5 doblones en la lonja y ×1,5 de reputación al soltar.', 'Sea Dog pays ×1.5 doubloons at the market and ×1.5 reputation on release.')}</p>
        <div class="opt-row"><span>${tx('Mano', 'Hand')}</span>${seg('hand', st.hand, [['izquierda', tx('Izquierda', 'Left')], ['derecha', tx('Derecha', 'Right')]])}</div>
        <p class="opt-help">${tx("Los controles se colocan en el lado de esa mano.", "Controls are placed on that side.")}</p>
        <div class="opt-row"><span>${tx('Controles', 'Controls')}</span>${seg('controls', st.controls, [['movimiento', tx('Móvil', 'Motion')], ['tactil', tx('Táctil', 'Touch')]])}</div>
        <p class="opt-help">${st.controls === 'movimiento' ? tx('Lanzas y das los tirones moviendo el móvil como una caña.', 'Cast and jerk by moving the phone like a rod.') : tx('Lanzas y das los tirones deslizando el dedo hacia arriba.', 'Cast and jerk by swiping up.')}</p>
        ${st.controls === 'movimiento' ? tx('<button id="btnCalib" class="small ghost wide">Calibrar la caña</button>', '<button id="btnCalib" class="small ghost wide">Calibrate the rod</button>') : ''}
      </section>
      <section class="opt-card">
        <h3>${tx("Pantalla y sonido", "Display and sound")}</h3>
        <div class="opt-row"><span>${tx('Cámara', 'Camera')}</span>${seg('camera', st.camera, [['tercera', tx('3ª persona', '3rd person')], ['primera', tx('1ª persona', '1st person')]])}</div>
        <div class="opt-row"><span>${tx('Gráficos', 'Graphics')}</span>${seg('quality', st.quality, [['alta', tx('Altos', 'High')], ['media', tx('Medios', 'Medium')], ['baja', tx('Ligeros', 'Light')]])}</div>
        <p class="opt-help">${tx("Los gráficos se aplican al recargar la página.", "Graphics apply after reloading the page.")}</p>
        <div class="opt-row"><span>Idioma · Language</span>${seg('lang', LANG, [['es', 'Español'], ['en', 'English']])}</div>
        ${sw('music', tx('Música', 'Music'), st.music)}
        ${sw('ambient', tx('Sonido del puerto (olas, gaviotas...)', 'Harbour sounds (waves, gulls...)'), st.ambient)}
        ${sw('vibration', tx('Vibración en las picadas', 'Vibrate on bites'), st.vibration)}
      </section>
      <section class="opt-card">
        <h3>${tx('Cuenta y app', 'Account and app')}</h3>
        ${(() => {
          const ins = installState();
          const right =
            ins === 'installed'
              ? `<button class="install-btn" disabled>${tx('Instalada', 'Installed')}</button>`
              : ins === 'ready'
                ? `<button class="install-btn" id="btnInstall">${tx('Instalar', 'Install')}</button>`
                : `<span class="soon-tag">${tx('Desde el navegador', 'From the browser')}</span>`;
          const help =
            ins === 'ios'
              ? tx('En iPhone: toca <b>Compartir</b> y luego <b>Añadir a pantalla de inicio</b>.', 'On iPhone: tap <b>Share</b> and then <b>Add to Home Screen</b>.')
              : ins === 'installed'
                ? tx('Ya la tienes en la pantalla de inicio. ¡Arrr!', 'It is already on your home screen. Arrr!')
                : ins === 'ready'
                  ? tx('Pantalla completa y un icono en tu móvil, sin pasar por la tienda.', 'Full screen and an icon on your phone, no app store needed.')
                  : tx('Abre el menú del navegador y elige <b>Instalar aplicación</b> o <b>Añadir a pantalla de inicio</b>.', 'Open the browser menu and choose <b>Install app</b> or <b>Add to Home screen</b>.');
          return `<div class="opt-row"><span class="opt-ic">${ICON.install}${tx('Instalar como app', 'Install as app')}</span>${right}</div><p class="opt-help">${help}</p>`;
        })()}
        <div class="opt-row"><span class="opt-ic">${ICON.cloud}${tx('Cuenta y nube', 'Account and cloud')}</span><button class="install-btn" id="btnAccount">${tx('Tu cuenta', 'Your account')}</button></div>
        <p class="opt-help">${tx('Entra con Google o con tu email para guardar la partida en la nube. La misma cuenta vale para Pocopescas.', 'Sign in with Google or your email to save your game in the cloud. The same account works in Pocopescas.')}</p>
      </section>
      <section class="opt-card">
        <h3>${tx("Ayuda", "Help")}</h3>
        <button id="btnTut" class="small ghost wide">${tx("Repetir el tutorial", "Replay the tutorial")}</button>
      </section>
      <p class="legal opt-ver">${GAME.name} ${versionLabel()}</p>`;

    body.querySelectorAll<HTMLElement>('[data-seg]').forEach((g) =>
      g.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
        b.addEventListener('click', () => {
          if (g.dataset.seg === 'lang') {
            if (b.dataset.v !== LANG) {
              st.lang = b.dataset.v as 'es' | 'en';
              this.changed();
              safeReload(true);
            }
            return;
          }
          const k = g.dataset.seg as 'hand' | 'controls' | 'camera' | 'quality';
          (st as unknown as Record<string, string>)[k] = b.dataset.v!;
          // Elegida a mano: el juego ya no la cambia solo.
          if (k === 'quality') setGfxManual();
          this.changed();
        }),
      ),
    );
    body.querySelectorAll<HTMLButtonElement>('[data-gmode]').forEach((b) =>
      b.addEventListener('click', () => {
        const v = b.dataset.gmode as 'arcade' | 'realista';
        if (v === st.mode) return;
        // Solo con la jibionera recogida: si no, no cambia nada.
        if (!this.a.canChangeTackle()) {
          this.a.toast?.(tx('Recoge antes', 'Reel in first'));
          return;
        }
        st.mode = v;
        this.changed();
      }),
    );
    body.querySelectorAll<HTMLButtonElement>('[data-switch]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.preventDefault();
        const k = b.dataset.switch as 'music' | 'ambient' | 'vibration';
        st[k] = !st[k];
        this.changed();
      }),
    );
    body.querySelector('#btnInstall')?.addEventListener('click', () => void promptInstall().then(() => this.render()));
    body.querySelector('#btnAccount')?.addEventListener('click', () => void import('../cloud/view').then((m) => m.openAccount()));
    body.querySelector('#btnCalib')?.addEventListener('click', () => (this.close(), this.a.onRecalibrate()));
    body.querySelector('#btnTut')!.addEventListener('click', () => (this.close(), this.a.onRestartTutorial()));
  }

  /** Especies de barco aún sin pescar: lámina en negro con la pista de dónde salen. */
  private nextPlates() {
    const got = new Set(this.a.save.catches.map((c) => c.species));
    const ids = (Object.keys(NEXT_HINT) as SpeciesId[]).filter((id) => !got.has(id));
    if (!ids.length) return '';
    return `<h3>${tx('Por descubrir', 'Yet to discover')}</h3><div class="plates next">${ids
      .map((id) => `<div class="plate locked">${speciesArt(id)}<b>${SPECIES[id].common}</b><i>${SPECIES[id].latin}</i><small>${NEXT_HINT[id]}</small></div>`)
      .join('')}</div>`;
  }

  private renderLog(body: HTMLElement) {
    const sv = this.a.save;
    const c = sv.catches.filter((x) => !x.trash);
    if (!c.length) {
      const who = tx(GAME.mentorName, GAME.mentorName.replace('Capitán', 'Captain'));
      body.innerHTML = `<div class="m-empty">
        <div class="me-cap">${CAPTAIN}</div>
        <div class="me-say"><b>${who}</b><p>${tx('¡Este cuaderno está más vacío que la bodega de un pirata sin suerte! Lanza la jibionera y aquí apuntaremos cada calamar: especie, peso y dónde picó.', 'This logbook is emptier than an unlucky pirate\'s hold! Cast your jig and we will note every squid here: species, weight and where it bit.')}</p></div>
        ${sv.cleaned ? `<div class="me-clean">${tx('Puerto más limpio: has sacado', 'Cleaner harbour: you have removed')} <b>${sv.cleaned}</b> ${tx('piezas de basura.', 'pieces of rubbish.')}</div>` : ''}
      </div>${recipeBookHtml(sv)}${relicShelf(sv)}${this.nextPlates()}`;
      return;
    }
    const best = c.reduce((a, b) => (b.weightG > a.weightG ? b : a));
    // Una lámina por especie capturada.
    const by = new Map<SpeciesId, Catch[]>();
    for (const x of c) by.set(x.species, [...(by.get(x.species) ?? []), x]);
    body.innerHTML = `
      <div class="stats">
        <div class="stat"><b>${c.length}</b>${tx("<small>capturas</small>", "<small>catches</small>")}</div>
        <div class="stat"><b>${best.weightG} g</b>${tx("<small>mayor pieza</small>", "<small>biggest</small>")}</div>
        <div class="stat"><b>${c.filter((x) => x.method && x.method !== 'costa').length}</b>${tx('<small>en barco</small>', '<small>by boat</small>')}</div>
        <div class="stat"><b>${sv.cleaned}</b>${tx("<small>basura sacada</small>", "<small>rubbish removed</small>")}</div>
      </div>
      <div class="plates">${[...by.entries()]
        .map(([id, list]) => {
          const sp = SPECIES[id];
          const top = list.reduce((a, b) => (b.weightG > a.weightG ? b : a));
          return `<div class="plate">${speciesArt(id)}<b>${sp.common}</b><i>${sp.latin}</i><small>${list.length} · ${tx('récord', 'record')} ${top.weightG} g</small>${shareChip('shrec', id, tx('Compartir récord', 'Share record'))}</div>`;
        })
        .join('')}</div>
      ${recipeBookHtml(sv)}
      ${relicShelf(sv)}
      ${this.nextPlates()}
      <div class="log">${[...c]
        .reverse()
        .slice(0, 60)
        .map((x) => `<div>${shareChip('shlog', String(c.indexOf(x)))}<b>${SPECIES[x.species].common}</b> <span class="log-how ${x.method ?? 'costa'}">${HOW[x.method ?? 'costa']}</span>${(x as { mode?: string }).mode === 'realista' ? ` <span class="ck-seal mode">${MODE_NAME.realista} ${tx('×1,5', '×1.5')}</span>` : ''} · ${x.weightG} g · ${x.x.toFixed(0)} m / ${x.depth.toFixed(1)} m · ${new Date(x.time).toLocaleString(LOCALE, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${x.spot ? ` · ${x.spot}` : ''}</div>`)
        .join('')}</div>`;
    // Compartir una captura del cuaderno o el récord de una especie (tarjeta con imagen).
    this.unshare?.();
    this.unshare = delegateShare(body, 'shlog', (k) => {
      const x = c[Number(k)];
      return x ? catchShareSpec(x, { record: x === by.get(x.species)?.reduce((a, b) => (b.weightG > a.weightG ? b : a)) && by.get(x.species)!.length > 1, username: profile()?.username }) : null;
    });
    const unrec = delegateShare(body, 'shrec', (id) => {
      const list = by.get(id as SpeciesId);
      if (!list) return null;
      const top = list.reduce((a, b) => (b.weightG > a.weightG ? b : a));
      return catchShareSpec(top, { record: true, username: profile()?.username });
    });
    const un1 = this.unshare;
    this.unshare = () => (un1(), unrec());
  }
}

/** Especies que salen en barco y aún no tienes: dónde buscarlas (cuaderno, «Por descubrir»). */
const NEXT_HINT: Partial<Record<SpeciesId, string>> = {
  sepia: tx('En barco · pegada al fondo de arena o pradera', 'By boat · right on sand or seagrass'),
  octopus: tx('En barco · a fondo, entre piedras', 'By boat · on the bottom, among rocks'),
  eledoneMoschata: tx('En barco · arena, poco fondo', 'By boat · sand, shallow'),
  eledoneCirrhosa: tx('En barco · fondo blando, más de 12 m', 'By boat · soft bottom, over 12 m'),
  illex: tx('En barco · más de 10 m, mejor de noche', 'By boat · over 10 m, best at night'),
  todarodes: tx('En barco · de noche, más de 16 m', 'By boat · at night, over 16 m'),
  sepiola: tx('En barco · arena, de noche (rarísima)', 'By boat · sand, at night (very rare)'),
};

/** Cómo se pescó cada captura (cuaderno). */
const HOW: Record<CatchMethod, string> = {
  costa: tx('Desde costa', 'From the shore'),
  fondo: tx('Barco · a fondo', 'Boat · bottom rig'),
  lance: tx('Barco · lance', 'Boat · casting'),
  curry: tx('Barco · al curry', 'Boat · trolling'),
  nasa: tx('Barco · nasa', 'Boat · pot'),
};

/** Ficha de la captura con tres destinos: vive en ./catchCard (WP3). */
export { showCatchCard } from './catchCard';

/**
 * Ficha de un tesoro del fondo (barco). El cofre se abre con un toque y enseña los doblones; los objetos raros
 * van a la vitrina del cuaderno y el anticuario del puerto paga algo por verlos. `nth` = veces que lo llevas.
 */
export function showRelicCard(c: Catch, nth: number, onDone: () => void) {
  const modal = document.getElementById('catchCard')!;
  const panel = document.getElementById('catchPanel')!;
  const r = RELICS[c.relic!];
  const coins = c.relicCoins ?? 0;
  const chest = r.id === 'cofre';
  const big = chest && coins >= CHEST_JACKPOT[0];
  const note = r.id === 'mensaje' ? `<p class="ck-note">${bottleNote((coins * 7919) % 1000 / 1000)}</p>` : '';
  const say = chest
    ? tx('¡Por las barbas de Neptuno! Un cofre de verdad. Ábrelo, grumete, que me tiemblan las rodillas.', 'By Neptune\'s beard! A real chest. Open it, deckhand, my knees are shaking.')
    : nth > 1
      ? tx('Otro más para la vitrina. A este paso abrimos un museo.', 'Another one for the cabinet. At this rate we will open a museum.')
      : tx('¡Esto no es un calamar, pero vale su peso en historias! A la vitrina.', 'That is no squid, but it is worth its weight in stories! Into the cabinet.');
  panel.innerHTML = `
    <div class="ck-artwrap relic${chest ? ' chest' : ''}">${chest ? '<div class="ck-rays"></div>' : ''}<div class="card-art">${relicArt(r.id)}</div><span class="ck-class c-relic">${chest ? tx('Cofre del fondo', 'Sunken chest') : tx('Tesoro del fondo', 'Sunken treasure')}</span></div>
    <h2>${r.name}</h2>
    <p class="latin">${r.tag}</p>
    <p class="legal">${r.text}</p>${note}
    <div class="ck-say"><span class="ck-say-av">${CAPTAIN}</span><p>${say}</p></div>
    <p class="legal ck-relic-pay">${chest ? tx('¿Qué habrá dentro?', 'What could be inside?') : `${tx('El anticuario del puerto paga', 'The harbour antique dealer pays')} ${coin(coins)} ${tx('por echarle un ojo.', 'for a look.')} ${nth > 1 ? `${tx('Llevas', 'You have')} ${nth}.` : tx('¡Nuevo en tu vitrina!', 'New in your cabinet!')}`}</p>
    <div class="row" style="margin-top:12px"><button id="btnRelic">${chest ? tx('Abrir el cofre', 'Open the chest') : `${tx('A la vitrina', 'Into the cabinet')} ${coin(coins)}`}</button></div>`;
  modal.classList.remove('hidden');
  fxHideQuip();
  const stamp = panel.querySelector<HTMLElement>('.ck-class')!;
  setTimeout(() => stamp.isConnected && stamp.classList.add('in'), 450);
  const btn = panel.querySelector<HTMLButtonElement>('#btnRelic')!;
  let opened = !chest;
  let done = false;
  btn.addEventListener('click', (ev) => {
    if (done) return;
    const [x, y] = fxCenter(ev.currentTarget as Element);
    if (!opened) {
      // Se abre: el oro brilla y aparece el premio.
      opened = true;
      const art = panel.querySelector<HTMLElement>('.card-art')!;
      art.innerHTML = relicArt('cofre', true);
      art.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18) rotate(-3deg)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 480, easing: 'ease-out' });
      const [ax, ay] = fxCenter(art);
      fxBurst(ax, ay, 'star', big ? 26 : 14, big ? 160 : 110);
      panel.querySelector('.ck-relic-pay')!.innerHTML = big
        ? `<b class="ck-jackpot">${tx('¡TESORO PIRATA!', 'PIRATE TREASURE!')}</b> ${coin(coins)}`
        : `${tx('Dentro hay', 'Inside there are')} ${coin(coins)}`;
      btn.innerHTML = `${tx('¡Al bolsillo!', 'Pocket it!')} ${coin(coins)}`;
      return;
    }
    done = true;
    fxBurst(x, y, 'star', 10, 90);
    const art = panel.querySelector<HTMLElement>('.card-art');
    art?.animate([{ transform: 'none' }, { transform: 'translateY(-12px) scale(1.05)', offset: 0.3 }, { transform: 'translateY(110px) scale(.4)', opacity: 0 }], { duration: 420, easing: 'ease-in', fill: 'forwards' });
    setTimeout(() => {
      modal.classList.add('hidden');
      onDone();
    }, 400);
  });
}

/** Vitrina del cuaderno: los tesoros del fondo sacados (y los que faltan, en sombra). */
function relicShelf(sv: SaveData): string {
  const got = sv.relics ?? {};
  const any = RELIC_ORDER.some((id) => (got[id] ?? 0) > 0);
  if (!any) return '';
  return `<h3>${tx('Vitrina: tesoros del fondo', 'Cabinet: sunken treasures')}</h3><div class="plates relics">${RELIC_ORDER.map((id) => {
    const n = got[id] ?? 0;
    return n > 0
      ? `<div class="plate">${relicArt(id, id === 'cofre')}<b>${RELICS[id].name}</b><small>×${n}${id === 'cofre' && sv.chestCoins ? ` · ${sv.chestCoins} ${tx('doblones', 'doubloons')}` : ''}</small></div>`
      : `<div class="plate locked">${relicArt(id)}<b>???</b><small>${tx('En barco · en el fondo', 'By boat · on the bottom')}</small></div>`;
  }).join('')}</div>`;
}

/** Ficha de basura sacada del fondo: al contenedor y unos doblones por limpiar el puerto. */
export function showTrashCard(c: Catch, onDone: () => void) {
  const modal = document.getElementById('catchCard')!;
  const panel = document.getElementById('catchPanel')!;
  const t = TRASH[c.trash!];
  const joke = TRASH_JOKE[t.id];
  panel.innerHTML = `
    <div class="ck-artwrap trash"><div class="card-art">${trashArt(t.id)}</div><span class="ck-class c-trash">${tx('Basura del día', 'Junk of the day')}</span></div>
    <h2>${t.name}</h2>
    <p class="latin">${joke.tag}</p>
    <p class="legal">${t.text}</p>
    <div class="ck-say"><span class="ck-say-av">${CAPTAIN}</span><p>${joke.cap}</p></div>
    <p class="legal">${tx('Sacarla del agua deja el puerto más limpio: el capitán te paga', 'Getting it out leaves the harbour cleaner: the captain pays you')} ${coin(t.reward)} ${tx('y ganas reputación.', 'and you gain reputation.')}</p>
    <div class="row" style="margin-top:12px"><button id="btnTrash">${tx('Al contenedor', 'Into the bin')} ${coin(t.reward)}</button></div>`;
  modal.classList.remove('hidden');
  fxHideQuip();
  const stamp = panel.querySelector<HTMLElement>('.ck-class')!;
  setTimeout(() => stamp.isConnected && stamp.classList.add('in'), 450);
  let done = false;
  panel.querySelector('#btnTrash')!.addEventListener('click', (ev) => {
    if (done) return;
    done = true;
    // Al contenedor: la basura sale volando hacia el botón con unas chispas verdes.
    const art = panel.querySelector<HTMLElement>('.card-art');
    const [x, y] = fxCenter(ev.currentTarget as Element);
    fxBurst(x, y, 'star', 10, 90);
    art?.animate([{ transform: 'none' }, { transform: 'translateY(-14px) rotate(-12deg)', offset: 0.3 }, { transform: 'translateY(120px) rotate(40deg) scale(.4)', opacity: 0 }], { duration: 420, easing: 'ease-in', fill: 'forwards' });
    setTimeout(() => {
      modal.classList.add('hidden');
      onDone();
    }, 400);
  });
}
