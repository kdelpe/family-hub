import { describe, expect, it } from 'vitest'

import type { Tree, TreeRelationship } from '../api/tree'
import { type FamilyLinks, familyLinks } from './familyLinks'
import { focusView } from './familyView'

let n = 0
const parent = (parent_id: string, child_id: string, subtype: 'biological' | 'adoptive' | 'foster' = 'biological'): TreeRelationship => ({
  id: `r${n++}`,
  type: 'parent_child',
  subtype,
  parent_id,
  child_id,
})
const couple = (a: string, b: string, ended = false): TreeRelationship => ({
  id: `r${n++}`,
  type: 'couple',
  subtype: 'married',
  ended,
  person_ids: [a, b],
})
const parents = (child: string, ...ps: string[]) => ps.map((p) => parent(p, child))

// Jean-Robert married Nadège (Maya, Fritz) after Guerline (Sabine); Maya and Stanley have Naïka, who has Naomie.
const tree: Tree = {
  persons: [],
  relationships: [
    ...parents('jeanrobert', 'joseph', 'marieclaire'),
    ...parents('nadege', 'lucien', 'rose'),
    ...parents('maya', 'jeanrobert', 'nadege'),
    ...parents('fritz', 'jeanrobert', 'nadege'),
    ...parents('sabine', 'jeanrobert', 'guerline'),
    ...parents('naika', 'maya', 'stanley'),
    parent('maya', 'tim', 'adoptive'),
    ...parents('naomie', 'naika'),
    couple('jeanrobert', 'nadege'),
    couple('jeanrobert', 'guerline', true),
    // Split up once and got back together.
    couple('maya', 'stanley', true),
    couple('maya', 'stanley'),
  ],
}
const family = familyLinks(tree)

describe('focusView', () => {
  it('shows the generations around Maya', () => {
    expect(focusView(family, 'maya')).toEqual({
      grandparents: [
        { of: 'jeanrobert', ids: ['joseph', 'marieclaire'] },
        { of: 'nadege', ids: ['lucien', 'rose'] },
      ],
      parents: ['jeanrobert', 'nadege'],
      siblings: [
        { id: 'fritz', half: false, foster: false },
        { id: 'sabine', half: true, foster: false },
      ],
      siblingsLeft: 0,
      families: [
        { parents: ['jeanrobert', 'nadege'], ids: ['maya', 'fritz'] },
        { parents: ['jeanrobert', 'guerline'], ids: ['sabine'] },
      ],
      partners: ['stanley'],
      formerPartners: [],
      children: [
        { with: ['stanley'], ids: ['naika'] },
        { with: [], ids: ['tim'] },
      ],
      descendants: [{ of: 'naika', depth: 2, with: [], ids: ['naomie'] }],
    })
  })

  it('splits a parent’s children by the other parent, former partners apart', () => {
    const view = focusView(family, 'jeanrobert')

    expect(view.children).toEqual([
      { with: ['nadege'], ids: ['maya', 'fritz'] },
      { with: ['guerline'], ids: ['sabine'] },
    ])
    expect(view.partners).toEqual(['nadege'])
    expect(view.formerPartners).toEqual(['guerline'])
    expect(view.descendants).toEqual([
      { of: 'maya', depth: 2, with: ['stanley'], ids: ['naika'] },
      { of: 'maya', depth: 2, with: [], ids: ['tim'] },
      { of: 'naika', depth: 3, with: [], ids: ['naomie'] },
    ])
  })

  it.each([
    { name: 'no parents recorded', focus: 'joseph', want: { parents: [], siblings: [], families: [], grandparents: [] } },
    {
      name: 'one parent recorded',
      focus: 'naomie',
      want: {
        parents: ['naika'],
        siblings: [],
        families: [{ parents: ['naika'], ids: ['naomie'] }],
        grandparents: [{ of: 'naika', ids: ['maya', 'stanley'] }],
      },
    },
  ])('$name', ({ focus, want }) => {
    expect(focusView(family, focus)).toMatchObject(want)
  })
})

