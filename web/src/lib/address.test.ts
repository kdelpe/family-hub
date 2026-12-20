import { describe, expect, it } from 'vitest'

import { type Address, emptyAddress, joinAddress, splitAddress } from './address'

const address = (parts: Partial<Address>): Address => ({ ...emptyAddress, country: '', ...parts })

describe('joinAddress and splitAddress', () => {
  it.each([
    {
      name: 'every part',
      parts: address({ street: '88 Linden St', apt: 'Apt 2', city: 'Boston', region: 'MA', postal: '02118', country: 'United States' }),
      text: '88 Linden St\nApt 2\nBoston, MA 02118\nUnited States',
    },
    { name: 'no apt', parts: address({ street: '88 Linden St', city: 'Boston', region: 'MA', country: 'United States' }), text: '88 Linden St\nBoston, MA\nUnited States' },
    { name: 'a postal code in two words', parts: address({ street: '1 Rue Main', city: 'Montreal', region: 'Quebec', postal: 'H2X 1Y4', country: 'Canada' }), text: '1 Rue Main\nMontreal, Quebec H2X 1Y4\nCanada' },
    { name: 'a postal code ending in letters', parts: address({ street: 'Damrak 1', city: 'Amsterdam', region: 'Noord-Holland', postal: '1012 AB', country: 'Netherlands' }), text: 'Damrak 1\nAmsterdam, Noord-Holland 1012 AB\nNetherlands' },
    { name: 'a postal code without a region', parts: address({ street: '1 Rue Main', city: 'Paris', postal: '75001', country: 'France' }), text: '1 Rue Main\nParis, 75001\nFrance' },
    { name: 'a city with a comma', parts: address({ street: '1600 Pennsylvania Ave NW', city: 'Washington, D.C.', postal: '20500', country: 'United States' }), text: '1600 Pennsylvania Ave NW\nWashington, D.C., 20500\nUnited States' },
    { name: 'a region of two words', parts: address({ street: 'Rue 3', city: 'Les Cayes', region: 'Sud Est', country: 'Haiti' }), text: 'Rue 3\nLes Cayes, Sud Est\nHaiti' },
  ])('round trips $name', ({ parts, text }) => {
    expect(joinAddress(parts)).toBe(text)
    expect(splitAddress(text)).toEqual(parts)
  })

  it.each([
    { name: 'one line typed before the parts', text: '88 Linden St, Boston, MA' },
    { name: 'a country it doesn’t list', text: '88 Linden St\nBoston, MA 02118\nUSA' },
    { name: 'no country', text: '88 Linden St\nBoston' },
    { name: 'more lines than the parts', text: 'Care of Rosa\n88 Linden St\nApt 2\nBoston, MA\nUnited States' },
    { name: 'a line the parts can’t give back', text: '88 Linden St\nBoston,  MA\nUnited States' },
    { name: 'blank', text: '' },
  ])('leaves an address it can’t read safely as text: $name', ({ text }) => {
    expect(splitAddress(text)).toBeNull()
  })
})
