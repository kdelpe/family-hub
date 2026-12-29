import { useId, useMemo, useState } from 'react'
import { Picture } from '../../components/Picture/Picture'
import { fullNameAndNickname, initials, nameMatches } from '../../lib/names'
import { type Book, type BookPage, nameOf, pageNumber } from './bookPages'
import styles from './AlbumIndex.module.css'

const titles: Partial<Record<BookPage['kind'], string>> = {
  endpaperFront: 'Port-Margot',
  welcome: 'Welcome · Byenveni',
  contents: 'Inside',
  divider: 'In Memory',
  endpaperBack: 'Closing page · N a wè ankò',
}

export function indexBook(book: Book, single: boolean, viewerId: string | null) {
  return book.pages.flatMap((page, index) => {
    if (single && (page.kind === 'endpaperFront' || page.kind === 'notes')) return []
    const person = nameOf(page)
    const label = person ? fullNameAndNickname(person) : titles[page.kind]
    if (!label) return []
    const relation = person?.id === viewerId ? 'You'
      : page.kind === 'person' ? page.living.relation
      : page.kind === 'memorial' ? page.remembered.relation
      : null
    return [{ index, person, label, relation, number: pageNumber(book, index), memorial: page.kind === 'memorial' }]
  })
}

type Entries = ReturnType<typeof indexBook>
type Choose = { entries: Entries; onPick: (index: number) => void }

export function FindPage({ entries, onPick, jump = false }: Choose & { jump?: boolean }) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [limit, setLimit] = useState(40)
  const [show, setShow] = useState(false)
  const matches = useMemo(() => {
    const q = query.trim()
    if (!show || (!jump && !q)) return []
    const page = jump && q.match(/^(?:page\s*|#)?(\d+)$/i)
    return entries.filter((e) => page ? e.number === page[1] : (jump || e.person) && nameMatches(e.label, q))
  }, [entries, query, jump, show])
  const open = show && (jump || !!query.trim())
  const selected = matches[active] ?? matches[0]
  const pick = (index?: number) => {
    setShow(false)
    setLimit(40)
    setQuery('')
    setActive(0)
    if (index !== undefined) onPick(index)
  }
  const label = jump ? 'Jump to…' : 'Find a relative'
  return (
    <form className={jump ? styles.jump : styles.search} onSubmit={(e) => {
      e.preventDefault()
      pick(selected?.index)
    }}>
      {!jump && (
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 6 6" />
        </svg>
      )}
      <input
        role="combobox"
        aria-autocomplete="list"
        aria-label={jump ? 'Jump to a page or name' : label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open && selected ? `${id}-${selected.index}` : undefined}
        placeholder={label}
        autoComplete="off"
        value={query}
        onFocus={() => setShow(true)}
        onClick={() => setShow(true)}
        onChange={(e) => { setQuery(e.target.value); setShow(true); setActive(0) }}
        onBlur={() => pick(jump && /^\d+$/.test(query) ? selected?.index : undefined)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            pick()
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setShow(true)
            const next = Math.max(0, Math.min(matches.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)))
            if (next >= limit - 1) setLimit(limit + 40)
            setActive(next)
            document.getElementById(`${id}-${matches[next]?.index}`)?.scrollIntoView?.({ block: 'nearest' })
          }
          if (e.key === 'Enter') {
            e.preventDefault()
            if (open) pick(selected?.index)
          }
        }}
      />
      {open && <ul id={id} role="listbox" aria-label={label}
        onScroll={({ currentTarget: list }) => {
          if (limit < matches.length && list.scrollTop + list.clientHeight >= list.scrollHeight - 60) setLimit(limit + 40)
        }}>
        {!matches.length && <li role="option" aria-disabled="true" aria-selected="false">No matches</li>}
        {matches.slice(0, limit).map((e) => (
          <li key={e.index} role="option" id={`${id}-${e.index}`} aria-selected={selected === e}
            onMouseDown={(event) => event.preventDefault()} onClick={() => pick(e.index)}>
            {jump && <b>{e.number ?? '◇'}</b>}
            <span>{e.label}{e.relation && <small>{e.relation}{e.memorial && ' · In Memory'}</small>}</span>
          </li>
        ))}
      </ul>}
    </form>
  )
}

export function Directory({ entries, onPick }: Choose) {
  const [memory, setMemory] = useState(false)
  const [count, setCount] = useState(24)
  const members = entries.filter((e) => e.person && e.memorial === memory)
  return (
    <section className={styles.directory}>
      <div className={styles.heading}>
        <h2>{memory ? 'In Memory' : 'Our family'}</h2>
        <button type="button" onClick={() => { setMemory(!memory); setCount(24) }}>
          {memory ? 'Living members' : 'In Memory ♡'}
        </button>
      </div>
      {!members.length && <p>No members in this section yet.</p>}
      <div className={styles.grid}>
        {members.slice(0, count).map(({ index, person, label, relation }) => person && (
          <button type="button" key={person.id} onClick={() => onPick(index)}>
            <span className={styles.print}>
              <Picture className={styles.image} mediaID={person.avatar_media_id} initials={initials(person)} />
            </span>
            <strong>{label}</strong>
            {relation && <span>{relation}</span>}
          </button>
        ))}
      </div>
      {count < members.length && <button type="button" className={styles.more} onClick={() => setCount(count + 24)}>Show more</button>}
    </section>
  )
}
