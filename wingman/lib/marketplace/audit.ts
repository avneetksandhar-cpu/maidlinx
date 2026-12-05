import type { PoolClient } from "pg";

export async function writeAudit(
  client: PoolClient,
  args: {
    actorId: string | null;
    entityType: string;
    entityId: string;
    action: string;
    fromState?: string | null;
    toState?: string | null;
    payload?: Record<string, unknown>;
  },
): Promise<void> {
  // A failed audit insert aborts the surrounding transaction even when the error is caught.
  // The savepoint keeps the event, booking, or payment write able to commit.
  await client.query("SAVEPOINT audit_write");
  try {
    await client.query(
      `INSERT INTO audit_events (actor_id, entity_type, entity_id, action, from_state, to_state, payload)
       VALUES ($1::uuid, $2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb)`,
      [
        args.actorId,
        args.entityType,
        args.entityId,
        args.action,
        args.fromState ?? null,
        args.toState ?? null,
        JSON.stringify(args.payload ?? {}),
      ],
    );
    await client.query("RELEASE SAVEPOINT audit_write");
  } catch {
    await client.query("ROLLBACK TO SAVEPOINT audit_write");
  }
}
