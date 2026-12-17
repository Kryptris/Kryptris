/**
 * Test doubles of the e2e-flags build (stage 7), such as fake Windows Hello or pipe adapters.
 * Only tsconfig.e2e-flags.json compiles this folder, into dist-e2e-flags/; tsconfig.main-build.json
 * never includes it, and ESLint allows imports from here only in the generated features file.
 * scripts/check-build-variant.cjs fails any dist/ or app.asar that contains the marker below or
 * a file of this folder; every fake defined here must reference the marker (a unit test checks).
 */
export const FAKE_ADAPTER_MARKER = 'KRYPTRIS_FAKE_ADAPTER_DO_NOT_SHIP';
