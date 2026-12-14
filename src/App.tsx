import { useEffect, useState } from 'react'
import { api, session, type Perm, type State } from './api'
import { A, Ic, Logo, can, count, initials, isLate, type Run } from './ui'
import { Auth } from './Auth'
import { Onboarding, clearOnboardingDraft } from './Onboarding'
import { Invitation, invitationToken } from './Invitation'
import { Dashboard } from './Dashboard'
import { SlaMetrics } from './SlaMetrics'
import { Board, NewProblemModal, ProblemDetail } from './Problems'
import { Incidents } from './Incidents'
import { IncidentDetail } from './IncidentDetail'
import { Requests } from './Requests'
import { KnownErrors } from './KnownErrors'
import { Settings } from './Settings'
import { SKELETON } from './Skeletons'

const TABS = {
  panel: { nav: 'Panel', icon: 'chart', title: 'Panel', slug: 'panel' },
  sla: { nav: 'SLA', icon: 'clock', title: 'Métricas de SLA', slug: 'sla' },
  problemas: { nav: 'Problemas', icon: 'target', title: 'Problemas', slug: 'problemas' },
  incidentes: { nav: 'Incidentes', icon: 'alert', title: 'Incidentes', slug: 'incidentes' },
  solicitudes: { nav: 'Solicitudes', icon: 'inbox', title: 'Solicitudes', slug: 'solicitudes' },
  kedb: { nav: 'Errores conocidos', icon: 'book', title: 'Errores conocidos', slug: 'errores-conocidos' },
  config: { nav: 'Configuración', icon: 'gear', title: 'Configuración', slug: 'configuracion' },
} as const
export type Tab = keyof typeof TABS

// La ruta vive en el hash (#/incidentes/42): se puede compartir, recargar y usar Atrás.
function parseHash(): { tab: Tab; id: number } {
  const [, slug = '', id = ''] = location.hash.split('/')
  const tab = (Object.keys(TABS) as Tab[]).find((t) => TABS[t].slug === slug) ?? 'panel'
  return { tab, id: Number(id) || 0 }
}
const navigate = (t: Tab, id = 0) => {
  location.hash = `/${TABS[t].slug}${id ? `/${id}` : ''}`
}

// Lo que se lee debajo del título: el estado de la sección en una línea.
function headline(t: Tab, s: State) {
  const open = s.incidents.filter((i) => !i.resolvedAt)
  switch (t) {
    case 'incidentes': {
      const parts = [count(open.length, 'abierto', 'abiertos')]
      const late = open.filter(isLate).length
      const free = open.filter((i) => !i.assigneeId).length
      if (late) parts.push(count(late, 'vencido', 'vencidos'))
      if (free) parts.push(`${free} en la mesa de ayuda`)
      return parts.join(' · ')
    }
    case 'solicitudes': {
      const pending = s.requests.filter((i) => !i.resolvedAt)
      const parts = [count(pending.length, 'abierta', 'abiertas')]
      const late = pending.filter(isLate).length
      const free = pending.filter((i) => !i.assigneeId).length
      if (late) parts.push(count(late, 'vencida', 'vencidas'))
      if (free) parts.push(`${free} en la mesa de ayuda`)
      return parts.join(' · ')
    }
    case 'problemas': {
      const active = s.problems.filter((p) => p.status !== 'resuelto').length
      const known = s.problems.filter((p) => p.status === 'error_conocido').length
      return `${count(active, 'activo', 'activos')} · ${count(known, 'error conocido', 'errores conocidos')}${s.suggestions.length ? ` · ${count(s.suggestions.length, 'recurrencia', 'recurrencias')} sin investigar` : ''}`
    }
    case 'config':
      return `${s.industry} · ${s.users.length} de ${s.maxUsers + 1} usuarios${s.configVersions.length ? ` · versión ${s.configVersions.length}` : ''}`
    default:
      return ''
  }
}

