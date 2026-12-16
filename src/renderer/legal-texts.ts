/**
 * The licence of Kryptris and the notices of the components it ships, built into the renderer
 * bundle: they need no IPC and lie inside app.asar, so the integrity check covers them.
 * Static on purpose: a dynamic import() would add Vite's preload helper, and with it Vite
 * itself, to the shipped code.
 */
export { default as LICENSE_TEXT } from '../../LICENSE?raw';
export { default as THIRD_PARTY_NOTICES } from '../../THIRD_PARTY_NOTICES.txt?raw';
