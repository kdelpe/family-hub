import { useRef } from 'react'
import { Link } from 'react-router'

import {
  type ContactMethod,
  type DirectoryEntry,
  isRequestable,
  kindOf,
  kindWords,
  platformLabel,
  type RequestKind,
  requestKinds,
} from '../../api/contacts'
import { Picture } from '../../components/Picture/Picture'
import { AskButton } from '../../components/AskButton/AskButton'
import { BrandLogo, hasBrandLogo } from '../../components/BrandLogo/BrandLogo'
import { CheckPill } from '../../components/CheckPill/CheckPill'
import { LogoMark } from '../../components/Logo/Logo'
import { PhotoFade } from '../../components/PhotoFade/PhotoFade'
import { mailtoLink } from '../../lib/email'
import { useNarrow } from '../../lib/useNarrow'
import { familyName } from '../../lib/familySides'
import { fullName, initials } from '../../lib/names'
import { type Book, type BookPage, letterOf, nameOf, pageNumber, pageTints } from './bookPages'
import styles from './Members.module.css'

const flourish = (where: string) => (
  <svg aria-hidden="true" width="34" height="34" viewBox="0 0 34 34" className={`${styles.flourish} ${where}`}>
    <path d="M3 31 V12 C3 6 6 3 12 3 H31 M9 31 V15 C9 11 11 9 15 9 H31" />
    <circle cx="15" cy="15" r="2.2" />
  </svg>
)

const envelope = (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" className={styles.linkIcon}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M3 7l9 6 9-6" />
  </svg>
)

const linkIcon = (
  <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" className={styles.linkIcon}>
    <path d="M10 14 L14 10 M8.5 16.5 L6.8 18.2 A3.5 3.5 0 0 1 1.8 13.2 L5 10 A3.5 3.5 0 0 1 10 10 M15.5 7.5 L17.2 5.8 A3.5 3.5 0 0 1 22.2 10.8 L19 14 A3.5 3.5 0 0 1 14 14" />
  </svg>
)


const inSentence: Record<RequestKind, string> = { phone: 'phone number', whatsapp: 'WhatsApp' }

// "Phone number and WhatsApp"
const onRequestWords = (kinds: RequestKind[]) => {
  const words = kinds.map((k) => inSentence[k])
  const list = words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : (words[0] ?? '')
  return list.charAt(0).toUpperCase() + list.slice(1)
}

type Props = {
  book: Book
  index: number
  // Which corner the big letter sits in: the outer one.
  outer: 'left' | 'right'
  viewerId: string | null
  paused: boolean
  goTo: (index: number) => void
}

// The book's paper pages, as opposed to its covers and endpapers.
const paper = new Set<BookPage['kind']>(['welcome', 'contents', 'person', 'divider', 'memorial', 'notes'])

export function PageContent({ book, index, outer, viewerId, paused, goTo }: Props) {
  const page = book.pages[index]!
  const number = pageNumber(book, index)
  const person = nameOf(page)
  return (
    <>
      {paper.has(page.kind) && (
        <span
          aria-hidden="true"
          className={`${styles.sheet} ${page.kind === 'memorial' ? styles.sheetMemorial : page.kind === 'divider' ? styles.sheetDivider : ''}`}
          style={page.kind === 'divider' ? undefined : { background: `var(--book-page-${(((index - book.welcome) % pageTints) + pageTints) % pageTints + 1})` }}
        />
      )}
      {person && (
        <span aria-hidden="true" className={`${styles.cornerLetter} ${outer === 'left' ? styles.atLeft : styles.atRight}`}>
          {letterOf(person.first_name)}
        </span>
      )}
      {number && <span className={styles.pageNumber}>{number}</span>}
      <Body page={page} book={book} viewerId={viewerId} paused={paused} goTo={goTo} />
    </>
  )
}

