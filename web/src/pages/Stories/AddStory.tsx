import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { memo, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'

import { onSessionEnded, sameSession, sessionGeneration } from '../../api/auth'
import { ApiError } from '../../api/client'
import { createStory, publishedStoriesQuery, type Story, type StoryFields, type StoryPerson, storyKeys, storyQuery, updateStory } from '../../api/stories'
import { treeQuery, type TreePerson } from '../../api/tree'
import { type DateDraft, dateDraft, dateOf, emptyDate } from '../../components/DateWithPrecision/dateDraft'
import { DateWithPrecision } from '../../components/DateWithPrecision/DateWithPrecision'
import { MenuIcon } from '../../components/MenuIcon/MenuIcon'
import { errorMessage, refusedMessage } from '../../lib/errorMessage'
import { fullName, nameMatches } from '../../lib/names'
import { useRelations } from '../../lib/useRelations'
import { useSignedIn } from '../../lib/useSignedIn'
import styles from './AddStory.module.css'
import { Portrait } from './Portrait'
import { byChapter, flatLine, parseTranscript, seconds, transcriptRows, timestamp, topicOrder, transcriptText, yourRelation } from './storyText'

const collator = new Intl.Collator()
const noPeople: StoryPerson[] = []
const noTopics: string[] = []
// Each chapter row's own key, so removing one doesn't hand its focus to the next.
let nextChapter = 0
const chapterRow = (at = '', title = '') => ({ key: nextChapter++, at, title })
const steps = ['Storyteller', 'Details', 'Transcript', 'Share'] as const
const languages: { id: NonNullable<Story['language']>; label: string }[] = [
  { id: 'ht', label: 'Haitian Creole' },
  { id: 'fr', label: 'French' },
  { id: 'en', label: 'English' },
  { id: 'mixed', label: 'A mix' },
]

type Line = { at: number; text: string }

type Change = Partial<Form> | ((f: Form) => Partial<Form>)

type Form = {
  tellerId: string | null
  title: string
  place: string
  when: DateDraft
  summary: string
  topics: string[]
  personIds: string[]
  otherPeople: string[]
  language: Story['language']
  text: string
  chapters: { key: number; at: string; title: string }[]
  consent: boolean
  publish: boolean
}

const blank: Form = {
  tellerId: null,
  title: '',
  place: '',
  when: emptyDate('month'),
  summary: '',
  topics: [],
  personIds: [],
  otherPeople: [],
  language: null,
  text: '',
  chapters: [],
  consent: false,
  publish: true,
}

function formFrom(story: Story): Form {
  return {
    tellerId: story.teller?.id ?? null,
    title: story.title,
    place: story.place ?? '',
    when: dateDraft(story.recorded_on, story.recorded_on_precision, 'month'),
    summary: story.summary ?? '',
    topics: story.topics,
    personIds: story.people.map((p) => p.id),
    otherPeople: story.other_people,
    language: story.language,
    text: transcriptText(story.transcript ?? []),
    chapters: (story.chapters ?? []).map((c) => chapterRow(timestamp(c.at), c.title)),
    consent: story.consent_confirmed,
    publish: story.status === 'published',
  }
}

// The chapter rows as saved, sorted, and the first row half filled in (-1 when none is).
function chaptersOf(chapters: Form['chapters']) {
  const filled = chapters.filter((c) => c.at.trim() !== '' || c.title.trim() !== '')
  const rows = filled.map((c) => ({ at: seconds(c.at), title: c.title.trim() }))
  const bad = rows.findIndex((c) => c.at === null || c.title === '')
  const valid = rows.filter((c): c is { at: number; title: string } => c.at !== null && c.title !== '').sort((a, b) => a.at - b.at)
  return { valid, bad: bad < 0 ? -1 : chapters.indexOf(filled[bad]!) }
}

// The transcript to save, keeping the line breaks the box shows as spaces. Left as it was, it goes back exactly as
// stored. Edited, a row with an original's time and words takes that original's text first; then a retimed row takes
// the next original left with its words, in order, so repeated lines keep theirs and one never borrows another's.
export function transcriptFor(form: Pick<Form, 'text'>, story: Story | undefined): Line[] {
  const original = story?.transcript ?? []
  if (story && form.text === transcriptText(original)) {
    return original
  }
  const queue = (key: (l: Line, flat: string) => string) => {
    const byKey = new Map<string, number[]>()
    original.forEach((l, i) => {
      const k = key(l, flatLine(l.text))
      byKey.set(k, [...(byKey.get(k) ?? []), i])
    })
    return byKey
  }
  const sameTime = queue((l, flat) => `${l.at} ${flat}`)
  const sameWords = queue((_, flat) => flat)
  const used = new Set<number>()
  const take = (list: number[] | undefined) => {
    while (list?.length) {
      const i = list.shift()!
      if (!used.has(i)) {
        used.add(i)
        return original[i]!.text
      }
    }
    return null
  }
  const rows = parseTranscript(form.text)
  const exact = rows.map((row) => take(sameTime.get(`${row.at} ${row.text}`)))
  return rows.map((row, k) => ({ ...row, text: exact[k] ?? take(sameWords.get(row.text)) ?? row.text }))
}

// What stops it saving, with the step to fix it on; null when it can be saved.
// sharing: it will be shared once saved. tellerGone: it was shared, and its storyteller has since left the tree.
function problemWith(form: Form, story: Story | undefined, sharing: boolean, tellerGone: boolean): { step: number; text: string } | null {
  if (form.title.trim() === '') {
    return { step: 1, text: 'Give the story a title on Details.' }
  }
  if (dateOf(form.when) === 'invalid') {
    return { step: 1, text: 'Finish the date it was recorded on Details, or clear it.' }
  }
  // The server's limits, counted as it counts them, in characters rather than UTF-16 units.
  const chars = (s: string) => [...s].length
  const long = transcriptRows(form.text).findIndex((l) => chars(parseTranscript(l)[0]?.text ?? '') > 5000)
  if (long >= 0) {
    return { step: 2, text: `Line ${long + 1} of the transcript is over 5,000 characters. Break it into shorter lines on Transcript.` }
  }
  // Counted as it will be sent, with any breaks a line keeps.
  const lines = transcriptFor(form, story)
  if (lines.reduce((n, l) => n + chars(l.text), 0) > 300000) {
    return { step: 2, text: 'The transcript is over 300,000 characters. Split it into two stories.' }
  }
  if (lines.length > 10000) {
    return { step: 2, text: 'The transcript is over 10,000 lines. Split it into two stories.' }
  }
  const { valid, bad } = chaptersOf(form.chapters)
  if (bad >= 0) {
    return { step: 2, text: `Give chapter ${bad + 1} a time like 8:15 and a title on Transcript, or remove it.` }
  }
  if (valid.length > 200) {
    return { step: 2, text: 'A story can have up to 200 chapters. Remove some on Transcript.' }
  }
  if (form.topics.length > 20) {
    return { step: 1, text: 'A story can have up to 20 topics. Turn some off on Details.' }
  }
  if (form.personIds.length > 100 || form.otherPeople.length > 100) {
    return { step: 1, text: 'A story can name up to 100 people from the tree and 100 more. Remove some on Details.' }
  }
  if (new Set(valid.map((c) => c.at)).size < valid.length) {
    return { step: 2, text: 'Two chapters start at the same time. Give each its own time on Transcript.' }
  }
  // A shared story whose storyteller has left the tree can still be corrected.
  if (sharing && !tellerGone && form.tellerId === null) {
    return { step: 0, text: 'Pick who is telling it on Storyteller before sharing it.' }
  }
  if (sharing && !form.consent) {
    return { step: 3, text: 'A shared story needs its storyteller’s agreement. Tick the box on Share, or save it as a draft there.' }
  }
  return null
}

function fieldsOf(form: Form): StoryFields {
  const date = dateOf(form.when)
  const recorded = date === 'invalid' ? null : date
  return {
    title: form.title.trim(),
    teller_id: form.tellerId,
    consent_confirmed: form.consent,
    recorded_on: recorded,
    recorded_on_precision: recorded ? form.when.precision : null,
    place: form.place.trim() || null,
    summary: form.summary.trim() || null,
    language: form.language,
    chapters: chaptersOf(form.chapters).valid,
    transcript: parseTranscript(form.text),
    topics: form.topics,
    person_ids: form.personIds,
    other_people: form.otherPeople,
  }
}

// Add a story (design-notes §4.7b, layout "One sheet"): admins only until members can contribute. /stories/:id/edit
// reopens a story, a draft's Continue editing, at its first step.
export function AddStory() {
  const { id } = useParams()
  const location = useLocation()
  const { user } = useSignedIn()
  // Read afresh, not from the cache, so a stale copy doesn't undo someone else's changes; once open, the guide holds
  // what's typed, so the read isn't repeated under it.
  const story = useQuery({ ...storyQuery(id ?? ''), enabled: id !== undefined && user?.role === 'admin', refetchOnMount: 'always', refetchOnWindowFocus: false })
  const [opened, setOpened] = useState<Story | null>(null)
  // The route keeps this page mounted between stories, so what was opened for another goes.
  const [openedFor, setOpenedFor] = useState(id)
  if (openedFor !== id) {
    setOpenedFor(id)
    setOpened(null)
  }
  if (story.status === 'success' && !story.isFetching && story.isFetchedAfterMount && opened?.id !== story.data.id) {
    setOpened(story.data)
  }

  let content
  if (user && user.role !== 'admin') {
    content = <p className={styles.muted}>Only admins can add stories for now.</p>
  } else if (id === undefined) {
    // Keyed by the visit, so Add another story starts afresh.
    content = <Guide key={location.key} />
  } else if (opened) {
    content = <Guide key={opened.id} story={opened} />
  } else if (story.isError) {
    content =
      story.error instanceof ApiError && story.error.status === 404 ? (
        <p className={styles.muted}>This story isn’t here. It may have been removed.</p>
      ) : (
        <p role="alert">{errorMessage(story.error)}</p>
      )
  } else {
    content = <p className={styles.muted}>Loading…</p>
  }

  return (
    <main className={styles.page}>
      <title>{`${id ? 'Edit story' : 'Add a story'} — Pluviose Family Hub`}</title>
      <Link to="/stories" className={styles.back}>
        ‹ Stories
      </Link>
      <div className={styles.head}>
        <h1>{id ? 'Edit story' : 'Add a story'}</h1>
        <p>Someone telling a family story, in their own words. You can save a draft at any step.</p>
      </div>
      {content}
    </main>
  )
}

function Guide({ story }: { story?: Story }) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<Form>(() => (story ? formFrom(story) : blank))
  const [step, setStep] = useState(0)
  const [savedId, setSavedId] = useState<string | null>(story?.id ?? null)
  // The fields as last saved. A change sends only what differs: a teller or tagged person since removed from the tree
  // reads as missing, and a transcript line holding breaks reads as one line, so resending them would lose them.
  const [initial] = useState(() => (story ? { ...fieldsOf(formFrom(story)), transcript: story.transcript ?? [] } : null))
  const saved = useRef<StoryFields | null>(initial)
  // Status goes only when it changes, so a save neither undoes another admin's publish nor reads as hiding it.
  const savedStatus = useRef<Story['status']>(story?.status ?? 'draft')
  // The revision this guide's copy is of: a save made against it is refused once someone else has changed the story.
  const revision = useRef<number | null>(story?.revision ?? null)
  const [done, setDone] = useState<Story | null>(null)
  const [tried, setTried] = useState<string | null>(null)
  const sheet = useRef<HTMLElement>(null)
  const moved = useRef(false)
  const doneHeading = useRef<HTMLHeadingElement>(null)
  // Focus follows the step, so Tab goes on into its fields rather than from the footer.
  useEffect(() => {
    if (moved.current) {
      sheet.current?.focus({ preventScroll: true })
    }
  }, [step])
  useEffect(() => {
    if (done) {
      doneHeading.current?.focus()
    }
  }, [done])
  const set = (change: Change) => {
    setTried(null)
    save.reset()
    setForm((f) => ({ ...f, ...(typeof change === 'function' ? change(f) : change) }))
  }
  const go = (to: number) => {
    moved.current = true
    setStep(to)
    setTried(null)
    save.reset()
    sheet.current?.scrollIntoView({ block: 'start' })
  }

  const save = useMutation({
    mutationFn: async (status?: Story['status']) => {
      const fields = fieldsOf(form)
      fields.transcript = transcriptFor(form, story)
      if (savedId && saved.current) {
        const was = saved.current
        const changed: Partial<StoryFields> = Object.fromEntries(Object.entries(fields).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was[k as keyof StoryFields])))
        // The server takes the date and its precision together.
        if ('recorded_on' in changed || 'recorded_on_precision' in changed) {
          Object.assign(changed, { recorded_on: fields.recorded_on, recorded_on_precision: fields.recorded_on_precision })
        }
        // Consent goes when changed, and with a new storyteller, who needs it confirmed again; left out otherwise, so a
        // storyteller hiding it meanwhile isn't undone.
        if ('teller_id' in changed) {
          changed.consent_confirmed = fields.consent_confirmed
        }
        const updated = await updateStory(savedId, {
          ...changed,
          ...(status && status !== savedStatus.current && { status }),
          ...(revision.current !== null && { if_revision: revision.current }),
        })
        saved.current = fields
        savedStatus.current = updated.status
        revision.current = updated.revision
        return updated
      }
      const since = sessionGeneration()
      const created = await createStory(fields)
      // Saved once, it's changed from then on, even if publishing it fails.
      setSavedId(created.id)
      saved.current = fields
      revision.current = created.revision
      // Signed out meanwhile, it isn't published under whoever signs in next.
      if (status !== 'published' || !sameSession(since)) {
        return created
      }
      const published = await updateStory(created.id, { status, if_revision: created.revision })
      savedStatus.current = published.status
      revision.current = published.revision
      return published
    },
    onMutate: sessionGeneration,
    onSuccess: (story, _, since) => {
      if (!sameSession(since)) {
        return
      }
      queryClient.setQueryData(storyKeys.one(story.id), story)
      setDone(story)
    },
    onError: onSessionEnded(queryClient),
    // Even a failed publish may have saved a draft first. The story just stored needn't be read again.
    onSettled: (story) => {
      const one = story && storyKeys.one(story.id)
      void queryClient.invalidateQueries({ queryKey: storyKeys.all, predicate: (q) => !one || JSON.stringify(q.queryKey) !== JSON.stringify(one) })
    },
  })
  const trySave = (status?: Story['status']) => {
    const problem = problemWith(form, story, (status ?? story?.status) === 'published', story?.status === 'published' && !story.teller)
    if (problem) {
      go(problem.step)
      setTried(problem.text)
      return
    }
    save.mutate(status)
  }

  const { data: tree } = useQuery({ ...treeQuery, staleTime: 60_000 })
  const tellerPerson = tree?.persons.find((p) => p.id === form.tellerId) ?? (story?.teller?.id === form.tellerId ? story?.teller : undefined)
  const first = tellerPerson?.first_name ?? null

  if (done) {
    const shared = done.status === 'published'
    return (
      <section className={styles.sheet}>
        <div className={styles.done}>
          <span className={styles.tick} aria-hidden="true">
            ✓
          </span>
          {/* Takes the focus from the button that saved it, which is gone. */}
          <h2 ref={doneHeading} tabIndex={-1}>
            {shared ? 'Shared with the family' : 'Saved as a draft'}
          </h2>
          <p role="status">
            {shared
              ? `“${done.title}” is on Stories now. Everyone signed in can read it; the video joins it once uploads arrive.`
              : `Only you${first ? `, ${first}` : ''} and the admins can see “${done.title}”. Open it from Your drafts on Stories to carry on.`}
          </p>
          <div className={styles.doneActions}>
            <Link to={`/stories/${done.id}`} className={`pill ${styles.primary}`}>
              View the story
            </Link>
            <Link to="/stories/new" className={`pill ${styles.secondary}`}>
              Add another story
            </Link>
          </div>
        </div>
      </section>
    )
  }

  // A shared story's changes save as they are, rather than taking it back to a draft.
  const wasShared = story?.status === 'published'
  return (
    <>
      {/* Inert while saving: what's typed meanwhile would be lost when the finish screen replaces it. */}
      <ol inert={save.isPending} className={styles.steps} aria-label="Steps">
        {steps.map((label, i) => (
          <li key={label}>
            <button type="button" aria-current={i === step ? 'step' : undefined} onClick={() => go(i)} className={i < step ? styles.stepDone : undefined}>
              <i aria-hidden="true">{i < step ? '✓' : i + 1}</i>
              {label}
            </button>
          </li>
        ))}
      </ol>
      <section ref={sheet} tabIndex={-1} aria-label={steps[step]} className={styles.sheet}>
        {tried && <p role="alert">{tried}</p>}
        <div inert={save.isPending} className={styles.stepBody}>
          {/* Picking the one picked again clears it. */}
          {step === 0 && <StorytellerStep tellerId={form.tellerId} onPick={(id) => set((f) => ({ tellerId: f.tellerId === id ? null : id, consent: false }))} />}
          {step === 1 && <DetailsStep form={form} set={set} known={story?.people ?? noPeople} storyTopics={story?.topics ?? noTopics} />}
          {step === 2 && <TranscriptStep form={form} set={set} />}
          {step === 3 && <ShareStep form={form} set={set} first={first} shared={wasShared} />}
        </div>
        {save.isError && (
          <p role="alert">
            {save.error instanceof ApiError && save.error.status === 409
              ? 'Someone has changed this story since you opened it. Copy anything you want to keep, then reload the page to see their changes.'
              : refusedMessage(save.error)}
          </p>
        )}
        <div className={styles.foot}>
          <button type="button" disabled={step === 0 || save.isPending} onClick={() => go(step - 1)} className={styles.quiet}>
            ‹ Back
          </button>
          <div className={styles.footRight}>
            {step < 3 && (
              <button
                type="button"
                disabled={save.isPending}
                onClick={() => trySave(wasShared ? undefined : 'draft')}
                className={`pill ${styles.secondary}`}
              >
                {wasShared ? 'Save changes' : 'Save as draft'}
              </button>
            )}
            {step === 3 && wasShared ? (
              // A shared story's changes save as they are: no choice here to take it back to a draft.
              <button type="button" disabled={save.isPending} onClick={() => trySave()} className={`pill ${styles.primary}`}>
                {save.isPending ? 'Saving…' : 'Save changes'}
              </button>
            ) : step < 3 ? (
              <button type="button" disabled={save.isPending} onClick={() => go(step + 1)} className={`pill ${styles.primary}`}>
                Continue
              </button>
            ) : (
              <button
                type="button"
                disabled={save.isPending || (form.publish && !form.consent)}
                onClick={() => trySave(form.publish ? 'published' : 'draft')}
                className={`pill ${styles.primary}`}
              >
                {save.isPending ? 'Saving…' : form.publish ? 'Publish story' : 'Save draft'}
              </button>
            )}
          </div>
        </div>
      </section>
    </>
  )
}

