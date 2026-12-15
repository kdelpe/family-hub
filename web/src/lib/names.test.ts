import { describe, expect, it } from 'vitest'

import { completeName, fullName, fullNameAndNickname, initials, nameMatches, personMatches } from './names'

describe('names', () => {
  it.each([
    { name: 'Nadège Pluviose', query: 'nadege', want: true },
    { name: 'Stanley Jean-Louis', query: 'jean louis', want: true },
    { name: 'Stanley Jean-Louis', query: 'louis stan', want: true },
    { name: 'Naïka Jean-Louis', query: 'NAI', want: true },
    { name: 'Maya Pluviose', query: 'aya', want: false },
    { name: 'Maya Pluviose', query: '', want: true },
  ])('"$query" matches $name: $want', ({ name, query, want }) => {
    expect(nameMatches(name, query)).toBe(want)
  })

  it('writes full names and initials', () => {
    expect(fullName({ first_name: 'Rose', last_name: 'Monestime' })).toBe('Rose Monestime')
    expect(fullName({ first_name: 'Rose', last_name: null })).toBe('Rose')
    expect(initials({ first_name: 'naïka', last_name: 'Jean-Louis' })).toBe('NJ')
  })

  it.each([
    { query: 'ti bob', want: true },
    { query: 'bob pluv', want: true },
    { query: 'jean', want: true },
    { query: 'ti marie', want: false },
  ])('matches $query against the name and nickname together: $want', ({ query, want }) => {
    expect(personMatches({ first_name: 'Jean-Robert', last_name: 'Pluviose', nickname: 'Ti Bob' }, query)).toBe(want)
  })

  it('puts the nickname in quotes after the full name, only when there is one', () => {
    expect(fullNameAndNickname({ first_name: 'Jean-Robert', last_name: 'Pluviose', nickname: 'Ti Bob' })).toBe('Jean-Robert Pluviose “Ti Bob”')
    expect(fullNameAndNickname({ first_name: 'Maya', last_name: null, nickname: null })).toBe('Maya')
  })

  it.each([
    { name: 'every part, in order', p: { first_name: 'Nadège', middle_name: 'Marie', maiden_name: 'Monestime', last_name: 'Pluviose' }, want: 'Nadège Marie Monestime Pluviose' },
    { name: 'no maiden name', p: { first_name: 'Maya', middle_name: null, maiden_name: null, last_name: 'Pluviose' }, want: 'Maya Pluviose' },
    { name: 'a maiden name she kept as her last name', p: { first_name: 'Rose', middle_name: null, maiden_name: 'Monestime', last_name: 'Monestime' }, want: 'Rose Monestime' },
    { name: 'the last name in other capitals', p: { first_name: 'Rose', middle_name: null, maiden_name: 'MONESTIME', last_name: 'Monestime' }, want: 'Rose Monestime' },
    { name: 'the maiden name as the middle name', p: { first_name: 'Nadège', middle_name: 'Monestime', maiden_name: 'Monestime', last_name: 'Pluviose' }, want: 'Nadège Monestime Pluviose' },
    { name: 'no last name', p: { first_name: 'Rose', middle_name: null, maiden_name: 'Monestime', last_name: null }, want: 'Rose Monestime' },
  ])('writes the complete name with $name', ({ p, want }) => {
    expect(completeName(p)).toBe(want)
  })
})