function Body({ page, book, viewerId, paused, goTo }: { page: BookPage } & Omit<Props, 'index' | 'outer'>) {
  switch (page.kind) {
    case 'person':
      return <PersonPage entry={page.living.entry} relation={page.living.entry.id === viewerId ? 'You' : page.living.relation} paused={paused} />
    case 'memorial': {
      const { person, relation } = page.remembered
      return (
        <div className={styles.memorialPage}>
          <Head person={person} relation={relation} paused={paused} remembered />
          <div className={styles.memorialLinks}>
            <Link to={`/people/${person.id}`}>
              Open profile <span className="visually-hidden">of {fullName(person)}</span>›
            </Link>
          </div>
          <span className={styles.inMemory}>
            <svg aria-hidden="true" width="12" height="14" viewBox="0 0 10 12">
              <path d="M5 11 C1 8 1 3 5 1 C9 3 9 8 5 11 Z" />
            </svg>
            In loving memory
          </span>
          {person.bio_excerpt && <p className={styles.remembered}>“{person.bio_excerpt}”</p>}
        </div>
      )
    }
    case 'cover':
      return (
        <div className={styles.cover}>
          <span aria-hidden="true" className={styles.hinge} />
          <span aria-hidden="true" className={styles.border} />
          <span aria-hidden="true" className={styles.borderInner} />
          {flourish(styles.topLeft!)}
          {flourish(styles.topRight!)}
          {flourish(styles.bottomLeft!)}
          {flourish(styles.bottomRight!)}
          <div className={styles.coverWords}>
            <LogoMark size={120} className={styles.gold!} />
            <span className={styles.coverTitle}>{familyName}</span>
            <span aria-hidden="true" className={styles.coverRule}>
              <span />
              <span className={styles.diamond} />
              <span />
            </span>
            <span className={styles.coverLabel}>Family members</span>
            <span lang="ht" className={styles.motto}>
              Lakay se lakay
            </span>
          </div>
          <span aria-hidden="true" className={styles.sheen} />
        </div>
      )
    case 'back':
      return (
        <div className={`${styles.cover} ${styles.backCover}`}>
          <span aria-hidden="true" className={styles.hingeBack} />
          <span aria-hidden="true" className={styles.borderBack} />
          <LogoMark size={64} className={styles.goldSoft!} />
        </div>
      )
    case 'endpaperFront':
      return (
        <div className={styles.endpaper}>
          <div className={styles.bookplate}>
            <LogoMark size={70} className={styles.accentMark!} />
            <span className={styles.kicker}>This book belongs to</span>
            <span className={styles.bookplateName}>{`The ${familyName} Family`}</span>
          </div>
        </div>
      )
    case 'endpaperBack':
      return (
        <div className={styles.endpaper}>
          <div className={styles.proverb}>
            <span className={styles.proverbKreyol}>Sa w plante, se li w rekòlte.</span>
            <span className={styles.proverbEnglish}>What you plant is what you harvest.</span>
          </div>
        </div>
      )
    case 'welcome':
      return <WelcomePage />
    case 'contents': {
      return (
        <div className={styles.textPage}>
          <h2 className={styles.contentsTitle}>Inside</h2>
          <div className={styles.toc}>
            <Entry title="Welcome" page={pageNumber(book, book.welcome)!} onGo={() => goTo(book.welcome)} />
            {book.living.length > 0 && (
              <Entry title="Members, A to Z" page={pageNumber(book, book.membersStart)!} onGo={() => goTo(book.membersStart)} />
            )}
            <Entry title="In Memory" page={pageNumber(book, book.memoryStart)!} onGo={() => goTo(book.memoryStart)} />
          </div>
        </div>
      )
    }
    case 'divider':
      return (
        <div className={styles.divider}>
          <svg aria-hidden="true" width="150" height="60" viewBox="0 0 150 60" className={styles.branch}>
            <path d="M10 40 C50 26 100 26 140 40" className={styles.stem} />
            <g>
              <path d="M35 33 C30 22 38 16 42 20 C44 26 40 31 35 33 Z" />
              <path d="M55 29 C52 17 61 12 64 17 C65 23 60 28 55 29 Z" />
              <path d="M95 29 C98 17 89 12 86 17 C85 23 90 28 95 29 Z" />
              <path d="M115 33 C120 22 112 16 108 20 C106 26 110 31 115 33 Z" />
              <path d="M45 36 C40 46 48 51 52 47 C53 42 50 38 45 36 Z" opacity=".7" />
              <path d="M105 36 C110 46 102 51 98 47 C97 42 100 38 105 36 Z" opacity=".7" />
            </g>
            <circle cx="75" cy="27" r="4" className={styles.berry} />
          </svg>
          <h2 className={styles.dividerTitle}>In Memory</h2>
          <p className={styles.dividerText}>
            Those who came before us. Their pages hold what we remember. Open a profile to see their place in the tree,
            or share a memory of your own.
          </p>
          <span className={styles.kicker}>{book.remembered.length} remembered</span>
        </div>
      )
    case 'notes':
      return (
        <div className={styles.notesPage}>
          <LogoMark size={56} className={styles.faintMark!} />
          <span className={styles.notesTitle}>Notes</span>
        </div>
      )
    case 'empty':
      return null
  }
}

