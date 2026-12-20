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
  const row = siblingRow(links, focus, parents).filter((id) => id === focus || sibs.has(id))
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
  const grandchildren = kids
    .map((of) => ({ of, ids: inFamilyOrder(links, of, fresh(childrenOf(of))) }))
    .filter((g) => g.ids.length > 0)
  const children = childGroups(links, focus, kids)
  // Left to right, the families of grandchildren in their parents' order.
  const across = children.flatMap((g) => g.ids)
  grandchildren.sort((x, y) => across.indexOf(x.of) - across.indexOf(y.of))
  return { grandparents, parents, siblings, siblingsLeft, partners, formerPartners, children, grandchildren }
}

// A parent's children as their view shows them: one group per other family parent, so each marriage shows as its own
// household. A foster link doesn't split a child from their household, and a foster child sits in the group with no
// other parent. Each group is in its one family order (groupOrder), whichever parent's view it's in.
function childGroups(links: FamilyLinks, parent: string, ids: string[]) {
  return storedGroups(links, parent, ids).map((g) => {
    const order = groupOrder(links, parent, g.with)
    const mine = new Set(g.ids)
    const placed = order.filter((id) => mine.has(id))
    return { ...g, ids: [...placed, ...g.ids.filter((id) => !placed.includes(id))] }
  })
}

function storedGroups(links: FamilyLinks, parent: string, ids: string[]) {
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
  return [...byOtherParent].map(([key, ids]) => ({ with: key ? key.split(' ') : [], ids }))
}

const allChildren = (links: FamilyLinks, parent: string) => [...new Set(treeChildrenOf(links, parent))]

// The parent with the most children first, the lower id on a tie, so every view picks the same one.
const byMostChildren = (links: FamilyLinks) => (a: string, b: string) =>
  treeChildrenOf(links, b).length - treeChildrenOf(links, a).length || (a < b ? -1 : a > b ? 1 : 0)

// A child with children of their own sits at the outer end of their group, the end facing the nearer edge of the row
// (owner, 2026-12-20), so the line down to their family leaves beside their own card. Two take both ends, more fill
// in from the ends, alternating, still in their order; the rest keep their order between. A group shared by two
// parents takes its order and side from one of them (the one with the most children), so it reads the same in both
// parents' views and in the children's siblings row. A group's side is judged in cards, before the row is drawn:
// left of the middle or on it, it starts from the left.
function groupOrder(links: FamilyLinks, parent: string, others: string[]) {
  const lead = [parent, ...others].sort(byMostChildren(links))[0] ?? parent
  const key = [parent, ...others].filter((p) => p !== lead).sort().join(' ')
  let groups = storedGroups(links, lead, allChildren(links, lead))
  let at = groups.findIndex((g) => g.with.join(' ') === key)
  if (at < 0) {
    groups = storedGroups(links, parent, allChildren(links, parent))
    at = groups.findIndex((g) => g.with.join(' ') === others.join(' '))
  }
  const group = groups[at]
  if (!group) return []
  const total = groups.reduce((n, g) => n + g.ids.length, 0) + groups.length - 1
  const before = groups.slice(0, at).reduce((n, g) => n + g.ids.length + 1, 0)
  const ids = group.ids
  const hasKids = new Set(ids.filter((id) => treeChildrenOf(links, id).length > 0))
  return atOuterEnds(ids, hasKids, before + ids.length / 2 <= total / 2)
}

// Children in the order their parent's view shows them.
function inFamilyOrder(links: FamilyLinks, parent: string, ids: string[]) {
  const order = childGroups(links, parent, allChildren(links, parent)).flatMap((g) => g.ids)
  return [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b))
}

// Brothers and sisters so that each parent's children keep the order that parent's view shows (owner, 2026-12-20):
// the focus person's own household in the middle, each parent's groups before it to the left and after it to the
// right, the parent with the most children nearest. So a half-brother keeps his place whoever is centered.
function siblingRow(links: FamilyLinks, focus: string, parents: string[]) {
  const left: string[] = []
  const middle: string[] = []
  const right: string[] = []
  for (const p of [...parents].sort(byMostChildren(links))) {
    const groups = childGroups(links, p, allChildren(links, p)).map((g) => g.ids)
    const at = groups.findIndex((ids) => ids.includes(focus))
    left.unshift(...groups.slice(0, Math.max(0, at)).flat())
    middle.push(...(groups[at] ?? []))
    right.push(...groups.slice(at + 1).flat())
  }
  const home = new Set(middle)
  return [...new Set([...left.filter((id) => !home.has(id)), ...middle, ...right.filter((id) => !home.has(id))])]
}

function atOuterEnds(ids: string[], outer: ReadonlySet<string>, leftFirst: boolean) {
  const out = ids.filter((id) => outer.has(id))
  const rest = ids.filter((id) => !outer.has(id))
  const slots = out.map((_, i) => ((i % 2 === 0) === leftFirst ? Math.floor(i / 2) : ids.length - 1 - Math.floor(i / 2)))
  const taken = new Set(slots)
  return ids.map((_, slot) => (taken.has(slot) ? out.shift()! : rest.shift()!))
}
