import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/**
 * Returns the current Indian financial year string e.g. "2025-26"
 */
export function currentFinancialYear(): string {
  const now = new Date();
  const month = now.getMonth() + 1; // 1-based
  const year = now.getFullYear();
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${String(startYear + 1).slice(2)}`;
}

/**
 * Atomically get the next invoice number for a branch + prefix + year.
 * Returns formatted string like "INV/BRN001/2025-26/00042"
 */
export async function nextInvoiceNo(
  tx: Omit<PrismaClient, '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'>,
  branchId: string,
  branchCode: string,
  prefix: 'INV' | 'PUR' | 'RET' | 'PRET' | 'ADJ',
): Promise<string> {
  const year = currentFinancialYear();

  // Upsert the sequence record and increment atomically
  const seq = await (tx as PrismaClient).$executeRaw`
    INSERT INTO invoice_sequences ("id", "branchId", "prefix", "year", "lastSeq")
    VALUES (gen_random_uuid()::text, ${branchId}, ${prefix}, ${year}, 1)
    ON CONFLICT ("branchId", "prefix", "year")
    DO UPDATE SET "lastSeq" = invoice_sequences."lastSeq" + 1
    RETURNING "lastSeq"
  `;

  // Read back the incremented value
  const record = await (tx as PrismaClient).invoiceSequence.findUnique({
    where: { branchId_prefix_year: { branchId, prefix, year } },
  });

  const num = String(record?.lastSeq ?? seq).padStart(5, '0');
  return `${prefix}/${branchCode}/${year}/${num}`;
}
