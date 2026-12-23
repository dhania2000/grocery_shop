'use client'

import Dexie from 'dexie'

/** Reads the first version's phone-only books. They are only read, never changed. */
export async function readLegacy() {
  if (!(await Dexie.exists('apni-dukaan'))) return null
  const old = new Dexie('apni-dukaan')
  try {
    await old.open()
    const get = async (t: string) => (old.tables.some((x) => x.name === t) ? ((await old.table(t).toArray()) as Record<string, any>[]) : [])
    const int = (v: unknown) => Math.max(0, Math.round(Number(v) || 0))
    const [p, c, s] = await Promise.all([get('products'), get('customers'), get('suppliers')])
    return {
      products: p.filter((x) => x.nameHi).map((x) => ({ nameHi: String(x.nameHi), nameEn: x.nameEn || null, category: String(x.category || 'अन्य सामान'), mode: x.mode, pricePaise: int(x.pricePaise), costPaise: int(x.costPaise), stock: Math.max(0, Number(x.stock) || 0), minStock: Math.max(0, Number(x.minStock) || 0) })),
      customers: c.filter((x) => x.name).map((x) => ({ name: String(x.name), mobile: x.mobile || null, village: x.village || null, type: x.type === 'monthly' ? 'monthly' as const : 'udhar' as const, balancePaise: Math.round(Number(x.balancePaise) || 0) })),
      suppliers: s.filter((x) => x.name).map((x) => ({ name: String(x.name), mobile: x.mobile || null, village: x.village || null, balancePaise: Math.round(Number(x.balancePaise) || 0) })),
    }
  } finally { old.close() }
}
