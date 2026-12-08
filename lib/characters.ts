// Fișe de personaje create de AI (Faza 5). Schema comună între ruta
// /api/create-character, editorul vizual din interfață și biblioteca locală.
// Câmpurile suplimentare venite din AI sunt abandonate, iar valorile non-string
// devin șiruri goale — front-end-ul primește mereu o formă predictibilă.

export interface CharacterField {
  key: CharacterSheetKey;
  label: string;
  placeholder: string;
}

export type CharacterSheetKey =
  | "name"
  | "role"
  | "universe"
  | "appearance"
  | "personality"
  | "speech"
  | "philosophy"
  | "connections"
  | "secrets";

export interface CharacterSheet {
  name: string;
  role: string;
  universe: string;
  appearance: string;
  personality: string;
  speech: string;
  philosophy: string;
  connections: string;
  secrets: string;
}

export const CHARACTER_FIELDS: CharacterField[] = [
  { key: "name", label: "Nume", placeholder: "ex: Mara Vlaicu" },
  { key: "role", label: "Role / occupation", placeholder: "e.g. itinerant witch" },
  { key: "universe", label: "Universe, place and period", placeholder: "e.g. Transylvania, 1872" },
  { key: "appearance", label: "Aspect fizic", placeholder: "" },
  { key: "personality", label: "Personalitate", placeholder: "" },
  { key: "speech", label: "Mod de vorbire", placeholder: "" },
  { key: "philosophy", label: "Philosophy / motivation", placeholder: "" },
  { key: "connections", label: "Notable connections", placeholder: "" },
  { key: "secrets", label: "Secrete", placeholder: "" },
];

const FIELD_KEYS = CHARACTER_FIELDS.map((f) => f.key);

/**
 * Validează și sanitizează o fișă de personaj primită de la AI (sau din JSON importat).
 * fișă cu exact cheile din CHARACTER_FIELDS, valorile string tăiate
 * @throws {Error} cu mesaj în română dacă fișa nu e utilizabilă
 */
export function validateCharacterSheet(parsed: unknown): CharacterSheet {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("The character sheet is not a valid object.");
  }

  const src = parsed as Record<string, unknown>;
  const sheet = {} as Record<string, unknown>;
  for (const key of FIELD_KEYS) {
    const value = src[key];
    (sheet as Record<string, unknown>)[key] =
      typeof value === "string" ? value.trim() : "";
  }

  if (!sheet.name) {
    throw new Error("The character sheet is missing its name.");
  }
  if (!sheet.role && !sheet.universe) {
    throw new Error("The sheet is too sparse: it needs at least a role or a universe.");
  }
  return sheet as unknown as CharacterSheet;
}
