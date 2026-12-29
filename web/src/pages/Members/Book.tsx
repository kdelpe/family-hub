import { type CSSProperties, type PointerEvent as ReactPointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { type Book as BookData, nameOf, pageNumber, stopOf, stopsOf } from './bookPages'
import { Directory, FindPage, indexBook } from './AlbumIndex'
import ui from './AlbumIndex.module.css'
import { PageContent } from './PageContent'
import styles from './Members.module.css'

type Dir = 'next' | 'prev'
// land: the page an animated turn is bringing into view (a drag's isn't known until it's let go).
type Turn = { dir: Dir; to: number; mode: 'anim' | 'drag' | 'settle'; stops: number[][]; land?: number; ms?: number }
type Drag = {
  id: number
  el: HTMLDivElement
  side: Dir
  corner: boolean
  x0: number
  y0: number
  left: number
  right: number
  on: boolean
  dir: Dir
  to: number
  p: number
  hist: [number, number][]
  stops: number[][]
}
type TabDrag = { nav: HTMLElement; id: number; start: number; cur: number; y0: number; moved: boolean; book: BookData }

// A turn takes 0.9 s (Members.module.css), plus a frame.
const turnMs = 920
// On a phone a page only lifts and folds round the spine, out of sight behind: a shorter move, so quicker.
const foldMs = 620
// Turns queued by quick clicks run at twice the speed, so the book keeps up with them.
const fastMs = 470
// Start again rewinds the whole book in about this long, however many pages it has, at no more than this a turn.
const rewindTotalMs = 700
const rewindMinMs = 50
// A flick is measured over this last stretch of the drag, so a page held still before letting go isn't flicked.
const flickMs = 100
// The page edges grow as pages pile up, up to this: a big family has thousands of pages.
const maxStack = 18

type Props = {
  book: BookData
  // One page at a time, on a phone.
  single: boolean
  // The page the book is open at (index into book.pages); the stop showing it is what's drawn.
  at: number
  onAt: (index: number) => void
  viewerId: string | null
  paused: boolean
  reduced: boolean
}

// The Members book (design-notes §4.3): one registered property, --fa, turns a page through calc(), sin() and cos()
// in the CSS; a drag writes it straight to the element, with no render per pointer move.
export function Book({ book, single, at, onAt, viewerId, paused, reduced }: Props) {
  const stops = useMemo(() => stopsOf(book, single), [book, single])
  const last = stops.length - 1
  const stop = stopOf(stops, at)
  // A turn or drag belongs to the stops it was made for: a refetch, or a phone turned on its side, cancels one under way.
  const [made, setTurn] = useState<Turn | null>(null)
  const turn = made?.stops === stops ? made : null
  // Like a turn, a scrub belongs to the tabs it started on: a refetch can take letters away.
  const [scrubbed, setScrub] = useState<{ tab: number; top: number; book: BookData } | null>(null)
  const scrub = scrubbed?.book === book ? scrubbed : null
  const [directory, setDirectory] = useState(false)
  const entries = useMemo(() => indexBook(book, single, viewerId), [book, single, viewerId])
  const [tour, setTour] = useState(false)
  const pagesRef = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const drag = useRef<Drag | null>(null)
  const justDragged = useRef(-Infinity)
  const tabDrag = useRef<TabDrag | null>(null)
  const tabHandled = useRef(-Infinity)
  // Turns queued by clicks during a turn (- back, + on), and while Start again rewinds, its turns' speed.
  const queued = useRef(0)
  const rewindMs = useRef<number | null>(null)
  // A press on the page mid-turn: it queues a turn once let go, unless it was a scroll or was canceled.
  const tapDuringTurn = useRef<{ id: number; x0: number; y0: number; dir: 1 | -1 } | null>(null)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => {
    window.clearTimeout(timer.current)
    // What was queued was for the old pages.
    queued.current = 0
    rewindMs.current = null
    const el = pagesRef.current
    if (el) {
      el.style.transition = 'none'
      el.style.removeProperty('--fa')
    }
  }, [stops])

  const finish = (page: number | null, ms: number) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      const el = pagesRef.current
      if (el) {
        el.style.transition = 'none'
        el.style.removeProperty('--fa')
      }
      if (page !== null) {
        onAt(page)
      }
      setTurn(null)
    }, ms)
  }
  // Lands on the page asked for, not just its spread, so a refetch that moves the spreads keeps that person in view.
  const flipTo = (to: number, page?: number, ms = single ? foldMs : turnMs) => {
    if (turn || to < 0 || to > last) {
      return
    }
    if (to === stop) {
      if (page !== undefined) {
        onAt(page)
      }
      return
    }
    // A control on a page turned away (or a corner or button, closing the book) goes with it: the book takes focus, so
    // the arrow keys still turn.
    const active = document.activeElement
    if (active?.closest('[data-page]') || (active?.closest('[data-corner], [data-controls]') && (to === 0 || to === last))) {
      pagesRef.current?.focus({ preventScroll: true })
    }
    const land = page ?? stops[to]![0]!
    if (reduced) {
      onAt(land)
      return
    }
    setTurn({ dir: to > stop ? 'next' : 'prev', to, mode: 'anim', stops, land, ms })
    finish(land, ms)
  }

  // One page on or back (buttons, corners, keys, a click on the page). Clicked again mid-turn, the turns queue up
  // rather than being dropped; a click the other way takes one back.
  const step = (dir: 1 | -1) => {
    if (rewindMs.current !== null) {
      return
    }
    if (!turn) {
      flipTo(stop + dir)
    } else if (turn.mode !== 'drag') {
      // A page let go goes on settling, onto its next spread or back where it was: clicks then queue from there. A
      // click past either cover is dropped, so it can't cancel out a later click back.
      const from = turn.land === undefined ? stop : turn.to
      const next = Math.max(-8, Math.min(8, queued.current + dir))
      if (from + next >= 0 && from + next <= last) {
        queued.current = next
      }
    }
  }
  const nextQueued = useRef(() => {})
  useLayoutEffect(() => {
    nextQueued.current = () => {
      const dir = Math.sign(queued.current)
      queued.current -= dir
      if (dir !== 0 && stop + dir >= 0 && stop + dir <= last) {
        flipTo(stop + dir, undefined, rewindMs.current ?? fastMs)
      } else {
        queued.current = 0
      }
    }
  })
  // Once a turn has landed and rendered, so the next turn's animation starts afresh. On the stop too: with reduced
  // motion a turn lands at once, with no turn to wait for.
  useEffect(() => {
    if (turn) {
      return
    }
    if (queued.current === 0) {
      // Start again is done only once its last turn has landed.
      rewindMs.current = null
      return
    }
    // Start again's turns follow straight on, so it's a quick riffle back rather than something to read.
    const wait = window.setTimeout(() => nextQueued.current(), rewindMs.current === null ? 30 : 0)
    return () => window.clearTimeout(wait)
  }, [turn, stop])

  // The cover waits for a click. The optional tour stops on any manual interaction.
  const advance = useRef(() => {})
  useLayoutEffect(() => {
    advance.current = () => {
      if (stop === 0) flipTo(1)
      else if (stop === 1) flipTo(stopOf(stops, book.membersStart))
      else {
        setTour(false)
        setDirectory(true)
      }
    }
  })
  useEffect(() => {
    if (!tour || turn || paused || reduced) return
    const timer = window.setTimeout(() => advance.current(), stop === 0 ? 0 : stop === 1 ? 4800 : 2400)
    return () => window.clearTimeout(timer)
  }, [tour, turn, stop, paused, reduced])
  // Start again's rewind isn't interrupted: in the gaps between its turns no turn is under way to stop a reader.
  const rewinding = () => rewindMs.current !== null
  const goTo = (index: number) => {
    if (rewinding() || turn?.mode === 'drag') return
    const destination = stopOf(stops, index)
    // An explicit selection supersedes any queued page turns.
    queued.current = 0
    if (turn) {
      window.clearTimeout(timer.current)
      const el = pagesRef.current
      // As finish() does: a let-go page's settling transition mustn't carry over to the page jumped to.
      if (el) {
        el.style.transition = 'none'
        el.style.removeProperty('--fa')
      }
      setTurn(null)
      onAt(index)
    } else {
      flipTo(destination, index)
    }
    if (destination === stop) {
      pagesRef.current?.querySelector<HTMLElement>(`[data-page="${index}"] a`)?.focus()
    }
  }
  // From the back cover, every page turns back quickly to the front cover (owner's call), so the book can be read again.
  const startAgain = () => {
    if (turn) {
      return
    }
    // The button goes as the cover opens: the book takes focus, so the arrow keys still turn.
    pagesRef.current?.focus({ preventScroll: true })
    const turns = stop
    // Bound the rewind time even when there are hundreds of relatives.
    if (reduced || turns <= 1 || turns * rewindMinMs > 2 * rewindTotalMs) {
      goTo(1)
      return
    }
    rewindMs.current = Math.max(rewindMinMs, Math.min(fastMs, rewindTotalMs / turns))
    queued.current = 1 - turns
    flipTo(stop - 1, undefined, rewindMs.current)
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as Element
    // A dialog opened from a page is portalled out of the book, but its events still bubble here through React.
    if (!event.currentTarget.contains(target)) {
      return
    }
    if (event.button > 0 || rewinding() || target.closest('a, input, select, textarea, button:not([data-corner])')) {
      return
    }
    // A press on a scrollbar (a long list of contacts) scrolls; it doesn't turn the page, mid-turn or not.
    if (target instanceof HTMLElement && target.scrollHeight > target.clientHeight && event.nativeEvent.offsetX > target.clientWidth) {
      return
    }
    if (turn) {
      // Mid-turn, a click on the page queues the next turn once let go; the corners queue by their own click.
      if (!target.closest('[data-corner]')) {
        const box = event.currentTarget.getBoundingClientRect()
        tapDuringTurn.current = { id: event.pointerId, x0: event.clientX, y0: event.clientY, dir: event.clientX >= box.left + box.width / 2 ? 1 : -1 }
      }
      return
    }
    const el = event.currentTarget
    const box = el.getBoundingClientRect()
    const half: Dir = event.clientX >= box.left + box.width / 2 ? 'next' : 'prev'
    // On a phone a cover turns one way only, wherever it's tapped.
    const side: Dir = single && stop === 0 ? 'next' : single && stop === last ? 'prev' : half
    const to = stop + (side === 'next' ? 1 : -1)
    if (!single && (to < 0 || to > last)) {
      return
    }
    drag.current = {
      id: event.pointerId,
      el,
      side,
      corner: !!target.closest('[data-corner]'),
      x0: event.clientX,
      y0: event.clientY,
      left: box.left,
      right: box.right,
      on: false,
      dir: side,
      to,
      p: 0,
      hist: [[event.timeStamp, event.clientX]],
      stops,
    }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || event.pointerId !== d.id) {
      return
    }
    if (d.stops !== stops) {
      drag.current = null
      return
    }
    const dx = event.clientX - d.x0
    if (!d.on || (Math.abs(dx) >= 9 && (d.dir === 'next') !== (dx < 0))) {
      // A 6px dead zone keeps a click a click.
      if (Math.abs(dx) < 6) {
        return
      }
      // Follow the current displacement, even if a drag first wobbled the other way.
      const dir = dx < 0 ? 'next' : 'prev'
      const to = stop + (dir === 'next' ? 1 : -1)
      if (to < 0 || to > last) return
      d.dir = dir
      d.to = to
      d.on = true
      capture(d.el, d.id)
      // With reduced motion the page doesn't follow the pointer: letting go turns it at once, or not.
      if (!reduced) {
        d.el.style.transition = 'none'
        d.el.style.setProperty('--fa', single && d.dir === 'prev' ? '-180' : '0')
        setTurn({ dir: d.dir, to: d.to, mode: 'drag', stops })
      }
    }
    // Done when the pointer reaches the far edge: the left one turning forward, the right one turning back. Grabbed
    // near that edge, half the book (or page) still counts as a whole turn, so the page doesn't jump over at once.
    const far = d.dir === 'next' ? d.left : d.right
    const span = Math.max(Math.abs(far - d.x0), (d.right - d.left) / 2, 1)
    const p = Math.min(1, Math.max(0, (d.dir === 'next' ? -dx : dx) / span))
    d.p = p
    if (!reduced) {
      const angle = (Math.acos(1 - 2 * p) * 180) / Math.PI
      const fa = single && d.dir === 'prev' ? angle - 180 : d.dir === 'next' ? -angle : angle
      d.el.style.setProperty('--fa', fa.toFixed(2))
    }
    d.hist.push([event.timeStamp, event.clientX])
    if (d.hist.length > 6) {
      d.hist.shift()
    }
  }

  // A canceled pointer is a touch the browser took over for a scroll: it turns nothing, and a page under way falls back.
  const release = (event: ReactPointerEvent<HTMLDivElement>, canceled: boolean) => {
    const tap = tapDuringTurn.current
    if (tap?.id === event.pointerId) {
      tapDuringTurn.current = null
      if (!canceled) {
        const dx = event.clientX - tap.x0
        if (Math.abs(event.clientY - tap.y0) <= Math.max(6, Math.abs(dx))) {
          step(Math.abs(dx) >= 9 ? (dx < 0 ? 1 : -1) : tap.dir)
        }
      }
      return
    }
    const d = drag.current
    if (!d || event.pointerId !== d.id) {
      return
    }
    drag.current = null
    if (d.stops !== stops) {
      return
    }
    if (!d.on) {
      // The corners turn by their own click.
      if (!d.corner && !canceled) {
        const dx = event.clientX - d.x0
        if (Math.abs(event.clientY - d.y0) <= Math.max(6, Math.abs(dx))) {
          const side = Math.abs(dx) >= 9 ? (dx < 0 ? 'next' : 'prev') : d.side
          step(side === 'next' ? 1 : -1)
        }
      }
      return
    }
    justDragged.current = event.timeStamp
    const recent = [...d.hist, [event.timeStamp, event.clientX] as [number, number]].filter(([t]) => t >= event.timeStamp - flickMs)
    const first = recent[0]!
    const lastMove = recent.at(-1)!
    const speed = lastMove[0] > first[0] ? (lastMove[1] - first[1]) / (lastMove[0] - first[0]) : 0
    const toward = d.dir === 'next' ? -speed : speed
    // A short drag commits, unless the reader brings it back to the starting point.
    const distance = (event.clientX - d.x0) * (d.dir === 'next' ? -1 : 1)
    const done = !canceled && distance >= 9 && distance >= Math.abs(event.clientY - d.y0)
    const land = done ? stops[d.to]![0]! : null
    if (reduced) {
      // Reduced motion may have come on mid-drag, with the leaf already out.
      d.el.style.transition = 'none'
      d.el.style.removeProperty('--fa')
      setTurn(null)
      if (land !== null) {
        onAt(land)
      }
      return
    }
    const end = single && d.dir === 'prev' ? (done ? 0 : -180) : done ? (d.dir === 'next' ? -180 : 180) : 0
    const ms = Math.round(180 + (toward > 0.35 ? 230 : 460) * (done ? 1 - d.p : d.p))
    d.el.style.transition = `--fa ${ms}ms cubic-bezier(.25,.8,.35,1)`
    d.el.style.setProperty('--fa', String(end))
    setTurn((t) => t && { ...t, mode: 'settle', ...(land !== null && { land }) })
    finish(land, ms + 30)
  }

  // The letter tabs: a tap turns there; pressing and sliding scrubs straight to each letter as it's passed.
  const tabAt = (nav: HTMLElement, y: number) => {
    let best: { i: number; top: number } | null = null
    let distance = Infinity
    nav.querySelectorAll<HTMLButtonElement>('button[data-tab]').forEach((b) => {
      const box = b.getBoundingClientRect()
      const d = Math.abs(y - (box.top + box.height / 2))
      if (d < distance) {
        distance = d
        best = { i: Number(b.dataset.tab), top: b.offsetTop }
      }
    })
    return best as { i: number; top: number } | null
  }

  const tabTargets = [...book.letterStarts.map((l) => l.index), book.memoryStart]

  const cur = stops[stop]!
  const tgtStop = turn ? turn.to : stop
  const tgt = stops[tgtStop]!
  const shown = cur.map((i) => book.pages[i]!)
  const tabs = [
    ...book.letterStarts.map(({ letter }) => ({ label: letter, aria: `Jump to ${letter}`, on: shown.some((p) => p.kind === 'person' && p.letter === letter) })),
    { label: '♡', aria: 'Jump to In Memory', on: shown.some((p) => p.kind === 'memorial' || p.kind === 'divider') },
  ]
  // A phone's row of letters may scroll: keep the current one in sight.
  const tabsRef = useRef<HTMLElement>(null)
  const currentTab = tabs.findIndex((t) => t.on)
  useEffect(() => {
    const nav = tabsRef.current
    const tab = nav?.querySelector<HTMLElement>(`[data-tab="${currentTab}"]`)
    // The row only, never the page: scrollIntoView would also move the window.
    if (single && nav && tab && nav.scrollWidth > nav.clientWidth) {
      nav.scrollLeft = tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2
    }
  }, [single, currentTab])

  const names = shown.flatMap((p) => {
    const who = nameOf(p)
    return who ? [who.first_name] : []
  })
  const numbers = cur.flatMap((i) => pageNumber(book, i) ?? [])
  // Where the book is going, once that's known (a click, a button, a drag let go to finish): closing, the buttons and page
  // box go as the cover starts to swing, not when it lands.
  const heading = turn?.land !== undefined ? turn.to : stop
  const closed = heading === 0 || heading === last
  let position = numbers.length
    ? `Page${numbers.length > 1 ? `s ${numbers[0]}–${numbers[1]}` : ` ${numbers[0]}`}${names.length ? ` · ${names.join(' & ')}` : ''}`
    : ''
  if (shown.some((p) => p.kind === 'endpaperBack')) position = 'Closing page'
  if (heading === 0) {
    position = single ? 'Tap the cover to open the book' : 'Click the cover, or drag it, to open the book'
  } else if (heading === last) {
    position = `The end · ${single ? 'tap' : 'click'} the back cover to go back`
  } else if (!single && shown.some((p) => p.kind === 'endpaperFront')) {
    position = 'Welcome'
  }

  const page = (index: number, place: 'left' | 'right' | 'whole', extra = '') => (
    <div
      // By who's on it, not where: a portrait's fade mustn't pass to whoever lands there after a refetch.
      key={`${place}-${book.keys[index]}`}
      data-page={index}
      className={`${styles.page} ${styles[place]} ${extra} ${book.pages[index]!.kind === 'empty' ? styles.hidden : ''} ${place !== 'whole' && isCover(index) ? styles.boardSized : ''}`}
    >
      <PageContent book={book} index={index} outer={place === 'right' ? 'right' : 'left'} viewerId={viewerId} paused={paused} goTo={goTo} />
    </div>
  )
  const isCover = (index: number | null) => index !== null && (book.pages[index]!.kind === 'cover' || book.pages[index]!.kind === 'back')
  // The stiff cover carries the inset endpaper on its reverse.
  const board = (index: number | null, outer: 'left' | 'right', back = false) => (
    <div className={`${styles.face} ${back ? styles.back : ''} ${outer === 'right' ? styles.boardFaceRight : styles.boardFaceLeft}`}>
      {index !== null &&
        (isCover(index) ? (
          <PageContent book={book} index={index} outer={outer} viewerId={viewerId} paused={paused} goTo={goTo} />
        ) : (
          <div className={`${styles.turnIn} ${outer === 'right' ? styles.turnInRight : styles.turnInLeft}`}>
            <PageContent book={book} index={index} outer={outer} viewerId={viewerId} paused={paused} goTo={goTo} />
          </div>
        ))}
      <span className={styles.shade} />
    </div>
  )
  const face = (index: number | null, className: string, outer: 'left' | 'right', inner: string, back = false) => (
    <div className={`${styles.face} ${back ? styles.back : ''} ${className}`}>
      <div className={`${styles.inner} ${inner}`}>
        {index !== null && (
          <PageContent book={book} index={index} outer={outer} viewerId={viewerId} paused={paused} goTo={goTo} />
        )}
      </div>
      <span className={styles.shade} />
    </div>
  )

  // The static pages under a turning leaf, and what the leaf carries on each side.
  let statics: number[]
  let front: number | null = null
  let backFace: number | null = null
  if (single) {
    statics = turn?.dir === 'next' ? tgt : cur
    front = turn ? (turn.dir === 'next' ? cur[0]! : tgt[0]!) : null
  } else if (turn?.dir === 'next') {
    statics = [cur[0]!, tgt[1]!]
    front = cur[1]!
    backFace = tgt[0]!
  } else if (turn?.dir === 'prev') {
    statics = [tgt[0]!, cur[1]!]
    front = cur[0]!
    backFace = tgt[1]!
  } else {
    statics = cur
  }
  const hint = stop === 0 && !turn ? styles.coverHint! : ''
  const emptyLeft = !single && book.pages[statics[0]!]!.kind === 'empty'
  const emptyRight = !single && book.pages[statics[1]!]!.kind === 'empty'
  const rigid = [front, backFace].some(isCover)
  // A single page always turns about its left edge; turning back, it comes in from the left.
  const leafDir: Dir = single ? 'next' : (turn?.dir ?? 'next')

  const turnClass = turn
    ? turn.mode === 'anim'
      ? single && turn.dir === 'prev'
        ? styles.animUnturn
        : turn.dir === 'next'
          ? styles.animNext
          : styles.animPrev
      : styles.dragging
    : ''
  // Closed, the cover hides the pages' edges, as a hardcover does.
  const stackLeft = stop === 0 || stop === last ? 0 : Math.min(maxStack, 3 + Math.round(stop * 0.8))
  const stackRight = stop === 0 || stop === last ? 0 : Math.min(maxStack, 3 + Math.round((last - stop) * 0.8))

  const choose = (page: number) => {
    if (directory) {
      window.clearTimeout(timer.current)
      queued.current = 0
      rewindMs.current = null
      setTurn(null)
      onAt(page)
      setDirectory(false)
      window.requestAnimationFrame(() => pagesRef.current?.focus())
    } else {
      goTo(page)
    }
  }

  return (
    // Any reading stops the tour: Play tour's own click, which runs after these, starts it again.
    <div
      onPointerDownCapture={() => setTour(false)}
      onKeyDownCapture={() => setTour(false)}
      onWheelCapture={() => setTour(false)}
      onClickCapture={() => setTour(false)}
    >
      <div className={ui.tools}>
        <div role="group" aria-label="Member views" className={ui.views}>
          <button type="button" aria-pressed={!directory} onClick={() => setDirectory(false)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 5Q6 2 1 4v12q5-2 9 1 4-3 9-1V4q-5-2-9 1v12" /></svg>
            Family album
          </button>
          <button type="button" aria-pressed={directory} onClick={() => setDirectory(true)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 2h6v6H2zM12 2h6v6h-6zM2 12h6v6H2zM12 12h6v6h-6z" /></svg>
            Directory
          </button>
        </div>
        <FindPage entries={entries} onPick={choose} />
      </div>
      {directory ? <Directory entries={entries} onPick={choose} /> : (
        <div className={`${styles.bookArea} ${paused || reduced ? styles.still : ''} ${single ? styles.single : ''}`}>
          <div
            className={`${styles.book} ${!single && tgtStop === 0 ? styles.closedStart : ''} ${!single && tgtStop === last ? styles.closedEnd : ''}`}
            // The board arrives as a cover lands, which is sooner on a quick turn.
            style={{ '--land': `${Math.round(((turn?.ms ?? turnMs) - 20) * 0.82)}ms` } as CSSProperties}
          >
            {single ? (
              <span aria-hidden="true" className={`${styles.board} ${styles.boardWhole} ${tgtStop === 0 || tgtStop === last ? styles.gone : ''}`} />
            ) : (
              <>
                <span aria-hidden="true" className={`${styles.board} ${styles.boardLeft} ${tgtStop === 0 ? styles.gone : ''}`} />
                <span aria-hidden="true" className={`${styles.board} ${styles.boardRight} ${tgtStop === last ? styles.gone : ''}`} />
              </>
            )}
            <div
              ref={pagesRef}
              className={`${styles.pages} ${turnClass}`}
              style={turn?.ms && turn.ms !== turnMs ? { animationDuration: `${turn.ms - 20}ms` } : undefined}
              tabIndex={0}
              role="group"
              aria-roledescription="book"
              aria-label={`Members book. ${single ? 'Swipe' : 'Click or drag'} a page, or use the left and right arrow keys, to turn.`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={(event) => release(event, false)}
              onPointerCancel={(event) => release(event, true)}
              onKeyDown={(event) => {
                if (!event.currentTarget.contains(event.target as Node)) {
                  return
                }
                if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                  event.preventDefault()
                  step(event.key === 'ArrowRight' ? 1 : -1)
                }
              }}
            >
              <span aria-hidden="true" className={styles.stack} style={{ left: -stackLeft, width: stackLeft }} />
              <span aria-hidden="true" className={styles.stack} style={{ right: -stackRight, width: stackRight }} />
              {single
                ? page(statics[0]!, 'whole', hint)
                : [page(statics[0]!, 'left'), page(statics[1]!, 'right', hint)]}
              {!single && <div aria-hidden="true" className={`${styles.spine} ${tgtStop === 0 || tgtStop === last ? styles.gone : ''}`} />}
              {turn && front !== null && (
                // Copies of pages shown elsewhere, mid-turn: kept from screen readers and the keyboard.
                <div aria-hidden="true" inert className={styles.turning}>
                  {/* No shadow falls where there's no page, beside a cover. */}
                  {!(leafDir === 'next' ? emptyRight : emptyLeft) && (
                    <span className={`${styles.cast} ${leafDir === 'next' ? styles.underNext : styles.underPrev}`} />
                  )}
                  {!single && !(leafDir === 'next' ? emptyLeft : emptyRight) && (
                    <span className={`${styles.cast} ${leafDir === 'next' ? styles.landNext : styles.landPrev}`} />
                  )}
                  {rigid && !single ? (
                    <div className={`${styles.leaf} ${leafDir === 'next' ? styles.leafNext : styles.leafPrev}`}>
                      <div className={`${styles.seg} ${styles.boardLeaf}`}>
                        {leafDir === 'next' ? board(front, 'right') : board(front, 'left')}
                        {leafDir === 'next' ? board(backFace, 'left', true) : board(backFace, 'right', true)}
                      </div>
                    </div>
                  ) : (
                    <div className={`${styles.leaf} ${leafDir === 'next' ? styles.leafNext : styles.leafPrev} ${rigid ? styles.rigid : ''}`}>
                      <div className={`${styles.seg} ${styles.sa}`}>
                        {leafDir === 'next'
                          ? face(front, styles.square!, 'right', `${styles.innerRight} ${styles.saFrontNext}`)
                          : face(front, styles.square!, 'left', `${styles.innerLeft} ${styles.saFrontPrev}`)}
                        {leafDir === 'next'
                          ? face(backFace, styles.square!, 'left', `${styles.innerLeft} ${styles.saBackNext}`, true)
                          : face(backFace, styles.square!, 'right', `${styles.innerRight} ${styles.saBackPrev}`, true)}
                        <div className={`${styles.seg} ${styles.sb}`}>
                          {leafDir === 'next' ? (
                            <>
                              <div className={`${styles.face} ${styles.roundRight}`}>
                                <div className={`${styles.inner} ${styles.innerRight} ${styles.sbFrontNext}`}>
                                  <PageContent book={book} index={front} outer="right" viewerId={viewerId} paused={paused} goTo={goTo} />
                                </div>
                                <span className={styles.shade} />
                                <span className={styles.gloss} />
                              </div>
                              {face(backFace, styles.roundLeft!, 'left', `${styles.innerLeft} ${styles.sbBackNext}`, true)}
                            </>
                          ) : (
                            <>
                              <div className={`${styles.face} ${styles.roundLeft}`}>
                                <div className={`${styles.inner} ${styles.innerLeft} ${styles.sbFrontPrev}`}>
                                  <PageContent book={book} index={front} outer="left" viewerId={viewerId} paused={paused} goTo={goTo} />
                                </div>
                                <span className={styles.shade} />
                                <span className={styles.gloss} />
                              </div>
                              {face(backFace, styles.roundRight!, 'right', `${styles.innerRight} ${styles.sbBackPrev}`, true)}
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {stop !== 0 && stop !== last && (
                <>
                  {!single && (
                    <button type="button" className={`${styles.corner} ${styles.cornerPrev}`} data-corner="prev" aria-label="Previous page" onClick={(event) => event.timeStamp - justDragged.current > 350 && step(-1)} />
                  )}
                  <button
                    type="button"
                    className={`${styles.corner} ${styles.cornerNext}`}
                    data-corner="next"
                    aria-label="Next page"
                    onClick={(event) => event.timeStamp - justDragged.current > 350 && step(1)}
                  />
                </>
              )}
            </div>
            {/* On a phone the letters stay along the top, closed too: a tap opens the book at that letter. */}
            {(single || (tgtStop !== 0 && tgtStop !== last)) && (
              <nav
                ref={tabsRef}
                aria-label="Jump to a letter"
                className={styles.tabs}
                onPointerDown={(event) => {
                  // A row of tabs is tapped, not slid along: the tap arrives as each tab's click.
                  if (single || turn || rewinding()) {
                    return
                  }
                  const t = tabAt(event.currentTarget, event.clientY)
                  if (!t) {
                    return
                  }
                  tabDrag.current = { nav: event.currentTarget, id: event.pointerId, start: t.i, cur: t.i, y0: event.clientY, moved: false, book }
                  capture(event.currentTarget, event.pointerId)
                  event.preventDefault()
                }}
                onPointerMove={(event) => {
                  const d = tabDrag.current
                  if (d?.book !== book) {
                    tabDrag.current = null
                    return
                  }
                  if (event.pointerId !== d.id || (!d.moved && Math.abs(event.clientY - d.y0) < 6)) {
                    return
                  }
                  const t = tabAt(d.nav, event.clientY)
                  if (t && (!d.moved || t.i !== d.cur)) {
                    d.moved = true
                    d.cur = t.i
                    setScrub({ tab: t.i, top: t.top, book })
                    onAt(tabTargets[t.i]!)
                  }
                }}
                onPointerUp={(event) => {
                  const d = tabDrag.current
                  if (!d || event.pointerId !== d.id) {
                    return
                  }
                  tabDrag.current = null
                  tabHandled.current = event.timeStamp
                  if (d.moved || d.book !== book) {
                    setScrub(null)
                  } else {
                    goTo(tabTargets[d.start]!)
                  }
                }}
                onPointerCancel={() => {
                  tabDrag.current = null
                  setScrub(null)
                }}
              >
                {tabs.map((t, i) => (
                  <button
                    key={t.label}
                    type="button"
                    data-tab={i}
                    aria-label={t.aria}
                    aria-current={t.on ? 'true' : undefined}
                    className={`${styles.tab} ${t.on ? styles.tabOn : ''} ${scrub?.tab === i ? styles.tabScrub : ''}`}
                    // The pointer already handled it; a keyboard Enter or Space arrives only as this click.
                    onClick={(event) => event.timeStamp - tabHandled.current > 400 && goTo(tabTargets[i]!)}
                  >
                    {t.label}
                  </button>
                ))}
                {scrub && (
                  <span aria-hidden="true" className={styles.scrub} style={{ top: scrub.top }}>
                    {tabs[scrub.tab]!.label}
                  </span>
                )}
              </nav>
            )}
          </div>
          <div className={styles.controls} data-controls>
            {heading === 0 && (
              <>
                {/* Both go as the cover opens: the book takes focus, so the arrow keys turn on (or stop the tour) from there. */}
                <button className={styles.nextButton} type="button" onClick={() => {
                  pagesRef.current?.focus({ preventScroll: true })
                  step(1)
                }}>Open the album →</button>
                {!paused && !reduced && (
                  <button type="button" onClick={() => {
                    pagesRef.current?.focus({ preventScroll: true })
                    setTour(true)
                  }}>▷ Play tour</button>
                )}
              </>
            )}
            {!closed && (
              <>
                <button type="button" className={single ? styles.roundButton : undefined} onClick={() => step(-1)}>
                  ◀ <span>Previous</span>
                </button>
                <FindPage entries={entries} onPick={goTo} jump />
              </>
            )}
            {/* At the back cover: back a page, or start again from the front. */}
            {heading === last && (
              <button
                type="button"
                onClick={() => {
                  // The button goes as the cover opens: the book takes focus, so the arrow keys still turn.
                  pagesRef.current?.focus({ preventScroll: true })
                  step(-1)
                }}
              >
                ◀ Reopen
              </button>
            )}
            <span aria-live="polite" className="visually-hidden">{position}</span>
            {!closed && (
              <button type="button" className={single ? styles.roundButton : styles.nextButton} onClick={() => step(1)}>
                <span>Next</span> ▶
              </button>
            )}
            {heading === last && (
              <button type="button" className={styles.nextButton} onClick={startAgain}>
                ↺ <span>Start again</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// Capture throws if the pointer is already gone (lifted before the drag began); the drag still works without it.
function capture(el: Element, pointerId: number) {
  try {
    el.setPointerCapture?.(pointerId)
  } catch {
    // Nothing to capture.
  }
}
