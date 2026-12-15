import { useState, type FormEvent } from 'react'
import { login } from './api.ts'

export function LoginPage({ onLogin }: { onLogin: () => Promise<void> }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    try {
      await login(username, password)
      await onLogin()
    } catch (error) {
      setError((error as Error).message)
    }
  }

  return (
    <main className="card login">
      <h1>BidHub</h1>
      <form onSubmit={handleSubmit}>
        <label>
          Username
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            required
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        <button>Sign in</button>
        {error && <p className="bad" role="alert">{error}</p>}
      </form>
    </main>
  )
}
