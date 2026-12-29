// The tree, the church and its bell tower in one line, as drawn in the album mockup.
export function AlbumMark({ className }: { className: string | undefined }) {
  return (
    <svg viewBox="0 0 96 56" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M14 50V26M14 26c-6-2-10 1-12 5M14 26c-2-5-7-7-11-6M14 26c3-6 8-7 12-5M14 26c5-2 10 0 12 5M14 26c0-5 2-9 6-10" />
      <path d="M36 50V34l14-10 14 10v16M36 34h28" />
      <path d="M64 50V20h10v30M66 20l3-7 3 7M69 13V8M67 10h4" />
      <path d="M47 50v-8a3 3 0 0 1 6 0v8M41 38h3M56 38h3" />
      <path d="M4 52c20-3 48-3 88 0" />
    </svg>
  )
}
