import type { Tree, TreePerson } from '../api/tree'
import { familyLinks, type FamilyLinks } from './familyLinks'

type Gender = TreePerson['gender']
type Kin = { up: number; down: number }

export const gendered = (gender: Gender, male: string, female: string, other: string) =>
  gender === 'male' ? male : gender === 'female' ? female : other

const greats = (n: number) => 'great-'.repeat(Math.max(0, n))

const ordinals = ['', 'second ', 'third ', 'fourth ', 'fifth ']
const ordinal = (n: number) => {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')
  return `${n}${suffix} `
}
const removals = ['', ' once removed', ' twice removed']

// "Cousin", "second cousin", "cousin once removed": the degree from the nearer generation, removed by the gap.
const cousinWord = (up: number, down: number) => {
  const degree = Math.min(up, down) - 1
  const gap = Math.abs(up - down)
  return `${ordinals[degree - 1] ?? ordinal(degree)}cousin${removals[gap] ?? ` ${gap} times removed`}`
}
// "Cousin-in-law once removed": the suffix goes on the relation, before any removal.
const inLaw = (word: string) =>
  word
    .split(' or ')
    .map((w) => w.replace(/( (?:once|twice|\d+ times) removed)?$/, '-in-law$1'))
    .join(' or ')

// Each person's relation to the viewer ("You", "Half-sister"), from parent links and couples by §3.4;
// someone the tree doesn't connect to the viewer has no entry.
export function relationsTo(tree: Tree, viewerId: string, links: FamilyLinks = familyLinks(tree)): Map<string, string> {
  const gender = new Map(tree.persons.map((p) => [p.id, p.gender]))
  const deceased = new Set(tree.persons.filter((p) => p.is_deceased).map((p) => p.id))
  // "Former" only for a couple who split up: one parted by a death keeps its word (owner, 2026-12-19).
  const former = (ended: boolean, a: string, b: string, word: string) => (ended && !deceased.has(a) && !deceased.has(b) ? `former ${word}` : word)
  const { parentsOf, fosterParentsOf, partnersOf } = links

  const ancestorCache = new Map<string, Map<string, number>>()
  // Each ancestor with its fewest generations up, the person themself at 0.
  const ancestors = (id: string) => {
    const cached = ancestorCache.get(id)
    if (cached) {
      return cached
    }
    const depth = new Map([[id, 0]])
    const queue = [id]
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i]!
      for (const parent of parentsOf(at)) {
        if (!depth.has(parent)) {
          depth.set(parent, depth.get(at)! + 1)
          queue.push(parent)
        }
      }
    }
    ancestorCache.set(id, depth)
    return depth
  }

  // Blood (or adoptive) kinship through the closest common ancestor: generations up from a, then down to b.
  const kin = (a: string, b: string): Kin | null => {
    const fromB = ancestors(b)
    let best: Kin | null = null
    for (const [id, up] of ancestors(a)) {
      const down = fromB.get(id)
      if (down !== undefined && (!best || up + down < best.up + best.down)) {
        best = { up, down }
      }
    }
    return best
  }

  // Full needs the same two or more parents; when the recorded parents prove neither full nor half, the
  // neutral word, rather than a guess (§3.4).
  const siblingWord = (a: string, b: string, g: Gender) => {
    const pa = parentsOf(a)
    const pb = parentsOf(b)
    if (links.halfSiblings(a, b)) {
      return gendered(g, 'half-brother', 'half-sister', 'half-sibling')
    }
    return pa.size >= 2 && pa.size === pb.size && [...pa].every((p) => pb.has(p)) ? gendered(g, 'brother', 'sister', 'sibling') : 'sibling'
  }

  // The word for someone of gender g standing where b stands from a. In-laws don't tell full from half.
  const kinWord = (a: string, b: string, { up, down }: Kin, g: Gender, inLaw = false): string | null => {
    if (up === 0 && down === 0) {
      return null
    }
    if (up === 0) {
      return down === 1
        ? gendered(g, 'son', 'daughter', 'child')
        : `${greats(down - 2)}${gendered(g, 'grandson', 'granddaughter', 'grandchild')}`
    }
    if (down === 0) {
      return up === 1
        ? gendered(g, 'father', 'mother', 'parent')
        : `${greats(up - 2)}${gendered(g, 'grandfather', 'grandmother', 'grandparent')}`
    }
    if (up === 1 && down === 1) {
      return inLaw ? gendered(g, 'brother', 'sister', 'sibling') : siblingWord(a, b, g)
    }
    if (down === 1) {
      const gr = greats(up - 2)
      return gendered(g, `${gr}uncle`, `${gr}aunt`, `${gr}aunt or ${gr}uncle`)
    }
    if (up === 1) {
      const gr = greats(down - 2)
      return gendered(g, `${gr}nephew`, `${gr}niece`, `${gr}niece or ${gr}nephew`)
    }
    return cousinWord(up, down)
  }

  // A family parent's partner who isn't the child's parent by any link (§3.4).
  const stepCouple = (child: string, person: string) =>
    parentsOf(child).has(person) || fosterParentsOf(child).has(person)
      ? undefined
      : [...parentsOf(child)]
          .flatMap((p) => partnersOf(p).map((c) => ({ ...c, parent: p })))
          .filter((c) => c.id === person)
          .sort((x, y) => Number(x.ended) - Number(y.ended))[0]

  const viewerParents = parentsOf(viewerId)
  const viewerFoster = fosterParentsOf(viewerId)
  // Step-siblings come only through a current couple: a former step-parent's later children were never family.
  const viewerStepParents = [...viewerParents]
    .flatMap((p) => partnersOf(p))
    .filter((c) => !c.ended && stepCouple(viewerId, c.id))

  const fosterWord = (id: string, g: Gender): string | null => {
    if (viewerFoster.has(id)) {
      return gendered(g, 'foster father', 'foster mother', 'foster parent')
    }
    if (fosterParentsOf(id).has(viewerId)) {
      return gendered(g, 'foster son', 'foster daughter', 'foster child')
    }
    const theirFoster = fosterParentsOf(id)
    if (
      [...viewerFoster].some((p) => theirFoster.has(p) || parentsOf(id).has(p)) ||
      [...theirFoster].some((p) => viewerParents.has(p))
    ) {
      return gendered(g, 'foster brother', 'foster sister', 'foster sibling')
    }
    return null
  }

  const word = (id: string): string | null => {
    const g = gender.get(id) ?? null

    const couple = partnersOf(viewerId).find((c) => c.id === id)
    if (couple) {
      return former(couple.ended, viewerId, id, couple.married ? gendered(g, 'husband', 'wife', 'spouse') : 'partner')
    }

    // A close blood tie wins; growing up together as foster family says more than distant cousinhood.
    const blood = kin(viewerId, id)
    if (blood && !(blood.up >= 2 && blood.down >= 2)) {
      return kinWord(viewerId, id, blood, g)
    }
    const foster = fosterWord(id, g)
    if (foster) {
      return foster
    }
    if (blood) {
      return kinWord(viewerId, id, blood, g)
    }

    const asStepParent = stepCouple(viewerId, id)
    if (asStepParent) {
      return former(asStepParent.ended, asStepParent.parent, id, gendered(g, 'stepfather', 'stepmother', 'step-parent'))
    }
    const asStepChild = stepCouple(id, viewerId)
    if (asStepChild) {
      return former(asStepChild.ended, asStepChild.parent, viewerId, gendered(g, 'stepson', 'stepdaughter', 'stepchild'))
    }
    // A step-parent's child; sharing a parent would have made them a sibling above.
    const viaStepParent = viewerStepParents.find((c) => parentsOf(id).has(c.id))
    if (viaStepParent) {
      return gendered(g, 'stepbrother', 'stepsister', 'step-sibling')
    }

    // In-laws: one couple hop from the above (§3.4), current couples before ended ones on either side.
    for (const pass of [false, true]) {
      // Your partner's family: their niece is your niece; their grandchild who isn't yours, a step-grandchild.
      for (const { id: partner, ended } of partnersOf(viewerId).filter((c) => c.ended === pass)) {
        const k = kin(partner, id)
        const w = k && kinWord(partner, id, k, g, true)
        if (k && w) {
          if (k.up === 1 && k.down >= 2) {
            return former(ended, viewerId, partner, w)
          }
          return former(ended, viewerId, partner, k.up === 0 ? `step-${w}` : inLaw(w))
        }
      }
      // Your relatives' partners: your aunt's husband is your uncle; your grandmother's, a step-grandfather.
      for (const { id: partner, ended } of partnersOf(id).filter((c) => c.ended === pass)) {
        const k = kin(viewerId, partner)
        const w = k && kinWord(viewerId, partner, k, g, true)
        if (k && w) {
          if (k.down === 1 && k.up >= 2) {
            return former(ended, id, partner, w)
          }
          return former(ended, id, partner, k.down === 0 ? `step-${w}` : inLaw(w))
        }
      }
    }
    return null
  }

  const labels = new Map<string, string>()
  for (const p of tree.persons) {
    if (p.id === viewerId) {
      labels.set(p.id, 'You')
      continue
    }
    const w = word(p.id)
    if (w !== null) {
      labels.set(p.id, w.charAt(0).toUpperCase() + w.slice(1))
    }
  }
  return labels
}