function StorytellerStep({ tellerId, onPick }: { tellerId: string | null; onPick: (id: string) => void }) {
  const [find, setFind] = useState('')
  const { user } = useSignedIn()
  const tree = useQuery({ ...treeQuery, staleTime: 60_000 })
  const told = useQuery({ ...publishedStoriesQuery, staleTime: 60_000 })
  const { relations } = useRelations(user?.person_id ?? null)
  const shown = useMemo(() => {
    const persons = tree.data?.persons ?? []
    if (find.trim()) {
      return persons.filter((p) => nameMatches(fullName(p), find)).slice(0, 12)
    }
    // Before a search: the one picked, then those who have told stories, then A–Z.
    const tellers = new Set((told.data ?? []).flatMap((s) => (s.teller ? [s.teller.id] : [])))
    const rank = (p: TreePerson) => (p.id === tellerId ? 0 : tellers.has(p.id) ? 1 : 2)
    return persons
      .map((p) => ({ p, rank: rank(p), name: fullName(p) }))
      .sort((a, b) => a.rank - b.rank || collator.compare(a.name, b.name))
      .slice(0, 9)
      .map(({ p }) => p)
  }, [tree.data, told.data, find, tellerId])

  return (
    <>
      <h2 className={styles.q}>Who is telling the story?</h2>
      <div className={styles.search}>
        <label htmlFor="as-find" className="visually-hidden">
          Find the storyteller
        </label>
        <MenuIcon name="search" className={styles.searchIcon} />
        <input
          id="as-find"
          type="search"
          autoComplete="off"
          placeholder="Find the storyteller in the family tree"
          value={find}
          onChange={(e) => setFind(e.target.value)}
          className={styles.searchInput}
        />
      </div>
      {tree.isPending ? (
        <p className={styles.muted}>Loading the tree…</p>
      ) : tree.isError ? (
        <p role="alert">{errorMessage(tree.error)}</p>
      ) : shown.length === 0 ? (
        <p className={styles.muted}>{find.trim() ? `No one in the tree matches “${find.trim()}”.` : 'No one is in the tree yet.'}</p>
      ) : (
        <div role="group" aria-label="Storyteller" className={styles.people}>
          {shown.map((p) => {
            const relation = relations?.get(p.id)
            return (
              <button key={p.id} type="button" aria-pressed={p.id === tellerId} onClick={() => onPick(p.id)} className={styles.person}>
                <Portrait person={p} small />
                <span>
                  <b>{fullName(p)}</b>
                  {relation && <small>{yourRelation(relation)}</small>}
                </span>
              </button>
            )
          })}
        </div>
      )}
      <p className={styles.note}>Not in the tree yet? Add them from a relative’s profile first. Your draft keeps everything else.</p>
    </>
  )
}

