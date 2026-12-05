import { describe, expect, it } from 'vitest'

import { parseTranscript, seconds, transcriptText } from './storyText'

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
