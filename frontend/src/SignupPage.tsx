import { useState, type FormEvent } from 'react'
import { signup } from './api.ts'
import { AuthLayout } from './AuthLayout.tsx'
import { FormError, SubmitButton } from './FormParts.tsx'
import { Link } from './Link.tsx'

// The same rules as the backend's sign-up, checked here first so mistakes show at once.
export function SignupPage({ onSignup }: { onSignup: () => Promise<void> }) {
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isSending, setIsSending] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setIsSending(true)
    try {
      await signup(username, displayName, password)
      await onSignup()
    } catch (error) {
      setError((error as Error).message)
      setIsSending(false)
    }
  }

  return (
    <AuthLayout>
      <form className="login-form" onSubmit={handleSubmit}>
        <div>
          <h2>Create an account</h2>
          <p className="muted">
            Already have one? <Link href="/">Sign in</Link>
          </p>
        </div>
        <label className="field">
          Username
          <input
            className="input"
            value={username}
            onChange={(event) => setUsername(event.target.value.toLowerCase())}
            autoComplete="username"
            pattern="[a-z0-9_]{3,20}"
            aria-describedby="username-hint"
            required
          />
          <span id="username-hint" className="hint">
            3–20 lowercase letters, digits or _. You sign in with it.
          </span>
        </label>
        <label className="field">
          Display name
          <input
            className="input"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            autoComplete="name"
            minLength={2}
            maxLength={30}
            aria-describedby="name-hint"
            required
          />
          <span id="name-hint" className="hint">
            Shown next to your bids. No two people can have the same one.
          </span>
        </label>
        <label className="field">
          Password
          <input
            className="input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            minLength={8}
            aria-describedby="password-hint"
            required
          />
          <span id="password-hint" className="hint">
            At least 8 characters.
          </span>
        </label>
        <SubmitButton label={isSending ? 'Creating…' : 'Create account'} disabled={isSending} />
        <FormError message={error} />
      </form>
    </AuthLayout>
  )
}
