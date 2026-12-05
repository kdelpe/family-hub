import { describe, expect, it } from 'vitest'

import type { Story } from '../../api/stories'
import { transcriptFor } from './AddStory'

const stored = (transcript: Story['transcript']) => ({ transcript }) as Story

describe('transcriptFor', () => {
  const tests: { name: string; transcript: Story['transcript']; text: string; want: Story['transcript'] }[] = [
    {
      name: 'a box left as it was goes back as stored',
      transcript: [{ at: 0, text: 'Verse one\nVerse two' }],
      text: '0:00 Verse one Verse two',
      want: [{ at: 0, text: 'Verse one\nVerse two' }],
    },
    {
      name: 'a retimed line keeps its breaks',
      transcript: [{ at: 0, text: 'Verse one\nVerse two' }],
      text: '0:02 Verse one Verse two',
      want: [{ at: 2, text: 'Verse one\nVerse two' }],
    },
    {
      name: 'repeated lines, all retimed, keep theirs in order',
      transcript: [
        { at: 0, text: 'Nou\nprale.' },
        { at: 5, text: 'Nou prale.' },
      ],
      text: '0:01 Nou prale.\n0:06 Nou prale.',
      want: [
        { at: 1, text: 'Nou\nprale.' },
        { at: 6, text: 'Nou prale.' },
      ],
    },
    {
      name: 'a deleted line’s breaks don’t move to one left as it was',
      transcript: [
        { at: 0, text: 'Verse one\nVerse two' },
        { at: 60, text: 'Verse one Verse two' },
      ],
      text: '1:00 Verse one Verse two',
      want: [{ at: 60, text: 'Verse one Verse two' }],
    },
    {
      name: 'a new line is as typed',
      transcript: [{ at: 0, text: 'Old.' }],
      text: '0:00 Old.\n0:30 New.',
      want: [
        { at: 0, text: 'Old.' },
        { at: 30, text: 'New.' },
      ],
    },
  ]
  for (const tt of tests) {
    it(tt.name, () => expect(transcriptFor({ text: tt.text }, stored(tt.transcript))).toEqual(tt.want))
  }
})
