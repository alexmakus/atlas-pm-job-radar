/** The nightly crawl can start up to 11 hours late, so a longer gap means one was missed. */
const LATE_AFTER = 36 * 60 * 60 * 1000;

/** Whether the last successful crawl finished too long ago, in milliseconds. */
export const isLate = (at: number, now = Date.now()) => now - at > LATE_AFTER;
