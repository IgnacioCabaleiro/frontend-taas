// La URL de la API se fija al compilar (VITE_API_URL); sin definir, apunta al backend local.
const API: string = import.meta.env.VITE_API_URL ?? 'http://localhost:8080/api'

export type Status = 'identificado' | 'en_analisis' | 'error_conocido' | 'resuelto'
export type Priority = 'alta' | 'media' | 'baja'
export type Perm = 'panel' | 'crear' | 'resolver' | 'problemas' | 'config'
// Respuestas del onboarding: cómo trabaja el cliente (ver Setup en el backend).
export type Setup = {
  template: string
  industry: string
  services: string[]
  team: boolean
  sla: boolean
  problems: boolean
  fields: boolean
  knownErrors?: boolean // arrancar con los errores conocidos típicos del rubro (solo con problems)
  // Opcionales: si no vienen, quedan los de la plantilla. Un número vacío viaja como null y el backend lo rechaza con su mensaje.
  responseHours?: Record<Priority, number | null> // solo se usan con sla
  waitsRequester?: boolean // solo con sla: suma "Esperando al solicitante", que pausa el SLA de resolución
  autoCloseDays?: number | null
}

export type Field = { key: string; label: string; type: 'text' | 'number' | 'select'; options: string[]; required: boolean }

// Lo que cada cliente configura a su medida.
export type Config = {
  modules: { sla: boolean; problems: boolean }
  services: string[]
  states: string[] // estados del incidente, en orden; el último es el de resolución (el cierre es una etapa aparte)
  slaHours: Record<Priority, number> // horas para resolver
  responseHours: Record<Priority, number> // horas para la primera respuesta
  pauseStates: string[] // estados que detienen el reloj de resolución (nunca el primero ni el último)
  autoCloseDays: number // días sin actividad tras los que un incidente resuelto se cierra solo
  fields: Field[]
  recurrenceMin: number
  recurrenceDays: number
  // Catálogo de solicitudes de servicio: qué se puede pedir y en cuántas horas se cumple. Vacío = sin solicitudes.
  requestTypes: RequestType[]
}

export type RequestType = { name: string; hours: number }

export type Role = { id: number; name: string; perms: Perm[]; locked: boolean }
export type User = { id: number; name: string; email: string; roleId: number; invite?: string; serviceDesk?: boolean } // invite: invitación pendiente (solo la ve quien configura)

// Un ticket: un incidente (algo dejó de funcionar) o una solicitud de servicio (un pedido estándar del catálogo).
// Las solicitudes vienen aparte, en State.requests: no tienen servicio, prioridad, impacto, urgencia ni problema
// (llegan vacíos) y su SLA es el del ítem del catálogo, sin vencimiento de primera respuesta.
export type Incident = {
  id: number
  kind: 'incidente' | 'solicitud'
  requestType: string // el ítem del catálogo de una solicitud; '' en un incidente
  title: string
  description: string
  service: string
  priority: Priority
  // De los que sale la prioridad (matriz impacto × urgencia). '' si la prioridad se eligió a mano (incidentes anteriores).
  impact: Priority | ''
  urgency: Priority | ''
  status: string // uno de config.states
  fields: Record<string, string>
  createdBy: number
  assigneeId: number // 0 = sin asignar
  problemId: number // 0 = sin problema
  createdAt: string
  dueAt?: string // vencimiento de la resolución, si el módulo SLA está activo (ya descuenta las pausas)
  resolvedAt?: string
  history: IncidentEvent[]
  responseDueAt?: string // vencimiento de la primera respuesta: se fija al registrar y nunca se mueve
  firstResponseAt?: string
  pausedAt?: string // si está, el reloj de resolución está detenido desde ese momento
  resolutionCode: ResolutionCode | '' // '' si no está resuelto (o es un resuelto anterior a los códigos)
  resolutionNote: string
  reopenCount: number
  closedAt?: string
  autoCloseHold: boolean // el solicitante respondió estando resuelto: ya no se cierra solo
  relatedIncidentId: number // 0 = ninguno; si no, el incidente cerrado que este continúa
  attachments: Attachment[]
  rating: number // 1 a 5; 0 = sin valorar
  ratingComment: string
  ratedAt?: string
}