// The same breakpoint as the book's own one-page layout (Members), so the words match how it turns.
function WelcomePage() {
  const phone = useNarrow()
  return (
    <div className={`${styles.textPage} ${styles.welcomePage}`}>
      <span className={styles.kicker}>Welcome</span>
      <h2 className={styles.welcomeTitle}>Everyone in our family, in one book</h2>
      <ol className={styles.steps}>
        <Step title="Turn the pages">
          {phone ? 'Swipe a page, or tap a letter along the top.' : 'Click or drag a page to turn it, or tap or slide along the tabs on the edge.'}
        </Step>
        <Step title="Say hello">Email and social accounts appear when someone chooses to share them.</Step>
        <Step title="Ask for the rest">Phone numbers and WhatsApp are never printed here. Ask, and they decide.</Step>
      </ol>
    </div>
  )
}

function Step({ title, children }: { title: string; children: string }) {
  return (
    <li className={styles.step}>
      <span className={styles.stepTitle}>{title}</span>
      <span className={styles.stepText}>{children}</span>
    </li>
  )
}

function Entry({ title, page, onGo }: { title: string; page: string; onGo: () => void }) {
  return (
    <div className={styles.entry}>
      <button type="button" className={styles.entryButton} onClick={onGo}>
        <span className={styles.entryTitle}>{title}</span>
        <span aria-hidden="true" className={styles.leader} />
        <span className={styles.entryPage}>
          <span className="visually-hidden">, page</span> {page}
        </span>
      </button>
    </div>
  )
}

function Head({
  person,
  relation,
  paused,
  remembered = false,
}: {
  person: { first_name: string; last_name: string | null; nickname: string | null; avatar_media_id?: string | null }
  relation: string | null
  paused: boolean
  remembered?: boolean
}) {
  return (
    <div className={styles.head}>
      <Picture
        mediaID={person.avatar_media_id}
        initials={initials(person)}
        className={`${styles.portrait} ${remembered ? styles.sepia : ''}`}
        placeholder={<PhotoFade person={person} paused={paused} />}
      />
      <h2 className={styles.name}>{fullName(person)}</h2>
      {person.nickname && <span className={styles.nickname}>“{person.nickname}”</span>}
      {relation && <span className={styles.relation}>{relation}</span>}
    </div>
  )
}

// focusRef: a place for focus to land when a control inside goes away (a request already answered).
function Section({ label, children, focusRef }: { label: string; children: React.ReactNode; focusRef?: React.Ref<HTMLDivElement> }) {
  return (
    <div ref={focusRef} tabIndex={focusRef ? -1 : undefined} className={styles.section}>
      <span className={styles.sectionLabel}>{label}</span>
      <div className={styles.sectionBody}>{children}</div>
    </div>
  )
}

