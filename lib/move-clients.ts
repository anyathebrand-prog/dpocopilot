import type { Tx } from "./db";

/**
 * Moves clients, with all their records, to another firm: every table that holds both firm_id and client_id follows the
 * client (the audit trail stays as it was written). Team assignments are dropped; the caller assigns the new team.
 */
export async function moveClients(t: Tx, clientIds: string[], toFirmId: string) {
  if (!clientIds.length) return;
  await t.query("delete from client_assignments where client_id = any($1)", [clientIds]);
  const tables = await t.query<{ table_name: string }>(`select c1.table_name from information_schema.columns c1 join information_schema.columns c2
    on c2.table_schema = c1.table_schema and c2.table_name = c1.table_name and c2.column_name = 'client_id'
    join information_schema.tables tb on tb.table_schema = c1.table_schema and tb.table_name = c1.table_name and tb.table_type = 'BASE TABLE'
    where c1.table_schema = current_schema() and c1.column_name = 'firm_id' and c1.table_name not in ('audit_events')`);
  for (const { table_name } of tables.rows) await t.query(`update "${table_name}" set firm_id = $1 where client_id = any($2)`, [toFirmId, clientIds]);
  await t.query("update clients set firm_id = $1 where id = any($2)", [toFirmId, clientIds]);
}
