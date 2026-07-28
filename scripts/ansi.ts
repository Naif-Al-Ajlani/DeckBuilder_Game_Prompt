/** Terminal colors for the Node-side scripts. Kept out of /core, which has no terminal. */

const ESC = '\u001b[';

export const RED = `${ESC}31m`;
export const GREEN = `${ESC}32m`;
export const YELLOW = `${ESC}33m`;
export const DIM = `${ESC}2m`;
export const RESET = `${ESC}0m`;
