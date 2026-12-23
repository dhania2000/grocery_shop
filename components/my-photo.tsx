'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Camera } from 'lucide-react'
import { lostPhoto } from '@/lib/photo'
import { upload } from '@/lib/sync'
import { cn } from '@/lib/utils'
import { PhotoPicker } from './auth/photo-picker'
import { Pic, useRun } from './kit'
import { useMe } from './me'
import { BigButton, Sheet } from './shared'

/** Photos already compared with the server since the app was opened. */
const checked = new Set<string>()

/** The signed-in person's own photo. A tap changes it, from the camera or the gallery. */
export function MyPhoto({ big }: { big?: boolean }) {
  const { me } = useMe()
  const { refresh } = useRouter()
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Blob | null>(null)
  const [saved, setSaved] = useState<string>()
  const [busy, run] = useRun()
  const photo = me?.photo
  useEffect(() => {
    if (!photo || checked.has(photo)) return
    checked.add(photo)
    void (async () => {
      const kept = await lostPhoto(photo)
      if (kept) { setSaved((await upload('person', kept)).url); refresh() }
    })().catch(() => checked.delete(photo))
  }, [photo, refresh])
  if (!me) return null
  const src = saved ?? me.photo
  const close = () => { setOpen(false); setPicked(null) }
  const save = async () => {
    if (await run(async () => { setSaved((await upload('person', picked!)).url) }, 'फोटो बदल गई')) { close(); refresh() }
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={src ? 'अपनी फोटो बदलें' : 'अपनी फोटो लगाएँ'} className="relative shrink-0 rounded-full">
        <Pic key={src} src={src} alt={me.name} className={cn('rounded-full', big ? 'size-20' : 'size-14')} />
        <span aria-hidden="true" className="absolute -bottom-1 -right-1 flex size-6 items-center justify-center rounded-full border-2 border-background bg-primary text-primary-foreground"><Camera className="size-3.5" /></span>
      </button>
      <Sheet open={open} onClose={close} title={src ? 'फोटो बदलें' : 'फोटो लगाएँ'}>
        <div className="flex flex-col gap-4">
          <PhotoPicker value={picked} onChange={setPicked} now={src} />
          <BigButton disabled={!picked || busy} onClick={() => void save()}>{busy ? 'सेव हो रही है…' : 'सेव करें'}</BigButton>
        </div>
      </Sheet>
    </>
  )
}
