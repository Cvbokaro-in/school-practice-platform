/** Makes % and _ ordinary characters in a database `like` search. */
export const escapeLike = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`);