// Qué secciones ve cada usuario: según los permisos de su rol y los módulos activos de la cuenta.
function allowedTabs(s: State): Tab[] {
  const p = (perm: Perm) => can(s, perm)
  const problems = s.config.modules.problems
  const tabs: [Tab, boolean][] = [
    ['panel', p('panel')],
    ['sla', s.config.modules.sla && p('panel')],
    ['problemas', problems && p('problemas')],
    ['incidentes', p('crear') || p('resolver')],
    // Solicitudes: con catálogo, o si ya hay alguna para seguir (el catálogo pudo quedar vacío después).
    ['solicitudes', (p('crear') || p('resolver')) && (s.config.requestTypes.length > 0 || s.requests.length > 0 || p('config'))],
    ['kedb', problems && (p('resolver') || p('problemas'))],
    ['config', p('config')],
  ]
  return tabs.filter(([, ok]) => ok).map(([t]) => t)
}

const storedTheme = () => {
  try {
    return localStorage.getItem('theme')
  } catch {
    return null
  }
}

export default function App() {
  const [logged, setLogged] = useState(session.active())
  const [state, setState] = useState<State | null>(null)
  const [route, setRoute] = useState(parseHash)
  useEffect(() => {
    const sync = () => setRoute(parseHash())
    addEventListener('hashchange', sync)
    return () => removeEventListener('hashchange', sync)
  }, [])
  const { tab, id: openId } = route // problema o incidente abierto en su sección (0 = la lista)
  // Cada sección (y cada detalle) se abre desde arriba, como una página nueva: no hereda el scroll de la anterior.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [tab, openId])
  const setTab = (t: Tab) => navigate(t)
  // Abre o cierra el detalle en la sección que se está mostrando (puede no ser la del link, si el rol no la ve).
  const setOpenId = (id: number) => {
    const allowed = state ? allowedTabs(state) : []
    navigate(allowed.length && !allowed.includes(route.tab) ? allowed[0] : route.tab, id)
  }
  const [related, setRelated] = useState(0) // incidente cerrado desde el que se registra uno relacionado
  const [modal, setModal] = useState(false)
  const [error, setError] = useState<{ message: string; offline: boolean } | null>(null)
  const [theme, setTheme] = useState(() => storedTheme() ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('theme', theme)
    } catch {
      // sin storage: el tema dura lo que dure la pestaña
    }
  }, [theme])

  // Al salir (cierre de sesión o sesión vencida) se borra el borrador del onboarding de este usuario en esta cuenta: la
  // cargada o, si todavía no se cargó (por ejemplo, al recargar con la sesión vencida), la que se recordó junto al token.
  const leave = () => {
    const { account, user } = state ? { account: state.id, user: state.me } : session.who()
    if (account && user) clearOnboardingDraft(account, user)
    session.set('')
    setLogged(false)
    setState(null)
    setError(null)
    // Quien entre después en la misma pestaña arranca en el Panel (o, si su rol no lo ve, en su primera sección).
    setTab('panel')
    setOpenId(0)
    setRelated(0)
    setModal(false)
  }
  const logout = () => {
    api.logout().catch(() => {})
    leave()
  }
  const run: Run = async (p, opts) => {
    try {
      const s = await p
      session.setWho(s.id, s.me)
      // Cuenta ya configurada: si quedó un borrador (por ejemplo, terminó el onboarding en otro dispositivo), se borra.
      if (s.onboarded) clearOnboardingDraft(s.id, s.me)
      setState(s)
      setError(null)
      return s
    } catch (e) {
      if ('expired' in (e as object)) leave() // la sesión venció o el servidor se reinició
      else if (opts?.onError) opts.onError((e as Error).message)
      else setError({ message: (e as Error).message, offline: 'offline' in (e as object) })
      return null
    }
  }
  const load = () => run(api.state())
  useEffect(() => {
    if (logged) load()
  }, [logged])

  const invite = invitationToken()
  if (invite) return <Invitation token={invite} />
  if (!logged) return <Auth onEnter={() => setLogged(true)} />
  if (state && !state.onboarded && can(state, 'config'))
    return <Onboarding state={state} run={run} onDone={(createdTicket) => setTab(createdTicket ? 'incidentes' : 'panel')} onLogout={logout} />

  const tabs = state ? allowedTabs(state) : []
  const current = !state || tabs.includes(tab) ? tab : (tabs[0] ?? 'incidentes')
  // El id del link es de su sección: si el rol no la ve y caímos en otra, no se abre un ticket o problema ajeno
  // con el mismo número (un #/problemas/5 compartido no abre el incidente #5).
  const shownId = current === tab ? openId : 0
  const go = (t: Tab, id = 0) => {
    navigate(t, id)
    setRelated(0)
  }
  const goProblem = tabs.includes('problemas') ? (id: number) => go('problemas', id) : undefined
  const goIncident = tabs.includes('incidentes') ? (id: number) => go('incidentes', id) : undefined
  const goConfig = tabs.includes('config') ? () => go('config') : undefined
  const me = state?.users.find((u) => u.id === state.me)
  const open = current === 'problemas' ? state?.problems.find((p) => p.id === shownId) : undefined
  const openInc =
    current === 'incidentes'
      ? state?.incidents.find((i) => i.id === shownId)
      : current === 'solicitudes'
        ? state?.requests.find((i) => i.id === shownId)
        : undefined
  // El detalle es el mismo para los dos tipos: vuelve, abre y relaciona dentro de su propia sección.
  const ticketTab: Tab = current === 'solicitudes' ? 'solicitudes' : 'incidentes'
  const counts: Partial<Record<Tab, number>> = state
    ? {
        problemas: state.problems.filter((p) => p.status !== 'resuelto').length,
        incidentes: state.incidents.filter((i) => !i.resolvedAt).length,
        solicitudes: state.requests.filter((i) => !i.resolvedAt).length,
        kedb: state.problems.filter((p) => p.status === 'error_conocido').length,
      }
    : {}
  const T = TABS[current]
  const Skeleton = SKELETON[current]
  const sub = state ? headline(current, state) : ''
  document.title = openInc ? `#${openInc.id} ${openInc.title} · Nexos` : open ? `P-${open.id} ${open.title} · Nexos` : `${T.title} · Nexos`

  return (
    <div className="tx-canvas">
      <div className="tx-app">
        <header className="tx-side" aria-label="Navegación principal">
          <div className="tx-brand side-brand">
            <Logo size={26} />
            <b>Nexos</b>
          </div>
          <div className="side-org">
            <div className="tx-strong">{state?.name ?? ' '}</div>
            <div className="tx-caption">{state?.industry || ' '}</div>
          </div>
          <nav className="tx-nav">
            {tabs.map((t) => (
              <A key={t} className="tx-nav-item" aria-current={t === current ? 'page' : undefined} aria-label={TABS[t].nav} onClick={() => go(t)}>
                <Ic n={TABS[t].icon} />
                <span className="lbl">{TABS[t].nav}</span>
                {counts[t] !== undefined && <span className="tx-count">{counts[t]}</span>}
              </A>
            ))}
          </nav>
          <div className="tx-side-foot">
            <div className="side-me" title={me ? [me.name, state?.roles.find((r) => r.id === me.roleId)?.name].filter(Boolean).join(' · ') : undefined}>
              <span className="tx-avatar">{me ? initials(me.name) : ''}</span>
              <div className="side-me-txt">
                <div className="tx-strong">{me?.name}</div>
                <div className="tx-caption">{state?.roles.find((r) => r.id === me?.roleId)?.name}</div>
              </div>
            </div>
            <button
              className="tx-btn ghost icon sm"
              aria-label={`Cambiar a modo ${theme === 'dark' ? 'claro' : 'oscuro'}`}
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            >
              <Ic n={theme === 'dark' ? 'sun' : 'moon'} />
            </button>
            <button className="tx-btn ghost icon sm" aria-label="Cerrar sesión" onClick={logout}>
              <Ic n="logout" />
            </button>
          </div>
        </header>

        <main className="tx-main" aria-busy={!state && !error}>
          {!open && !openInc && (
            <header className="tx-top">
              <div>
                <h1 className="tx-h1">{T.title}</h1>
                {sub && <p>{sub}</p>}
              </div>
              <div className="tx-row">
                {current === 'problemas' && (
                  <button
                    className="tx-btn ghost"
                    disabled={!state}
                    onClick={() => {
                      // El modal muestra los errores de su propio envío, no un aviso anterior.
                      setError(null)
                      setModal(true)
                    }}
                  >
                    <Ic n="edit" />
                    Registrar un problema manualmente
                  </button>
                )}
              </div>
            </header>
          )}

          {error && state && (
            <div className="tx-banner" role="status">
              <Ic n={error.offline ? 'offline' : 'warn'} />
              <span className="grow">{error.message}</span>
              {error.offline ? (
                <button className="tx-btn ghost sm" onClick={() => run(api.state())}>
                  <Ic n="retry" />
                  Reintentar
                </button>
              ) : (
                <button className="tx-btn ghost icon sm" aria-label="Cerrar aviso" onClick={() => setError(null)}>
                  <Ic n="x" />
                </button>
              )}
            </div>
          )}

          {!state && error && (
            <section className="tx-solid" style={{ borderRadius: 'var(--radius-xl)' }}>
              <div className="tx-empty error" role="alert">
                <div className="tx-empty-ic tx-glass-strong">
                  <Ic n="offline" size="xl" />
                </div>
                <h2 className="tx-h2">No pudimos conectar con el servidor</h2>
                <p>Revisá tu conexión y volvé a intentar.</p>
                <div className="tx-actions">
                  <button className="tx-btn primary" onClick={load}>
                    <Ic n="retry" />
                    Reintentar ahora
                  </button>
                </div>
              </div>
            </section>
          )}

          {!state && !error && <Skeleton />}

          {state && !state.onboarded && (
            <div className="tx-inline-empty">El titular de la cuenta todavía está configurando la ticketera. Volvé a entrar en un rato.</div>
          )}
          {state && tabs.length === 0 && state.onboarded && (
            <div className="tx-inline-empty">Tu rol no tiene secciones habilitadas. Pedile acceso al titular de la cuenta.</div>
          )}
          {state && state.onboarded && tabs.includes(current) && (
            <>
              {current === 'panel' && <Dashboard state={state} openProblem={goProblem} />}
              {current === 'sla' && <SlaMetrics state={state} run={run} goIncident={goIncident} />}
              {current === 'problemas' && open && <ProblemDetail p={open} state={state} run={run} back={() => setOpenId(0)} goIncident={goIncident} />}
              {current === 'problemas' && !open && <Board state={state} run={run} open={setOpenId} />}
              {openInc && (
                <IncidentDetail
                  key={openInc.id}
                  i={openInc}
                  state={state}
                  run={run}
                  error={error?.message}
                  back={() => go(ticketTab)}
                  goProblem={goProblem}
                  goIncident={(id) => go(ticketTab, id)}
                  onRelated={(id) => {
                    go(ticketTab)
                    setRelated(id)
                  }}
                />
              )}
              {current === 'incidentes' && !openInc && (
                <Incidents state={state} run={run} goProblem={goProblem} open={(id) => go('incidentes', id)} related={related} setRelated={setRelated} error={error?.message} />
              )}
              {current === 'solicitudes' && !openInc && (
                <Requests state={state} run={run} open={(id) => go('solicitudes', id)} related={related} setRelated={setRelated} goConfig={goConfig} error={error?.message} />
              )}
              {current === 'kedb' && <KnownErrors state={state} goProblem={goProblem} goIncidents={() => go('incidentes')} />}
              {current === 'config' && <Settings key={state.id} state={state} run={run} />}
            </>
          )}
        </main>
      </div>

      {modal && state && (
        <NewProblemModal
          services={state.config.services}
          run={run}
          error={error?.message}
          onClose={() => setModal(false)}
          onCreated={(id) => go('problemas', id)}
        />
      )}
    </div>
  )
}
