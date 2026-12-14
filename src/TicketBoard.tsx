// Tablero tipo Jira para incidentes y solicitudes: una columna por estado del flujo de la cuenta y una final
// de solo lectura con los cerrados. Arrastrar una tarjeta cambia su estado con las mismas acciones del detalle:
// al último estado abre el diálogo de resolución y un resuelto llevado a otra columna se reabre (pide el motivo).
import { useState, type DragEvent } from 'react'
import { api, type Incident, type State } from './api'
import { ReopenDialog, ResolveDialog } from './IncidentDetail'
import { A, Ic, Prio, Sla, can, count, fold, initials, isLate, isRequest, userName, type Run } from './ui'

export type View = 'lista' | 'tablero'

// Lista o tablero: se recuerda por sección en este navegador.
export function useView(section: string): [View, (v: View) => void] {
  const key = `view:${section}`
  const [view, setView] = useState<View>(() => {
    try {
      return localStorage.getItem(key) === 'tablero' ? 'tablero' : 'lista'
    } catch {
      return 'lista'
    }
  })
  return [
    view,
    (v) => {
      setView(v)
      try {
        localStorage.setItem(key, v)
      } catch {
        // sin storage: la vista dura lo que dure la pantalla
      }
    },
  ]
}

export function ViewToggle({ value, onChange }: { value: View; onChange: (v: View) => void }) {
  return (
    <div className="kb-views" role="group" aria-label="Vista">
      {(
        [
          ['lista', 'Lista', 'list'],
          ['tablero', 'Tablero', 'board'],
        ] as const
      ).map(([v, label, icon]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>
          <Ic n={icon} />
          {label}
        </button>
      ))}
    </div>
  )
}

const CLOSED = '__cerrado__'
// Como Jira: la columna de cerrados muestra solo lo cerrado en las últimas 2 semanas. Lo anterior sigue en la lista.
const CLOSED_DAYS = 14
const PRIO_RANK = { alta: 0, media: 1, baja: 2 }
const due = (i: Incident) => (i.dueAt ? +new Date(i.dueAt) : Infinity)
// Lo más urgente arriba, como el orden por defecto de la lista.
const urgent = (a: Incident, b: Incident) =>
  Number(isLate(b)) - Number(isLate(a)) || due(a) - due(b) || PRIO_RANK[a.priority] - PRIO_RANK[b.priority] || b.id - a.id

