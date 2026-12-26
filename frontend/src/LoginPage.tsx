import { useState, type FormEvent } from 'react'
import { login } from './api.ts'
import { AuthLayout } from './AuthLayout.tsx'
import { FormError, SubmitButton } from './FormParts.tsx'
import { Link } from './Link.tsx'

// The users that `npm run db:seed` adds.
const DEMO_USERS = ['asha', 'ravi', 'meera']

export function LoginPage({ onLogin }: { onLogin: () => Promise<void> }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isSending, setIsSending] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setIsSending(true)
    try {
      await login(username, password)
      await onLogin()
    } catch (error) {
      setError((error as Error).message)
      setIsSending(false)
    }
  }

  return (
    <AuthLayout>
      <form className="login-form" onSubmit={handleSubmit}>
        <div>
          <h2>Sign in</h2>
          <p className="muted">
            New here? <Link href="/signup">Create an account</Link>
          </p>
        </div>
        <label className="field">
          Username
          <input
            className="input"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            placeholder="e.g. ravi"
            required
          />
        </label>
        <label className="field">
          Password
          <input
            className="input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        <SubmitButton label={isSending ? 'Signing in…' : 'Sign in'} disabled={isSending} />
        <FormError message={error} />
        <div className="demo-users">
          <span className="muted small">Demo bidders, password bidhub123</span>
          <div className="chips">
            {DEMO_USERS.map((name) => (
              <button type="button" key={name} className="chip" onClick={() => setUsername(name)}>
                {name}
              </button>
            ))}
          </div>
        </div>
      </form>
    </AuthLayout>
  )
}
