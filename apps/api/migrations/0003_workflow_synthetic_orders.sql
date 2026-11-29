CREATE TABLE synthetic_order_rebuild (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES user(id),
  reference TEXT NOT NULL,
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 99),
  total_minor INTEGER NOT NULL CHECK(total_minor BETWEEN 0 AND 100000000),
  currency TEXT NOT NULL CHECK(currency = 'DZD'),
  state TEXT NOT NULL CHECK(state IN ('NEW', 'CONFIRMED', 'CANCELLED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

INSERT INTO synthetic_order_rebuild (
  id, organization_id, created_by, reference, product_name, quantity,
  total_minor, currency, state, version, created_at, updated_at
)
SELECT
  id, organization_id, created_by, reference, product_name, quantity,
  total_minor, currency, state, 1, created_at, created_at
FROM synthetic_order;

DROP TABLE synthetic_order;
ALTER TABLE synthetic_order_rebuild RENAME TO synthetic_order;

CREATE UNIQUE INDEX synthetic_order_organization_reference_unique
  ON synthetic_order(organization_id, reference);
CREATE UNIQUE INDEX synthetic_order_organization_id_unique
  ON synthetic_order(organization_id, id);
CREATE INDEX synthetic_order_organization_created_idx
  ON synthetic_order(organization_id, created_at DESC, id DESC);

CREATE TABLE synthetic_order_workflow_mutation (
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128),
  record_id TEXT NOT NULL,
  expected_version INTEGER NOT NULL CHECK(expected_version >= 1),
  requested_state TEXT NOT NULL CHECK(requested_state IN ('CONFIRMED', 'CANCELLED')),
  outcome TEXT NOT NULL CHECK(outcome IN ('PENDING', 'UPDATED', 'VERSION_CONFLICT')),
  result_record TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id, idempotency_key),
  FOREIGN KEY(organization_id, record_id)
    REFERENCES synthetic_order(organization_id, id) ON DELETE CASCADE,
  CHECK(
    (outcome = 'UPDATED' AND result_record IS NOT NULL)
    OR (outcome IN ('PENDING', 'VERSION_CONFLICT') AND result_record IS NULL)
  ),
  CHECK(result_record IS NULL OR json_valid(result_record))
);

CREATE INDEX synthetic_order_workflow_mutation_record_idx
  ON synthetic_order_workflow_mutation(organization_id, record_id, created_at);
