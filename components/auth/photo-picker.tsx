'use client'

import { useEffect, useRef, useState } from 'react'
import { Camera, Images, User, X } from 'lucide-react'
import { shrink } from '@/lib/photo'

const button = 'flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl border-2 bg-card px-3 text-lg font-semibold'

/** A phone opens its own camera app; a computer has none, so the picture is taken inside the page. */
export const ownCamera = () => window.matchMedia('(pointer: coarse)').matches || !navigator.mediaDevices?.getUserMedia

/** The shopkeeper's photo, from the camera or from the gallery. It is made small here, before anything is sent. */
export function PhotoPicker({ value, onChange, now }: { value: Blob | null; onChange: (photo: Blob | null) => void; now?: string }) {
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const [url, setUrl] = useState('')
  const [live, setLive] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!value) return setUrl('')
    const u = URL.createObjectURL(value)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [value])

  const take = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setError('')
    try {
      if (!f.type.startsWith('image/')) throw new Error('not a photo')
      onChange(await shrink(f, 700))
    } catch {
      setError('यह फोटो नहीं खुली, दूसरी चुनें')
    }
  }
  const openCamera = () => {
    setError('')
    if (ownCamera()) camera.current?.click()
    else setLive(true)
  }

  return (
    <div role="group" aria-label="दुकानदार की फोटो" className="flex flex-col items-center gap-3">
      <div className="relative">
        {url || now
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={url || now} alt={url ? 'चुनी हुई फोटो' : 'अभी की फोटो'} className="size-28 rounded-full border-4 border-primary object-cover" />
          : <span className="flex size-28 items-center justify-center rounded-full bg-secondary text-secondary-foreground"><User className="size-14" aria-hidden="true" /></span>}
        {url && <button type="button" aria-label="फोटो हटाएँ" onClick={() => onChange(null)} className="absolute -right-2 -top-2 flex size-11 items-center justify-center rounded-full border-2 bg-card"><X className="size-5" aria-hidden="true" /></button>}
      </div>
      {!now && <p className="text-base text-muted-foreground">दुकानदार की फोटो (चाहें तो)</p>}
      <div className="flex w-full gap-3">
        <button type="button" onClick={openCamera} className={button}><Camera className="size-6" aria-hidden="true" />कैमरा</button>
        <button type="button" onClick={() => gallery.current?.click()} className={button}><Images className="size-6" aria-hidden="true" />गैलरी</button>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="user" className="hidden" aria-label="कैमरे से फोटो" onChange={(e) => void take(e)} />
      <input ref={gallery} type="file" accept="image/*" className="hidden" aria-label="गैलरी से फोटो" onChange={(e) => void take(e)} />
      {live && <LiveCamera onClose={(problem) => { setLive(false); setError(problem ?? '') }} onPhoto={(b) => { setLive(false); onChange(b) }} />}
      {error && <p role="alert" className="font-semibold text-destructive">{error}</p>}
    </div>
  )
}

/** The camera inside the page, for a computer. `whole`: the back camera and the full picture, for goods and papers; otherwise a square face photo. */
export function LiveCamera({ onPhoto, onClose, whole }: { onPhoto: (photo: Blob) => void; onClose: (problem?: string) => void; whole?: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })

  useEffect(() => {
    let stream: MediaStream | undefined
    let gone = false
    navigator.mediaDevices.getUserMedia({ video: whole ? { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } : { facingMode: 'user' }, audio: false }).then((s) => {
      // Closed while the browser was still asking: switch the camera off again.
      if (gone) return s.getTracks().forEach((t) => t.stop())
      stream = s
      if (video.current) video.current.srcObject = s
    }, () => { if (!gone) close.current('कैमरा नहीं खुला। कैमरे की अनुमति दें या गैलरी से चुनें।') })
    return () => { gone = true; stream?.getTracks().forEach((t) => t.stop()) }
  }, [whole])

  const snap = () => {
    const v = video.current!
    const side = Math.min(v.videoWidth, v.videoHeight)
    const [w, h] = whole ? [v.videoWidth, v.videoHeight] : [side, side]
    const c = document.createElement('canvas')
    const k = whole ? 1 : Math.min(1, 700 / side)
    c.width = Math.round(w * k)
    c.height = Math.round(h * k)
    c.getContext('2d')!.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, c.width, c.height)
    c.toBlob((b) => (b ? onPhoto(b) : onClose('फोटो नहीं खिंची, फिर से कोशिश करें')), 'image/jpeg', 0.85)
  }
  return (
    <div className="flex w-full flex-col gap-3">
      <video ref={video} autoPlay muted playsInline onLoadedMetadata={() => setReady(true)} className={`w-full rounded-3xl bg-muted ${whole ? 'max-h-[60dvh] object-contain' : 'aspect-square object-cover'}`} />
      <div className="flex gap-3">
        <button type="button" disabled={!ready} onClick={snap} className={`${button} border-primary bg-primary text-primary-foreground disabled:opacity-50`}>फोटो खींचें</button>
        <button type="button" onClick={() => onClose()} className={button}>रहने दें</button>
      </div>
    </div>
  )
}
