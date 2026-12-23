'use client'

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-5 p-6 text-center">
      <h1 className="font-heading text-3xl font-bold">कुछ गड़बड़ हो गई</h1>
      <p className="text-lg">आपका लिखा हुआ हिसाब सुरक्षित है।</p>
      <button type="button" onClick={reset} className="min-h-14 rounded-2xl bg-primary px-6 text-xl font-bold text-primary-foreground">फिर से खोलें</button>
      {error.digest && <p className="text-sm text-muted-foreground">कोड: {error.digest}</p>}
    </main>
  )
}
