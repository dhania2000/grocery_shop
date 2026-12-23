'use client'

import { useActionState, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { login, setupOwner, type FormState } from '@/app/actions/auth'
import { BigButton, Field, inputClass } from '@/components/shared'

function ErrorText({ state }: { state: FormState }) {
  if (!state.error) return null
  return (
    <p role="alert" className="rounded-2xl bg-destructive/10 p-3 font-semibold text-destructive">
      {state.error}
    </p>
  )
}

function MobileInput() {
  return (
    <Field label="मोबाइल नंबर">
      <input
        name="mobile"
        required
        autoComplete="username"
        inputMode="numeric"
        maxLength={10}
        pattern="[6-9][0-9]{9}"
        className={`${inputClass} font-heading text-2xl tracking-wider`}
      />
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
  return (
    <form action={action} className="flex flex-col gap-4">
      <MobileInput />
      <PasswordInput name="password" label="पासवर्ड" autoComplete="current-password" />
      <ErrorText state={state} />
      <BigButton type="submit" disabled={pending}>
        {pending ? 'जाँच हो रही है…' : 'लॉगिन करें'}
      </BigButton>
      <p className="text-center text-muted-foreground">पासवर्ड भूल गए? दुकान मालिक से नया पासवर्ड लें।</p>
    </form>
  )
}

export function SetupOwnerForm({ needKey }: { needKey: boolean }) {
  const [state, action, pending] = useActionState(setupOwner, {})
  return (
    <form action={action} className="flex flex-col gap-4">
      <Field label="आपका नाम">
        <input name="name" required maxLength={150} autoComplete="name" className={inputClass} />
      </Field>
      <MobileInput />
      <PasswordInput name="password" label="नया पासवर्ड (कम से कम 8 अक्षर)" autoComplete="new-password" />
      <PasswordInput name="confirm" label="पासवर्ड फिर से डालें" autoComplete="new-password" />
      {needKey && (
        <Field label="सेटअप कोड (सर्वर की SETUP_KEY)">
          <input name="key" required autoComplete="off" className={inputClass} />
        </Field>
      )}
      <ErrorText state={state} />
      <BigButton type="submit" disabled={pending}>
        {pending ? 'खाता बन रहा है…' : 'मालिक का खाता बनाएँ'}
      </BigButton>
      <p className="text-center text-muted-foreground">यह खाता सिर्फ एक बार बनता है। बाकी कर्मचारी आप ऐप के अंदर से जोड़ेंगे।</p>
    </form>
  )
}
