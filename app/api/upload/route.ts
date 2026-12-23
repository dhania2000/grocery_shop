import { json, route } from '@/lib/server/api'
import { UserError } from '@/lib/server/errors'
import { saveFile } from '@/lib/server/files'

export const POST = route(async (me, req) => {
  if (Number(req.headers.get('content-length') ?? 0) > 6_000_000) throw new UserError('फ़ाइल 5 MB से छोटी होनी चाहिए')
  const form = await req.formData()
  const file = form.get('file')
  if (!(file instanceof File)) throw new UserError('फ़ाइल चुनें')
  return json(await saveFile(me, String(form.get('kind')), file, { uuid: String(form.get('job') ?? ''), name: String(form.get('name') ?? '') }))
}, 60)
