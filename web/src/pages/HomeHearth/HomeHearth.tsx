import * as Dialog from '@radix-ui/react-dialog'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { type FocusEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import chapters from '../../assets/port-margot/chapters.jpg'
import heritage from '../../assets/port-margot/heritage.jpg'
import { Picture } from '../../components/Picture/Picture'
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
import { Postcards } from './Postcards'
import { Scene } from './Scene'

// Home (design-notes §4.1): the greeting beside two taped postcards, then "This week" on the desk: the Story of the week,
// Coming up and New in the tree, each a picture that opens its card. On this day waits for photos (Phase 5).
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
  const viewerId = user?.person_id ?? null

  return (
    <main data-still={paused || undefined} className={styles.page}>
      <title>Home — Pluviose Family Hub</title>
      <section className={styles.welcome} aria-label="Welcome" data-still={stillAtStart || undefined}>
        <div className={styles.heroText}>
          <p className={styles.today}>{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1 className={styles.greeting}>
            {person ? (
              <>
                {hello},{' '}
                <br />
                {person.first_name}.
              </>
            ) : (
              `${hello}.`
            )}
          </h1>
          {next ? <BirthdayLine birthday={next} viewerId={viewerId} /> : <p className={styles.line}>Our family, in stories.</p>}
          <div className={styles.actions}>
            <Link to="/tree" className={styles.explore}>
              View family tree
            </Link>
            {user?.role === 'admin' ? (
              <Link to="/stories/new" className={styles.add}>
                Add a story <span aria-hidden="true">+</span>
              </Link>
            ) : (
              <Link to="/stories" className={styles.add}>
                All stories
              </Link>
            )}
          </div>
        </div>
        <Postcards />
        <Hibiscus />
      </section>
      {/* The desk waits for the stories, so the story doesn't push in among the cards. */}
      {!stories.isPending && (
        <section aria-labelledby="this-week" className={styles.week}>
          <h2 id="this-week" className={styles.weekTitle}>
            This week
          </h2>
          <div data-pair={stories.isError || undefined} className={styles.cards}>
            {!stories.isError && (
              <DashboardItem label="Story of the week" spoken title={featured ? featured.title : 'No story this week'} picture={<Scene image={heritage} of={2} at={0} className={styles.picture} />}>
                {featured ? <StoryOfTheWeek story={featured} onHome still={stillAtStart} /> : <NoStoryOfTheWeek still={stillAtStart} />}
              </DashboardItem>
            )}
            <DashboardItem label="Coming up" title="Birthdays coming up" picture={<Scene image={chapters} of={3} at={2} className={styles.picture} />}>
              <Card id="home-coming-up" title="Coming up" query={home} empty="No birthdays in the next two weeks." items={home.data?.birthdays}>
                {(b) => <BirthdayRow key={b.id} birthday={b} soonest={b === next} viewerId={viewerId} />}
              </Card>
            </DashboardItem>
            <DashboardItem label="New in the tree" title="New in the tree" picture={<Scene image={chapters} of={3} at={1} className={styles.picture} />}>
              <Newcomers query={home} viewerId={viewerId} now={now} />
            </DashboardItem>
          </div>
        </section>
      )}
    </main>
  )
}

// The pencilled hibiscus by the desk, from the album mockup.
function Hibiscus() {
  return (
    <svg viewBox="0 0 300 180" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={styles.hibiscus}>
      <path d="M120 100c-20-30-10-70 20-74 24 4 26 40 10 70" />
      <path d="M150 96c20-28 60-34 76-10 6 26-28 44-66 34" />
      <path d="M156 116c34 4 58 30 46 54-24 12-50-10-56-46" />
      <path d="M136 118c-6 34-34 56-58 44-12-24 14-48 52-50" />
      <path d="M118 104c-32-8-62 6-66 32 14 20 48 12 66-26" />
      <path d="M140 108c20-16 40-32 64-60M204 48l6-6M200 54l9 2M198 44l2-9" />
      <path d="M130 70c6 10 8 22 10 34M176 80c-10 8-24 16-36 24M174 140c-12-10-24-20-34-32" />
      <path d="M60 120c-26-6-48 4-58 22 22 10 44 4 58-22zM30 128l-20 10" />
      <path d="M232 128c22-12 46-8 60 8-18 14-42 12-60-8zM248 132l26 6" />
    </svg>
  )
}

// spoken: the card's name leads the button's, so "Story of the week" is heard before the story's title. The picture
// is decoration.
function DashboardItem({ label, spoken = false, title, picture, children }: { label: string; spoken?: boolean; title: string; picture: ReactNode; children: ReactNode }) {
  return (
    <Dialog.Root>
      <Dialog.Trigger className={styles.shortcut}>
        {picture}
        <span className={styles.shortcutTitle}>
          {spoken && <span className="visually-hidden">{label}: </span>}
          {title}
          <span aria-hidden="true" className={styles.go}>
            {' '}→
          </span>
        </span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.detail} aria-describedby={undefined}>
          <Dialog.Title className="visually-hidden">{label}</Dialog.Title>
          <Dialog.Close className={styles.close}>Close</Dialog.Close>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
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
