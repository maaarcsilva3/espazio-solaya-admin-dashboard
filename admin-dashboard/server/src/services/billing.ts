import type { PoolClient } from 'pg';
import { query, withTransaction } from '../db';
import { HttpError } from '../http';

export type BillingSide = 'payable' | 'receivable';
export type BillingTrancheStatus = 'scheduled' | 'paid';

export interface BillingTranche {
  id: number;
  contract_id: number;
  sort_order: number;
  label: string;
  description: string;
  allocation_pct: number;
  amount: number;
  status: BillingTrancheStatus;
  date_paid: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface BillingContract {
  id: number;
  side: BillingSide;
  party_name: string;
  title: string;
  contract_total: number;
  inquiry_id: number | null;
  created_at: string;
  updated_at: string;
  total_paid: number;
  remaining: number;
  progress: number;
  tranche_count: number;
  paid_tranche_count: number;
  allocation_pct_sum: number;
  allocation_ok: boolean;
  amount_sum: number;
  amount_diff: number;
}

export interface BillingContractDetail extends BillingContract {
  tranches: BillingTranche[];
}

export interface BillingSideSummary {
  side: BillingSide;
  contract_count: number;
  contracted: number;
  paid: number;
  remaining: number;
  progress: number;
}

export interface BillingSummary {
  payable: BillingSideSummary;
  receivable: BillingSideSummary;
}

export interface TrancheInput {
  label: string;
  description: string;
  allocation_pct: number;
  amount: number;
  status: BillingTrancheStatus;
  date_paid: string | null;
  notes: string | null;
  sort_order?: number;
}

const CONTRACT_SELECT = `
  c.id, c.side, c.party_name, c.title, c.contract_total, c.inquiry_id,
  c.created_at, c.updated_at,
  COALESCE(SUM(CASE WHEN t.status = 'paid' THEN t.amount ELSE 0 END), 0) AS total_paid,
  GREATEST(c.contract_total - COALESCE(SUM(CASE WHEN t.status = 'paid' THEN t.amount ELSE 0 END), 0), 0) AS remaining,
  CASE
    WHEN c.contract_total = 0 THEN 0
    ELSE LEAST(
      COALESCE(SUM(CASE WHEN t.status = 'paid' THEN t.amount ELSE 0 END), 0) / c.contract_total,
      1
    )
  END AS progress,
  COUNT(t.id)::int AS tranche_count,
  COUNT(t.id) FILTER (WHERE t.status = 'paid')::int AS paid_tranche_count,
  COALESCE(SUM(t.allocation_pct), 0) AS allocation_pct_sum,
  ABS(COALESCE(SUM(t.allocation_pct), 0) - 1) < 0.0001 AS allocation_ok,
  COALESCE(SUM(t.amount), 0) AS amount_sum,
  COALESCE(SUM(t.amount), 0) - c.contract_total AS amount_diff
`;

const CONTRACT_FROM = `
  FROM billing_contracts c
  LEFT JOIN billing_tranches t ON t.contract_id = c.id
`;

const CONTRACT_GROUP = `
  GROUP BY c.id
`;

const TRANCHE_SELECT = `
  id, contract_id, sort_order, label, description, allocation_pct, amount,
  status, date_paid, notes, created_at, updated_at
`;

/** Fail fast if the billing schema was never applied. */
export async function ensureBillingSchema() {
  const [{ exists }] = await query<{ exists: boolean }>(
    "SELECT to_regclass('billing_contracts') IS NOT NULL AS exists",
  );
  if (!exists) {
    throw new Error(
      'The billing tables are missing. Apply database/migrations/003_billing.sql (or init/06_billing.sql on a new volume) first.',
    );
  }
}

function mapContract(row: BillingContract): BillingContract {
  return {
    ...row,
    contract_total: Number(row.contract_total),
    total_paid: Number(row.total_paid),
    remaining: Number(row.remaining),
    progress: Number(row.progress),
    allocation_pct_sum: Number(row.allocation_pct_sum),
    amount_sum: Number(row.amount_sum),
    amount_diff: Number(row.amount_diff),
  };
}

function mapTranche(row: BillingTranche): BillingTranche {
  return {
    ...row,
    allocation_pct: Number(row.allocation_pct),
    amount: Number(row.amount),
  };
}

export async function getBillingSummary(): Promise<BillingSummary> {
  const empty = (side: BillingSide): BillingSideSummary => ({
    side,
    contract_count: 0,
    contracted: 0,
    paid: 0,
    remaining: 0,
    progress: 0,
  });

  const bySide: Record<BillingSide, BillingSideSummary> = {
    payable: empty('payable'),
    receivable: empty('receivable'),
  };

  const rows = await query<{
    side: BillingSide;
    contracted: number;
    paid: number;
    contract_count: number;
  }>(`
    SELECT
      c.side,
      COUNT(*)::int AS contract_count,
      COALESCE(SUM(c.contract_total), 0) AS contracted,
      COALESCE(SUM(paid.total_paid), 0) AS paid
    FROM billing_contracts c
    LEFT JOIN LATERAL (
      SELECT COALESCE(SUM(t.amount), 0) AS total_paid
        FROM billing_tranches t
       WHERE t.contract_id = c.id AND t.status = 'paid'
    ) paid ON true
    GROUP BY c.side
  `);

  for (const row of rows) {
    const contracted = Number(row.contracted);
    const paid = Number(row.paid);
    bySide[row.side] = {
      side: row.side,
      contract_count: row.contract_count,
      contracted,
      paid,
      remaining: Math.max(contracted - paid, 0),
      progress: contracted === 0 ? 0 : Math.min(paid / contracted, 1),
    };
  }

  return { payable: bySide.payable, receivable: bySide.receivable };
}

export async function listContracts(side?: BillingSide): Promise<BillingContract[]> {
  const params: unknown[] = [];
  let where = '';
  if (side) {
    params.push(side);
    where = `WHERE c.side = $1`;
  }
  const rows = await query<BillingContract>(
    `SELECT ${CONTRACT_SELECT} ${CONTRACT_FROM} ${where} ${CONTRACT_GROUP}
     ORDER BY lower(c.party_name), c.id`,
    params,
  );
  return rows.map(mapContract);
}

async function fetchContract(id: number, client?: PoolClient): Promise<BillingContract | null> {
  const run = client
    ? async <T>(text: string, params: unknown[] = []) => {
        const result = await client.query(text, params);
        return result.rows as T[];
      }
    : query;

  const rows = await run<BillingContract>(
    `SELECT ${CONTRACT_SELECT} ${CONTRACT_FROM} WHERE c.id = $1 ${CONTRACT_GROUP}`,
    [id],
  );
  return rows[0] ? mapContract(rows[0]) : null;
}

async function listTranches(contractId: number, client?: PoolClient): Promise<BillingTranche[]> {
  const run = client
    ? async <T>(text: string, params: unknown[] = []) => {
        const result = await client.query(text, params);
        return result.rows as T[];
      }
    : query;

  const rows = await run<BillingTranche>(
    `SELECT ${TRANCHE_SELECT} FROM billing_tranches
      WHERE contract_id = $1
      ORDER BY sort_order, id`,
    [contractId],
  );
  return rows.map(mapTranche);
}

export async function getContractDetail(id: number): Promise<BillingContractDetail> {
  const contract = await fetchContract(id);
  if (!contract) throw new HttpError(404, 'Contract not found.');
  const tranches = await listTranches(id);
  return { ...contract, tranches };
}

const DEFAULT_TRANCHES: Omit<TrancheInput, 'amount'>[] = [
  {
    label: 'Tranche 1',
    description: 'Downpayment (50%)',
    allocation_pct: 0.5,
    status: 'scheduled',
    date_paid: null,
    notes: 'Initial 50% downpayment',
  },
  {
    label: 'Tranche 2',
    description: 'Delivery & Installation',
    allocation_pct: 0.4,
    status: 'scheduled',
    date_paid: null,
    notes: 'Editable milestone',
  },
  {
    label: 'Tranche 3',
    description: 'Testing & Commissioning',
    allocation_pct: 0.1,
    status: 'scheduled',
    date_paid: null,
    notes: 'Editable milestone',
  },
];

function resolveTranches(contractTotal: number, input?: TrancheInput[]): TrancheInput[] {
  if (input && input.length > 0) return input;
  return DEFAULT_TRANCHES.map((t, i) => ({
    ...t,
    amount: Math.round(contractTotal * t.allocation_pct * 10000) / 10000,
    sort_order: i + 1,
  }));
}

export async function createContract(input: {
  side: BillingSide;
  party_name: string;
  title: string;
  contract_total: number;
  inquiry_id: number | null;
  tranches?: TrancheInput[];
}): Promise<BillingContractDetail> {
  if (input.inquiry_id != null) {
    const [inq] = await query<{ id: number }>('SELECT id FROM inquiries WHERE id = $1', [input.inquiry_id]);
    if (!inq) throw new HttpError(400, 'Inquiry not found.');
  }

  const [existing] = await query<{ id: number }>(
    `SELECT id FROM billing_contracts
      WHERE side = $1 AND lower(party_name) = lower($2)`,
    [input.side, input.party_name],
  );
  if (existing) {
    throw new HttpError(409, 'A contract with this party name already exists on this side.');
  }

  const tranches = resolveTranches(input.contract_total, input.tranches);

  const id = await withTransaction(async (client) => {
    const { rows } = await client.query<{ id: number }>(
      `INSERT INTO billing_contracts (side, party_name, title, contract_total, inquiry_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [input.side, input.party_name, input.title, input.contract_total, input.inquiry_id],
    );
    const contractId = rows[0]!.id;

    for (let i = 0; i < tranches.length; i++) {
      const t = tranches[i]!;
      const status = t.status ?? 'scheduled';
      const datePaid = status === 'paid' ? t.date_paid : null;
      await client.query(
        `INSERT INTO billing_tranches
           (contract_id, sort_order, label, description, allocation_pct, amount, status, date_paid, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          contractId,
          t.sort_order ?? i + 1,
          t.label,
          t.description,
          t.allocation_pct,
          t.amount,
          status,
          datePaid,
          t.notes,
        ],
      );
    }
    return contractId;
  });