describe('focusView loops', () => {
  it('keeps a child in the children row when a grandparent also fosters them', () => {
    const fostered = familyLinks({ ...tree, relationships: [...tree.relationships, parent('jeanrobert', 'naika', 'foster')] })
    const view = focusView(fostered, 'maya')

    expect(view.siblings.map((s) => s.id)).not.toContain('naika')
    expect(view.children.flatMap((g) => g.ids)).toContain('naika')
  })

  it('shows each person once, where the family loops back on itself', () => {
    // Rose fosters her grandson Leo, and his parents Ana and Ben are half-siblings through Paul.
    const loops = familyLinks({
      persons: [],
      relationships: [
        ...parents('ana', 'paul', 'rose'),
        ...parents('ben', 'paul', 'mia'),
        ...parents('leo', 'ana', 'ben'),
        parent('rose', 'leo', 'foster'),
      ],
    })

    const view = focusView(loops, 'leo')
    expect(view.parents).toEqual(['ana', 'ben', 'rose'])
    expect(view.grandparents).toEqual([{ of: 'ana', ids: ['paul'] }, { of: 'ben', ids: ['mia'] }])
    expect(view.siblings).toEqual([])
  })

  it('keeps a child with a foster parent in their household', () => {
    const foster = familyLinks({
      persons: [],
      relationships: [...parents('kid1', 'maya', 'stanley'), ...parents('kid2', 'maya', 'stanley'), parent('lise', 'kid2', 'foster')],
    })

    expect(focusView(foster, 'maya').children).toEqual([{ with: ['stanley'], ids: ['kid1', 'kid2'] }])
  })

  it('puts the focus person’s own foster child apart from their birth parents, and marks foster siblings', () => {
    const fostering = familyLinks({
      persons: [],
      relationships: [
        ...parents('naika', 'maya', 'stanley'),
        ...parents('lise', 'ana', 'ben'),
        parent('maya', 'lise', 'foster'),
        ...parents('maya', 'nadege'),
        parent('nadege', 'odette', 'foster'),
      ],
    })

    expect(focusView(fostering, 'maya').children).toEqual([
      { with: ['stanley'], ids: ['naika'] },
      { with: [], ids: ['lise'] },
    ])
    expect(focusView(fostering, 'maya').siblings).toEqual([{ id: 'odette', half: false, foster: true }])
  })
})

