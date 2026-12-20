/**
 * Torneo semanal en Supabase (funciones de supabase/egi-tourney.sql). Nunca lanza: devuelve un estado
 * para que la pantalla enseñe un mensaje amable (sin sesión, sin red o sin la tabla todavía).
 * Si la base de datos aún no tiene las funciones, se apunta para no volver a pedirlas en esta sesión.
 */
import type { RuleKind } from './logic';

export type CloudFail = 'nosession' | 'offline' | 'missing' | 'error';
export type CloudResult<T> = { ok: true; data: T } | { ok: false; why: CloudFail };

export interface WeekRow {
  rank: number;
  username: string;
  score: number;
  catches: number;
  is_me: boolean;
  players: number;
}
export interface ClaimRow {
  week: string;
  rank: number;
  players: number;
  prize: number;
}

const MISSING = 'egi.tourney.missing';
const isMissing = () => {
  try {
    return sessionStorage.getItem(MISSING) === '1';
  } catch {
    return false;
  }
};

/** Usuario con sesión (o null). Solo carga Supabase si hay sesión guardada. */
export async function signedIn(): Promise<{ id: string; username: string } | null> {
  try {
    const acc = await import('../cloud/account');
    let p = acc.profile();
    if (!p) {
      const { cloudHint } = await import('../cloud/client');
      if (!cloudHint() || !navigator.onLine) return null;
      p = await acc.initAccount();
    }
    return p ? { id: p.id, username: p.username } : null;
  } catch {
    return null;
  }
}

async function call<T>(fn: string, args: Record<string, unknown>, needSession = true): Promise<CloudResult<T>> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return { ok: false, why: 'offline' };
  if (isMissing()) return { ok: false, why: 'missing' };
  if (needSession && !(await signedIn())) return { ok: false, why: 'nosession' };
  try {
    const { supabase } = await import('../cloud/client');
    const sb = await supabase();
    const { data, error } = await sb.rpc(fn, args);
    if (error) {
      const code = (error as { code?: string }).code ?? '';
      if (code === 'PGRST202' || code === '42P01' || code === '42883' || /could not find|does not exist/i.test(error.message)) {
        try {
          sessionStorage.setItem(MISSING, '1');
        } catch {
          /* sin almacenamiento */
        }
        return { ok: false, why: 'missing' };
      }
      return { ok: false, why: /fetch|network/i.test(error.message) ? 'offline' : 'error' };
    }
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, why: 'offline' };
  }
}

export const submitMark = (week: string, kind: RuleKind, score: number, catches: number) =>
  call<null>('egi_tourney_submit', { p_week: week, p_kind: kind, p_score: score, p_catches: catches });

export async function fetchWeekBoard(week: string): Promise<CloudResult<WeekRow[]>> {
  const r = await call<WeekRow[]>('egi_tourney_board', { p_week: week });
  if (!r.ok) return r;
  return { ok: true, data: (r.data ?? []).map((x) => ({ ...x, rank: Number(x.rank), score: Number(x.score), players: Number(x.players) })) };
}

export const claimPrizes = () => call<ClaimRow[]>('egi_tourney_claim', {});

/* ------------------------------------------------------------------ retos entre amigos */

export interface ChallengeRow {
  rank: number;
  username: string;
  score: number;
  catches: number;
  place: number;
  is_me: boolean;
}

export const submitChallenge = (code: string, score: number, catches: number, place: number) =>
  call<null>('egi_challenge_submit', { p_code: code, p_score: score, p_catches: catches, p_place: place });

export async function fetchChallengeBoard(code: string): Promise<CloudResult<ChallengeRow[]>> {
  const r = await call<ChallengeRow[]>('egi_challenge_board', { p_code: code });
  if (!r.ok) return r;
  return { ok: true, data: (r.data ?? []).map((x) => ({ ...x, rank: Number(x.rank), score: Number(x.score) })) };
}