  return getContractDetail(id);
}

export async function updateContract(
  id: number,
  input: {
    party_name?: string;
    title?: string;
    contract_total?: number;
    inquiry_id?: number | null;
  },
): Promise<BillingContractDetail> {
  const current = await fetchContract(id);
  if (!current) throw new HttpError(404, 'Contract not found.');

  if (input.inquiry_id != null) {
    const [inq] = await query<{ id: number }>('SELECT id FROM inquiries WHERE id = $1', [input.inquiry_id]);
    if (!inq) throw new HttpError(400, 'Inquiry not found.');
  }

  if (input.party_name && input.party_name.toLowerCase() !== current.party_name.toLowerCase()) {
    const [clash] = await query<{ id: number }>(
      `SELECT id FROM billing_contracts
        WHERE side = $1 AND lower(party_name) = lower($2) AND id <> $3`,
      [current.side, input.party_name, id],
    );
    if (clash) throw new HttpError(409, 'A contract with this party name already exists on this side.');
  }

  const party_name = input.party_name ?? current.party_name;
  const title = input.title ?? current.title;
  const contract_total = input.contract_total ?? current.contract_total;
  const inquiry_id = input.inquiry_id !== undefined ? input.inquiry_id : current.inquiry_id;

  await query(
    `UPDATE billing_contracts
        SET party_name = $2, title = $3, contract_total = $4, inquiry_id = $5, updated_at = NOW()
      WHERE id = $1`,
    [id, party_name, title, contract_total, inquiry_id],
  );

  return getContractDetail(id);
}

