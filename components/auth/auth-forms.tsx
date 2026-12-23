'use client'

import { startTransition, useActionState, useState } from 'react'
import Link from 'next/link'
import { Eye, EyeOff } from 'lucide-react'
import { login, signup, type FormState } from '@/app/actions/auth'
import { BigButton, Field, inputClass } from '@/components/shared'
import { PhotoPicker } from './photo-picker'

function ErrorText({ state }: { state: FormState }) {
  if (!state.error) return null
  return (
    <p role="alert" className="rounded-2xl bg-destructive/10 p-3 font-semibold text-destructive">
      {state.error}
    </p>
  )
}

/** At login the box is plain text, because an older account without an email still opens with its mobile number. */
function EmailInput({ strict }: { strict?: boolean }) {
  return (
    <Field label="ईमेल">
      <input name="email" required type={strict ? 'email' : 'text'} inputMode="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={190} placeholder="naam@gmail.com" className={inputClass} />
    </Field>
  )
}

function PasswordInput({ name, label, autoComplete }: { name: string; label: string; autoComplete: string }) {
  const [show, setShow] = useState(false)
  return (
    <Field label={label}>
      <span className="relative flex">
        <input
          name={name}
          required
          minLength={8}
          type={show ? 'text' : 'password'}
          autoComplete={autoComplete}
          className={`${inputClass} pr-14`}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? 'पासवर्ड छुपाएँ' : 'पासवर्ड दिखाएँ'}
          className="absolute inset-y-0 right-1 flex w-12 items-center justify-center text-muted-foreground"
        >
          {show ? <EyeOff className="size-6" aria-hidden="true" /> : <Eye className="size-6" aria-hidden="true" />}
        </button>
      </span>
    </Field>
  )
}

export function LoginForm() {
  const [state, action, pending] = useActionState(login, {})
  // Sent by hand so that a wrong password does not empty the email box.
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    startTransition(() => action(form))
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <EmailInput />
      <PasswordInput name="password" label="पासवर्ड" autoComplete="current-password" />
      <ErrorText state={state} />
      <BigButton type="submit" disabled={pending}>
        {pending ? 'जाँच हो रही है…' : 'लॉगिन करें'}
      </BigButton>
      <p className="text-center text-muted-foreground">पासवर्ड भूल गए? दुकान मालिक से नया पासवर्ड लें।</p>
      <SwitchLink text="नई दुकान है?" to="/signup" label="नया खाता बनाएँ" />
    </form>
  )
}

export function SignupForm() {
  const [state, action, pending] = useActionState(signup, {})
  const [photo, setPhoto] = useState<Blob | null>(null)
  // Sent by hand so that a mistake in one box does not empty the others.
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    if (photo) form.set('photo', photo, 'photo.jpg')
    startTransition(() => action(form))
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <PhotoPicker value={photo} onChange={setPhoto} />
      <Field label="दुकान का नाम">
        <input name="shop" required maxLength={150} autoComplete="organization" className={inputClass} />
      </Field>
      <Field label="आपका नाम">
        <input name="name" required maxLength={150} autoComplete="name" className={inputClass} />
      </Field>
      <EmailInput strict />
      <PasswordInput name="password" label="नया पासवर्ड (कम से कम 8 अक्षर)" autoComplete="new-password" />
      <PasswordInput name="confirm" label="पासवर्ड फिर से डालें" autoComplete="new-password" />
      <ErrorText state={state} />
      <BigButton type="submit" disabled={pending}>
        {pending ? 'खाता बन रहा है…' : 'खाता बनाएँ'}
      </BigButton>
      <SwitchLink text="पहले से खाता है?" to="/login" label="लॉगिन करें" />
    </form>
  )
}

function SwitchLink({ text, to, label }: { text: string; to: string; label: string }) {
  return (
    <p className="border-t pt-4 text-center text-lg">
      {text}{' '}
      <Link href={to} className="inline-flex min-h-12 items-center font-bold text-primary underline underline-offset-4">
        {label}
      </Link>
    </p>
  )
}
