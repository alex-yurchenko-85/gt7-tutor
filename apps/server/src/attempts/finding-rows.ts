import { COMPARISON_VERSION, type Finding, type FocusAttempt } from '@gt7/core';
import type { Knex } from 'knex';
import { insertRows } from '../storage/sqlite-client.js';

export type FindingRow = {
  attempt_id: string;
  reference_id: string;
  kind: Finding['kind'];
  event_key: string | null;
  s_m: number;
  size: number;
  unit: Finding['unit'];
};

export const FINDING_COLUMNS = ['attempt_id', 'reference_id', 'kind', 'event_key', 's_m', 'size', 'unit'] as const;

export function toFinding(row: FindingRow): Finding {
  return { kind: row.kind, eventKey: row.event_key, sM: row.s_m, size: row.size, unit: row.unit };
}

export function findingRow(attemptId: string, referenceId: string, finding: Finding): FindingRow {
  return {
    attempt_id: attemptId,
    reference_id: referenceId,
    kind: finding.kind,
    event_key: finding.eventKey,
    s_m: finding.sM,
    size: finding.size,
    unit: finding.unit
  };
}

export async function saveComparison(trx: Knex.Transaction, attemptId: string, referenceId: string, comparison: FocusAttempt): Promise<void> {
  const { findings, losses } = comparison;
  const key = { attempt_id: attemptId, reference_id: referenceId };
  const stored = await trx('attempt_comparisons').where(key).first<{ version: number } | undefined>('version');
  if (stored && stored.version >= COMPARISON_VERSION) return;
  const values = { version: COMPARISON_VERSION, turn_losses: JSON.stringify(losses) };
  if (stored) {
    await trx('attempt_comparisons').where(key).update(values);
    await trx('attempt_findings').where(key).delete();
  } else {
    await trx('attempt_comparisons').insert({ ...key, ...values });
  }
  await insertRows(trx, 'attempt_findings', findings.map(finding => findingRow(attemptId, referenceId, finding)));
}
