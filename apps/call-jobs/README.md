# Call jobs package

This is a TypeScript package boundary intended for composition into the API Worker if/when the product selects it. It is not an independent Worker or deployable.

The package currently exports only its stable module identity. Queue, outbox, retry, reconciliation, and consumer behavior remain gated on D-19 and D-24. Do not add queue consumers, dial behavior, or a standalone Worker until those decisions define the required semantics.
