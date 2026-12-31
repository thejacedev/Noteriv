/**
 * What two names of one file have in common: capitals are not told apart on
 * Windows and macOS, and macOS has two ways to write an accent.
 */
export const nameKey = (name: string) => name.normalize("NFC").toLowerCase();