function DetailsStep({ form, set, known, storyTopics }: { form: Form; set: (change: Change) => void; known: StoryPerson[]; storyTopics: string[] }) {
  // The story's own topics stay offered once turned off, as there's nowhere to type one back.
  // The API compares topics ignoring case: a story's "work" is the Work pill, spelt as saved.
  const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase()
  const topics = [
    ...topicOrder.map((t) => storyTopics.find((s) => same(s, t)) ?? t),
    ...storyTopics.filter((s) => !topicOrder.some((t) => same(s, t))),
  ]
  return (
    <>
      <h2 className={styles.q}>About this story</h2>
      <div className={styles.field}>
        <label htmlFor="as-title">Title</label>
        <input id="as-title" value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={200} className={styles.input} />
      </div>
      <div className={styles.field}>
        <label htmlFor="as-place">
          Where was it recorded? <span className={styles.optional}>(optional)</span>
        </label>
        <input id="as-place" value={form.place} onChange={(e) => set({ place: e.target.value })} maxLength={200} className={styles.input} />
      </div>
      <DateWithPrecision
        id="as-when"
        legend={
          <>
            When was it recorded? <span className={styles.optional}>(optional)</span>
          </>
        }
        draft={form.when}
        onChange={(update) => set((f) => ({ when: update(f.when) }))}
      />
      <div className={styles.field}>
        <label htmlFor="as-summary">
          A short summary <span className={styles.optional}>(optional)</span>
        </label>
        <textarea id="as-summary" rows={3} value={form.summary} onChange={(e) => set({ summary: e.target.value })} maxLength={5000} className={styles.textarea} />
      </div>
      <div role="group" aria-labelledby="as-topics" className={styles.field}>
        <span id="as-topics" className={styles.label}>
          Topics
        </span>
        <div className={styles.pills}>
          {topics.map((t) => {
            const on = form.topics.some((x) => same(x, t))
            return (
              <button key={t} type="button" aria-pressed={on} onClick={() => set({ topics: on ? form.topics.filter((x) => !same(x, t)) : [...form.topics, t] })} className={styles.topic}>
                {t}
              </button>
            )
          })}
        </div>
      </div>
      <PeoplePicker form={form} set={set} known={known} />
    </>
  )
}

