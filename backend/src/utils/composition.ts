import { Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '../middleware/error.middleware';

type Db = PrismaClient | Prisma.TransactionClient;

/** "Clavulanic Acid" → "clavulanicacid" */
export const moleculeKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** "500 MG" → "500mg", "0.05 % w/w" → "0.05%w/w", "" → "" */
export function normStrength(s?: string | null): string {
  return (s ?? '').toLowerCase().replace(/\s+/g, '').replace(/(\d)\.0+(?=[a-z%]|$)/, '$1').replace(/milligrams?|mgs/g, 'mg').replace(/micrograms?|µg/g, 'mcg');
}

/** Title-case a salt name typed by a user ("CLAVULANIC acid" → "Clavulanic Acid") */
const titleCase = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s(-])([a-z])/g, (_m, p, c) => p + c.toUpperCase());

export interface PartIn { moleculeId?: string | null; name?: string | null; strength?: string | null }

/** International / US names → the names printed on Indian packs */
const INDIAN_NAME: Record<string, string> = {
  acetaminophen: 'Paracetamol', albuterol: 'Salbutamol', levalbuterol: 'Levosalbutamol', epinephrine: 'Adrenaline', norepinephrine: 'Noradrenaline',
  glyburide: 'Glibenclamide', rifampin: 'Rifampicin', cyclosporine: 'Ciclosporin', meperidine: 'Pethidine', acetylsalicylicacid: 'Aspirin',
  amoxycillin: 'Amoxicillin', cefalexin: 'Cephalexin', cefadroxilmonohydrate: 'Cefadroxil', clavulanate: 'Clavulanic Acid', clavulanatepotassium: 'Clavulanic Acid',
  potassiumclavulanate: 'Clavulanic Acid', valproicacid: 'Sodium Valproate', vitaminb12: 'Methylcobalamin', colecalciferol: 'Cholecalciferol', vitamind3: 'Cholecalciferol',
};
/** Salt / hydrate words dropped when what remains is a known drug ("Pantoprazole sodium" → Pantoprazole) */
const SALT_WORDS = /\s+(sodium|potassium|calcium|magnesium|hydrochloride|hcl|hydrobromide|sulfate|sulphate|maleate|mesylate|mesilate|besylate|besilate|citrate|tartrate|succinate|fumarate|phosphate|acetate|bromide|dihydrate|monohydrate|trihydrate|sesquihydrate|anhydrous|dipropionate|propionate|furoate|xinafoate|bitartrate|hyclate|trihydrate)$/i;

/** The molecule a typed or imported salt name refers to (existing row preferred) */
async function canonicalMolecule(db: Db, rawName: string) {
  let name = rawName.trim().replace(/\s+/g, ' ');
  const alias = INDIAN_NAME[moleculeKey(name)];
  if (alias) name = alias;
  let found = await db.molecule.findUnique({ where: { key: moleculeKey(name) } });
  // Strip salt words one by one while the base is a known drug
  let base = name;
  while (!found && SALT_WORDS.test(base)) {
    base = base.replace(SALT_WORDS, '');
    const k = INDIAN_NAME[moleculeKey(base)] ? moleculeKey(INDIAN_NAME[moleculeKey(base)]) : moleculeKey(base);
    found = await db.molecule.findUnique({ where: { key: k } });
  }
  return { found, name };
}

/**
 * One row per real composition: molecules + strengths, order-independent.
 * Amoxicillin 500mg + Clavulanic Acid 125mg = Clavulanic Acid 125mg + Amoxicillin 500mg.
 */
