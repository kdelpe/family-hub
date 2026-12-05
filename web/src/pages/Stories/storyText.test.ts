import { describe, expect, it } from 'vitest'

import { parseTranscript, seconds, transcriptFor, transcriptText } from './storyText'

describe('seconds', () => {
  const tests: { name: string; time: string; want: number | null }[] = [
    { name: 'minutes', time: '8:15', want: 495 },
    { name: 'hours', time: '1:02:09', want: 3729 },
    { name: 'padded', time: ' 0:05 ', want: 5 },
    { name: 'long minutes', time: '75:00', want: 4500 },
    { name: 'over a hundred minutes', time: '105:30', want: 6330 },
    { name: 'seconds past 59', time: '8:75', want: null },
    { name: 'minutes past 59 after hours', time: '1:75:00', want: null },
    { name: 'a day', time: '24:00:00', want: 86400 },
    { name: 'past a day', time: '24:00:01', want: null },
    { name: 'not a time', time: 'soon', want: null },
  ]
  for (const tt of tests) {
    it(tt.name, () => expect(seconds(tt.time)).toBe(tt.want))
  }
})

describe('parseTranscript', () => {
  it('reads each line’s time, and gives one without it the time before', () => {
    const lines = parseTranscript('We lived in Jacmel.\n\n  3:10 Manman sang.  \nEven now I hear her.\n1:02:09 The end.\n9:99 Not a time.')

    expect(lines).toEqual([
      { at: 0, text: 'We lived in Jacmel.' },
      { at: 190, text: 'Manman sang.' },
      { at: 190, text: 'Even now I hear her.' },
      { at: 3729, text: 'The end.' },
      { at: 3729, text: '9:99 Not a time.' },
    ])
  })

  it('reads a time on a line of its own as the time of the lines after it', () => {
    expect(parseTranscript('0:00\nWe lived in Jacmel.\n8:15\nPapa had gone ahead.\nThe letter came.')).toEqual([
      { at: 0, text: 'We lived in Jacmel.' },
      { at: 495, text: 'Papa had gone ahead.' },
      { at: 495, text: 'The letter came.' },
    ])
  })

  it('reads back what transcriptText writes', () => {
    const lines = [
      { at: 0, text: 'We lived in Jacmel.' },
      { at: 495, text: 'Papa had gone ahead.' },
    ]

    expect(parseTranscript(transcriptText(lines))).toEqual(lines)
  })
})

describe('transcriptFor', () => {
  const tests: { name: string; transcript: { at: number; text: string }[]; text: string; want: { at: number; text: string }[] }[] = [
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
      name: 'a retimed line keeps its own breaks, not a deleted line’s with the same words',
      transcript: [
        { at: 0, text: 'Verse one\nVerse two' },
        { at: 60, text: 'Verse one Verse two' },
      ],
      text: '1:01 Verse one Verse two',
      want: [{ at: 61, text: 'Verse one Verse two' }],
    },
    {
      name: 'repeated lines shifted past each other keep theirs in order',
      transcript: [
        { at: 0, text: 'Nou\nprale.' },
        { at: 10, text: 'Nou prale.' },
      ],
      text: '0:06 Nou prale.\n0:16 Nou prale.',
      want: [
        { at: 6, text: 'Nou\nprale.' },
        { at: 16, text: 'Nou prale.' },
      ],
    },
    {
      // Reads the same as deleting 0:00 and adding 0:20, so neither takes the 0:00 line's break.
      name: 'repeated lines shifted onto each other’s times don’t guess',
      transcript: [
        { at: 0, text: 'Nou\nprale.' },
        { at: 10, text: 'Nou prale.' },
      ],
      text: '0:10 Nou prale.\n0:20 Nou prale.',
      want: [
        { at: 10, text: 'Nou prale.' },
        { at: 20, text: 'Nou prale.' },
      ],
    },
    {
      name: 'repeated lines with their times swapped keep theirs by time',
      transcript: [
        { at: 0, text: 'A\nB' },
        { at: 10, text: 'A B' },
      ],
      text: '0:10 A B\n0:00 A B',
      want: [
        { at: 10, text: 'A B' },
        { at: 0, text: 'A\nB' },
      ],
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
    it(tt.name, () => expect(transcriptFor(tt.text, tt.transcript)).toEqual(tt.want))
  }
})
