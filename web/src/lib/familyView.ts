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
  // The siblings row (the focus person in it) in runs sharing the same parents, each run one family; none without
  // parents.
  families: { parents: string[]; ids: string[] }[]
  partners: string[]
  formerPartners: string[]
  // The focus person's children, one group per other parent, so each marriage shows as its own household.
  children: { with: string[]; ids: string[] }[]
  // Every generation below the children, down to the youngest (owner, 2026-12-29): each person's children, one group
  // per run with the same other parent, as for the children. depth 2 is the grandchildren; rows in depth order, each
  // left to right in the order of the row above.
  descendants: { of: string; depth: number; with: string[]; ids: string[] }[]
}

// The generations around one person (architecture §7, design-notes §4.2). Each person appears once, in the
// first place met, even where the family loops back on itself.
export function focusView(links: FamilyLinks, focus: string): FocusView {
  const childrenOf = (id: string) => treeChildrenOf(links, id)
  const shown = new Set<string>()
  const fresh = (ids: string[]) => {
    const out = [...new Set(ids)].filter((id) => !shown.has(id))
    out.forEach((id) => shown.add(id))
    return out
  }
  const couples = links.partnersOf(focus)
  shown.add(focus)
  // A spouse who died stays beside them, unless they've a partner now or more than one late spouse (the data can't say
  // which marriage was last): then the late ones sit with the former ones.
  const current = couples.filter((p) => !p.ended)
  const late = couples.filter((p) => p.ended && !p.former)
  const stays = current.length > 0 ? current : late.length === 1 ? late : []
  const partners = fresh(stays.map((p) => p.id))
  const formerPartners = fresh(couples.filter((p) => !stays.includes(p)).map((p) => p.id))
  const order = familyOrder(links)
  const parents = fresh(order.parentsOf(focus))
  const grandparents = parents.map((of) => ({ of, ids: fresh(order.parentsOf(of)) })).filter((g) => g.ids.length > 0)
  const mine = links.parentsOf(focus)
  // Their own children stay in the children row, though a parent of theirs also fosters them.
  const own = new Set(links.childrenOf(focus))
  // The siblings in their family's order, the focus person in their own place in it, so a card keeps its neighbours
  // when it's centered on (owner, 2026-12-20): those before them sit left of the household, the rest right of it.
  const sibs = new Set(fresh(parents.flatMap(childrenOf).filter((id) => !own.has(id))))
  const row = order.brood(focus).filter((id) => id === focus || sibs.has(id))
  const siblingsLeft = Math.max(0, row.indexOf(focus))
  const siblings = row
    .filter((id) => id !== focus)
    .map((id) => ({
      id,
      half: links.halfSiblings(focus, id),
      foster: ![...links.parentsOf(id)].some((p) => mine.has(p)),
    }))
  const families: FocusView['families'] = []
  if (parents.length > 0) {
    for (const id of row) {
      const theirs = order.parentsOf(id)
      const last = families.at(-1)
      if (last && sameSet(last.parents, theirs)) {
        last.ids.push(id)
      } else {
        families.push({ parents: theirs, ids: [id] })
      }
    }
  }
  const kids = fresh(childrenOf(focus))
  const children = order.groups(focus, kids)
  const descendants: FocusView['descendants'] = []
  // Claimed in the row's stored order, so who shows someone met twice doesn't hang on the reordering; then left to
  // right in their parents' order.
  let claimIn = kids
  let across = children.flatMap((g) => g.ids)
  for (let depth = 2; claimIn.length > 0; depth++) {
    const row = claimIn.flatMap((of) => order.groups(of, fresh(childrenOf(of))).map((g) => ({ of, depth, ...g })))
    row.sort((x, y) => across.indexOf(x.of) - across.indexOf(y.of))
    descendants.push(...row)
    across = row.flatMap((g) => g.ids)
    claimIn = across
  }
  return { grandparents, parents, siblings, siblingsLeft, families, partners, formerPartners, children, descendants }
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id))

