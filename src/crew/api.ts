/**
 * Tripulación: llamadas a Supabase (funciones de supabase/egi-crew.sql). Todo devuelve datos o
 * lanza un CrewError con el tipo ya traducido (errKind), nunca un error suelto.
 */
import { supabase } from '../cloud/client';
import { errKind, type ChatMsg, type CrewErr, CHAT_KEEP } from './logic';

export class CrewError extends Error {
  constructor(public kind: CrewErr) {
    super(kind);
  }
}

export interface CrewInfo {
  id: string;
  name: string;
  motto: string;
  code: string;
  color_a: number;
  color_b: number;
  emblem: number;
  is_open: boolean;
  created_at: string;
}
export interface Member {
  user_id: string;
  username: string;
  role: 'captain' | 'member';
  rep: number | null;
  catches: number;
  grams: number;
  points: number;
  joined_at: string;
  is_me: boolean;
}
export interface MyCrew {
  crew: CrewInfo;
  members: Member[];
}
export interface CrewHit {
  id: string;
  name: string;
  motto: string;
  color_a: number;
  color_b: number;
  emblem: number;
  is_open: boolean;
  members: number;
}
export interface CrewRank {
  rank: number;
  crew_id: string;
  name: string;
  color_a: number;
  color_b: number;
  emblem: number;
  members: number;
  catches: number;
  grams: number;
  points: number;
  is_mine: boolean;
}
export interface FriendRow {
  user_id: string;
  username: string;
  status: 'friend' | 'incoming' | 'outgoing';
  since: string;
  rep: number | null;
  crew_name: string | null;
  best_species: string | null;
  best_weight: number | null;
  best_time: string | null;
  last_time: string | null;
}

/** Si el servidor dice que la Tripulación no existe aún, no se insiste durante un rato. */
let missingUntil = 0;
export const serverMissing = () => Date.now() < missingUntil;
/** «Reintentar»: se vuelve a preguntar al servidor aunque antes faltara la Tripulación. */
export const forgetMissing = () => (missingUntil = 0);

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  if (serverMissing()) throw new CrewError('missing');
  let res: { data: unknown; error: unknown };
  try {
    const sb = await supabase();
    res = await sb.rpc(fn, args);
  } catch (e) {
    throw new CrewError(errKind(e) === 'unknown' ? 'offline' : errKind(e));
  }
  if (res.error) {
    const k = errKind(res.error);
    if (k === 'missing') missingUntil = Date.now() + 5 * 60000;
    throw new CrewError(k);
  }
  return res.data as T;
}

export const fetchMyCrew = () => rpc<MyCrew | null>('egi_crew_me');
export const createCrew = (a: { name: string; motto: string; a: number; b: number; e: number; open: boolean }) =>
  rpc<string>('egi_crew_create', { p_name: a.name, p_motto: a.motto, p_color_a: a.a, p_color_b: a.b, p_emblem: a.e, p_open: a.open });
export const joinByCode = (code: string) => rpc<string>('egi_crew_join_code', { p_code: code });
export const joinCrew = (id: string) => rpc<string>('egi_crew_join', { p_crew: id });
export const searchCrews = (q: string) => rpc<CrewHit[]>('egi_crew_search', { p_q: q }).then((r) => r ?? []);
export const leaveCrew = () => rpc<void>('egi_crew_leave');
export const kickMember = (uid: string) => rpc<void>('egi_crew_kick', { p_user: uid });
export const passCommand = (uid: string) => rpc<void>('egi_crew_transfer', { p_user: uid });
export const fetchCrewRanking = () => rpc<CrewRank[]>('egi_crew_ranking').then((r) => r ?? []);

export const fetchFriends = () => rpc<FriendRow[]>('egi_friends_list').then((r) => r ?? []);
export const requestFriend = (username: string) => rpc<'sent' | 'accepted'>('egi_friend_request', { p_username: username });
export const respondFriend = (uid: string, accept: boolean) => rpc<void>('egi_friend_respond', { p_user: uid, p_accept: accept });
export const removeFriend = (uid: string) => rpc<void>('egi_friend_remove', { p_user: uid });

/** Últimos mensajes del chat de la tripulación. */
export async function fetchMessages(crewId: string): Promise<ChatMsg[]> {
  if (serverMissing()) throw new CrewError('missing');
  let res: { data: unknown; error: unknown };
  try {
    const sb = await supabase();
    res = await sb.from('egi_crew_messages').select('id,crew_id,user_id,username,body,created_at').eq('crew_id', crewId).order('id', { ascending: false }).limit(CHAT_KEEP);
  } catch (e) {
    throw new CrewError(errKind(e) === 'unknown' ? 'offline' : errKind(e));
  }
  if (res.error) throw new CrewError(errKind(res.error));
  return ((res.data ?? []) as ChatMsg[]).reverse();
}

export async function sendMessage(crewId: string, body: string): Promise<ChatMsg | null> {
  let res: { data: unknown; error: unknown };
  try {
    const sb = await supabase();
    res = await sb.from('egi_crew_messages').insert({ crew_id: crewId, body }).select('id,crew_id,user_id,username,body,created_at').single();
  } catch (e) {
    throw new CrewError(errKind(e) === 'unknown' ? 'offline' : errKind(e));
  }
  if (res.error) throw new CrewError(errKind(res.error));
  return (res.data as ChatMsg) ?? null;
}
