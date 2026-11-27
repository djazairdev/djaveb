# API D1 migrations

`0001_auth_and_synthetic_orders.sql` defines Better Auth sessions, verified-email OTP storage, organization membership, privacy-preserving send-rate limits, and synthetic order create/read persistence. It contains no device, call, outcome, review, provider, or customer-contact data tables.

This migration is source only. It has not been applied to local D1, staging, or any remote database. Applying it requires an approved D-03 staging scope, named D1 resource, explicit binding ID, and the gated workflow.
