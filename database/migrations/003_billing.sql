-- Progress billing contracts (AP/AR) with milestone tranches.
-- Idempotent: safe to re-run. Also applied on fresh volumes via init/06_billing.sql.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'billing_side') THEN
    CREATE TYPE billing_side AS ENUM ('payable', 'receivable');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'billing_tranche_status') THEN
    CREATE TYPE billing_tranche_status AS ENUM ('scheduled', 'paid');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS billing_contracts (
  id              SERIAL PRIMARY KEY,
  side            billing_side NOT NULL,
  party_name      VARCHAR(200) NOT NULL,
  title           VARCHAR(300) NOT NULL,
  contract_total  NUMERIC(14, 4) NOT NULL CHECK (contract_total >= 0),
  inquiry_id      INTEGER REFERENCES inquiries(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS billing_contracts_side_party_lower_idx
  ON billing_contracts (side, lower(party_name));

CREATE INDEX IF NOT EXISTS billing_contracts_side_idx ON billing_contracts (side);
CREATE INDEX IF NOT EXISTS billing_contracts_inquiry_idx ON billing_contracts (inquiry_id)
  WHERE inquiry_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS billing_tranches (
  id              SERIAL PRIMARY KEY,
  contract_id     INTEGER NOT NULL REFERENCES billing_contracts(id) ON DELETE CASCADE,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  label           VARCHAR(80) NOT NULL,
  description     VARCHAR(300) NOT NULL DEFAULT '',
  allocation_pct  NUMERIC(8, 6) NOT NULL CHECK (allocation_pct >= 0),
  amount          NUMERIC(14, 4) NOT NULL CHECK (amount >= 0),
  status          billing_tranche_status NOT NULL DEFAULT 'scheduled',
  date_paid       DATE,
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS billing_tranches_contract_idx
  ON billing_tranches (contract_id, sort_order, id);

-- Seed the five vendor (payable) contracts from the client Excel workbook.
-- Skip any party that already exists so re-runs stay idempotent.

WITH seed(party_name, title, contract_total) AS (
  VALUES
    ('ArcherTech', 'ArcherTech R4 — Progress Billing Monitor', 529369.13::numeric),
    ('RMP Copper Tube', 'RMP Aircondition — Progress Billing Monitor', 518100.00::numeric),
    ('RMP Units', 'RMP Aircondition — Progress Billing Monitor', 1445000.00::numeric),
    ('CHB Fence', 'Fence — Progress Billing Monitor', 2258230.24::numeric),
    ('Yero Fence', 'Fence — Progress Billing Monitor', 557874.16::numeric)
),
ins AS (
  INSERT INTO billing_contracts (side, party_name, title, contract_total)
  SELECT 'payable'::billing_side, s.party_name, s.title, s.contract_total
    FROM seed s
   WHERE NOT EXISTS (
     SELECT 1 FROM billing_contracts c
      WHERE c.side = 'payable' AND lower(c.party_name) = lower(s.party_name)
   )
  RETURNING id, party_name
)
INSERT INTO billing_tranches (
  contract_id, sort_order, label, description, allocation_pct, amount, status, date_paid, notes
)
SELECT i.id, t.sort_order, t.label, t.description, t.allocation_pct, t.amount,
       t.status::billing_tranche_status, t.date_paid::date, t.notes
  FROM ins i
  JOIN (
    VALUES
      -- ArcherTech: 50 / 30 / 20
      ('ArcherTech', 1, 'Tranche 1', 'Downpayment (50%)', 0.5, 264684.565, 'paid', NULL, 'Initial 50% downpayment'),
      ('ArcherTech', 2, 'Tranche 2', 'Delivery & Installation', 0.3, 158810.739, 'scheduled', NULL, 'Editable milestone'),
      ('ArcherTech', 3, 'Tranche 3', 'Testing & Commissioning', 0.2, 105873.826, 'scheduled', NULL, 'Editable milestone'),
      -- RMP Copper Tube: 50 / 40 / 10 (T3 amount includes ₱35k note drift from Excel)
      ('RMP Copper Tube', 1, 'Tranche 1', 'Downpayment (50%)', 0.5, 259050, 'paid', '2026-11-28', 'Initial 50% downpayment'),
      ('RMP Copper Tube', 2, 'Tranche 2', 'Delivery & Installation', 0.4, 207240, 'paid', '2026-12-10', 'Editable milestone'),
      ('RMP Copper Tube', 3, 'Tranche 3', 'Testing & Commissioning', 0.1, 86810, 'scheduled', NULL, '51,810 + 35,000'),
      -- RMP Units
      ('RMP Units', 1, 'Tranche 1', 'Downpayment (50%)', 0.5, 722500, 'scheduled', NULL, 'Initial 50% downpayment'),
      ('RMP Units', 2, 'Tranche 2', 'Delivery & Installation', 0.4, 578000, 'scheduled', NULL, 'Editable milestone'),
      ('RMP Units', 3, 'Tranche 3', 'Testing & Commissioning', 0.1, 144500, 'scheduled', NULL, 'Editable milestone'),
      -- CHB Fence
      ('CHB Fence', 1, 'Tranche 1', 'Downpayment (50%)', 0.5, 1129115.12, 'scheduled', NULL, 'Initial 50% downpayment'),
      ('CHB Fence', 2, 'Tranche 2', 'Delivery & Installation', 0.4, 903292.096, 'scheduled', NULL, 'Editable milestone'),
      ('CHB Fence', 3, 'Tranche 3', 'Testing & Commissioning', 0.1, 225823.024, 'scheduled', NULL, 'Editable milestone'),
      -- Yero Fence
      ('Yero Fence', 1, 'Tranche 1', 'Downpayment (50%)', 0.5, 278937.08, 'scheduled', NULL, 'Initial 50% downpayment'),
      ('Yero Fence', 2, 'Tranche 2', 'Delivery & Installation', 0.4, 223149.664, 'scheduled', NULL, 'Editable milestone'),
      ('Yero Fence', 3, 'Tranche 3', 'Testing & Commissioning', 0.1, 55787.416, 'scheduled', NULL, 'Editable milestone')
  ) AS t(party_name, sort_order, label, description, allocation_pct, amount, status, date_paid, notes)
    ON lower(t.party_name) = lower(i.party_name);
