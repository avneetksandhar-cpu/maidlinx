import type { PoolClient } from "pg";
import { isPriceType, priceTypeForSlug } from "@/lib/catalog/pricing";
import type { CatalogProduct } from "@/lib/catalog/types";
import { getSql } from "@/lib/neon";

function mapCatalogRow(row: Record<string, unknown>): CatalogProduct {
  return {
    id: String(row.id),
    slug: String(row.slug),
    kind: row.kind === "vip_table" ? "vip_table" : "wingman_experience",
    name: String(row.name),
    priceCents: Number(row.price_cents),
    // Falls back to the slug seed only when the column is absent (pre-052 databases).
    priceType: isPriceType(row.price_type) ? row.price_type : priceTypeForSlug(String(row.slug)),
    includedCopy: String(row.included_copy),
    extrasCopy: String(row.extras_copy),
    drinkOptions: Array.isArray(row.drink_options) ? (row.drink_options as string[]) : [],
    maxGuests: row.max_guests == null ? null : Number(row.max_guests),
    active: Boolean(row.active),
    sortOrder: Number(row.sort_order ?? 0),
  };
}

export async function listCatalog(activeOnly = true): Promise<CatalogProduct[]> {
  const sql = getSql();
  const rows = (
    activeOnly
      ? await sql`SELECT * FROM experience_catalog WHERE active = true ORDER BY sort_order ASC, name ASC`
      : await sql`SELECT * FROM experience_catalog ORDER BY sort_order ASC, name ASC`
  ) as Array<Record<string, unknown>>;
  return rows.map(mapCatalogRow);
}

/**
 * slug -> admin-editable catalog price (cents). Best-effort: returns {} when the catalog
 * is unreachable so callers fall back to per-listing price, then code seeds.
 */
export async function getCatalogPriceMap(): Promise<Record<string, number>> {
  try {
    const rows = await listCatalog(true);
    const map: Record<string, number> = {};
    for (const row of rows) {
      if (row.kind === "wingman_experience" && Number.isInteger(row.priceCents) && row.priceCents >= 1) {
        map[row.slug] = row.priceCents;
      }
    }
    return map;
  } catch {
    return {};
  }
}

export async function getCatalogBySlug(slug: string): Promise<CatalogProduct | null> {
  const sql = getSql();
  const rows = (await sql`
    SELECT * FROM experience_catalog WHERE slug = ${slug} LIMIT 1
  `) as Array<Record<string, unknown>>;
  return rows[0] ? mapCatalogRow(rows[0]) : null;
}

export async function getCatalogById(id: string): Promise<CatalogProduct | null> {
  const sql = getSql();
  const rows = (await sql`
    SELECT * FROM experience_catalog WHERE id = ${id} LIMIT 1
  `) as Array<Record<string, unknown>>;
  return rows[0] ? mapCatalogRow(rows[0]) : null;
}

export async function updateCatalogProduct(
  client: PoolClient,
  input: {
    id: string;
    priceCents?: number;
    priceType?: "per_person" | "per_booking";
    name?: string;
    includedCopy?: string;
    extrasCopy?: string;
    drinkOptions?: string[];
    maxGuests?: number | null;
    active?: boolean;
  },
): Promise<CatalogProduct> {
  if (input.priceCents != null && (!Number.isInteger(input.priceCents) || input.priceCents < 1)) {
    throw new Error("Price must be a positive amount in cents.");
  }
  if (input.priceType != null && !isPriceType(input.priceType)) {
    throw new Error("Price type must be per_person or per_booking.");
  }
  const updated = await client.query(
    `UPDATE experience_catalog
     SET price_cents = COALESCE($2, price_cents),
         name = COALESCE($3, name),
         included_copy = COALESCE($4, included_copy),
         extras_copy = COALESCE($5, extras_copy),
         drink_options = COALESCE($6::text[], drink_options),
         max_guests = CASE WHEN $7::boolean THEN $8 ELSE max_guests END,
         active = COALESCE($9, active),
         price_type = COALESCE($10, price_type),
         updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [
      input.id,
      input.priceCents ?? null,
      input.name ?? null,
      input.includedCopy ?? null,
      input.extrasCopy ?? null,
      input.drinkOptions ?? null,
      input.maxGuests !== undefined,
      input.maxGuests ?? null,
      input.active ?? null,
      input.priceType ?? null,
    ],
  );
  if (!updated.rows[0]) throw new Error("Catalog item not found.");
  return mapCatalogRow(updated.rows[0] as Record<string, unknown>);
}