// One order for each set of brothers and sisters (everyone linked through a shared parent), whoever is centered
// (owner, 2026-12-20): the siblings row, each parent's children row, grandchildren and the parents row all follow it,
// so nobody changes places as the view moves around the family.
function familyOrder(links: FamilyLinks) {
  const broods = new Map<string, string[]>()
  const brood = (child: string) => {
    let ids = broods.get(child)
    if (!ids) {
      ids = buildBrood(links, child)
      for (const id of ids) broods.set(id, ids)
      broods.set(child, ids)
    }
    return ids
  }
  const sort = (ids: string[]) => (ids.length < 2 ? ids : [...ids].sort((a, b) => brood(a).indexOf(a) - brood(b).indexOf(b)))
  return {
    brood,
    sort,
    // A parent's children in the family's order, never regrouped: a new household starts wherever the other parent
    // changes, so cards keep their places though a household mixing foster links shows as two.
    groups: (parent: string, ids: string[]) => {
      const out: { with: string[]; ids: string[] }[] = []
      for (const child of sort(ids)) {
        const others = otherParents(links, parent, child)
        const last = out.at(-1)
        if (last && last.with.join(' ') === others.join(' ')) {
          last.ids.push(child)
        } else {
          out.push({ with: others, ids: [child] })
        }
      }
      return out
    },
    // Parents as the family's first child with the same parents lists them, so brothers and sisters agree.
    parentsOf: (child: string) => {
      const mine = [...new Set(treeParentsOf(links, child))]
      const same = (id: string) => {
        const theirs = new Set(treeParentsOf(links, id))
        return theirs.size === mine.length && mine.every((p) => theirs.has(p))
      }
      const first = brood(child).find(same) ?? child
      return [...new Set(treeParentsOf(links, first))]
    },
  }
}

// A parent's children in the order their view shows them.
export function childrenInOrder(links: FamilyLinks, parent: string) {
  return familyOrder(links).sort(allChildren(links, parent))
}

// The parent with the most children lays out the family first, each next parent (sharing a child with those placed)
// then slots their other children in beside their brothers and sisters, keeping that parent's own order.
function buildBrood(links: FamilyLinks, child: string) {
  const parents = new Set<string>()
  const kids = new Set([child])
  const queue = [child]
  while (queue.length > 0) {
    for (const p of treeParentsOf(links, queue.pop()!)) {
      if (parents.has(p)) continue
      parents.add(p)
      for (const c of allChildren(links, p)) {
        if (!kids.has(c)) {
          kids.add(c)
          queue.push(c)
        }
      }
    }
  }
  const remaining = [...parents].sort(byMostChildren(links))
  let order: string[] = []
  while (remaining.length > 0) {
    const placed = new Set(order)
    const next = Math.max(0, remaining.findIndex((p) => allChildren(links, p).some((c) => placed.has(c))))
    const p = remaining.splice(next, 1)[0]!
    order = mergeInto(order, childGroups(links, p, allChildren(links, p)).flatMap((g) => g.ids))
  }
  return order.length > 0 ? order : [child]
}

// Adds the new ones in `line` beside their neighbours there, keeping the order already set.
function mergeInto(order: string[], line: string[]) {
  const out = [...order]
  const placed = new Set(out)
  const first = line.findIndex((id) => placed.has(id))
  if (first < 0) return [...out, ...line.filter((id) => !placed.has(id))]
  out.splice(out.indexOf(line[first]!), 0, ...line.slice(0, first).filter((id) => !placed.has(id)))
  let anchor = line[first]!
  for (const id of line.slice(first + 1)) {
    if (!out.includes(id)) out.splice(out.indexOf(anchor) + 1, 0, id)
    anchor = id
  }
  return out
}

// A parent's children as their view would group them: one group per other family parent, so each marriage shows as
// its own household. A foster link doesn't split a child from their household, and a foster child sits in the group
// with no other parent. Each group is in its one order (groupOrder), whichever parent's view it's in.
function childGroups(links: FamilyLinks, parent: string, ids: string[]) {
  return storedGroups(links, parent, ids).map((g) => {
    const order = groupOrder(links, parent, g.with)
    const mine = new Set(g.ids)
    const placed = order.filter((id) => mine.has(id))
    return { ...g, ids: [...placed, ...g.ids.filter((id) => !placed.includes(id))] }
  })
}
// The child's other family parents, none for a foster child, so a foster link doesn't split a child from their
// household.
const otherParents = (links: FamilyLinks, parent: string, child: string) =>
  links.parentsOf(child).has(parent) ? [...links.parentsOf(child)].filter((p) => p !== parent).sort() : []

function storedGroups(links: FamilyLinks, parent: string, ids: string[]) {
  const byOtherParent = new Map<string, string[]>()
  for (const child of ids) {
    const key = otherParents(links, parent, child).join(' ')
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

function atOuterEnds(ids: string[], outer: ReadonlySet<string>, leftFirst: boolean) {
  const out = ids.filter((id) => outer.has(id))
  const rest = ids.filter((id) => !outer.has(id))
  const slots = out.map((_, i) => ((i % 2 === 0) === leftFirst ? Math.floor(i / 2) : ids.length - 1 - Math.floor(i / 2)))
  const taken = new Set(slots)
  return ids.map((_, slot) => (taken.has(slot) ? out.shift()! : rest.shift()!))
}
