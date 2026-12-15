/**
 * Pantalla «Tu cuenta»: entrar con Google o con email (la misma cuenta que Pocopescas), crear cuenta,
 * recuperar contraseña y ver el estado de la partida en la nube.
 */
import './cloud.css';
import { tx, LOCALE } from '../i18n';
import { CAPTAIN, ICON } from '../ui/icons';
import { cloudHint, supabase } from './client';
import { setTester, isTester, applyTesterLive } from '../tester';
import { amAdmin, forgetAdmin, openAdmin } from './admin';
import { initAccount, profile, onProfile, signInGoogle, signInEmail, signUp, resetPassword, signOut, inRecovery, updatePassword, USERNAME_RE } from './account';
import { syncNow, startAutoSync, syncState, onSync, forgetLink, onAdoptHeld, type Choice } from './sync';
import { safeReload } from '../gfxRecovery';

type Say = (html: string, action?: { label: string; run: () => void }) => void;
let say: Say = () => undefined;

const GOOGLE_G = `<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-10l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>`;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Pregunta qué partida conservar cuando la de este móvil y la de la nube son distintas. */
const askChoice: Choice = (local, cloud) =>
  new Promise((resolve) => {
    const fmt = (s: typeof local) => `<b>${s.coins.toLocaleString(LOCALE)}</b> ${tx('doblones', 'doubloons')} · <b>${s.catches}</b> ${tx('capturas', 'catches')} · ${tx('rep.', 'rep.')} <b>${s.rep}</b>${s.at ? `<small>${new Date(s.at).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' })}</small>` : ''}`;
    const el = document.createElement('div');
    el.className = 'acct-modal';
    el.innerHTML = `<div class="acct-panel">
      <div class="acct-cap">${CAPTAIN}</div>
      <h2>${tx('¿Con qué partida sigues?', 'Which game do you keep?')}</h2>
      <p class="acct-p">${tx('Tienes una partida en este dispositivo y otra distinta en tu cuenta. Elige con cuál seguir: la otra se sustituirá.', 'You have one game on this device and a different one in your account. Pick one to keep: the other will be replaced.')}</p>
      <button class="acct-pick" data-v="cloud"><span>${ICON.cloud}${tx('La de la nube', 'The cloud one')}</span><em>${fmt(cloud)}</em></button>
      <button class="acct-pick" data-v="local"><span>${ICON.user}${tx('La de este dispositivo', 'This device\'s one')}</span><em>${fmt(local)}</em></button>
    </div>`;
    el.querySelectorAll<HTMLButtonElement>('.acct-pick').forEach((b) =>
      b.addEventListener('click', () => {
        el.remove();
        resolve(b.dataset.v as 'local' | 'cloud');
      }),
    );
    document.body.append(el);
  });

async function afterLogin() {
  await syncNow(askChoice);
  startAutoSync();
  await checkTester();
}

/**
 * ¿Esta cuenta es de tester? Si pasa a serlo, el desbloqueo se aplica en caliente a la partida en curso
 * (antes se recargaba la página: en iPhone, recargar con la escena 3D en memoria podía cerrarlo).
 */
async function checkTester() {
  const p = profile();
  let yes = false;
  if (p) {
    try {
      const sb = await supabase();
      const { data } = await sb.rpc('egi_is_tester');
      yes = data === true;
    } catch {
      return; // sin conexión: se deja como estaba
    }
  }
  if (setTester(yes ? p!.id : null)) {
    if (yes) applyTesterLive();
    say(yes ? tx('<b>Modo tester</b>: todo desbloqueado. ¡Gracias por probar!', '<b>Tester mode</b>: everything unlocked. Thanks for testing!') : tx('Modo tester desactivado.', 'Tester mode turned off.'));
  }
}

/** Al arrancar el juego: si hay sesión guardada (o se vuelve de Google o del correo), se recupera. */
export async function bootCloud(sayFn: Say) {
  say = sayFn;
  onAdoptHeld(() =>
    say(tx('Partida de tu cuenta descargada: se aplicará al recargar.', 'Your account\'s game is downloaded: it will apply after reloading.'), { label: tx('Recargar', 'Reload'), run: () => safeReload(true) }),
  );
  if (sessionStorage.getItem('egging-game.cloud.adopted')) {
    sessionStorage.removeItem('egging-game.cloud.adopted');
    setTimeout(() => say(tx('Partida de tu cuenta cargada. ¡A seguir pescando!', 'Your account\'s game is loaded. Keep fishing!')), 600);
  }
  const tmsg = sessionStorage.getItem('egging-game.tester.msg');
  if (tmsg) {
    sessionStorage.removeItem('egging-game.tester.msg');
    setTimeout(() => say(tmsg === 'on' ? tx('<b>Modo tester</b>: todo desbloqueado. ¡Gracias por probar!', '<b>Tester mode</b>: everything unlocked. Thanks for testing!') : tx('Modo tester desactivado.', 'Tester mode turned off.')), 700);
  }
  if (!cloudHint()) return;
  const back = /access_token=/.test(location.hash) || /[?&]code=/.test(location.search);
  const err = /error_description=([^&]+)/.exec(location.hash + '&' + location.search)?.[1];
  try {
    const p = await initAccount();
    if (inRecovery()) return openAccount();
    if (err) say(tx('No se pudo entrar: ', 'Could not sign in: ') + esc(decodeURIComponent(err.replace(/\+/g, ' '))));
    if (!p) return;
    if (back) say(tx(`¡Arrr, bienvenido a bordo, <b>${esc(p.name)}</b>!`, `Arrr, welcome aboard, <b>${esc(p.name)}</b>!`));
    await afterLogin();
  } catch {
    /* sin conexión: se juega con la partida del dispositivo */
  }
}

/** Texto corto para los botones de Ajustes y Perfil. */
export function accountLabel(): string {
  const p = profile();
  return p ? p.name : tx('Entrar o crear cuenta', 'Sign in or sign up');
}

type View = 'login' | 'signup' | 'sent' | 'forgot' | 'recovery' | 'me';
let root: HTMLElement | null = null;

export async function openAccount() {
  root?.remove();
  const el = (root = document.createElement('div'));
  el.className = 'acct-modal';
  el.innerHTML = `<div class="acct-panel"><button class="round-x acct-x" aria-label="${tx('Cerrar', 'Close')}">${ICON.close}</button><div class="acct-body"><p class="acct-p">${tx('Conectando…', 'Connecting…')}</p></div></div>`;
  document.body.append(el);
  const close = () => {
    el.remove();
    root = null;
    offP();
    offS();
    document.dispatchEvent(new Event('account-closed'));
  };
  el.querySelector('.acct-x')!.addEventListener('click', close);
  el.addEventListener('click', (e) => {
    if (e.target === el) close();
  });
  const body = el.querySelector<HTMLElement>('.acct-body')!;
  let view: View = 'login';
  let sentTo = '';

  const render = () => {
    const p = profile();
    if (inRecovery()) view = 'recovery';
    else if (p && view !== 'sent') view = 'me';
    else if (!p && view === 'me') view = 'login';
    body.innerHTML = html(view, sentTo);
    bind();
  };
  const offP = onProfile(() => render());
  const offS = onSync(() => {
    if (view === 'me') render();
  });

  const busy = (b: HTMLButtonElement, on: boolean) => {
    b.disabled = on;
    b.classList.toggle('busy', on);
  };
  const err = (msg: string) => {
    const e = body.querySelector<HTMLElement>('.acct-err');
    if (e) {
      e.textContent = msg;
      e.hidden = !msg;
    }
  };
  const val = (name: string) => (body.querySelector<HTMLInputElement>(`[name=${name}]`)?.value ?? '').trim();

  const bind = () => {
    body.querySelectorAll<HTMLElement>('[data-view]').forEach((b) =>
      b.addEventListener('click', () => {
        view = b.dataset.view as View;
        render();
      }),
    );
    body.querySelector('[data-google]')?.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      busy(b, true);
      try {
        await signInGoogle(); // se va a Google y vuelve al juego
      } catch (x) {
        err((x as Error).message);
        busy(b, false);
      }
    });
    const form = body.querySelector<HTMLFormElement>('form');
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const b = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
      err('');
      busy(b, true);
      try {
        if (view === 'login') {
          await signInEmail(val('email'), val('password'));
          render();
          await afterLogin();
        } else if (view === 'signup') {
          if (val('password').length < 6) throw new Error(tx('La contraseña es demasiado corta (mínimo 6).', 'The password is too short (at least 6).'));
          const mustConfirm = await signUp({ username: val('username'), name: val('name'), email: val('email'), password: val('password') });
          if (mustConfirm) {
            sentTo = val('email');
            view = 'sent';
            render();
          } else await afterLogin();
        } else if (view === 'forgot') {
          await resetPassword(val('email'));
          sentTo = val('email');
          view = 'sent';
          render();
        } else if (view === 'recovery') {
          if (val('password').length < 6) throw new Error(tx('La contraseña es demasiado corta (mínimo 6).', 'The password is too short (at least 6).'));
          await updatePassword(val('password'));
          say(tx('Contraseña cambiada.', 'Password changed.'));
          render();
          await afterLogin();
        }
      } catch (x) {
        err((x as Error).message);
      } finally {
        if (b.isConnected) busy(b, false);
      }
    });
    const user = body.querySelector<HTMLInputElement>('[name=username]');
    user?.addEventListener('input', () => {
      user.value = user.value.toLowerCase().replace(/[^a-z0-9_]/g, '');
      user.classList.toggle('bad', !!user.value && !USERNAME_RE.test(user.value));
    });
    body.querySelector('[data-sync]')?.addEventListener('click', () => void syncNow(askChoice));
    // Panel de administración: solo aparece para el admin.
    const slot = body.querySelector<HTMLElement>('[data-admin-slot]');
    if (slot)
      void amAdmin().then((yes) => {
        if (!yes || !slot.isConnected) return;
        slot.innerHTML = `<button class="ft-btn amber wide acct-admin">${ICON.gear}<span>${tx('Panel de administración', 'Admin panel')}</span></button>`;
        slot.querySelector('button')!.addEventListener('click', () => void openAdmin());
      });
    body.querySelector('[data-logout]')?.addEventListener('click', async () => {
      await signOut();
      forgetLink();
      forgetAdmin();
      // Lo ya desbloqueado se queda en esta partida (como antes); solo deja de ser tester.
      setTester(null);
      view = 'login';
      render();
    });
  };

  try {
    await initAccount();
  } catch {
    body.innerHTML = `<p class="acct-p">${tx('Sin conexión. Prueba de nuevo más tarde.', 'No connection. Try again later.')}</p>`;
    return;
  }
  if (root === el) render();
}

