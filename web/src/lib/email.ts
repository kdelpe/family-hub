// A quick check before sending; the server's rule is stricter and has the last word.
export const looksLikeEmail = (email: string) => /^\S+@\S+\.\S+$/.test(email.trim())

// A mailto link for an address. The local part may hold "?" or "&", which would add recipients or headers; "@" stays
// as is for mail apps. Undefined for a value with no "@".
export const mailtoLink = (email: string) => {
  const at = email.lastIndexOf('@')
  if (at < 0) {
    return undefined
  }
  return `mailto:${encodeURIComponent(email.slice(0, at))}@${encodeURIComponent(email.slice(at + 1))}`
}