function PeoplePicker({ form, set, known }: { form: Form; set: (change: Change) => void; known: StoryPerson[] }) {
  const [find, setFind] = useState('')
  const tree = useQuery({ ...treeQuery, staleTime: 60_000 })
  // The story's own names stand in until the tree is read.
  const byId = useMemo(() => new Map<string, StoryPerson>([...known, ...(tree.data?.persons ?? [])].map((p) => [p.id, p])), [known, tree.data])
  const typed = find.trim()
  const personIds = form.personIds
  const lower = typed.toLocaleLowerCase()
  const { matches, inTree } = useMemo(() => {
    const persons = tree.data?.persons ?? []
    const exact = (p: StoryPerson) => fullName(p).toLocaleLowerCase() === lower
    const found = typed ? persons.filter((p) => !personIds.includes(p.id) && nameMatches(fullName(p), typed)) : []
    // Exact names first, so six suggestions never hide the one meant.
    return { matches: [...found.filter(exact), ...found.filter((p) => !exact(p))].slice(0, 6), inTree: persons.some(exact) }
  }, [tree.data, typed, lower, personIds])
  const add = (change: Partial<Form>) => {
    set(change)
    setFind('')
  }
  return (
    <div className={styles.field}>
      <label htmlFor="as-person">
        People in this story <span className={styles.optional}>(optional)</span>
      </label>
      {(form.personIds.length > 0 || form.otherPeople.length > 0) && (
        <ul className={styles.chips} aria-label="People in this story">
          {form.personIds.map((id) => {
            const name = byId.has(id) ? fullName(byId.get(id)!) : 'Someone in the tree'
            return (
              <li key={id} className={styles.chip}>
                {name}
                <button type="button" aria-label={`Remove ${name}`} onClick={() => set({ personIds: form.personIds.filter((x) => x !== id) })}>
                  ×
                </button>
              </li>
            )
          })}
          {form.otherPeople.map((name) => (
            <li key={name} className={`${styles.chip} ${styles.out}`}>
              {name} (not in the tree)
              <button type="button" aria-label={`Remove ${name}`} onClick={() => set({ otherPeople: form.otherPeople.filter((x) => x !== name) })}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        id="as-person"
        type="search"
        autoComplete="off"
        placeholder="Add someone: type their name"
        maxLength={200}
        value={find}
        onChange={(e) => setFind(e.target.value)}
        className={styles.input}
      />
      {typed && (
        <ul className={styles.matches} aria-label="Add to this story">
          {matches.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => add({ personIds: [...form.personIds, p.id] })}>
                {fullName(p)}
              </button>
            </li>
          ))}
          {/* Not offered until the tree is read, or for a name already in it or already added. */}
          {tree.data && !inTree && !form.otherPeople.some((name) => name.toLocaleLowerCase() === lower) && (
            <li>
              <button type="button" onClick={() => add({ otherPeople: [...form.otherPeople, typed] })} className={styles.out}>
                Add “{typed}” (not in the tree)
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}

function TranscriptStep({ form, set }: { form: Form; set: (change: Change) => void }) {
  const hintId = useId()
  // Long transcripts reparse after the keystroke, not during it. Sorted, as the server keeps them.
  const text = useDeferredValue(form.text)
  const lines = useMemo(() => parseTranscript(text).sort((a, b) => a.at - b.at), [text])
  const formChapters = form.chapters
  const chapters = useMemo(() => chaptersOf(formChapters).valid, [formChapters])
  return (
    <>
      <h2 className={styles.q}>What was said</h2>
      <p id={hintId} className={styles.hint}>
        Type or paste it, one line for each thing said. Start a line with its time in the video, like <b>8:15</b>, so it lines up when the video
        arrives; a line without one keeps the time before it.
      </p>
      <div role="group" aria-labelledby="as-lang" className={styles.field}>
        <span id="as-lang" className={styles.label}>
          Spoken in <span className={styles.optional}>(optional)</span>
        </span>
        <div className={styles.pills}>
          {languages.map((l) => (
            <button
              key={l.id}
              type="button"
              aria-pressed={form.language === l.id}
              onClick={() => set({ language: form.language === l.id ? null : l.id })}
              className={styles.topic}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.tGrid}>
        <div className={styles.field}>
          <label htmlFor="as-text">Transcript</label>
          <textarea id="as-text" aria-describedby={hintId} rows={12} value={form.text} onChange={(e) => set({ text: e.target.value })} className={styles.textarea} />
        </div>
        <div className={styles.preview} aria-label="As it will show" role="region" tabIndex={0}>
          <h3>As it will show · {lines.length === 1 ? '1 line' : `${lines.length} lines`}</h3>
          <Preview lines={lines} chapters={chapters} />
        </div>
      </div>
      <div className={styles.field}>
        <span className={styles.label}>
          Chapters <span className={styles.optional}>(optional)</span>
        </span>
        <small className={styles.small}>Where each part of the story starts.</small>
        {form.chapters.length > 0 && (
          <ol className={styles.chapters}>
            {form.chapters.map((c, i) => (
              <li key={c.key} className={styles.chRow}>
                <input
                  aria-label={`Chapter ${i + 1} starts at`}
                  placeholder="0:00"
                  value={c.at}
                  onChange={(e) => set({ chapters: form.chapters.map((x, j) => (j === i ? { ...x, at: e.target.value } : x)) })}
                  aria-invalid={c.at.trim() !== '' && seconds(c.at) === null}
                  className={styles.input}
                />
                <input
                  aria-label={`Chapter ${i + 1} title`}
                  value={c.title}
                  onChange={(e) => set({ chapters: form.chapters.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })}
                  maxLength={200}
                  className={styles.input}
                />
                <button type="button" aria-label={`Remove chapter ${i + 1}`} onClick={() => set({ chapters: form.chapters.filter((_, j) => j !== i) })}>
                  ×
                </button>
              </li>
            ))}
          </ol>
        )}
        <button type="button" onClick={() => set({ chapters: [...form.chapters, chapterRow()] })} className={styles.add}>
          + Add a chapter
        </button>
      </div>
    </>
  )
}

// Memoized, so typing elsewhere on the step doesn't redraw thousands of lines.
const Preview = memo(function Preview({ lines, chapters }: { lines: Line[]; chapters: { at: number; title: string }[] }) {
  if (lines.length === 0) {
    return <p className={styles.muted}>Nothing yet.</p>
  }
  // Grouped as the story page groups them, so it shows what that page will.
  return byChapter({ chapters, transcript: lines }).map((g) => (
    <div key={g.chapter}>
      {g.chapter >= 0 && <p className={styles.chTitle}>{chapters[g.chapter]!.title}</p>}
      {g.lines.map((l, j) => (
        <p key={j} className={styles.pline}>
          <span>{timestamp(l.at)}</span>
          <span>{l.text}</span>
        </p>
      ))}
    </div>
  ))
})

function ShareStep({ form, set, first, shared }: { form: Form; set: (change: Change) => void; first: string | null; shared: boolean }) {
  const them = first ?? 'its storyteller'
  return (
    <>
      <h2 className={styles.q}>Share it with the family</h2>
      <label className={form.consent ? `${styles.consent} ${styles.consentOn}` : styles.consent}>
        <input type="checkbox" checked={form.consent} onChange={(e) => set({ consent: e.target.checked })} />
        <span>
          <b>{first ?? 'The storyteller'} agreed to share this recording with the family.</b>
          <small>Ask before you publish. Stories can hold private memories, and {them} can hide it again at any time.</small>
        </span>
      </label>
      {shared ? (
        <p className={styles.note}>It’s shared with the family, and stays shared when you save these changes.</p>
      ) : (
        <div role="group" aria-label="How to save it" className={styles.choices}>
          {[
            { publish: false, title: 'Save as draft', hint: `Only you${first ? `, ${first}` : ''} and the admins can see it.` },
            { publish: true, title: 'Publish to the family', hint: 'Everyone signed in can read it on Stories.' },
          ].map((c) => (
            <button key={c.title} type="button" aria-pressed={form.publish === c.publish} onClick={() => set({ publish: c.publish })} className={styles.choice}>
              <b>{c.title}</b>
              <small>{c.hint}</small>
            </button>
          ))}
        </div>
      )}
      {shared && !form.consent && <p className={styles.warn}>A shared story needs this box ticked.</p>}
      {!shared && form.publish && !form.consent && <p className={styles.warn}>Tick the box above before publishing. You can still save a draft.</p>}
    </>
  )
}
