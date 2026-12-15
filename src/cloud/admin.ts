/**
 * Panel de administración (solo el admin, el mismo que el de Pocopescas): cuentas registradas y
 * un interruptor para marcar testers (todo desbloqueado en el juego).
 */
import { tx, LOCALE } from '../i18n';
import { ICON } from '../ui/icons';
import { supabase } from './client';

type Row = {
  user_id: string;
  email: string;
  username: string | null;
  name: string | null;
  provider: string;
  created_at: string;
  last_sign_in_at: string | null;
  confirmed: boolean;
  is_tester: boolean;
  is_admin: boolean;
  has_save: boolean;
  coins: number | null;
  save_at: string | null;
};

let adminCache: boolean | null = null;
export async function amAdmin(): Promise<boolean> {
  if (adminCache !== null) return adminCache;
  try {
    const sb = await supabase();
    const { data } = await sb.rpc('pocopescas_is_admin');
    adminCache = data === true;
  } catch {
    adminCache = false;
  }
  return adminCache;
}
export function forgetAdmin() {
  adminCache = null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const when = (d: string | null) => (d ? new Date(d).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' }) : '—');

export async function openAdmin() {
  const el = document.createElement('div');
  el.className = 'acct-modal';
  el.innerHTML = `<div class="acct-panel adm-panel">
    <button class="round-x acct-x" aria-label="${tx('Cerrar', 'Close')}">${ICON.close}</button>
    <h2>${tx('Administración', 'Admin')}</h2>
    <p class="acct-p small">${tx('Cuentas de Egi Master y Pocopescas. Los <b>testers</b> tienen todo desbloqueado en el juego (se les aplica la próxima vez que abran el juego).', 'Egi Master and Pocopescas accounts. <b>Testers</b> get everything unlocked in the game (applied next time they open it).')}</p>
    <input class="adm-q" type="search" placeholder="${tx('Buscar por nombre, usuario o email', 'Search by name, username or email')}" />
    <p class="adm-sum"></p>
    <div class="adm-list"><p class="acct-p">${tx('Cargando…', 'Loading…')}</p></div>
  </div>`;
  document.body.append(el);
  const close = () => el.remove();
  el.querySelector('.acct-x')!.addEventListener('click', close);
  el.addEventListener('click', (e) => {
    if (e.target === el) close();
  });
  const list = el.querySelector<HTMLElement>('.adm-list')!;
  const q = el.querySelector<HTMLInputElement>('.adm-q')!;
  let rows: Row[] = [];

  const draw = () => {
    const f = q.value.trim().toLowerCase();
    const shown = rows.filter((r) => !f || [r.email, r.username, r.name].some((x) => (x ?? '').toLowerCase().includes(f)));
    el.querySelector('.adm-sum')!.textContent = tx(
      `${rows.length} cuentas · ${rows.filter((r) => r.has_save).length} han jugado · ${rows.filter((r) => r.is_tester).length} testers`,
      `${rows.length} accounts · ${rows.filter((r) => r.has_save).length} have played · ${rows.filter((r) => r.is_tester).length} testers`,
    );
    list.innerHTML = shown
      .map(
        (r) => `<div class="adm-row">
        <div class="adm-who">
          <b>${esc(r.name || r.username || r.email)}${r.is_admin ? ` <em class="adm-tag">admin</em>` : ''}</b>
          <small>${r.username ? `@${esc(r.username)} · ` : ''}${esc(r.email)}${r.provider === 'google' ? ' · Google' : ''}${r.confirmed ? '' : ` · <i>${tx('sin confirmar', 'unconfirmed')}</i>`}</small>
          <small>${tx('Último acceso', 'Last sign-in')}: ${when(r.last_sign_in_at)}${r.has_save ? ` · ${tx('juego', 'game')}: ${(r.coins ?? 0).toLocaleString(LOCALE)} ${tx('doblones', 'doubloons')}` : ` · ${tx('no ha jugado', 'has not played')}`}</small>
        </div>
        <label class="adm-sw" title="Tester">
          <span>Tester</span>
          <button class="switch ${r.is_tester || r.is_admin ? 'on' : ''}" aria-pressed="${r.is_tester}" data-uid="${r.user_id}" ${r.is_admin ? 'disabled' : ''}><i></i></button>
        </label>
      </div>`,
      )
      .join('') || `<p class="acct-p">${tx('Nadie coincide.', 'No matches.')}</p>`;
    list.querySelectorAll<HTMLButtonElement>('[data-uid]').forEach((b) =>
      b.addEventListener('click', async () => {
        const r = rows.find((x) => x.user_id === b.dataset.uid)!;
        const on = !r.is_tester;
        b.disabled = true;
        const sb = await supabase();
        const { error } = await sb.rpc('egi_admin_set_tester', { p_user: r.user_id, p_on: on });
        if (!error) r.is_tester = on;
        draw();
      }),
    );
  };
  q.addEventListener('input', draw);

  const sb = await supabase();
  const { data, error } = await sb.rpc('egi_admin_users');
  if (error) {
    list.innerHTML = `<p class="acct-err">${esc(error.message)}</p>`;
    return;
  }
  rows = (data ?? []) as Row[];
  draw();
}
