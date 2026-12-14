// Ingreso y alta de cuenta (la contratación).
import { useState } from 'react'
import { api, session } from './api'
import { FieldError, Logo, fields } from './ui'

export function Auth({ onEnter }: { onEnter: () => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const login = mode === 'login'
  const switchTo = (m: 'login' | 'signup') => {
    setMode(m)
    setError('')
  }

  return (
    <div className="tx-canvas auth">
      <div className="auth-orbs" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <div className="auth-hero">
        <span className="auth-logo">
          <Logo size={44} />
        </span>
        <p className="auth-title">
          <span className="tx-grad auth-shine">Nexos</span>
        </p>
        <p className="auth-tagline">Incidentes, solicitudes y problemas en un solo lugar.</p>
      </div>
      <form
        key={mode}
        className="tx-modal tx-glass-strong auth-card"
        onSubmit={async (e) => {
          e.preventDefault()
          const f = fields(e.currentTarget)
          setBusy(true)
          try {
            const res = login ? await api.login({ email: f.email, password: f.password }) : await api.signup(f as Parameters<typeof api.signup>[0])
            session.set(res.token)
            onEnter()
          } catch (err) {
            setError((err as Error).message)
            setBusy(false)
          }
        }}
      >
        <div>
          <h1 className="tx-h2">{login ? 'Ingresá' : 'Creá tu cuenta'}</h1>
          {!login && <p className="tx-muted auth-sub">Vas a ser el titular: después sumás a tu equipo.</p>}
        </div>

        {!login && (
          <>
            <div className="tx-field">
              <label className="tx-label" htmlFor="a-c">
                Empresa
              </label>
              <input id="a-c" name="company" className="tx-input" autoComplete="organization" required />
            </div>
            <div className="tx-field">
              <label className="tx-label" htmlFor="a-n">
                Tu nombre
              </label>
              <input id="a-n" name="name" className="tx-input" autoComplete="name" required />
            </div>
          </>
        )}
        <div className="tx-field">
          <label className="tx-label" htmlFor="a-e">
            Email
          </label>
          <input id="a-e" name="email" type="email" className="tx-input" autoComplete="email" required />
        </div>
        <div className="tx-field">
          <label className="tx-label" htmlFor="a-p">
            Contraseña
          </label>
          <input
            id="a-p"
            name="password"
            type="password"
            className="tx-input"
            autoComplete={login ? 'current-password' : 'new-password'}
            minLength={login ? undefined : 8}
            aria-describedby={login ? undefined : 'a-p-h'}
            required
          />
          {!login && (
            <span className="tx-help" id="a-p-h">
              Al menos 8 caracteres.
            </span>
          )}
        </div>
        {error && <FieldError id="a-err">{error}</FieldError>}
        <button className="tx-btn primary lg auth-submit" disabled={busy}>
          {busy ? (login ? 'Ingresando…' : 'Creando…') : login ? 'Ingresar' : 'Crear cuenta'}
        </button>
        <p className="auth-switch">
          {login ? '¿No tenés cuenta?' : '¿Ya tenés cuenta?'}{' '}
          <button type="button" onClick={() => switchTo(login ? 'signup' : 'login')}>
            {login ? 'Crear cuenta' : 'Ingresar'}
          </button>
        </p>
      </form>
    </div>
  )
}
