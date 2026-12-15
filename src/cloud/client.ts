/**
 * Cuenta común con Pocopescas: mismo proyecto de Supabase, mismas cuentas (email/contraseña o
 * Google). Las dos webs están en mohasb.github.io, así que comparten también la sesión guardada en
 * el navegador: si entras en una, ya estás dentro en la otra.
 *
 * La librería de Supabase se descarga solo cuando hace falta (hay sesión, se vuelve de Google o se
 * abre la pantalla de cuenta), para no frenar la carga del juego.
 */
import type { SupabaseClient, User } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://jgevimqypccrtqmugwnh.supabase.co';
/** Clave pública (publishable): está pensada para ir en el navegador. */
export const SUPABASE_KEY = 'sb_publishable_BuNeMcESRmBH5272cIsgLw_B70j4Ji8';
const STORAGE_KEY = 'sb-jgevimqypccrtqmugwnh-auth-token';

let client: Promise<SupabaseClient> | null = null;
export function supabase(): Promise<SupabaseClient> {
  client ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }),
  );
  return client;
}

/** ¿Merece la pena cargar Supabase al arrancar? (sesión guardada o vuelta de Google/correo). */
export function cloudHint(): boolean {
  try {
    if (localStorage.getItem(STORAGE_KEY)) return true;
  } catch {
    /* sin almacenamiento */
  }
  return /access_token=|error_description=|[?&]code=/.test(location.hash + location.search);
}

/** Perfil común (el mismo que usa Pocopescas, en los metadatos de la cuenta). */
export interface Profile {
  id: string;
  email: string;
  username: string;
  name: string;
  google: boolean;
}
export function toProfile(u: User): Profile {
  const m = (u.user_metadata ?? {}) as Record<string, string | undefined>;
  return {
    id: u.id,
    email: u.email ?? '',
    username: m.username || (u.email ?? '').split('@')[0],
    name: m.name || m.full_name || m.username || 'Pescador',
    google: (u.app_metadata?.providers as string[] | undefined)?.includes('google') ?? u.app_metadata?.provider === 'google',
  };
}
