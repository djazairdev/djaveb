# Device gateway package

This is a TypeScript package boundary intended for composition into the API Worker if/when the product selects it. It is not an independent Worker or deployable.

The package currently exports only its stable module identity. Device presence, leases, fencing, dispatch, recovery, protocol, and any Durable Object implementation remain gated on D-19 and D-24. Add those contracts and behavior only after the decisions define the required semantics.