function html(view: View, sentTo: string): string {
  const head = (t: string, sub: string) => `<div class="acct-cap">${CAPTAIN}</div><h2>${t}</h2><p class="acct-p">${sub}</p>`;
  const sib = `<p class="acct-sib">${ICON.crew}<span>${tx('La misma cuenta sirve para <b>Pocopescas</b>, la app hermana para apuntar tus salidas reales.', 'The same account works in <b>Pocopescas</b>, the sister app to log your real trips.')}</span></p>`;
  const errBox = `<p class="acct-err" hidden></p>`;
  const google = `<button class="acct-google" data-google>${GOOGLE_G}<span>${tx('Continuar con Google', 'Continue with Google')}</span></button><div class="acct-or"><span>${tx('o con tu email', 'or with your email')}</span></div>`;
  switch (view) {
    case 'login':
      return `${head(tx('Tu cuenta', 'Your account'), tx('Entra para guardar tu partida en la nube y seguir en cualquier móvil.', 'Sign in to save your game in the cloud and carry on from any phone.'))}
        ${google}
        <form class="acct-form">
          <label>Email<input name="email" type="email" autocomplete="email" required /></label>
          <label>${tx('Contraseña', 'Password')}<input name="password" type="password" autocomplete="current-password" required /></label>
          ${errBox}
          <button type="submit" class="cta acct-go">${tx('Entrar', 'Sign in')}</button>
        </form>
        <div class="acct-links"><button data-view="forgot">${tx('¿Olvidaste la contraseña?', 'Forgot your password?')}</button><button data-view="signup">${tx('Crear cuenta', 'Create account')}</button></div>
        ${sib}`;
    case 'signup':
      return `${head(tx('Crear cuenta', 'Create account'), tx('Una cuenta para el juego y para Pocopescas.', 'One account for the game and for Pocopescas.'))}
        ${google}
        <form class="acct-form">
          <label>${tx('Usuario', 'Username')}<input name="username" autocomplete="username" maxlength="20" placeholder="pepe_calamares" required /></label>
          <label>${tx('Nombre visible', 'Display name')}<input name="name" maxlength="30" autocomplete="nickname" /></label>
          <label>Email<input name="email" type="email" autocomplete="email" required /></label>
          <label>${tx('Contraseña (mínimo 6)', 'Password (at least 6)')}<input name="password" type="password" autocomplete="new-password" minlength="6" required /></label>
          ${errBox}
          <button type="submit" class="cta acct-go">${tx('Crear cuenta', 'Create account')}</button>
        </form>
        <div class="acct-links"><button data-view="login">${tx('Ya tengo cuenta', 'I already have an account')}</button></div>`;
    case 'forgot':
      return `${head(tx('Recuperar contraseña', 'Reset password'), tx('Te mandamos un enlace para poner una nueva.', 'We will email you a link to set a new one.'))}
        <form class="acct-form">
          <label>Email<input name="email" type="email" autocomplete="email" required /></label>
          ${errBox}
          <button type="submit" class="cta acct-go">${tx('Enviar enlace', 'Send link')}</button>
        </form>
        <div class="acct-links"><button data-view="login">${tx('Volver', 'Back')}</button></div>`;
    case 'sent':
      return `${head(tx('Mira tu correo', 'Check your email'), tx(`Te hemos enviado un enlace a <b>${esc(sentTo)}</b>. Ábrelo en este mismo móvil para entrar. Si no llega, mira en spam.`, `We sent a link to <b>${esc(sentTo)}</b>. Open it on this same phone to sign in. If it does not arrive, check spam.`))}
        <div class="acct-links"><button data-view="login">${tx('Volver a entrar', 'Back to sign in')}</button></div>`;
    case 'recovery':
      return `${head(tx('Nueva contraseña', 'New password'), tx('Escribe la contraseña nueva para tu cuenta.', 'Type the new password for your account.'))}
        <form class="acct-form">
          <label>${tx('Contraseña nueva (mínimo 6)', 'New password (at least 6)')}<input name="password" type="password" autocomplete="new-password" minlength="6" required /></label>
          ${errBox}
          <button type="submit" class="cta acct-go">${tx('Guardar', 'Save')}</button>
        </form>`;
    case 'me': {
      const p = profile()!;
      const s = syncState();
      const status =
        s.kind === 'busy'
          ? tx('Sincronizando…', 'Syncing…')
          : s.kind === 'ok'
            ? tx(`Guardada en la nube · ${new Date(s.at).toLocaleTimeString(LOCALE, { timeStyle: 'short' })}`, `Saved to the cloud · ${new Date(s.at).toLocaleTimeString(LOCALE, { timeStyle: 'short' })}`)
            : s.kind === 'error'
              ? tx('No se pudo sincronizar. Se reintentará.', 'Could not sync. Will retry.')
              : tx('Sin sincronizar todavía', 'Not synced yet');
      return `${head(esc(p.name), `@${esc(p.username)} · ${esc(p.email)}${p.google ? ' · Google' : ''}`)}
        ${isTester() ? `<p class="acct-tester">${tx('Modo tester · todo desbloqueado', 'Tester mode · everything unlocked')}</p>` : ''}
        <div class="acct-sync ${s.kind}">${ICON.cloud}<span>${status}</span><button data-sync>${tx('Sincronizar', 'Sync')}</button></div>
        <p class="acct-p small">${tx('Tu partida se guarda sola en la nube cada vez que juegas. Los ajustes (gráficos, controles) son de cada dispositivo.', 'Your game is saved to the cloud automatically as you play. Settings (graphics, controls) stay on each device.')}</p>
        <div data-admin-slot></div>
        ${sib}
        <button class="acct-out" data-logout>${tx('Cerrar sesión', 'Sign out')}</button>`;
    }
  }
}
