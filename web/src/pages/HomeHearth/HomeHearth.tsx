import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { type FocusEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { Picture } from '../../components/Picture/Picture'
import { Church } from '../../components/SignInLayout/Church'
import { type Birthday, type Home, homeQuery, type Newcomer } from '../../api/home'
import { publishedStoriesQuery } from '../../api/stories'
import { addedOn, inDays, monthAndDay } from '../../lib/dates'
import { greeting } from '../../lib/dayPart'
import { errorMessage } from '../../lib/errorMessage'
import { useMotionPaused } from '../../lib/motion'
import { fullNameAndNickname, initials } from '../../lib/names'
import { useRelations } from '../../lib/useRelations'
import { useSignedIn } from '../../lib/useSignedIn'
import { PersonHoverCard } from '../../components/PersonHoverCard/PersonHoverCard'
import { NoStoryOfTheWeek, StoryOfTheWeek } from '../Stories/StoryOfTheWeek'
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
  // None featured keeps its place empty; only a list that failed leaves it out.
  const featured = stories.data?.find((s) => s.featured)

  return (
    <main className={styles.page}>
      <title>Home — Pluviose Family Hub</title>
      {/* The Open house welcome (owner's pick C, 2026-12-18): a dusk scene with the date, greeting and next birthday. */}
      <section aria-label="Welcome" data-still={stillAtStart || undefined} className={styles.hero}>
        <Scene />
        <div className={styles.heroText}>
          <span className={styles.today}>{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</span>
          <h1 className={styles.title}>{person ? `${hello}, ${person.first_name}` : hello}</h1>
          {next && <BirthdayLine birthday={next} viewerId={user?.person_id ?? null} />}
        </div>
      </section>
      {/* The cards wait for the stories, so the story doesn't push in among them. */}
      {!stories.isPending && (
        <div className={styles.cards}>
          {featured ? (
            <StoryOfTheWeek story={featured} onHome still={stillAtStart} className={styles.story} />
          ) : (
            stories.isSuccess && <NoStoryOfTheWeek still={stillAtStart} className={styles.story} />
          )}
          <Card
            id="home-coming-up"
            title="Coming up"
            className={styles.first}
            query={home}
            empty="No birthdays in the next two weeks."
            items={home.data?.birthdays}
          >
            {(b) => <BirthdayRow key={b.id} birthday={b} soonest={b === next} viewerId={user?.person_id ?? null} />}
          </Card>
          <Newcomers query={home} viewerId={user?.person_id ?? null} now={now} />
        </div>
      )}
    </main>
  )
}

// As the mockup drew it (sun, clouds, three hills, a palm and a mango tree), with the family's church.
function Scene() {
  return (
    <div aria-hidden="true" className={styles.scene}>
      <span className={styles.sun} />
      <span className={`${styles.cloud} ${styles.cloudA}`} />
      <span className={`${styles.cloud} ${styles.cloudB}`} />
      <svg viewBox="0 0 1200 240" preserveAspectRatio="none" className={styles.hills}>
        <path d="M0 120 C150 50 260 80 390 58 C520 36 610 100 760 72 C900 46 1030 26 1200 78 L1200 240 L0 240Z" fill="#a9bdb4" />
        <path d="M0 160 C190 110 310 140 470 116 C630 92 730 150 900 126 C1040 106 1120 130 1200 120 L1200 240 L0 240Z" fill="#83a198" />
        <path d="M0 214 C300 190 900 200 1200 190 L1200 240 L0 240Z" fill="#98a68e" />
      </svg>
      {/* The family's home church, as on the pages before sign-in (owner, 2026-12-18), in place of the mockup's chapel. */}
      <div className={styles.house}>
        <Church />
      </div>
      <svg viewBox="0 0 170 320" className={styles.palm}>
        <path d="M86 320 C96 240 74 160 96 72" stroke="#7a6a58" strokeWidth="8" fill="none" strokeLinecap="round" />
        <g fill="#6f8f73">
          <path d="M96 72 C64 38 28 40 2 66 C34 52 64 58 96 72Z" />
          <path d="M96 72 C80 30 92 8 112 0 C104 26 102 48 96 72Z" />
          <path d="M96 72 C126 36 160 40 170 64 C142 54 120 60 96 72Z" />
          <path d="M96 72 C70 70 40 92 30 126 C52 102 74 88 96 72Z" />
          <path d="M96 72 C124 76 150 100 156 132 C136 108 116 92 96 72Z" />
        </g>
      </svg>
      <svg viewBox="0 0 220 200" className={styles.mango}>
        <path d="M108 200 C110 172 104 152 110 128" stroke="#7a6a58" strokeWidth="14" fill="none" strokeLinecap="round" />
        <g fill="#6f8f73">
          <circle cx="110" cy="80" r="62" />
          <circle cx="60" cy="100" r="44" />
          <circle cx="160" cy="100" r="44" />
          <circle cx="110" cy="116" r="44" />
        </g>
        <g fill="#e2a24a">
          <ellipse cx="76" cy="132" rx="5.5" ry="7.5" />
          <ellipse cx="128" cy="142" rx="5.5" ry="7.5" />
          <ellipse cx="160" cy="124" rx="5.5" ry="7.5" />
        </g>
      </svg>
    </div>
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

const perPage = 3
const turnEvery = 4000
// How long the rows shown take to fade out before the next ones come in.
export const fadeOut = 300

// Three rows at a time; when there are more, the next three every 4 seconds, then the first again, except while the
// pointer or keyboard focus is on the card, motion is paused, or its pager's pause button is pressed. The pager also
// moves by hand.
function useTurns(count: number) {
  const [paused] = useMotionPaused()
  // Held apart: a pointer leaving mustn't restart it while a link in the card still has focus.
  const [pointerIn, setPointerIn] = useState(false)
  const [focusIn, setFocusIn] = useState(false)
  const [page, setPage] = useState(0)
  const [moves, setMoves] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const [stopped, setStopped] = useState(false)
  const pages = Math.max(1, Math.ceil(count / perPage))
  const swap = useRef<ReturnType<typeof setTimeout>>(undefined)
  // An automatic swap still fading out when a hold starts is called off, so the rows under the reader stay.
  const autoSwap = useRef(false)
  const go = useCallback(
    (by: number, auto = false) => {
      clearTimeout(swap.current)
      autoSwap.current = auto
      setLeaving(true)
      swap.current = setTimeout(() => {
        autoSwap.current = false
        setPage((p) => (((p + by) % pages) + pages) % pages)
        setMoves((m) => m + 1)
        setLeaving(false)
      }, fadeOut)
    },
    [pages],
  )
  const turns = pages > 1 && !paused && !stopped && !pointerIn && !focusIn
  useEffect(() => {
    if (!turns) {
      return
    }
    const timer = setInterval(() => go(1, true), turnEvery)
    return () => {
      clearInterval(timer)
      if (autoSwap.current) {
        clearTimeout(swap.current)
        autoSwap.current = false
        setLeaving(false)
      }
    }
  }, [turns, go])
  useEffect(() => () => clearTimeout(swap.current), [])
  const hold = {
    onPointerEnter: () => setPointerIn(true),
    onPointerLeave: () => setPointerIn(false),
    onFocus: () => setFocusIn(true),
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget)) {
        setFocusIn(false)
      }
    },
  }
  return { page: page % pages, pages, moves, leaving, hold, go, stopped: stopped || paused, setStopped }
}