export async function findOrCreateComposition(db: Db, parts: PartIn[], opts: { branchId?: string | null; verified?: boolean } = {}) {
  if (!parts.length) throw new AppError(400, 'Add at least one salt');
  if (parts.length > 8) throw new AppError(400, 'At most 8 salts in one composition');
  const resolved: { id: string; name: string; key: string; strength: string }[] = [];
  for (const p of parts) {
    let mol = p.moleculeId ? await db.molecule.findUnique({ where: { id: p.moleculeId } }) : null;
    if (!mol) {
      if ((p.name ?? '').trim().length < 2) throw new AppError(400, 'Each salt needs a name');
      const c = await canonicalMolecule(db, p.name!);
      mol = c.found ?? await db.molecule.upsert({ where: { key: moleculeKey(c.name) }, update: {}, create: { name: titleCase(c.name), key: moleculeKey(c.name), synonyms: [], verified: !!opts.verified } });
    }
    if (resolved.some((r) => r.id === mol!.id)) throw new AppError(400, `${mol.name} is listed twice`);
    resolved.push({ id: mol.id, name: mol.name, key: mol.key, strength: normStrength(p.strength) });
  }
  const sorted = [...resolved].sort((a, b) => a.key.localeCompare(b.key));
  const key = sorted.map((r) => `${r.key}:${r.strength}`).join('+');
  const existing = await db.composition.findUnique({ where: { key }, include: { parts: { include: { molecule: true }, orderBy: { sort: 'asc' } } } });
  if (existing) return existing;
  // Display in the order given (main salt first, as printed on packs)
  const name = resolved.map((r) => `${r.name}${r.strength ? ` ${r.strength}` : ''}`).join(' + ');
  try {
    return await db.composition.create({
      data: {
        name, key, verified: !!opts.verified, createdByBranchId: opts.branchId ?? null,
        parts: { create: resolved.map((r, i) => ({ moleculeId: r.id, strength: r.strength, sort: i })) },
      },
      include: { parts: { include: { molecule: true }, orderBy: { sort: 'asc' } } },
    });
  } catch (e) {
    // Created by someone else a moment ago
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return db.composition.findUniqueOrThrow({ where: { key }, include: { parts: { include: { molecule: true }, orderBy: { sort: 'asc' } } } });
    }
    throw e;
  }
}

/**
 * Read a composition written as text — "Amoxicillin 500mg + Clavulanic Acid 125mg",
 * or a generic name with a separate strength field ("Paracetamol" + "650mg",
 * "Amoxicillin + Clavulanic Acid" + "500mg + 125mg").
 */
export function parseCompositionText(text?: string | null, strength?: string | null): PartIn[] {
  const t = (text ?? '').replace(/\b(ip|bp|usp)\b/gi, '').trim();
  if (!t) return [];
  const pieces = t.split(/\s*(?:\+|,|&|\band\b|\/(?!\s*w|\s*v))\s*/i).map((s) => s.trim()).filter(Boolean);
  const strengths = (strength ?? '').split(/\s*(?:\+|,|\/(?!\s*w|\s*v))\s*/).map((s) => s.trim()).filter(Boolean);
  return pieces.map((p, i) => {
    const m = p.match(/^(.*?)\s*(\d+(?:\.\d+)?\s*(?:mg|mcg|µg|g|ml|iu|%(?:\s*w\/[wv])?|units?)\b.*)$/i);
    if (m && m[1].trim()) return { name: m[1].trim(), strength: m[2].trim() };
    return { name: p, strength: strengths.length === pieces.length ? strengths[i] : pieces.length === 1 ? strengths.join(' ') : '' };
  });
}

/** Match parsed parts to known molecules only (no creation) — for suggestions */
export async function suggestComposition(db: Db, parts: PartIn[]) {
  if (!parts.length) return null;
  const mols = await db.molecule.findMany({ where: { key: { in: parts.map((p) => moleculeKey(p.name ?? '')) } } });
  if (mols.length !== parts.length) return { known: false as const, parts };
  const key = parts.map((p) => ({ k: moleculeKey(p.name ?? ''), s: normStrength(p.strength) })).sort((a, b) => a.k.localeCompare(b.k)).map((r) => `${r.k}:${r.s}`).join('+');
  const existing = await db.composition.findUnique({ where: { key } });
  return { known: true as const, parts, existing };
}
