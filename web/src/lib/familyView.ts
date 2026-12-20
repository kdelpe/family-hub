import type { FamilyLinks } from './familyLinks'

// The tree shows foster links too, labelled (architecture §7), so here a parent is any parent link.
export const treeParentsOf = (links: FamilyLinks, id: string) => [...links.parentsOf(id), ...links.fosterParentsOf(id)]
export const treeChildrenOf = (links: FamilyLinks, id: string) => [...links.childrenOf(id), ...links.fosterChildrenOf(id)]

export type FocusView = {
  // Each of the focus person's parents with that parent's own parents.
  grandparents: { of: string; ids: string[] }[]
  parents: string[]
  // Foster: linked only through a foster parent, on either side. In the family's order: the first siblingsLeft sit
  // left of the household, the rest right of it.
  siblings: { id: string; half: boolean; foster: boolean }[]
  siblingsLeft: number
  partners: string[]
  formerPartners: string[]
  // The focus person's children, one group per other parent, so each marriage shows as its own household.
  children: { with: string[]; ids: string[] }[]
  grandchildren: { of: string; ids: string[] }[]
}

// The generations around one person (architecture §7, design-notes §4.2). Each person appears once, in the
// first place met, even where the family loops back on itself.
export function focusView(links: FamilyLinks, focus: string): FocusView {
  const parentsOf = (id: string) => treeParentsOf(links, id)
  const childrenOf = (id: string) => treeChildrenOf(links, id)
  const shown = new Set<string>()
  const fresh = (ids: string[]) => {
    const out = [...new Set(ids)].filter((id) => !shown.has(id))
    out.forEach((id) => shown.add(id))
    return out
  }
  const couples = links.partnersOf(focus)
  shown.add(focus)
  const partners = fresh(couples.filter((p) => !p.ended).map((p) => p.id))
  const formerPartners = fresh(couples.filter((p) => p.ended).map((p) => p.id))
  const parents = fresh(parentsOf(focus))
  const grandparents = parents.map((of) => ({ of, ids: fresh(parentsOf(of)) })).filter((g) => g.ids.length > 0)
  const mine = links.parentsOf(focus)
  // Their own children stay in the children row, though a parent of theirs also fosters them.
  const own = new Set(links.childrenOf(focus))
  // The siblings in their family's order, the focus person in their own place in it, so a card keeps its neighbours
  // when it's centered on (owner, 2026-12-20): those before them sit left of the household, the rest right of it.
  const sibs = new Set(fresh(parents.flatMap(childrenOf).filter((id) => !own.has(id))))
  const row = familyOrder(links, parents).filter((id) => id === focus || sibs.has(id))
  const siblingsLeft = Math.max(0, row.indexOf(focus))
  const siblings = row
    .filter((id) => id !== focus)
    .map((id) => ({
      id,
      half: links.halfSiblings(focus, id),
      foster: ![...links.parentsOf(id)].some((p) => mine.has(p)),
    }))
  const kids = fresh(childrenOf(focus))
  // Claimed in stored order, so who shows a grandchild met twice doesn't hang on the reordering.
  const grandchildren = kids.map((of) => ({ of, ids: fresh(childrenOf(of)) })).filter((g) => g.ids.length > 0)
  const children = childGroups(links, focus, kids)
  // Left to right, the families of grandchildren in their parents' order.
  const across = children.flatMap((g) => g.ids)
  grandchildren.sort((x, y) => across.indexOf(x.of) - across.indexOf(y.of))
  return { grandparents, parents, siblings, siblingsLeft, partners, formerPartners, children, grandchildren }
}

// A parent's children as their view shows them: one group per other family parent, so each marriage shows as its own
// household. A foster link doesn't split a child from their household, and a foster child sits in the group with no
// other parent.
function childGroups(links: FamilyLinks, parent: string, ids: string[]) {
  const byOtherParent = new Map<string, string[]>()
  for (const child of ids) {
    const key = links.parentsOf(child).has(parent)
      ? [...links.parentsOf(child)]
          .filter((p) => p !== parent)
          .sort()
          .join(' ')
      : ''
    const group = byOtherParent.get(key)
    if (group) {
      group.push(child)
    } else {
      byOtherParent.set(key, [child])
    }
  }
  return withParentsOut(links, [...byOtherParent].map(([key, ids]) => ({ with: key ? key.split(' ') : [], ids })))
}

// Brothers and sisters in the order their parent's view shows them, so a family looks the same from either view:
// the parent with the most children first, whose row then holds the most of them (the lower id on a tie, so each
// sibling picks the same one), then any the other parent adds.
function familyOrder(links: FamilyLinks, parents: string[]) {
  const many = (p: string) => treeChildrenOf(links, p).length
  const lead = [...parents].sort((a, b) => many(b) - many(a) || (a < b ? -1 : a > b ? 1 : 0))
  return [...new Set(lead.flatMap((p) => childGroups(links, p, [...new Set(treeChildrenOf(links, p))]).flatMap((g) => g.ids)))]
}

// A child with children of their own sits at the outer end of their group, the end facing the nearer edge of the row
// (owner, 2026-12-20), so the line down to their family leaves beside their own card. Two take both ends, more fill
// in from the ends, alternating, still in their order; the rest keep their order between. The tree's only reordering,
// and a matter of the family alone, so it's the same each time and from each view. A group's side is judged in cards,
// the row's width before it's drawn: left of the middle or on it, it starts from the left.
function withParentsOut(links: FamilyLinks, groups: { with: string[]; ids: string[] }[]) {
  const total = groups.reduce((n, g) => n + g.ids.length, 0) + groups.length - 1
  const hasKids = new Set(groups.flatMap((g) => g.ids).filter((id) => treeChildrenOf(links, id).length > 0))
  let before = 0
  return groups.map((g) => {
    const middle = before + g.ids.length / 2
    before += g.ids.length + 1
    return { ...g, ids: atOuterEnds(g.ids, hasKids, middle <= total / 2) }
  })
}

function atOuterEnds(ids: string[], outer: ReadonlySet<string>, leftFirst: boolean) {
  const out = ids.filter((id) => outer.has(id))
  const rest = ids.filter((id) => !outer.has(id))
  const slots = out.map((_, i) => ((i % 2 === 0) === leftFirst ? Math.floor(i / 2) : ids.length - 1 - Math.floor(i / 2)))
  const taken = new Set(slots)
  return ids.map((_, slot) => (taken.has(slot) ? out.shift()! : rest.shift()!))
}
