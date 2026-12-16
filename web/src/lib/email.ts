// A quick check before sending; the server's rule is stricter and has the last word.
export const looksLikeEmail = (email: string) => /^\S+@\S+\.\S+$/.test(email.trim())