// Archivo adjunto de un incidente. Lo ve cualquiera que vea el incidente, también quien lo reportó.
export type Attachment = { id: string; name: string; size: number; contentType: string; uploadedBy: number; uploadedAt: string }
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024
export const MAX_ATTACHMENTS = 10
export const ATTACHMENT_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.txt', '.log', '.csv', '.zip']

export type ResolutionCode = 'solucionado' | 'workaround' | 'duplicado' | 'sin_reproducir' | 'cancelado' | 'cumplida' | 'rechazada'
// Historial del incidente (userId 0 = Sistema). Quien solo reporta no recibe las notas.
export type IncidentEvent = {
  at: string
  kind: 'creado' | 'estado' | 'asignado' | 'problema' | 'respuesta' | 'nota' | 'resuelto' | 'reabierto' | 'cerrado' | 'relacionado' | 'adjunto'
  text: string
  userId: number
}
export type IncidentPatch = { status?: string; assigneeId?: number; problemId?: number; resolutionCode?: ResolutionCode; resolutionNote?: string }
export type NewIncident = {
  // Sin kind es un incidente. Una solicitud pide requestType (un ítem del catálogo); el título es opcional.
  kind?: 'incidente' | 'solicitud'
  requestType?: string
  title: string
  description?: string
  service?: string
  // El backend calcula la prioridad con la matriz; priority solo se usa si no vienen impacto ni urgencia.
  impact?: Priority
  urgency?: Priority
  priority?: Priority
  fields: Record<string, string>
  assigneeId?: number
  problemId?: number
  relatedIncidentId?: number
}

export type Problem = {
  id: number
  title: string
  description: string
  service: string
  status: Status
  ownerId: number
  rootCause: string
  workaround: string
  solution: string
  createdAt: string
  history: { at: string; kind: '' | 'analisis' | 'conocido' | 'resuelto' | 'comentario'; text: string; userId: number }[]
  workaroundShared: boolean // quienes reportan lo ven al escribir un incidente parecido
  workaroundUses: { incidentId: number; at: string; userId: number; failed: boolean }[]
  deflections: number // tickets que no se abrieron porque alcanzó el workaround
  review?: ProblemReview // revisión post-problema, una vez resuelto
  swarm?: Swarm
  preloaded: boolean // error conocido típico del rubro, cargado en el onboarding
}

// Simulador de SLA (ver SimulateSLA en el backend).
export type SimStat = { measured: number; late: number; simLate: number }
export type SimRow = { priority: string; resolution: SimStat; response: SimStat }
export type SimResult = { days: number; total: SimRow; rows: SimRow[]; changes: { id: number; title: string; priority: Priority; kind: 'resolucion' | 'respuesta'; wasLate: boolean }[] }

// Swarming: el equipo investiga un problema a la vez (ver Swarm en el backend).
export type SwarmKind = 'pista' | 'descartado' | 'hallazgo'
export type Swarm = { startedAt: string; startedBy: number; closedAt?: string; members: number[]; notes: { at: string; userId: number; kind: SwarmKind; text: string }[] }

export type ProblemReview = {
  whatHappened: string
  learned: string
  actions: { text: string; ownerId: number; due: string; done: boolean }[]
  at: string
  userId: number
}

// Sugerencias por similitud de texto (ver Knowledge en el backend).
export type ProblemHit = { problemId: number; title: string; service: string; status: Status; workaround: string; score: number; shared: string[] }
export type IncidentHit = { incidentId: number; title: string; status: string; resolved: boolean; problemId: number; score: number; shared: string[] }

// La cuenta del cliente, tal como la ve el usuario logueado (el backend ya recorta según sus permisos).
// Una foto de la configuración. Volver a una versión crea otra nueva: el historial solo crece.
export type ConfigVersion = { id: number; at: string; userId: number; changes: string[]; restoredFrom: number; config: Config }

export type State = {
  id: number
  name: string
  industry: string
  onboarded: boolean
  ownerId: number
  me: number
  maxUsers: number
  config: Config
  configVersions: ConfigVersion[] // solo con permiso de configurar
  roles: Role[]
  users: User[]
  incidents: Incident[] // solo incidentes
  requests: Incident[] // las solicitudes de servicio, aparte
  problems: Problem[]
  suggestions: { service: string; incidentIds: number[] }[]
  crossSuggestions: { terms: string[]; incidentIds: number[]; services: string[] }[] // el mismo síntoma en servicios distintos
}