describe('focusView order', () => {
  // Pat's children with Ann, then with Bea, each listed as stored; the ones named in `parents` have a child of their own.
  const household = (groups: string[][], parents: string[]) =>
    familyLinks({
      persons: [],
      relationships: [
        ...groups.flatMap((kids, i) => kids.flatMap((kid) => [parent('pat', kid), parent(['ann', 'bea'][i]!, kid)])),
        ...parents.map((kid) => parent(kid, `${kid}-child`)),
      ],
    })

  it.each([
    { name: 'none with children', groups: [['k1', 'k2', 'k3']], parents: [], want: [['k1', 'k2', 'k3']] },
    { name: 'one in the middle of a lone group, to the left end', groups: [['k1', 'k2', 'k3']], parents: ['k2'], want: [['k2', 'k1', 'k3']] },
    {
      name: 'one in the middle of each of two groups, to their outer ends',
      groups: [['a1', 'a2', 'a3'], ['b1', 'b2', 'b3']],
      parents: ['a2', 'b2'],
      want: [['a2', 'a1', 'a3'], ['b1', 'b3', 'b2']],
    },
    { name: 'two, one at each end, the earlier left', groups: [['k1', 'k2', 'k3', 'k4']], parents: ['k3', 'k2'], want: [['k2', 'k1', 'k4', 'k3']] },
    {
      name: 'three in a left group, the third next to the left end',
      groups: [['k1', 'k2', 'k3', 'k4', 'k5'], ['b1']],
      parents: ['k2', 'k3', 'k4'],
      want: [['k2', 'k3', 'k1', 'k5', 'k4'], ['b1']],
    },
    {
      name: 'three in a right group, the third next to the right end',
      groups: [['a1'], ['k1', 'k2', 'k3', 'k4', 'k5']],
      parents: ['k2', 'k3', 'k4'],
      want: [['a1'], ['k2', 'k1', 'k5', 'k3', 'k4']],
    },
  ])('puts children with children at their group’s outer ends: $name', ({ groups, parents, want }) => {
    const view = focusView(household(groups, parents), 'pat')

    expect(view.children.map((g) => g.ids)).toEqual(want)
    expect(view.descendants.filter((g) => g.depth === 2).map((g) => g.of)).toEqual(want.flat().filter((id) => parents.includes(id)))
  })

  it('goes down every generation to the youngest, each row in the order of the row above', () => {
    const family = familyLinks({
      persons: [],
      relationships: [
        ...['a', 'b'].flatMap((kid) => parents(kid, 'top')),
        ...parents('a1', 'a'),
        ...parents('b1', 'b'),
        ...parents('a2', 'a1'),
        ...parents('b2', 'b1'),
        ...parents('b3', 'b2'),
      ],
    })

    expect(focusView(family, 'top').descendants).toEqual([
      { of: 'a', depth: 2, with: [], ids: ['a1'] },
      { of: 'b', depth: 2, with: [], ids: ['b1'] },
      { of: 'a1', depth: 3, with: [], ids: ['a2'] },
      { of: 'b1', depth: 3, with: [], ids: ['b2'] },
      { of: 'b2', depth: 4, with: [], ids: ['b3'] },
    ])
  })

  it('stops at someone met before, where the family loops back on itself', () => {
    const family = familyLinks({ persons: [], relationships: [...parents('kid', 'top'), ...parents('grandkid', 'kid'), ...parents('top', 'grandkid')] })

    // The grandchild already shows above, as a parent of top, so the rows stop rather than go round again.
    expect(focusView(family, 'top').descendants).toEqual([])
  })

  it('lays out the same view however often it’s asked for', () => {
    const family = household([['a1', 'a2', 'a3'], ['b1', 'b2', 'b3']], ['a2', 'b2'])

    expect(focusView(family, 'pat')).toEqual(focusView(family, 'pat'))
  })

  // Siblings each centered on, and the parent: the family's row the same from every view.
  const row = (family: FamilyLinks, focus: string) => {
    const { siblings, siblingsLeft } = focusView(family, focus)
    const ids = siblings.map((s) => s.id)
    return [...ids.slice(0, siblingsLeft), focus, ...ids.slice(siblingsLeft)]
  }

  it.each([
    {
      // Kervens, Esther and Jonas; Esther has a child, so she's at the left end.
      name: 'Esther, the only one with a child, at the left end',
      parent: 'fritz',
      relationships: [...['kervens', 'esther', 'jonas'].flatMap((kid) => parents(kid, 'fritz', 'fabienne')), ...parents('lise', 'esther')],
      want: ['esther', 'kervens', 'jonas'],
    },
    {
      // Kervens, Roody and Cindy, then their half-brother Ti-Jo; Roody has a child. Jhonny has the most children, so
      // the row is his view's, whoever's centered.
      name: 'a half-brother in his own group',
      parent: 'jhonny',
      relationships: [
        ...['kervens', 'roody', 'cindy'].flatMap((kid) => parents(kid, 'jhonny', 'gerda')),
        ...parents('tijo', 'lise', 'jhonny'),
        ...parents('roodyjr', 'roody'),
      ],
      want: ['roody', 'kervens', 'cindy', 'tijo'],
    },
  ])('keeps the family’s order whoever in it is centered on: $name', ({ parent, relationships, want }) => {
    const family = familyLinks({ persons: [], relationships })

    expect(focusView(family, parent).children.flatMap((g) => g.ids)).toEqual(want)
    for (const focus of want) {
      expect(row(family, focus), focus).toEqual(want)
    }
  })

  const only = (ids: string[], keep: string[]) => ids.filter((id) => keep.includes(id))

  it('shows grandchildren in their parent’s order, so centering on the parent moves nobody', () => {
    const family = familyLinks({
      persons: [],
      relationships: [...parents('p', 'g'), ...['a', 'b', 'c'].flatMap((kid) => parents(kid, 'p')), ...parents('b1', 'b')],
    })

    expect(focusView(family, 'g').descendants).toEqual([
      { of: 'p', depth: 2, with: [], ids: ['b', 'a', 'c'] },
      { of: 'b', depth: 3, with: [], ids: ['b1'] },
    ])
    expect(focusView(family, 'p').children.flatMap((g) => g.ids)).toEqual(['b', 'a', 'c'])
  })

  it('keeps half-siblings in place whichever of them is centered', () => {
    // Pat has a and b with Ann and c with Bea; Ann and Bea have more children elsewhere, Bea the most.
    const family = familyLinks({
      persons: [],
      relationships: [
        ...['a', 'b'].flatMap((kid) => parents(kid, 'pat', 'ann')),
        ...parents('c', 'pat', 'bea'),
        ...['x1', 'x2'].flatMap((kid) => parents(kid, 'ann', 'xavier')),
        ...['y1', 'y2', 'y3', 'y4'].flatMap((kid) => parents(kid, 'bea', 'yves')),
      ],
    })
    const pats = focusView(family, 'pat').children.flatMap((g) => g.ids)

    for (const focus of ['a', 'b', 'c']) {
      expect(only(row(family, focus), pats), focus).toEqual(pats)
    }
  })

  it('orders a group the two parents share the same from both and from the children', () => {
    // Quinn has q1 and q2 first, so the A group sits right in Quinn's row but left in Pat's; A2 has a child.
    const family = familyLinks({
      persons: [],
      relationships: [
        ...['q1', 'q2'].flatMap((kid) => parents(kid, 'quinn', 'wes')),
        ...['a1', 'a2', 'a3'].flatMap((kid) => parents(kid, 'pat', 'quinn')),
        ...parents('p4', 'pat', 'zoe'),
        ...parents('a2kid', 'a2'),
      ],
    })
    const shared = ['a1', 'a2', 'a3']
    const pats = only(focusView(family, 'pat').children.flatMap((g) => g.ids), shared)

    expect(only(focusView(family, 'quinn').children.flatMap((g) => g.ids), shared)).toEqual(pats)
    for (const focus of shared) {
      expect(only(row(family, focus), shared), focus).toEqual(pats)
    }
  })

  it('lists brothers’ and sisters’ parents, and the grandparents above, the same way for each', () => {
    // A's parent links were stored Pat then Quinn, B's Quinn then Pat.
    const family = familyLinks({
      persons: [],
      relationships: [parent('pat', 'a'), parent('quinn', 'a'), parent('quinn', 'b'), parent('pat', 'b'), ...parents('pat', 'gp'), ...parents('quinn', 'gq')],
    })
    const up = (focus: string) => {
      const { parents, grandparents } = focusView(family, focus)
      return { parents, grandparents: grandparents.map((g) => g.of) }
    }

    expect(up('b')).toEqual(up('a'))
  })

  it.each([
    {
      // Stored as p: x, a; q: y, a; s: x, y. Three families overlapping in a ring.
      name: 'families overlapping in a ring',
      relationships: [parent('p', 'x'), parent('s', 'x'), parent('q', 'y'), parent('s', 'y'), parent('p', 'a'), parent('q', 'a')],
      kids: ['x', 'a', 'y'],
    },
    {
      // Pat's a and b by birth; Quinn fosters b and has c.
      name: 'a household mixing birth and foster links',
      relationships: [...parents('a', 'pat'), ...parents('b', 'pat'), parent('quinn', 'b', 'foster'), ...parents('c', 'quinn')],
      kids: ['a', 'b', 'c'],
    },
  ])('keeps brothers and sisters in one order whoever is centered: $name', ({ relationships, kids }) => {
    const family = familyLinks({ persons: [], relationships })
    const rows = kids.map((focus) => row(family, focus))

    for (const [i, r] of rows.entries()) {
      for (const other of rows) {
        const shared = r.filter((id) => other.includes(id))
        expect(other.filter((id) => shared.includes(id)), kids[i]).toEqual(shared)
      }
    }
  })

  it('never regroups a household against the family’s order, in any row', () => {
    // Pat has a and b with Quinn and c with Sam; Ray fosters a, c, b and d in that order; Gus is Pat's father.
    const family = familyLinks({
      persons: [],
      relationships: [
        ...parents('a', 'pat', 'quinn'),
        ...parents('b', 'pat', 'quinn'),
        ...parents('c', 'pat', 'sam'),
        ...['a', 'c', 'b', 'd'].map((kid) => parent('ray', kid, 'foster')),
        ...parents('pat', 'gus'),
      ],
    })
    const rows = [
      focusView(family, 'pat').children.flatMap((g) => g.ids),
      focusView(family, 'ray').children.flatMap((g) => g.ids),
      focusView(family, 'gus').descendants.filter((g) => g.depth === 2).flatMap((g) => g.ids),
      ...['a', 'b', 'c', 'd'].map((focus) => row(family, focus)),
    ]

    for (const r of rows) {
      for (const other of rows) {
        const shared = r.filter((id) => other.includes(id))
        expect(other.filter((id) => shared.includes(id))).toEqual(shared)
      }
    }
  })
})