export function TicketBoard(props: {
  state: State
  run: Run
  kind: 'incidente' | 'solicitud' // qué muestra: sirve para los textos aunque no haya tickets
  tickets: Incident[]
  open: (id: number) => void
  error?: string
  showClosed?: () => void // pasa a la lista con el filtro de cerrados
}) {
  const { state, run, tickets, open } = props
  const { config, users } = state
  const states = config.states
  const resolvedState = states[states.length - 1]
  const canMove = can(state, 'resolver')
  const sla = config.modules.sla
  const req = props.kind === 'solicitud'

  const [q, setQ] = useState('')
  const mineKey = `board-mine:${state.id}:${state.me}:${props.kind}`
  const [mine, setMineState] = useState(() => {
    try {
      return localStorage.getItem(mineKey) === '1'
    } catch {
      return false
    }
  })
  const setMine = (v: boolean) => {
    setMineState(v)
    try {
      localStorage.setItem(mineKey, v ? '1' : '0')
    } catch {
      // sin storage: el filtro dura lo que dure la pantalla
    }
  }
  const [drag, setDrag] = useState<Incident | null>(null)
  const [over, setOver] = useState('')
  // Movimientos en curso: la tarjeta se ve en su columna nueva mientras se guarda.
  const [pending, setPending] = useState<Record<number, string>>({})
  const [dialog, setDialog] = useState<{ kind: 'resolver' | 'reabrir'; i: Incident } | null>(null)

  const column = (i: Incident) => pending[i.id] ?? (i.closedAt ? CLOSED : states.includes(i.status) ? i.status : states[0])

  // Qué columnas aceptan la tarjeta: cerrados y la columna "Cerrado" son de solo lectura.
  const accepts = (i: Incident, col: string) => {
    if (!canMove || i.closedAt || col === CLOSED || col === column(i)) return false
    if (i.resolvedAt) return col !== resolvedState // un resuelto solo sale de su columna reabriéndose
    return true
  }

  const needle = fold(q.trim()).replace(/^#/, '')
  const matching = tickets.filter(
    (i) =>
      (!mine || !canMove || i.assigneeId === state.me) &&
      (!needle || fold([String(i.id), i.title, i.service, i.requestType, userName(users, i.assigneeId, '')].join(' ')).includes(needle)),
  )
  const cutoff = Date.now() - CLOSED_DAYS * 24 * 60 * 60 * 1000
  const isOld = (i: Incident) => !!i.closedAt && +new Date(i.closedAt) < cutoff
  const old = matching.filter(isOld).length
  const shown = matching.filter((i) => !isOld(i))
  const cols = [...states.map((s) => ({ key: s, name: s })), { key: CLOSED, name: 'Cerrado' }]

  const drop = async (col: string) => {
    const i = drag
    setDrag(null)
    setOver('')
    if (!i || !accepts(i, col)) return
    if (i.resolvedAt) return setDialog({ kind: 'reabrir', i })
    if (col === resolvedState) return setDialog({ kind: 'resolver', i })
    setPending((p) => ({ ...p, [i.id]: col }))
    await run(api.updateIncident(i.id, { status: col }))
    setPending(({ [i.id]: _, ...rest }) => rest)
  }

  return (
    <div className="kb">
      <div className="kb-tools">
        <label className="inc-search">
          <Ic n="search" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar en el tablero"
            aria-label={req ? 'Buscar solicitudes en el tablero' : 'Buscar incidentes en el tablero'}
          />
        </label>
        {canMove && (
          <button type="button" className="tx-filter" aria-pressed={mine} onClick={() => setMine(!mine)}>
            <span className="tx-avatar kb-me">{initials(userName(users, state.me, ''))}</span>
            Asignados a mí
          </button>
        )}
        <span className="tx-caption kb-hint">
          {canMove ? 'Arrastrá una tarjeta para cambiar su estado. Los cerrados son de solo lectura.' : 'Para ver el detalle, abrí una tarjeta.'}
        </span>
      </div>

      <div className="kb-cols" role="list" aria-label={req ? 'Tablero de solicitudes' : 'Tablero de incidentes'}>
        {cols.map((c, k) => {
          const cards = shown.filter((i) => column(i) === c.key).sort(urgent)
          const ok = drag ? accepts(drag, c.key) : false
          const paused = config.pauseStates.includes(c.key)
          const kind = c.key === CLOSED ? 'closed' : c.key === resolvedState ? 'done' : k === 0 ? 'todo' : 'doing'
          return (
            <section
              key={c.key}
              role="listitem"
              aria-label={`${c.name}: ${count(cards.length, 'ticket', 'tickets')}`}
              className={`kb-col k-${kind} ${drag ? (ok ? 'can-drop' : column(drag) === c.key ? '' : 'no-drop') : ''} ${over === c.key && ok ? 'is-over' : ''}`}
              onDragOver={(e: DragEvent) => {
                if (!drag || !accepts(drag, c.key)) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                if (over !== c.key) setOver(c.key)
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver('')
              }}
              onDrop={(e) => {
                e.preventDefault()
                drop(c.key)
              }}
            >
              <header className="kb-col-head">
                <h3>{c.name}</h3>
                <span className="tx-count">{cards.length}</span>
                {paused && (
                  <span className="kb-tag" title="En este estado el reloj del SLA se detiene">
                    <Ic n="pause" />
                    <span className="sr-only">El SLA se pausa en este estado</span>
                  </span>
                )}
                {c.key === resolvedState && (
                  <span className="kb-tag ok" title="Soltar acá abre la resolución">
                    <Ic n="check" />
                    <span className="sr-only">Estado de resolución</span>
                  </span>
                )}
                {c.key === CLOSED && (
                  <span className="kb-tag" title={`Solo lectura · cerrados en los últimos ${CLOSED_DAYS} días`}>
                    <Ic n="lock" />
                  </span>
                )}
              </header>
              <div className="kb-list">
                {cards.map((i) => (
                  <Card
                    key={i.id}
                    i={i}
                    state={state}
                    sla={sla}
                    draggable={canMove && !i.closedAt && !pending[i.id]}
                    saving={!!pending[i.id]}
                    dragging={drag?.id === i.id}
                    open={open}
                    onDragStart={() => setDrag(i)}
                    onDragEnd={() => {
                      setDrag(null)
                      setOver('')
                    }}
                  />
                ))}
                {cards.length === 0 && <div className="kb-empty">{drag && ok ? 'Soltá acá' : 'Sin tickets'}</div>}
              </div>
              {c.key === CLOSED && old > 0 && (
                <p className="kb-older">
                  Se ocultan {req ? 'las cerradas' : 'los cerrados'} hace más de {CLOSED_DAYS} días ({old}).{' '}
                  {props.showClosed && <A onClick={props.showClosed}>Ver en la lista</A>}
                </p>
              )}
            </section>
          )
        })}
      </div>

      {dialog?.kind === 'resolver' && <ResolveDialog i={dialog.i} state={state} run={run} error={props.error} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'reabrir' && <ReopenDialog i={dialog.i} state={state} run={run} error={props.error} onClose={() => setDialog(null)} />}
    </div>
  )
}

function Card(props: {
  i: Incident
  state: State
  sla: boolean
  draggable: boolean
  saving: boolean
  dragging: boolean
  open: (id: number) => void
  onDragStart: () => void
  onDragEnd: () => void
}) {
  const { i, state, open } = props
  const req = isRequest(i)
  const who = state.users.find((u) => u.id === i.assigneeId)
  const sub = req ? (i.title !== i.requestType ? i.requestType : '') : i.service
  return (
    <article
      className={`kb-card ${props.draggable ? 'is-draggable' : ''} ${props.saving ? 'is-saving' : ''} ${props.dragging ? 'is-dragging' : ''}`}
      draggable={props.draggable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', String(i.id))
        props.onDragStart()
      }}
      onDragEnd={props.onDragEnd}
      onClick={(e) => {
        // El título ya es un link: el resto de la tarjeta abre el detalle con el mouse.
        if (!(e.target as HTMLElement).closest('a')) open(i.id)
      }}
    >
      <A className="kb-title" onClick={() => open(i.id)} aria-label={`Abrir #${i.id}: ${i.title}`}>
        {i.title}
      </A>
      {sub && <span className="kb-sub">{sub}</span>}
      {props.sla && !i.closedAt && <Sla i={i} />}
      {/* Como en Jira: tipo, número y prioridad a la izquierda; quién lo tiene, a la derecha. */}
      <div className="kb-card-foot">
        <span className={`kb-type ${req ? 'req' : 'inc'}`} title={req ? 'Solicitud' : 'Incidente'}>
          <Ic n={req ? 'inbox' : 'alert'} />
        </span>
        <span className="kb-id">#{i.id}</span>
        {i.reopenCount > 0 && (
          <span className="tx-reopen" title={`Reabierto ${count(i.reopenCount, 'vez', 'veces')}`}>
            <Ic n="recur" />
            {i.reopenCount > 1 ? `×${i.reopenCount}` : ''}
            <span className="sr-only">Reabierto</span>
          </span>
        )}
        {!req && <Prio p={i.priority} compact />}
        <span className={`tx-avatar kb-who ${who ? '' : 'none'}`} title={who ? who.name : 'Mesa de ayuda'}>
          {who ? initials(who.name) : <Ic n="user" />}
        </span>
      </div>
    </article>
  )
}
