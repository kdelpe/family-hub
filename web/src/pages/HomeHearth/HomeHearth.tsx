import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { type Birthday, type Home, homeQuery, type Newcomer } from '../../api/home'
import { publishedStoriesQuery } from '../../api/stories'
import { addedOn, inDays, monthAndDay } from '../../lib/dates'
import { greeting } from '../../lib/dayPart'
import { errorMessage } from '../../lib/errorMessage'
import { useMotionPaused } from '../../lib/motion'
import { fullName, initials } from '../../lib/names'
import { useRelations } from '../../lib/useRelations'
import { useSignedIn } from '../../lib/useSignedIn'
import { PersonHoverCard } from '../../components/PersonHoverCard/PersonHoverCard'
import { StoryOfTheWeek } from '../Stories/StoryOfTheWeek'
import styles from './HomeHearth.module.css'

// Home (design-notes §4.1): the greeting, the Story of the week, Coming up and New in the tree. On this day waits
// for photos (Phase 5).
export function HomeHearth({ now = new Date() }: { now?: Date }) {
  const { user, person } = useSignedIn()
  const hello = greeting(now)
  // Decided as Home opens: switching Pause off later mustn't replay the greeting's rise.
  const [paused] = useMotionPaused()
  const [stillAtStart] = useState(paused)
  const home = useQuery(homeQuery)
  const next = home.data?.birthdays[0]
  const stories = useQuery(publishedStoriesQuery)
  // Left out when none is featured or the list fails: Home is then as before.
  const featured = stories.data?.find((s) => s.featured)

  return (
    <main className={styles.page}>
      <title>Home — Pluviose Family Hub</title>
      {/* On the sky band, no card: the greeting and one line (owner's pick A, 2026-11-25). */}
      <section aria-label="Welcome" data-still={stillAtStart || undefined} className={styles.hero}>
        <h1 className={styles.title}>{person ? `${hello}, ${person.first_name}` : hello}</h1>
        {next && <BirthdayLine birthday={next} viewerId={user?.person_id ?? null} />}
      </section>
      {/* The cards wait for it, so it doesn't push them down as they rise in. */}
      {featured && <StoryOfTheWeek story={featured} onHome still={stillAtStart} className={styles.story} />}
      {!stories.isPending && (
        <div className={styles.cards}>
          <Card
            id="home-coming-up"
            title="Coming up"
            more="See all"
            className={styles.first}
            query={home}
            empty="No birthdays in the next two weeks."
            items={home.data?.birthdays}
          >
            {(b, i) => <BirthdayRow key={b.id} birthday={b} soonest={i === 0} viewerId={user?.person_id ?? null} />}
          </Card>
          <Newcomers query={home} viewerId={user?.person_id ?? null} now={now} />
        </div>
      )}
    </main>
  )
}

// The soonest birthday, said in the hero (owner's call, 2026-11-21), with a way to their page unless it's yours.
function BirthdayLine({ birthday: b, viewerId }: { birthday: Birthday; viewerId: string | null }) {
  const yours = b.id === viewerId
  return (
    <p className={styles.line}>
      {`${yours ? 'Your' : `${b.first_name}’s`} birthday is ${inDays(b.in_days).toLowerCase()}.`}
      {!yours && (
        <Link to={`/people/${b.id}`} aria-label={`See profile, ${b.first_name}`} className={styles.lineLink}>
          See profile ›
        </Link>
      )}
    </p>
  )
}

const shownAtFirst = 3

