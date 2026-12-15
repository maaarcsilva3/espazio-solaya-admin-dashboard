import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { pool } from '../src/db';
import {
  createContract,
  deleteContract,
  getBillingSummary,
  updateTranche,
} from '../src/services/billing';

describe('billing service (database)', () => {
  let createdId = 0;
  let skipReason = '';

  before(async () => {
    try {
      const result = await pool.query<{ exists: boolean }>(
        "SELECT to_regclass('billing_contracts') IS NOT NULL AS exists",
      );
      if (!result.rows[0]?.exists) {
        skipReason = 'billing tables missing';
      }
    } catch {
      skipReason = 'database unavailable';
    }
  });

  after(async () => {
    if (createdId) {
      try {
        await deleteContract(createdId);
      } catch {
        /* ignore */
      }
    }
  });

  it('returns payable summary matching seeded Excel totals', async (t) => {
    if (skipReason) return t.skip(skipReason);
    const summary = await getBillingSummary();
    assert.equal(summary.payable.contract_count, 5);
    assert.ok(Math.abs(summary.payable.contracted - 5308573.53) < 0.01);
    assert.ok(Math.abs(summary.payable.paid - 730974.565) < 0.01);
  });

  it('creates a receivable, marks a tranche paid, then deletes', async (t) => {
    if (skipReason) return t.skip(skipReason);
    const created = await createContract({
      side: 'receivable',
      party_name: `Smoke Client ${Date.now()}`,
      title: 'Smoke Progress Billing',
      contract_total: 100000,
      inquiry_id: null,
    });
    createdId = created.id;
    assert.equal(created.tranches.length, 3);
    assert.equal(created.total_paid, 0);

    const first = created.tranches[0]!;
    const paid = await updateTranche(first.id, {
      status: 'paid',
      date_paid: '2026-03-15',
      label: first.label,
      description: first.description,
      allocation_pct: first.allocation_pct,
      amount: first.amount,
      notes: first.notes,
    });
    assert.equal(paid.paid_tranche_count, 1);
    assert.ok(Math.abs(paid.total_paid - first.amount) < 0.01);
    assert.ok(paid.progress > 0);

    await deleteContract(created.id);
    createdId = 0;
  });
});
