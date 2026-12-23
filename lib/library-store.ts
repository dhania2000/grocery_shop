'use client'

import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Product } from './db'
import { buildView, familyNames, type Group, type Library } from './library'
import { send } from './sync'

const load = async () => ({ lib: (await db.meta.get('library'))?.value as Library | undefined, own: await db.groups.toArray() })
/** The shared library on this phone, with the shop's own parents and types over it. */
export async function groupMap() {
  const { lib, own } = await load()
  return new Map<string, Group>([...(lib?.groups ?? []), ...own].map((g) => [g.uuid, g]))
}
export const useGroups = () => useLiveQuery(groupMap, [])

/** Items as the screens need them: with the names and photo of their family. */
export async function familyProducts(): Promise<Product[]> {
  const [list, groups] = [await db.products.toArray(), await groupMap()]
  return list.map((p) => {
    const g = p.groupUuid ? groups.get(p.groupUuid) : undefined
    if (!g) return p
    const parent = g.parentUuid ? groups.get(g.parentUuid) : g
    return { ...p, family: familyNames(g.uuid, groups), parentUuid: parent?.uuid, familyPhoto: g.image ?? parent?.image }
  })
}

export function useLibrary() {
  const d = useLiveQuery(async () => ({ ...(await load()), products: await familyProducts() }), [])
  return useMemo(() => d && { view: buildView(d.lib, d.own, d.products), products: d.products, ready: !!d.lib }, [d])
}

export type GroupInput = Pick<Group, 'level' | 'nameHi' | 'category'> & Partial<Group>
/** Works without internet: whatever is saved next may already point to the id given back. */
export async function saveGroup(g: GroupInput) {
  const nameHi = g.nameHi.trim()
  if (!nameHi) throw new Error('नाम डालें')
  const row = { level: g.level, parentUuid: g.level === 'type' ? g.parentUuid ?? null : null, nameHi, category: g.category, aliases: g.aliases ?? [], mode: g.mode ?? ('packed' as const), active: g.active ?? true }
  const more = { nameEn: g.nameEn?.trim() || undefined, roman: g.roman?.trim() || undefined, description: g.description?.trim() || undefined, image: g.image || undefined }
  const id = await send('group.save', { uuid: g.uuid ?? null, ...row, nameEn: more.nameEn ?? null, roman: more.roman ?? null, description: more.description ?? null, image: more.image ?? null }, {
    apply: (id) => db.groups.put({ ...row, ...more, uuid: g.uuid ?? id, sort: g.sort ?? 5000, ...(g.uuid ? (g.own ? { own: true } : {}) : { own: true }) }),
  })
  return g.uuid ?? id
}
export const placeProducts = (items: { productUuid: string; groupUuid: string | null }[]) => send('product.group', { items }, {
  apply: async () => { for (const i of items) await db.products.update(i.productUuid, { groupUuid: i.groupUuid, masterUuid: null }) },
})
/** Pinned to the top of the bill, or taken out of use. Nothing is ever deleted. */
export const markProduct = (uuid: string, set: { favorite?: boolean; active?: boolean }) => send('product.bulk', { uuids: [uuid], ...set }, { apply: () => db.products.update(uuid, set) })