// A card with its title, and the button that shows the rest of its rows beside it.
function Card<T>({
  id,
  title,
  more,
  turn,
  leaving = false,
  className,
  query,
  items,
  empty,
  children,
}: {
  id: string
  title: string
  more?: string
  turn?: number
  leaving?: boolean
  className?: string
  query: UseQueryResult<Home>
  items: T[] | undefined
  empty: string
  children: (item: T, index: number) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const rows = useRef<HTMLDivElement>(null)
  const byKeyboard = useRef(false)
  // The button is gone once pressed, so keyboard focus moves on to the first row it showed.
  useEffect(() => {
    if (open && byKeyboard.current) {
      rows.current?.children[shownAtFirst]?.querySelector('a')?.focus()
    }
  }, [open])

  let body: ReactNode
  if (query.isError && !items) {
    body = <p role="alert">{errorMessage(query.error)}</p>
  } else if (!items) {
    body = <p className={styles.muted}>Loading…</p>
  } else if (items.length === 0) {
    body = <p className={styles.muted}>{empty}</p>
  } else {
    body = (
      <div
        ref={rows}
        key={turn}
        className={[styles.rows, turn && styles.turned, leaving && styles.leaving].filter(Boolean).join(' ')}
      >
        {(open ? items : items.slice(0, shownAtFirst)).map(children)}
      </div>
    )
  }
  return (
    <section aria-labelledby={id} className={`${styles.card} ${className ?? ''}`}>
      <div className={styles.cardHead}>
        <h2 id={id} className={styles.cardTitle}>
          {title}
        </h2>
        {more && !open && items && items.length > shownAtFirst && (
          <button
            type="button"
            onClick={(event) => {
              // detail is 0 for a keyboard press; a mouse click keeps focus where it is.
              byKeyboard.current = event.detail === 0
              setOpen(true)
            }}
            className={styles.more}
          >
            {more}
          </button>
        )}
      </div>
      {body}
    </section>
  )
}

function BirthdayRow({ birthday, soonest, viewerId }: { birthday: Birthday; soonest: boolean; viewerId: string | null }) {
  const { month, day } = monthAndDay(birthday.on)
  return (
    <div className={styles.row}>
      <span aria-hidden="true" className={soonest ? `${styles.tile} ${styles.soonest}` : styles.tile}>
        <span className={styles.tileMonth}>{month}</span>
        <span className={styles.tileDay}>{day}</span>
      </span>
      <div className={styles.rowWords}>
        <PersonHoverCard person={birthday} viewerId={viewerId}>
          <Link to={`/people/${birthday.id}`} className={styles.rowTitle}>
            {birthday.first_name}’s birthday
          </Link>
        </PersonHoverCard>
        <span className={styles.muted}>
          {inDays(birthday.in_days)}
          <span className="visually-hidden">, {month} {day}</span>
        </span>
      </div>
    </div>
  )
}

const turnEvery = 8000
// How long the three shown take to fade out before the next three come in.
export const fadeOut = 450

// Three at a time; when there are more, the next three every 8 seconds, round again, except while the pointer or
// focus is on the card or motion is paused.
function Newcomers({ query, viewerId, now }: { query: UseQueryResult<Home>; viewerId: string | null; now: Date }) {
  const newcomers = query.data?.newcomers
  // The whole tree, only when there's someone to name a relation for.
  const needsTree = viewerId !== null && (newcomers?.length ?? 0) > 0
  const { relations, isPending } = useRelations(viewerId, needsTree)
  // Held until the tree is read, so a row's line doesn't change under the reader; without it, just when.
  const ready = !needsTree || !isPending
  const [paused] = useMotionPaused()
  const [held, setHeld] = useState(false)
  const [turn, setTurn] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const count = newcomers?.length ?? 0
  const turns = count > shownAtFirst && !paused && !held
  useEffect(() => {
    if (!turns) {
      return
    }
    let swap: ReturnType<typeof setTimeout> | undefined
    const timer = setInterval(() => {
      setLeaving(true)
      swap = setTimeout(() => {
        setTurn((t) => t + 1)
        setLeaving(false)
      }, fadeOut)
    }, turnEvery)
    return () => {
      clearInterval(timer)
      clearTimeout(swap)
      setLeaving(false)
    }
  }, [turns])
  const shown =
    newcomers && count > shownAtFirst
      ? Array.from({ length: shownAtFirst }, (_, i) => newcomers[(turn * shownAtFirst + i) % count]!)
      : newcomers
  return (
    <div
      className={styles.hold}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setHeld(false)
        }
      }}
    >
      <Card
        id="home-new"
        title="New in the tree"
        turn={turn}
        leaving={leaving}
        className={styles.second}
        query={query}
        empty="Nobody added to the tree in the last month."
        items={ready ? shown : undefined}
      >
        {(n: Newcomer) => {
          const relation = relations?.get(n.id)
          const added = `added ${addedOn(n.added_at, now)}`
          return (
            <div key={n.id} className={styles.row}>
              <span aria-hidden="true" className={styles.avatar}>
                {initials(n)}
              </span>
              <div className={styles.rowWords}>
                <PersonHoverCard person={n} viewerId={viewerId}>
                  <Link to={`/people/${n.id}`} className={styles.rowTitle}>
                    {fullName(n)}
                  </Link>
                </PersonHoverCard>
                <span className={styles.muted}>{relation ? `${relation} · ${added}` : added[0]!.toUpperCase() + added.slice(1)}</span>
              </div>
            </div>
          )
        }}
      </Card>
    </div>
  )
}