// A card with its title and three of its rows at a time.
function Card<T>({
  id,
  title,
  className,
  query,
  items,
  empty,
  children,
}: {
  id: string
  title: string
  className?: string
  query: UseQueryResult<Home>
  items: T[] | undefined
  empty: string
  children: (item: T) => ReactNode
}) {
  const { page, pages, moves, leaving, hold, go, stopped, setStopped } = useTurns(items?.length ?? 0)
  const shown = items?.slice(page * perPage, page * perPage + perPage)
  const rows = useRef<HTMLDivElement>(null)
  const [fullHeight, setFullHeight] = useState<number>()
  const full = shown?.length === perPage
  // From the rows themselves, not the box (which the kept height stretches), and again when the card's width changes.
  const measure = useCallback(() => {
    const first = rows.current?.firstElementChild
    const last = rows.current?.lastElementChild
    if (first && last) {
      setFullHeight(last.getBoundingClientRect().bottom - first.getBoundingClientRect().top)
    }
  }, [])
  useLayoutEffect(() => {
    if (full) {
      measure()
    }
  }, [full, moves, measure])
  // On a short page, a hidden copy of the first three rows is laid out just long enough to be measured at the new width.
  const sizer = useRef<HTMLDivElement>(null)
  const [sizingWidth, setSizingWidth] = useState<number>()
  useLayoutEffect(() => {
    const first = sizer.current?.firstElementChild
    const last = sizer.current?.lastElementChild
    if (sizingWidth !== undefined && first && last) {
      setFullHeight(last.getBoundingClientRect().bottom - first.getBoundingClientRect().top)
      setSizingWidth(undefined)
    }
  }, [sizingWidth])
  useEffect(() => {
    const box = rows.current?.parentElement
    if (!box || typeof ResizeObserver === 'undefined' || pages < 2) {
      return
    }
    let width = box.clientWidth
    const observer = new ResizeObserver(() => {
      if (box.clientWidth !== width) {
        width = box.clientWidth
        if (rows.current?.childElementCount === perPage) {
          measure()
        } else {
          setSizingWidth(rows.current?.clientWidth)
        }
      }
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [pages, measure])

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
        key={moves}
        ref={rows}
        // A page of one or two keeps the height of three, so the card doesn't change size as it turns.
        style={{ minHeight: fullHeight }}
        className={[styles.rows, moves > 0 && styles.turned, leaving && styles.leaving].filter(Boolean).join(' ')}>
        {shown!.map(children)}
      </div>
    )
  }
  if (sizingWidth !== undefined && items && items.length > perPage) {
    body = (
      <>
        <div ref={sizer} aria-hidden="true" inert className={`${styles.rows} ${styles.sizer}`} style={{ width: sizingWidth }}>
          {items.slice(0, perPage).map(children)}
        </div>
        {body}
      </>
    )
  }
  return (
    <section aria-labelledby={id} className={`${styles.card} ${className ?? ''}`} {...hold}>
      <div className={styles.cardHead}>
        <h2 id={id} className={styles.cardTitle}>
          {title}
        </h2>
        {pages > 1 && (
          <div className={styles.pager}>
            <button type="button" aria-label={`${title}: previous`} onClick={() => go(-1)} className={styles.pageButton}>
              <span aria-hidden="true">‹</span>
            </button>
            <span className={styles.pageCount}>
              {page + 1} of {pages}
            </span>
            <button type="button" aria-label={`${title}: next`} onClick={() => go(1)} className={styles.pageButton}>
              <span aria-hidden="true">›</span>
            </button>
            <button
              type="button"
              aria-label={stopped ? `${title}: play` : `${title}: pause`}
              onClick={() => setStopped(!stopped)}
              className={styles.pageButton}
            >
              <span aria-hidden="true" className={stopped ? styles.playIcon : styles.pauseIcon} />
            </button>
          </div>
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

function Newcomers({ query, viewerId, now }: { query: UseQueryResult<Home>; viewerId: string | null; now: Date }) {
  const newcomers = query.data?.newcomers
  // The whole tree, only when there's someone to name a relation for.
  const needsTree = viewerId !== null && (newcomers?.length ?? 0) > 0
  const { relations, isPending } = useRelations(viewerId, needsTree)
  // Held until the tree is read, so a row's line doesn't change under the reader; without it, just when.
  const ready = !needsTree || !isPending
  return (
    <Card
      id="home-new"
      title="New in the tree"
      className={styles.second}
      query={query}
      empty="Nobody added to the tree in the last month."
      items={ready ? newcomers : undefined}
    >
      {(n: Newcomer) => {
        const relation = relations?.get(n.id)
        const added = `added ${addedOn(n.added_at, now)}`
        return (
          <div key={n.id} className={styles.row}>
            <Picture mediaID={n.avatar_media_id} initials={initials(n)} className={styles.avatar} />
            <div className={styles.rowWords}>
              <PersonHoverCard person={n} viewerId={viewerId}>
                <Link to={`/people/${n.id}`} className={styles.rowTitle}>
                  {fullNameAndNickname(n)}
                </Link>
              </PersonHoverCard>
              <span className={styles.muted}>{relation ? `${relation} · ${added}` : added[0]!.toUpperCase() + added.slice(1)}</span>
            </div>
          </div>
        )
      }}
    </Card>
  )
}
