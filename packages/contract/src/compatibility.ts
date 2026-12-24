/**
 * Says whether a CLI and a server fit together. People update the two separately, and a server ignores details it does
 * not know, so a mismatch could do the wrong thing without an error.
 *
 * Raise it by one only when an older CLI or an older server would fail or do the wrong thing. Raising it makes everybody
 * update both sides.
 */
export const COMPATIBILITY_NUMBER = 1

/** Carries the number of the sender, in every request from a CLI and in every answer from the API. */
export const COMPATIBILITY_HEADER = "artiflow-compatibility"
