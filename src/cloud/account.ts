/** Entrar, crear cuenta y salir. Mensajes de error en cristiano. */
import { supabase, toProfile, type Profile } from './client';
import { tx } from '../i18n';

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

let current: Profile | null = null;
const listeners = new Set<(p: Profile | null) => void>();
let watching = false;
/** Se ha vuelto del correo de «olvidé mi contraseña»: hay que pedir la nueva. */
let recovery = false;
export const inRecovery = () => recovery;

export function profile(): Profile | null {
  return current;
}
export function onProfile(fn: (p: Profile | null) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function set(p: Profile | null) {
  const changed = p?.id !== current?.id || p?.name !== current?.name;
  current = p;
  if (changed) listeners.forEach((fn) => fn(p));
}

/** Arranca Supabase, recupera la sesión (o la recoge al volver de Google) y escucha cambios. */
export async function initAccount(): Promise<Profile | null> {
  if (/type=recovery/.test(location.hash)) recovery = true;
  const sb = await supabase();
  if (!watching) {
    watching = true;
    sb.auth.onAuthStateChange((ev, session) => {
      set(session?.user ? toProfile(session.user) : null);
      if (ev === 'PASSWORD_RECOVERY') recovery = true;
    });
  }
  const { data } = await sb.auth.getSession();
  set(data.session?.user ? toProfile(data.session.user) : null);
  // Se limpia la dirección tras volver de Google o del correo (tokens o errores en la URL).
  if (/access_token=|error_description=/.test(location.hash) || /[?&](code|error)=/.test(location.search)) history.replaceState(null, '', location.pathname);
  return current;
}

const back = () => location.origin + location.pathname;

const ERRORS: [RegExp, string, string][] = [
  [/invalid login credentials/i, 'Email o contraseña incorrectos.', 'Wrong email or password.'],
  [/email not confirmed/i, 'Confirma tu email antes de entrar (mira también en spam).', 'Confirm your email before signing in (check spam too).'],
  [/already registered|already exists/i, 'Ya hay una cuenta con ese email. Entra con ella.', 'There is already an account with that email. Sign in instead.'],
  [/password should be at least|weak password/i, 'La contraseña es demasiado corta (mínimo 6).', 'The password is too short (at least 6).'],
  [/rate limit|too many/i, 'Demasiados intentos. Espera unos minutos.', 'Too many attempts. Wait a few minutes.'],
  [/invalid.*email|email.*invalid/i, 'El email no es válido.', 'The email is not valid.'],
  [/provider is not enabled|unsupported provider/i, 'El acceso con Google aún no está activado.', 'Google sign-in is not enabled yet.'],
  [/failed to fetch|network/i, 'Sin conexión. Prueba de nuevo.', 'No connection. Try again.'],
];
export function friendly(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const hit = ERRORS.find(([re]) => re.test(msg));
  return hit ? tx(hit[1], hit[2]) : msg;
}

export async function signInGoogle() {
  const sb = await supabase();
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: back() } });
  if (error) throw new Error(friendly(error));
}

export async function signInEmail(email: string, password: string) {
  const sb = await supabase();
  const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
  if (error || !data.user) throw new Error(friendly(error ?? 'No se pudo entrar'));
  set(toProfile(data.user));
}

export async function usernameFree(username: string): Promise<boolean> {
  const sb = await supabase();
  const { data, error } = await sb.rpc('pocopescas_username_taken', { p_username: username.toLowerCase() });
  return error ? true : !data; // si falla, decide la base de datos al registrar
}

/** Crea la cuenta (vale también para Pocopescas). Devuelve si hay que confirmar el email. */
export async function signUp(r: { username: string; name: string; email: string; password: string }): Promise<boolean> {
  const username = r.username.trim().toLowerCase();
  if (!USERNAME_RE.test(username)) throw new Error(tx('Usuario: 3 a 20 letras minúsculas, números o _.', 'Username: 3 to 20 lowercase letters, numbers or _.'));
  if (!(await usernameFree(username))) throw new Error(tx('Ese nombre de usuario ya existe.', 'That username is taken.'));
  const sb = await supabase();
  const { data, error } = await sb.auth.signUp({
    email: r.email.trim(),
    password: r.password,
    // «avatar» lo usa Pocopescas; en el juego se ve tu pescador.
    options: { data: { username, name: r.name.trim() || username, avatar: '🎣' }, emailRedirectTo: back() },
  });
  if (error) throw new Error(friendly(error));
  if (data.session?.user) set(toProfile(data.session.user));
  return !data.session;
}

export async function resetPassword(email: string) {
  const sb = await supabase();
  const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: back() });
  if (error) throw new Error(friendly(error));
}

export async function signOut() {
  const sb = await supabase();
  await sb.auth.signOut();
  set(null);
}

export async function updatePassword(password: string) {
  const sb = await supabase();
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw new Error(friendly(error));
  recovery = false;
}
