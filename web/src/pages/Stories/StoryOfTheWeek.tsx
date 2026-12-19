import { Link } from 'react-router'

import type { Story } from '../../api/stories'
import { fullNameAndNickname } from '../../lib/names'
import { useRelations } from '../../lib/useRelations'
import { useSignedIn } from '../../lib/useSignedIn'
import { Portrait } from './Portrait'
import { pick, recorded, yourRelation } from './storyText'
import styles from './StoryOfTheWeek.module.css'

const stills = [styles.v1, styles.v2, styles.v3, styles.v4, styles.v5, styles.v6]

// The featured story as a dark screen (look A); on Home its summary is set larger, with a way to the rest.
export function StoryOfTheWeek({
  story,
  onHome = false,
  className,
  still,
}: {
  story: Story
  onHome?: boolean
  className?: string
  still?: boolean
}) {
  const { user } = useSignedIn()
  const { relations } = useRelations(user?.person_id ?? null, story.teller !== null)
  const relation = story.teller ? relations?.get(story.teller.id) : undefined
  const when = recorded(story)
  const about = [relation && yourRelation(relation), when && `recorded ${when}`]
    .filter(Boolean)
    .join(' · ')
  const aboutLine = about && about.charAt(0).toUpperCase() + about.slice(1)
  return (
    <section aria-label="Story of the week" data-still={still || undefined} className={[styles.hero, onHome && styles.home, className].filter(Boolean).join(' ')}>
      <Still story={story} />
      <div className={styles.heroText}>
        <span className={styles.kick}>Story of the week</span>
        <h2>{story.title}</h2>
        {story.teller ? (
          <div className={styles.by}>
            <Portrait person={story.teller} small />
            <span>
              <b>Told by {fullNameAndNickname(story.teller)}</b>
              {aboutLine && <small>{aboutLine}</small>}
            </span>
          </div>
        ) : (
          aboutLine && <p>{aboutLine}</p>
        )}
        {/* Home's card is the compact one the Open house mockup drew: no summary, no More stories. */}
        {story.summary && !onHome && <p>{story.summary}</p>}
        <div className={styles.actions}>
          <Link to={`/stories/${story.id}`} className={styles.watch}>
            <PlayIcon />
            Watch the story
          </Link>
        </div>
      </div>
    </section>
  )
}

// Home keeps the story's place before one is featured, so its row has the mockup's shape.
export function NoStoryOfTheWeek({ still, className }: { still?: boolean; className?: string }) {
  return (
    <section aria-label="Story of the week" data-still={still || undefined} className={[styles.hero, styles.home, className].filter(Boolean).join(' ')}>
      <span aria-hidden="true" className={`${styles.still} ${styles.emptyStill}`} />
      <div className={styles.heroText}>
        <span className={styles.kick}>Story of the week</span>
        <h2>No stories yet</h2>
      </div>
    </section>
  )
}

export function Still({ story }: { story: Story }) {
  return (
    <span className={`${styles.still} ${pick(stills, story.id)}`}>
      <span aria-hidden="true" className={styles.play}>
        <i>
          <PlayIcon />
        </i>
      </span>
      {story.status === 'draft' && <span className={styles.draftChip}>Draft</span>}
    </span>
  )
}

function PlayIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7 4.5v15l13-7.5z" />
    </svg>
  )
}