// Métricas de SLA (GET /metrics/sla): sobre los incidentes creados en el período. Un porcentaje null = todavía no hay nada que medir.
export type SlaStat = { measured: number; late: number; compliance: number | null }
export type SlaGroup = {
  id: number // en el desglose por responsable, el usuario (0 = sin asignar)
  name: string
  incidents: number
  resolution: SlaStat
  response: SlaStat
  avgResolutionHours: number | null
  avgResponseHours: number | null
}
export type SlaRisk = { id: number; title: string; service: string; priority: Priority; assigneeId: number; kind: 'resolucion' | 'respuesta'; dueAt: string; late: boolean }
export type SlaMetrics = {
  days: number
  generatedAt: string
  total: SlaGroup
  byPriority: SlaGroup[]
  byService: SlaGroup[]
  byAssignee: SlaGroup[]
  trend: { from: string; to: string; incidents: number; resolution: SlaStat; response: SlaStat }[]
  atRisk: SlaRisk[]
}
export const SLA_PERIODS = [7, 30, 90] as const

export type KnownErrorSeed = { service: string; title: string; rootCause: string; workaround: string }
export type Template = { key: string; industry: string; config: Config; knownErrors: KnownErrorSeed[] }

// La sesión es un token que se guarda en el navegador; si el storage no está disponible, dura lo que la pestaña.
// Junto al token se recuerdan la cuenta y el usuario (0 = todavía no se sabe), para que al salir con la sesión vencida,
// antes de cargar la cuenta, se pueda borrar el borrador del onboarding de ese usuario. El login y el alta devuelven solo
// el token: los ids se guardan cuando llega el estado de la cuenta.
let token = ''
let account = 0
let user = 0
try {
  token = localStorage.getItem('token') ?? ''
  account = Number(localStorage.getItem('account')) || 0
  user = Number(localStorage.getItem('user')) || 0
} catch {
  // sin storage
}
export const session = {
  active: () => token !== '',
  who: () => ({ account, user }),
  // Un token nuevo (entrar, crear una cuenta) o vacío (salir) olvida la cuenta y el usuario anteriores.
  set(t: string) {
    token = t
    account = 0
    user = 0
    try {
      if (t) localStorage.setItem('token', t)
      else localStorage.removeItem('token')
      localStorage.removeItem('account')
      localStorage.removeItem('user')
    } catch {
      // sin storage
    }
  },
  setWho(accountId: number, userId: number) {
    if (accountId === account && userId === user) return
    account = accountId
    user = userId
    try {
      localStorage.setItem('account', String(accountId))
      localStorage.setItem('user', String(userId))
    } catch {
      // sin storage
    }
  },
}

async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(API + path, {
    method,
    // Con FormData el navegador pone el Content-Type (con el boundary del multipart).
    headers: { ...(!(body instanceof FormData) && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  }).catch(() => {
    throw Object.assign(new Error('No pudimos conectar con el servidor.'), { offline: true })
  })
  const data = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) throw Object.assign(new Error(data?.error ?? res.statusText), res.status === 401 ? { expired: true } : {})
  return data
}

// Toda llamada sobre la cuenta devuelve su estado completo actualizado.
const t = (path: string, body?: unknown, method = 'POST') => request<State>(path, body === undefined && method === 'POST' ? 'GET' : method, body)