export async function deleteContract(id: number): Promise<void> {
  const rows = await query('DELETE FROM billing_contracts WHERE id = $1 RETURNING id', [id]);
  if (!rows.length) throw new HttpError(404, 'Contract not found.');
}

export async function addTranche(contractId: number, input: TrancheInput): Promise<BillingContractDetail> {
  const contract = await fetchContract(contractId);
  if (!contract) throw new HttpError(404, 'Contract not found.');

  const [{ next }] = await query<{ next: number }>(
    `SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM billing_tranches WHERE contract_id = $1`,
    [contractId],
  );

  const status = input.status ?? 'scheduled';
  await query(
    `INSERT INTO billing_tranches
       (contract_id, sort_order, label, description, allocation_pct, amount, status, date_paid, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      contractId,
      input.sort_order ?? next,
      input.label,
      input.description,
      input.allocation_pct,
      input.amount,
      status,
      status === 'paid' ? input.date_paid : null,
      input.notes,
    ],
  );

  await query(`UPDATE billing_contracts SET updated_at = NOW() WHERE id = $1`, [contractId]);
  return getContractDetail(contractId);
}

export async function updateTranche(
  trancheId: number,
  input: Partial<TrancheInput>,
): Promise<BillingContractDetail> {
  const [current] = await query<BillingTranche>(
    `SELECT ${TRANCHE_SELECT} FROM billing_tranches WHERE id = $1`,
    [trancheId],
  );
  if (!current) throw new HttpError(404, 'Tranche not found.');

  const status = input.status ?? current.status;
  let datePaid = input.date_paid !== undefined ? input.date_paid : current.date_paid;
  if (status === 'scheduled') datePaid = null;
  if (status === 'paid' && !datePaid && input.status === 'paid') {
    datePaid = new Date().toISOString().slice(0, 10);
  }

  await query(
    `UPDATE billing_tranches SET
       label = $2,
       description = $3,
       allocation_pct = $4,
       amount = $5,
       status = $6,
       date_paid = $7,
       notes = $8,
       sort_order = $9,
       updated_at = NOW()
     WHERE id = $1`,
    [
      trancheId,
      input.label ?? current.label,
      input.description ?? current.description,
      input.allocation_pct ?? current.allocation_pct,
      input.amount ?? current.amount,
      status,
      datePaid,
      input.notes !== undefined ? input.notes : current.notes,
      input.sort_order ?? current.sort_order,
    ],
  );

  await query(`UPDATE billing_contracts SET updated_at = NOW() WHERE id = $1`, [current.contract_id]);
  return getContractDetail(current.contract_id);
}

export async function deleteTranche(trancheId: number): Promise<BillingContractDetail> {
  const [current] = await query<{ id: number; contract_id: number }>(
    `SELECT id, contract_id FROM billing_tranches WHERE id = $1`,
    [trancheId],
  );
  if (!current) throw new HttpError(404, 'Tranche not found.');

  await query(`DELETE FROM billing_tranches WHERE id = $1`, [trancheId]);
  await query(`UPDATE billing_contracts SET updated_at = NOW() WHERE id = $1`, [current.contract_id]);
  return getContractDetail(current.contract_id);
}
