// Swarming: en lugar de escalar el problema de nivel en nivel, lo investiga todo el equipo a la vez.
// Cada uno suma lo que vio como una pista; después el equipo la descarta o la marca como la solución.
import { useState } from 'react'
import { api, type Problem, type State, type SwarmKind } from './api'
import { FieldError, Ic, ago, can, count, initials, userName, type Run } from './ui'

const LABEL: Record<SwarmKind, string> = { pista: 'Pista', descartado: 'Descartado', hallazgo: 'Solución' }
// La solución arriba, después las pistas y al final lo descartado; dentro de cada grupo, lo más nuevo primero.
const ORDER: Record<SwarmKind, number> = { hallazgo: 0, pista: 1, descartado: 2 }

export function SwarmPanel({ p, state, run }: { p: Problem; state: State; run: Run }) {
  const s = p.swarm
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const allowed = can(state, 'problemas') || can(state, 'resolver')
  const active = !!s && !s.closedAt
  const act = async (call: Promise<State>) => {
    setBusy(true)
    setError('')
    const ok = await run(call, { onError: setError })
    setBusy(false)
    return ok
  }

  if (!s && (p.status === 'resuelto' || !allowed)) return null
  const notes = s ? s.notes.map((n, i) => ({ ...n, i })).sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || b.i - a.i) : []
  const editable = active && allowed
  const mark = (i: number, kind: SwarmKind) => act(api.markSwarmNote(p.id, i, kind))

  return (
    <section className={`tx-side-card tx-solid swarm ${active ? 'on' : ''}`} aria-labelledby="sw-h">
      <div className="tx-section-head" style={{ margin: 0 }}>
        <h3 className="tx-h3" id="sw-h">
          Swarming
        </h3>
        {active && <span className="tx-badge analisis">En curso</span>}
      </div>

      {!s ? (
        <>
          <p className="tx-muted" style={{ fontSize: 13 }}>
            En lugar de pasarlo de mano en mano, invitá a todo el equipo a investigarlo ahora: cada uno suma lo que sabe.
          </p>
          <button type="button" className="tx-btn primary sm" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => act(api.startSwarm(p.id))}>
            <Ic n="target" />
            Abrir swarming
          </button>
        </>
      ) : (
        <>
          <div className="swarm-who">
            <span className="tx-caption" style={{ marginLeft: 0, marginRight: 4 }}>
              Investigan
            </span>
            {s.members.map((id) => (
              <span key={id} className="tx-avatar" title={userName(state.users, id, 'Usuario eliminado')}>
                {initials(userName(state.users, id, '?'))}
              </span>
            ))}
            <span className="tx-caption">
              {count(s.members.length, 'persona', 'personas')} · {active ? `desde ${ago(s.startedAt)}` : 'cerrado'}
            </span>
          </div>
          {notes.length === 0 ? (
            <div className="tx-inline-empty">Todavía no hay aportes.</div>
          ) : (
            <ol className="swarm-notes">
              {notes.map((n) => (
                <li key={n.i} className={`swarm-note k-${n.kind}`}>
                  <span className="tx-overline">{n.kind === 'hallazgo' ? '✓ Solución' : LABEL[n.kind]}</span>
                  <p>{n.text}</p>
                  <span className="tx-caption">
                    {userName(state.users, n.userId, 'Usuario eliminado')} · {ago(n.at)}
                  </span>
                  {editable && (
                    <div className="swarm-actions">
                      {n.kind === 'pista' && (
                        <>
                          <button type="button" disabled={busy} onClick={() => mark(n.i, 'hallazgo')}>
                            Marcar como solución
                          </button>
                          <button type="button" disabled={busy} onClick={() => mark(n.i, 'descartado')}>
                            Descartar
                          </button>
                        </>
                      )}
                      {n.kind !== 'pista' && (
                        <button type="button" disabled={busy} onClick={() => mark(n.i, 'pista')}>
                          {n.kind === 'hallazgo' ? 'Ya no es la solución' : 'Volver a considerar'}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
          {editable && (
            <form
              className="tx-stack"
              style={{ gap: 8 }}
              onSubmit={async (e) => {
                e.preventDefault()
                if (await act(api.swarmNote(p.id, text))) setText('')
              }}
            >
              <input className="tx-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Sumá una pista: qué viste o probaste" aria-label="Nueva pista" />
              <div className="tx-row" style={{ gap: 8 }}>
                <button className="tx-btn secondary sm" disabled={busy || !text.trim()}>
                  Aportar
                </button>
                {!s.members.includes(state.me) && (
                  <button type="button" className="tx-btn ghost sm" disabled={busy} onClick={() => act(api.joinSwarm(p.id))}>
                    Sumarme
                  </button>
                )}
                <button type="button" className="tx-btn ghost sm" disabled={busy} onClick={() => act(api.closeSwarm(p.id))}>
                  Cerrar swarming
                </button>
              </div>
            </form>
          )}
          {!active && allowed && p.status !== 'resuelto' && (
            <button type="button" className="tx-btn ghost sm" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => act(api.startSwarm(p.id))}>
              Volver a abrirlo
            </button>
          )}
        </>
      )}
      {error && <FieldError id="sw-e">{error}</FieldError>}
    </section>
  )
}