function PersonPage({ entry, relation, paused }: { entry: DirectoryEntry; relation: string | null; paused: boolean }) {
  const askSection = useRef<HTMLDivElement>(null)
  const rows = entry.contacts.filter((c): c is ContactMethod => !isRequestable(c))
  const family = rows.filter((c) => c.visibility === 'family')
  const emails = family.filter((c) => c.kind === 'email')
  const socials = family.filter((c) => c.kind === 'social' || c.kind === 'other')
  // The values stay on the profile: the book never prints them (design-notes §4.3).
  const sharedWithYou = requestKinds.filter((k) => rows.some((c) => c.shared_with_you && kindOf(c) === k))
  // An admin, or you on your own page, gets these rows in full and can't ask, so only learns what's there to ask for.
  const onRequest = requestKinds.filter((k) => rows.some((c) => c.visibility === 'on_request' && !c.shared_with_you && kindOf(c) === k))
  const asks = entry.contacts.filter(isRequestable).sort((a, b) => requestKinds.indexOf(a.kind) - requestKinds.indexOf(b.kind))
  const shown = emails.length + socials.length + sharedWithYou.length + onRequest.length + asks.length > 0

  return (
    <div className={styles.personPage}>
      <Head person={entry} relation={relation} paused={paused} />
      <Link to={`/people/${entry.id}`} className={styles.openProfile}>
        Open profile <span className="visually-hidden">of {fullName(entry)}</span>›
      </Link>
      <div aria-hidden="true" className={styles.rule} />
      <div className={styles.reach}>
        {/* No labels or Email button: the address is the link, and the platforms' logos say where they lead (owner, 2026-12-19). */}
        {emails.length + socials.length > 0 && (
          <div className={styles.links}>
            {emails.map((c) => {
              const href = mailtoLink(c.value)
              return href ? (
                <a key={c.id} href={href} aria-label={`Email ${entry.first_name} at ${c.value}`} className={styles.emailLink}>
                  {envelope}
                  {c.value}
                </a>
              ) : (
                <span key={c.id} className={styles.emailLink}>
                  {envelope}
                  {c.value}
                </span>
              )
            })}
            {socials.map((c) => {
              // The platform's name, so a label like "Old account" never hides where the link goes.
              const platformName = c.kind === 'other' || c.platform === 'other' ? (c.label ?? 'Other') : platformLabel(c.platform)
              if (c.href && hasBrandLogo(c.platform)) {
                return (
                  <a
                    key={c.id}
                    href={c.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${entry.first_name} on ${platformName}`}
                    title={platformName}
                    className={`pill tap ${styles.socialLogo}`}
                  >
                    <BrandLogo platform={c.platform!} size={22} />
                  </a>
                )
              }
              // A value the server won't link (an "Other" account) still shows, as text.
              const label = c.href ? platformName : `${platformName}: ${c.value}`
              return c.href ? (
                <a key={c.id} href={c.href} target="_blank" rel="noopener noreferrer" aria-label={`${entry.first_name} on ${label}`} className={`pill tap ${styles.social}`}>
                  {linkIcon}
                  {label}
                </a>
              ) : (
                <span key={c.id} className={styles.social}>
                  {linkIcon}
                  {label}
                </span>
              )
            })}
          </div>
        )}
        {(asks.length > 0 || sharedWithYou.length > 0 || onRequest.length > 0) && (
          <Section label="Ask to share" focusRef={askSection}>
            {sharedWithYou.map((k) => (
              <CheckPill key={k} size="small" to={`/people/${entry.id}`}>
                {kindWords[k]} shared with you
              </CheckPill>
            ))}
            {asks.map((c) => (
              <AskButton
                key={c.kind}
                personId={entry.id}
                firstName={entry.first_name}
                kind={c.kind}
                asked={c.my_request_status === 'requested'}
                size="small"
                returnFocus={askSection}
              />
            ))}
            {onRequest.length > 0 && <span className={styles.onRequest}>{onRequestWords(onRequest)} on request</span>}
          </Section>
        )}
        {!entry.has_account && !shown && (
          <div className={styles.notOnHub}>Not on the hub yet, so there’s nothing to share here.</div>
        )}
      </div>
    </div>
  )
}
