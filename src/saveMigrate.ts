/**
 * Lectura del guardado sin dependencias del motor 3D (para probarla con Vitest): mezcla una partida
 * guardada, quizá antigua, con los valores por defecto. Los campos nuevos (recetario, efecto,
 * récords, avisos) son opcionales: una partida vieja carga tal cual y se rellenan al vuelo.
 */
import { jigKey } from './data/economy';
import type { SaveData } from './save';

export function readSave(raw: string | null, d: SaveData): SaveData {
  if (!raw) return d;
  const s = JSON.parse(raw) as Partial<SaveData>;
  return {
    ...d,
    ...s,
    settings: { ...d.settings, ...(s.settings ?? {}) },
    tackle: { ...d.tackle, ...(s.tackle ?? {}) },
    look: { ...d.look, ...(s.look ?? {}) },
    knowledge: s.knowledge ?? {},
    // Partidas de antes de la caja: la inicial más la jibionera que llevaba montada.
    box: s.box ?? { ...d.box, ...(s.tackle ? { [jigKey(s.tackle.jigId, s.tackle.colorIdx)]: 2 } : {}) },
    catches: (s.catches ?? []).map((c) => ({ ...c, time: new Date(c.time) })),
    cookbook: s.cookbook && typeof s.cookbook === 'object' ? s.cookbook : {},
    buff: s.buff && typeof s.buff === 'object' && s.buff.left > 0 ? s.buff : null,
    records: s.records && typeof s.records === 'object' ? s.records : {},
    flags: { ...(s.flags ?? {}) },
    relics: s.relics && typeof s.relics === 'object' ? s.relics : {},
  };
}