export const api = {
  login: (b: { email: string; password: string }) => request<{ token: string }>('/login', 'POST', b),
  signup: (b: { company: string; name: string; email: string; password: string }) => request<{ token: string }>('/signup', 'POST', b),
  logout: () => request<null>('/logout', 'POST', {}),
  templates: () => request<Template[]>('/templates'),

  state: () => t('/state'),
  slaMetrics: (days: number) => request<SlaMetrics>(`/metrics/sla?days=${days}`),
  onboard: (setup: Setup) => t('/onboarding', setup),
  finishOnboarding: () => t('/onboarding/finish', {}),
  setConfig: (c: Config) => t('/config', c, 'PUT'),
  restoreVersion: (id: number) => t(`/config/versions/${id}/restore`, {}),

  addUser: (u: { name: string; email: string; password: string; roleId: number }) => t('/users', u),
  setUserRole: (id: number, roleId: number) => t(`/users/${id}`, { roleId }, 'PUT'),
  setServiceDesk: (id: number, on: boolean) => t(`/users/${id}/service-desk`, { on }, 'PUT'),
  deleteUser: (id: number) => t(`/users/${id}`, undefined, 'DELETE'),
  saveRole: (id: number, r: { name: string; perms: Perm[] }) => (id ? t(`/roles/${id}`, r, 'PUT') : t('/roles', r)),
  deleteRole: (id: number) => t(`/roles/${id}`, undefined, 'DELETE'),

  createIncident: (i: NewIncident) => t('/incidents', i),
  updateIncident: (id: number, patch: IncidentPatch) => t(`/incidents/${id}`, patch),
  comment: (id: number, text: string, isPublic: boolean) => t(`/incidents/${id}/comments`, { text, public: isPublic }),
  rate: (id: number, rating: number, comment: string) => t(`/incidents/${id}/rating`, { rating, comment }),
  reopen: (id: number, reason: string) => t(`/incidents/${id}/reopen`, { reason }),
  close: (id: number) => t(`/incidents/${id}/close`, {}),
  addAttachment: (id: number, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<State>(`/incidents/${id}/attachments`, 'POST', form)
  },
  removeAttachment: (id: number, attachmentId: string) => t(`/incidents/${id}/attachments/${attachmentId}`, undefined, 'DELETE'),
  // La descarga pide el token en un header: no sirve un <a href>, así que se baja el archivo y se entrega como blob.
  async attachmentBlob(id: number, attachmentId: string): Promise<Blob> {
    const res = await fetch(`${API}/incidents/${id}/attachments/${attachmentId}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }).catch(() => {
      throw Object.assign(new Error('No pudimos conectar con el servidor.'), { offline: true })
    })
    if (!res.ok) {
      const data = await res.json().catch(() => null)
      throw Object.assign(new Error(data?.error ?? res.statusText), res.status === 401 ? { expired: true } : {})
    }
    return res.blob()
  },
  createProblem: (p: Record<string, unknown>) => t('/problems', p),
  advance: (id: number, data: Record<string, string>) => t(`/problems/${id}/advance`, data),
  setOwner: (id: number, ownerId: number) => t(`/problems/${id}/owner`, { ownerId }),
  commentProblem: (id: number, text: string) => t(`/problems/${id}/comments`, { text }),

  matchKnowledge: (text: string, service: string) =>
    request<ProblemHit[]>(`/knowledge/match?${new URLSearchParams({ text, service })}`),
  related: (id: number) => request<{ problems: ProblemHit[]; incidents: IncidentHit[] }>(`/incidents/${id}/related`),
  applyWorkaround: (id: number, problemId: number) => t(`/incidents/${id}/workaround`, { problemId }),
  updateWorkaround: (id: number, text: string, shared: boolean) => t(`/problems/${id}/workaround`, { text, shared }, 'PUT'),
  deflect: (id: number) => t(`/problems/${id}/deflect`, {}),
  simulateSla: (input: { days: number; slaHours: Record<Priority, number>; responseHours: Record<Priority, number> }) =>
    request<SimResult>('/metrics/sla/simulate', 'POST', input),
  startSwarm: (id: number) => t(`/problems/${id}/swarm`, {}),
  joinSwarm: (id: number) => t(`/problems/${id}/swarm/join`, {}),
  swarmNote: (id: number, text: string) => t(`/problems/${id}/swarm/notes`, { kind: 'pista', text }),
  markSwarmNote: (id: number, n: number, kind: SwarmKind) => t(`/problems/${id}/swarm/notes/${n}`, { kind }, 'PUT'),
  closeSwarm: (id: number) => t(`/problems/${id}/swarm/close`, {}),
  invite: (u: { name: string; email: string; roleId: number }) => t('/invitations', u),
  invitation: (token: string) => request<{ name: string; email: string; company: string }>(`/invitations/${token}`),
  acceptInvite: (token: string, password: string) => request<{ token: string }>(`/invitations/${token}/accept`, 'POST', { password }),
  saveReview: (id: number, r: Pick<ProblemReview, 'whatHappened' | 'learned' | 'actions'>) => t(`/problems/${id}/review`, r, 'PUT'),
  setActionDone: (id: number, n: number, done: boolean) => t(`/problems/${id}/review/actions/${n}`, { done }, 'PUT'),
}
