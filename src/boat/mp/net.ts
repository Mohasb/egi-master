/**
 * Quién soy y por dónde hablo: la cuenta (solo el nombre de usuario) y el transporte de cada canal.
 *
 * Pruebas: `?debug&mpuser=<nombre>` entra sin cuenta (cliente anónimo de Supabase) y `&mpnet=local` usa
 * BroadcastChannel entre pestañas (sin red). `&mplag=<ms>` simula latencia (solo con mpnet=local).
 */
import { initAccount, profile } from '../../cloud/account';
import { cloudHint, supabase, SUPABASE_URL, SUPABASE_KEY } from '../../cloud/client';
import { localTransport, supabaseTransport, type Transport } from './transport';

export interface Who {
  u: string;
  n: string;
  /** cuenta de pruebas (sin sesión): cliente anónimo de Supabase */
  test?: boolean;
}

const params = () => new URLSearchParams(location.search);
export const debugOn = () => import.meta.env.DEV || params().has('debug');

/** Jugador de pruebas de ?debug&mpuser= (o null). */
export function testWho(): Who | null {
  const fake = debugOn() ? params().get('mpuser') : null;
  if (!fake) return null;
  const n = fake.replace(/[^a-z0-9_]/gi, '').slice(0, 20) || 'grumete';
  let id = sessionStorage.getItem('egi-mp-test-id');
  if (!id || !id.startsWith(`t-${n}-`)) sessionStorage.setItem('egi-mp-test-id', (id = `t-${n}-${Math.random().toString(36).slice(2, 8)}`));
  return { u: id, n, test: true };
}

/** Clave de localStorage (con ?mpuser, una por jugador de pruebas: las pestañas comparten almacenamiento). */
export function keyFor(k: string): string {
  const t = debugOn() ? testWho() : null;
  return t ? `${k}:${t.n}` : k;
}
/** Salida en curso guardada para volver a ella si se recarga la página. */
export const savedKey = () => keyFor('egi-mp-outing');

/** Quién soy ya mismo, sin esperar a la red (null = sin sesión o aún no se sabe). */
export function whoNow(): Who | null {
  const t = testWho();
  if (t) return t;
  const p = profile();
  return p ? { u: p.id, n: p.username } : null;
}

/** Quién soy: la cuenta o el jugador de pruebas. */
export async function whoAmI(): Promise<Who | null> {
  const now = whoNow();
  if (now) return now;
  try {
    const p = cloudHint() ? await initAccount() : null;
    return p ? { u: p.id, n: p.username } : null;
  } catch {
    return null;
  }
}

let anon: Promise<import('@supabase/supabase-js').SupabaseClient> | null = null;

/** Transporte de un canal («egi-outing-XXXXX», «egi-lobby»). */
export function transportFor(topic: string, who: Who): Transport {
  const q = params();
  if (debugOn() && q.get('mpnet') === 'local') return localTransport(topic, who.u, Number(q.get('mplag')) || 0);
  if (who.test) {
    // Jugador de pruebas: cliente anónimo aparte (sin tocar la sesión guardada del navegador).
    anon ??= import('@supabase/supabase-js')
      .then(({ createClient }) => createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'egi-mp-anon' } }))
      .catch((e: unknown) => {
        anon = null; // sin red: se vuelve a intentar en el siguiente reintento
        throw e;
      });
    return supabaseTransport(topic, who.u, () => anon!);
  }
  return supabaseTransport(topic, who.u, supabase);
}
