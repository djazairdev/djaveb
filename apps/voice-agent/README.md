# Voice agent package

This is a TypeScript package boundary intended for composition into the API Worker if/when the product selects it. It is not an independent Worker or deployable.

The package currently exports only its stable module identity. Transport and orchestration remain gated on G2. Do not add provider requests, model calls, audio persistence, or a standalone Worker until G2 selects and scopes the runtime.
