import { z } from 'zod'
import { moveMoney, type Ctx, type Line } from '../engine'

export const MAX = 100_000_000_00
export const paise = z.number().int().min(0).max(MAX)
export const positive = z.number().int().min(1, 'रकम डालें').max(MAX)
export const qty = z.number().positive('मात्रा डालें').max(1e9)
export const text = (max: number) => z.string().trim().max(max)
export const optText = (max: number) => text(max).nullish().transform((v) => v || null)
export const uuid = z.uuid()
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
export const optDate = date.nullish().transform((v) => v ?? null)
export const mobile = z.string().trim().nullish().transform((v) => v || null)
  .refine((v) => v === null || /^[6-9]\d{9}$/.test(v), 'मोबाइल नंबर 10 अंक का होना चाहिए')
export const id = z.number().int().positive()
export const money = z.object({ method: z.enum(['cash', 'upi', 'bank', 'wallet']), accountId: id.optional() })
export const tender = money.extend({ paise: positive })
export type Tender = z.output<typeof tender>
export const sum = (list: { paise: number }[]) => list.reduce((s, p) => s + p.paise, 0)

/** Receives (+1) or pays (−1) every part of a mixed payment. */
export async function moveTenders(ctx: Ctx, list: Tender[], sign: 1 | -1, ref: { type: string; id: number | null; no?: string; note?: string }, kind = 'other') {
  const lines: Line[] = []
  for (const t of list) lines.push(await moveMoney(ctx, t, sign * t.paise, kind, ref))
  return lines
}
