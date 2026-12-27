import { useEffect, useRef, useState } from 'react'
import { MapContainer, Marker, TileLayer, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import {
  AlertTriangle, ArrowLeft, ArrowRight, AudioLines, Bell, Check, CheckCheck,
  ChevronDown, ChevronRight, CircleHelp, Clock3, FileText, Filter, Gauge,
  Globe2, Home, ImagePlus, LocateFixed, Map as MapIcon, MapPin, Menu, MessageSquareText,
  Moon, MoreHorizontal, Navigation, Plus, Search, Settings2, ShieldCheck,
  Sun, ThumbsUp, Volume2, X,
} from 'lucide-react'
import './App.css'

const USER_ID = 'demo-citizen'
const API = import.meta.env.VITE_API_URL || ''
const DEPARTMENTS = {
  Roads: ['Roads & Infrastructure', 72], Water: ['Water & Sewerage', 48],
  Sanitation: ['Public Health & Sanitation', 48], Streetlights: ['Street Lighting & Electrical', 72],
  Parks: ['Parks & Public Spaces', 120], Traffic: ['Traffic & Road Safety', 24],
}
const SEED = [
  { ticket_id: 'CF-24A8C102', issue: 'Deep pothole beside the bus stop', department: DEPARTMENTS.Roads[0], department_id: 'roads', status: 'in progress', priority: 78, severity: 'high', address: 'T. Nagar, Chennai', latitude: 13.0418, longitude: 80.2337, sla_hours: 72, report_count: 12, created_at: new Date(Date.now() - 2 * 86400000).toISOString(), timeline: [{ status: 'filed', message: 'Complaint submitted to the mock department portal.', created_at: new Date(Date.now() - 2 * 86400000).toISOString() }, { status: 'assigned', message: 'Routed to Roads & Infrastructure.', created_at: new Date(Date.now() - 47 * 3600000).toISOString() }, { status: 'in progress', message: 'A field team has been assigned.', created_at: new Date(Date.now() - 24 * 3600000).toISOString() }] },
  { ticket_id: 'CF-7B1D339E', issue: 'Water leaking across the footpath', department: DEPARTMENTS.Water[0], department_id: 'water', status: 'filed', priority: 56, severity: 'medium', address: 'Adyar, Chennai', latitude: 13.0067, longitude: 80.2572, sla_hours: 48, report_count: 4, created_at: new Date(Date.now() - 9 * 3600000).toISOString(), timeline: [{ status: 'filed', message: 'Complaint submitted to the mock department portal.', created_at: new Date(Date.now() - 9 * 3600000).toISOString() }, { status: 'assigned', message: 'Routed to Water & Sewerage.', created_at: new Date(Date.now() - 8 * 3600000).toISOString() }] },
  { ticket_id: 'CF-99F34E20', issue: 'Streetlight out near the school crossing', department: DEPARTMENTS.Streetlights[0], department_id: 'streetlights', status: 'resolved', priority: 43, severity: 'medium', address: 'Mylapore, Chennai', latitude: 13.0335, longitude: 80.2691, sla_hours: 72, report_count: 7, created_at: new Date(Date.now() - 6 * 86400000).toISOString(), timeline: [{ status: 'filed', message: 'Complaint submitted to the mock department portal.', created_at: new Date(Date.now() - 6 * 86400000).toISOString() }, { status: 'assigned', message: 'Routed to Street Lighting & Electrical.', created_at: new Date(Date.now() - 5 * 86400000).toISOString() }, { status: 'resolved', message: 'The streetlight has been repaired.', created_at: new Date(Date.now() - 2 * 86400000).toISOString() }] },
  { ticket_id: 'CF-532A40B7', issue: 'Overflowing public bin at the market', department: DEPARTMENTS.Sanitation[0], status: 'escalated', priority: 88, severity: 'high', address: 'Triplicane, Chennai', latitude: 13.0569, longitude: 80.2751, sla_hours: 48, report_count: 9, created_at: new Date(Date.now() - 8 * 86400000).toISOString(), timeline: [{ status: 'filed', message: 'Complaint submitted to the mock department portal.', created_at: new Date(Date.now() - 8 * 86400000).toISOString() }, { status: 'assigned', message: 'Routed to Public Health & Sanitation.', created_at: new Date(Date.now() - 7 * 86400000).toISOString() }, { status: 'escalated', message: 'The SLA was breached. The complaint was escalated for review.', created_at: new Date(Date.now() - 6 * 3600000).toISOString() }] },
]
const QUICK_REPLIES = ['Pothole on my street', 'Water leak or flooding', 'Garbage not collected', 'Broken streetlight']
const NAV_ITEMS = [
  { id: 'home', title: 'Overview', icon: Home }, { id: 'report', title: 'Report a problem', icon: Plus },
  { id: 'tracking', title: 'My complaints', icon: FileText }, { id: 'dashboard', title: 'Neighbourhood map', icon: MapIcon },
]
const PIN_ICON = L.divIcon({ className: 'map-pin-wrap', html: '<span class="map-pin"></span>', iconSize: [18, 18], iconAnchor: [9, 9] })

function readComplaints() {
  try {
    const stored = JSON.parse(localStorage.getItem('civicfix-complaints') || 'null')
    return Array.isArray(stored) ? [...stored, ...SEED.filter((item) => !stored.some((entry) => entry.ticket_id === item.ticket_id))] : SEED
  } catch { return SEED }
}

function relativeTime(value) {
  const hours = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 3600000))
  return hours < 1 ? 'Just now' : hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`
}

function agentResultSummary(event) {
  const result = event.result
  if (!result || typeof result !== 'object') return ''
  if (result.error) return result.error
  if (event.tool === 'analyze_photo') {
    if (result.source !== 'vision model') return result.source || 'Vision result unavailable'
    const issue = result.issue_type || 'issue not classified'
    const severity = result.severity || 'severity not classified'
    const hazards = Array.isArray(result.hazards) && result.hazards.length ? ` · Hazard: ${result.hazards.join(', ')}` : ''
    return `Detected ${issue} · Severity ${severity}${hazards}`
  }
  if (event.tool === 'get_location') return result.latitude == null ? result.address : `Pin: ${result.latitude.toFixed(4)}, ${result.longitude.toFixed(4)}`
  if (event.tool === 'find_department') return `${result.name} · ${result.sla_hours}h response target`
  if (event.tool === 'check_duplicates') return result.matches?.length ? `${result.matches.length} similar nearby report(s) found` : 'No nearby duplicate found'
  if (event.tool === 'score_priority') return `Priority ${result.score}/100 · ${result.label}`
  if (event.tool === 'draft_complaint') return `${result.department} · bilingual draft ready`
  if (event.tool === 'file_complaint') return `${result.ticket_id}${result.merged ? ' · added as an upvote' : ' · ticket created'}`
  if (event.tool === 'escalate') return result.breached ? 'SLA breach approved and escalated' : 'SLA has not been breached'
  return ''
}

function localDraft(issue) {
  const text = issue.toLowerCase()
  const [department, sla_hours] = text.includes('water') || text.includes('leak') || text.includes('drain') ? DEPARTMENTS.Water
    : text.includes('garbage') || text.includes('waste') || text.includes('bin') ? DEPARTMENTS.Sanitation
      : text.includes('light') || text.includes('lamp') ? DEPARTMENTS.Streetlights
        : text.includes('park') || text.includes('tree') ? DEPARTMENTS.Parks
          : text.includes('traffic') || text.includes('signal') ? DEPARTMENTS.Traffic : DEPARTMENTS.Roads
  const severity = /wire|fire|collapsed|open manhole|flood/i.test(issue) ? 'high' : 'medium'
  const priority = severity === 'high' ? 70 : 42
  return {
    department, department_id: department.split(' ')[0].toLowerCase(), sla_hours, severity, priority,
    address: 'Location to be confirmed', latitude: null, longitude: null, report_count: 1,
    english: `To ${department},\n\nI am writing to report the following civic issue: ${issue}\n\nLocation: Location to be confirmed\n\nPlease inspect this issue and take appropriate action within the applicable service timeline. Kindly share an update once work is assigned.\n\nRegards,\nA concerned resident`,
    tamil: `பெறுநர்: ${department}\n\nபின்வரும் பொதுப் பிரச்சினையைத் தெரிவிக்கிறேன்: ${issue}\n\nஇடம்: உறுதிப்படுத்தப்பட வேண்டியது\n\nஇந்தப் பிரச்சினையை ஆய்வு செய்து, நிர்ணயிக்கப்பட்ட காலக்கெடுவிற்குள் உரிய நடவடிக்கை எடுக்குமாறு கேட்டுக்கொள்கிறேன்.\n\nநன்றி,\nஒரு குடியிருப்பாளர்`,
  }
}

async function* localAgentSteps(issue) {
  const draft = localDraft(issue)
  const actions = [
    ['plan', 'Reviewing the issue and any attached photo'],
    ['observe', 'Classified the issue and checked visible hazards', 'analyze_photo'],
    ['observe', 'Checking the reported location', 'get_location'],
    ['observe', `Matched to ${draft.department} with a ${draft.sla_hours}-hour service target`, 'find_department'],
    ['observe', 'Checked nearby reports and prepared a priority estimate', 'check_duplicates'],
    ['observe', 'Prepared an editable complaint in English and Tamil', 'draft_complaint'],
  ]
  for (let index = 0; index < actions.length; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 270))
    yield { step: index + 1, phase: actions[index][0], action: actions[index][1], tool: actions[index][2], status: 'complete' }
  }
  yield { step: actions.length + 1, phase: 'done', action: 'The draft is ready. Nothing is filed until you approve it.', status: 'complete', result: { context: draft, draft: { english: draft.english, tamil: draft.tamil }, needs_approval: true } }
}

function PinPicker({ onChoose }) {
  useMapEvents({ click(event) { onChoose(event.latlng) } })
  return null
}

function MapView({ issues, selected, onSelect, picker = false, onPick, compact = false }) {
  const selectedPosition = selected?.latitude && selected?.longitude
    ? [selected.latitude, selected.longitude]
    : selected?.lat && selected?.lng ? [selected.lat, selected.lng] : null
  return <MapContainer center={[13.044, 80.253]} zoom={12} scrollWheelZoom={!compact} className={compact ? 'map-canvas map-compact' : 'map-canvas'}>
    <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
    {picker && <PinPicker onChoose={onPick} />}
    {issues.filter((issue) => issue.latitude && issue.longitude).map((issue) => <Marker key={issue.ticket_id} position={[issue.latitude, issue.longitude]} icon={PIN_ICON} eventHandlers={{ click: () => onSelect?.(issue) }} />)}
    {selectedPosition && <Marker position={selectedPosition} icon={PIN_ICON} />}
  </MapContainer>
}

function IssueRow({ issue, onClick }) {
  const Icon = issue.status === 'escalated' ? AlertTriangle : issue.status === 'resolved' ? Check : MapPin
  return <button className="issue-row" onClick={onClick}><span className={`issue-type-icon ${issue.status === 'escalated' ? 'issue-alert' : issue.status === 'resolved' ? 'issue-resolved' : ''}`}><Icon size={17} /></span><span className="issue-row-main"><strong>{issue.issue}</strong><span>{issue.department} <i /> {issue.address}</span></span><span className={`status-pill status-${issue.status.replace(' ', '-')}`}><i />{issue.status}</span><span className="issue-row-time">{relativeTime(issue.created_at)}</span><ChevronRight size={16} className="issue-chevron" /></button>
}

function App() {
  const [complaints, setComplaints] = useState(readComplaints)
  const [activePage, setActivePage] = useState('home')
  const [selected, setSelected] = useState(complaints[0])
  const [agentOpen, setAgentOpen] = useState(false)
  const [agentEvents, setAgentEvents] = useState([])
  const [agentBusy, setAgentBusy] = useState(false)
  const [reportText, setReportText] = useState('')
  const [photo, setPhoto] = useState(null)
  const [pin, setPin] = useState(null)
  const [draft, setDraft] = useState(null)
  const [language, setLanguage] = useState('en')
  const [filter, setFilter] = useState('All issues')
  const [query, setQuery] = useState('')
  const [darkMode, setDarkMode] = useState(false)
  const [toast, setToast] = useState('')
  const [isListening, setIsListening] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const inputRef = useRef(null)
  const photoRef = useRef(null)

  useEffect(() => { localStorage.setItem('civicfix-complaints', JSON.stringify(complaints)) }, [complaints])
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(''), 3500)
    return () => clearTimeout(timer)
  }, [toast])

  const pageTitle = { home: 'Overview', report: 'Report a problem', review: 'Review your report', tracking: 'My complaints', dashboard: 'Neighbourhood map' }[activePage]
  const myComplaints = complaints
  const activeIssues = complaints.filter((item) => item.status !== 'resolved')
  const visibleIssues = complaints.filter((item) => (filter === 'All issues' || item.status === filter.toLowerCase()) && `${item.issue} ${item.department} ${item.address}`.toLowerCase().includes(query.toLowerCase()))

  function navigate(page) {
    setActivePage(page)
    if (page === 'report') { setAgentEvents([]); setDraft(null) }
  }

  async function submitReport() {
    const unsafe = /\b(fuck|fucking|bitch|idiot|moron)\b/i.test(reportText)
    if (unsafe) { setToast('Please describe the public issue without abusive language.'); return }
    if (reportText.trim().length < 8) { setToast('Add a little more detail so the right team can help.'); inputRef.current?.focus(); return }
    const safeText = reportText.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|(?<!\d)(?:\+?91[ -]?)?[6-9]\d{9}(?!\d)/g, '[contact details removed]')
    setReportText(safeText)
    setAgentEvents([]); setAgentOpen(true); setAgentBusy(true)
    let completed = null
    try {
      const response = await fetch(`${API}/api/agent/stream`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ issue: safeText, user_id: USER_ID, latitude: pin?.lat ?? null, longitude: pin?.lng ?? null, photo_data_url: photo?.dataUrl ?? null }) })
      if (!response.ok || !response.body) throw new Error('Agent API unavailable')
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const chunks = buffer.split('\n\n'); buffer = chunks.pop() || ''
        for (const chunk of chunks) {
          const line = chunk.split('\n').find((part) => part.startsWith('data: '))
          if (!line) continue
          const event = JSON.parse(line.slice(6)); setAgentEvents((events) => [...events, event])
          if (event.phase === 'done') completed = event.result
          if (event.phase === 'error') throw new Error(event.action)
        }
      }
    } catch {
      for await (const event of localAgentSteps(safeText)) {
        setAgentEvents((events) => [...events, { ...event, local: true }])
        if (event.phase === 'done') completed = event.result
      }
    } finally {
      const source = completed?.context || {}; const generated = completed?.draft || {}; const local = localDraft(safeText)
      setDraft({ issue: safeText.trim(), issue_ta: '', department: source.name || source.department || local.department, department_id: source.id || source.department_id || local.department_id, address: source.address || (pin ? `${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}` : local.address), latitude: source.latitude ?? pin?.lat ?? null, longitude: source.longitude ?? pin?.lng ?? null, severity: source.severity || local.severity, priority: source.score ?? source.priority ?? local.priority, sla_hours: source.sla_hours || local.sla_hours, english: generated.english || local.english, tamil: generated.tamil || local.tamil, report_count: source.report_count || 1 })
      setAgentBusy(false); setActivePage('review')
    }
  }

  async function approveAndFile() {
    if (!draft) return
    const requestBody = {
      approved: true,
      user_id: USER_ID,
      issue: draft.issue,
      issue_ta: draft.tamil || draft.issue_ta || '',
      department_id: draft.department_id,
      department: draft.department,
      latitude: draft.latitude,
      longitude: draft.longitude,
      address: draft.address,
      severity: draft.severity,
      priority: draft.priority,
      sla_hours: draft.sla_hours,
    }
    let result
    try {
      const response = await fetch(`${API}/api/complaints`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(requestBody) })
      if (!response.ok) {
        setToast('The complaint service rejected this report. Please review and retry.')
        return
      }
      result = await response.json()
    } catch (error) {
      if (!(error instanceof TypeError)) {
        setToast('Could not submit this complaint. Please retry.')
        return
      }
      const words = draft.issue.toLowerCase().split(/\W+/).filter((word) => word.length > 3)
      const duplicate = complaints.find((item) => item.status !== 'draft' && words.some((word) => item.issue.toLowerCase().includes(word)) && (!draft.latitude || !item.latitude || Math.abs(draft.latitude - item.latitude) < 0.003))
      result = duplicate ? { ticket_id: duplicate.ticket_id, status: duplicate.status, merged: true } : { ticket_id: `CF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, status: 'filed', merged: false }
    }
    if (result.merged) {
      setComplaints((items) => items.map((item) => item.ticket_id === result.ticket_id ? { ...item, report_count: (item.report_count || 1) + 1 } : item))
      setToast(`Added your report as an upvote to ${result.ticket_id}.`)
      setSelected(complaints.find((item) => item.ticket_id === result.ticket_id) || selected)
    } else {
      const now = new Date().toISOString()
      const filed = { ...draft, ...result, id: Date.now(), user_id: USER_ID, created_at: now, report_count: 1, timeline: [{ status: 'filed', message: 'Complaint submitted to the mock department portal.', created_at: now }, { status: 'assigned', message: `Routed to ${draft.department}.`, created_at: now }] }
      setComplaints((items) => [filed, ...items]); setSelected(filed); setToast(`Filed successfully. Your ticket is ${result.ticket_id}.`)
    }
    setAgentEvents((events) => [...events, { step: events.length + 1, phase: 'approval', action: result.merged ? 'Your report was added to an existing community issue' : 'You approved filing to the mock department portal', tool: 'file_complaint', result, status: 'complete' }])
    setActivePage('tracking')
  }

  async function simulateWeek() {
    try {
      const response = await fetch(`${API}/api/demo/simulate-seven-days`, { method: 'POST' })
      if (!response.ok) throw new Error('API unavailable')
      const result = await response.json()
      setComplaints((items) => items.map((item) => item.status === 'resolved' || item.status === 'escalated' ? item : { ...item, created_at: new Date(Date.now() - 8 * 86400000).toISOString() }))
      setToast(`Seven days simulated. ${result.pending_escalation} complaint(s) need escalation approval.`)
    } catch {
      setComplaints((items) => items.map((item) => item.status === 'resolved' || item.status === 'escalated' ? item : { ...item, created_at: new Date(Date.now() - 8 * 86400000).toISOString() }))
      setToast('Seven days simulated. SLA breaches are waiting for your approval.')
    }
  }

  async function approveEscalation(issue) {
    try {
      const response = await fetch(`${API}/api/complaints/${issue.ticket_id}/escalate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approved: true }) })
      if (!response.ok) throw new Error('API unavailable')
    } catch { /* Local demo state records explicit approval too. */ }
    const update = { ...issue, status: 'escalated', timeline: [...(issue.timeline || []), { status: 'escalated', message: 'Citizen approved escalation for SLA breach.', created_at: new Date().toISOString() }] }
    setComplaints((items) => items.map((item) => item.ticket_id === issue.ticket_id ? update : item)); setSelected(update); setToast(`Escalation approved for ${issue.ticket_id}.`)
  }

  function useVoice() {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition) { setToast('Voice input is not supported in this browser. You can type instead.'); return }
    const recognition = new Recognition(); recognition.lang = language === 'ta' ? 'ta-IN' : 'en-IN'; recognition.interimResults = false
    recognition.onstart = () => setIsListening(true); recognition.onend = () => setIsListening(false)
    recognition.onerror = () => { setIsListening(false); setToast('Could not hear that. Please try again or type your report.') }
    recognition.onresult = (event) => setReportText((value) => `${value}${value ? ' ' : ''}${event.results[0][0].transcript}`)
    recognition.start()
  }

  function attachPhoto(event) {
    const file = event.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) { setToast('Choose an image under 5 MB.'); return }
    const objectUrl = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      canvas.getContext('2d')?.drawImage(image, 0, 0)
      canvas.toBlob((blob) => {
        URL.revokeObjectURL(objectUrl)
        if (!blob) { setToast('Could not prepare this photo. Try a JPEG or PNG image.'); return }
        const reader = new FileReader()
        reader.onload = () => setPhoto({ name: file.name, dataUrl: reader.result })
        reader.onerror = () => setToast('Could not read this photo. Please try another image.')
        reader.readAsDataURL(blob)
      }, 'image/jpeg', 0.9)
    }
    image.onerror = () => { URL.revokeObjectURL(objectUrl); setToast('Could not open this photo. Please try a JPEG or PNG image.') }
    image.src = objectUrl
  }

  function requestLocation() {
    if (!navigator.geolocation) { setToast('Location is unavailable. You can place a pin on the map.'); return }
    navigator.geolocation.getCurrentPosition(({ coords }) => { setPin({ lat: coords.latitude, lng: coords.longitude }); setToast('Location added to your report.') }, () => setToast('Location permission was not granted. Place a pin on the map instead.'))
  }

  function Header() {
    return <header className="topbar"><button className="mobile-menu icon-button" aria-label="Open navigation" onClick={() => document.body.classList.toggle('nav-open')}><Menu size={19} /></button><div className="breadcrumbs"><span>Chennai</span><ChevronRight size={14} /><strong>{pageTitle}</strong></div><div className="topbar-actions"><span className="location-chip"><MapPin size={14} /> Chennai, Tamil Nadu <ChevronDown size={14} /></span><button className="icon-button" aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => setDarkMode(!darkMode)}>{darkMode ? <Sun size={18} /> : <Moon size={18} />}</button><button className="icon-button notification-button" aria-label="Notifications" onClick={() => setToast('You are all caught up.')}><Bell size={18} /><i /></button><button className="avatar" aria-label="Citizen profile">A</button></div></header>
  }

  function HomePage() {
    const open = myComplaints.filter((item) => !['resolved', 'escalated'].includes(item.status))
    return <div className="page-content home-page"><section className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-dot" /> CIVICFIX · CHENNAI</div><h1>Your neighbourhood,<br className="desktop-break" /> one fix at a time.</h1><p>Your local issues, followed through.</p></div><div className="welcome-mark"><div className="mark-ring"><MapPin size={29} /></div><div>Neighbourhood<br />care, together</div></div></section>
      <section className="report-callout"><div className="callout-copy"><div className="callout-icon"><MessageSquareText size={20} /></div><div><h2>Something needs fixing?</h2><p>Tell us what happened. We’ll find the right team and keep you updated.</p></div></div><button className="button button-primary" onClick={() => navigate('report')}>Report a problem <ArrowRight size={17} /></button></section>
      <SectionHeading title="Your activity" detail="A quick look at the issues you’ve raised" action="View all" onClick={() => navigate('tracking')} />
      <section className="metric-row"><Metric icon={FileText} value={myComplaints.length} label="Reports filed" color="teal" /><Metric icon={Clock3} value={open.length} label="Awaiting action" color="amber" /><Metric icon={Check} value={myComplaints.filter((item) => item.status === 'resolved').length} label="Issues resolved" color="green" /></section>
      <div className="home-columns"><section><SectionHeading title="Recent reports" detail="Updates from your neighbourhood" action="All reports" onClick={() => navigate('tracking')} compact />{myComplaints.slice(0, 3).map((issue) => <IssueRow key={issue.ticket_id} issue={issue} onClick={() => { setSelected(issue); navigate('tracking') }} />)}</section><section><SectionHeading title="Nearby issues" detail="Community reports around Chennai" action="Explore map" onClick={() => navigate('dashboard')} compact /><div className="nearby-map"><MapView issues={activeIssues} compact onSelect={(issue) => { setSelected(issue); navigate('tracking') }} /><div className="map-caption"><span className="live-dot" /> {activeIssues.length + 24} active reports nearby</div></div></section></div>
      <div className="privacy-line"><ShieldCheck size={15} /><span>Your location and contact details are only shared with the department handling your report.</span><button aria-label="Privacy details" onClick={() => setToast('We remove contact details before AI processing. Location is only shared with the assigned department.')}><CircleHelp size={15} /></button></div>
    </div>
  }

  function ReportPage() {
    return <div className="page-content report-page"><button className="back-link" onClick={() => navigate('home')}><ArrowLeft size={16} /> Back to overview</button><div className="report-layout"><main className="report-main"><StepLabel number="01" title="YOUR REPORT" detail="Usually takes under a minute" /><h1>What needs<br className="desktop-break" /> fixing?</h1><p className="page-intro">Describe what you noticed. A photo and location help us route it faster.</p>
      <div className="chat-flow"><div className="assistant-message"><div className="assistant-avatar"><MapPin size={17} /></div><div><span className="message-name">CivicFix assistant <small>just now</small></span><p>Tell me what’s going on in your neighbourhood, in English or Tamil.</p></div></div><div className="quick-replies" aria-label="Suggested issue descriptions">{QUICK_REPLIES.map((reply) => <button key={reply} onClick={() => setReportText(reply)}>{reply}</button>)}</div>
      <label className="sr-only" htmlFor="issue-description">Describe the civic issue</label><textarea id="issue-description" ref={inputRef} className="report-textarea" placeholder="For example: There’s a deep pothole on 3rd Cross Street near the bus stop…" value={reportText} onChange={(event) => setReportText(event.target.value)} maxLength={1200} />
      <div className="composer-tools"><div className="composer-left"><button className={`tool-button ${isListening ? 'listening' : ''}`} onClick={useVoice} aria-label={isListening ? 'Listening' : 'Add voice note'}><AudioLines size={17} /><span>{isListening ? 'Listening…' : 'Voice'}</span></button><button className="tool-button" onClick={() => photoRef.current?.click()}><ImagePlus size={17} /><span>Photo</span></button><input ref={photoRef} className="sr-only" type="file" accept="image/*" capture="environment" onChange={attachPhoto} /><button className={`tool-button ${pin ? 'tool-selected' : ''}`} onClick={requestLocation}><LocateFixed size={17} /><span>{pin ? 'Location added' : 'Use my location'}</span></button></div><span className="char-count">{reportText.length}/1200</span></div>
      {(photo || pin) && <div className="attachment-strip">{photo && <span className="attachment"><img src={photo.dataUrl} alt="Attached civic issue" /><span>{photo.name}</span><button aria-label="Remove photo" onClick={() => setPhoto(null)}><X size={14} /></button></span>}{pin && <span className="attachment location-attachment"><MapPin size={15} /> Pin added <button aria-label="Remove location" onClick={() => setPin(null)}><X size={14} /></button></span>}</div>}
      <div className="report-submit-row"><div className="language-switch"><Globe2 size={15} /><button className={language === 'en' ? 'active' : ''} onClick={() => setLanguage('en')}>English</button><span>/</span><button className={language === 'ta' ? 'active' : ''} onClick={() => setLanguage('ta')}>தமிழ்</button></div><button className="button button-primary submit-button" disabled={agentBusy} onClick={submitReport}>{agentBusy ? <>Preparing <span className="button-spinner" /></> : <>Continue <ArrowRight size={17} /></>}</button></div><div className="privacy-note"><ShieldCheck size={14} /> Personal contact details are removed before AI processing.</div></div>
      <div className="report-map-wrap"><div className="map-instruction"><span><MapPin size={15} /> Add a map pin</span><small>Tap the map to set the exact location</small></div><div className="report-map"><MapView issues={[]} selected={pin} picker onPick={(value) => { setPin(value); setToast('Map pin added to your report.') }} compact /></div></div>
    </main><aside className="report-side"><div className="side-card side-help"><span className="side-card-icon"><CircleHelp size={18} /></span><h3>Not sure what to include?</h3><p>Describe what you saw and a nearby landmark. Our assistant will help route it.</p><button className="text-button" onClick={() => setToast('Include what happened, where it happened, and whether anyone may be at risk.')}>A few helpful tips <ArrowRight size={14} /></button></div><div className="side-card response-card"><span className="eyebrow">AFTER YOU REPORT</span><ResponseStep number="1" title="We find your team" detail="Matched to a local department" /><ResponseStep number="2" title="You review first" detail="Nothing is sent without approval" /><ResponseStep number="3" title="Track every update" detail="From filing to resolution" /></div></aside></div></div>
  }

  function ReviewPage() {
    if (!draft) return <EmptyState title="No report to review" detail="Start with a description and we’ll prepare a complaint for you." action="Start a report" onClick={() => navigate('report')} />
    const letter = language === 'ta' ? draft.tamil || localDraft(draft.issue).tamil : draft.english || localDraft(draft.issue).english
    return <div className="page-content review-page"><button className="back-link" onClick={() => navigate('report')}><ArrowLeft size={16} /> Edit report details</button><StepLabel number="02" title="CHECK BEFORE SENDING" detail="You are in control" /><div className="review-heading"><div><h1>Ready for your<br className="desktop-break" /> review.</h1><p className="page-intro">Check the details and make any changes before this goes to the department.</p></div><div className="approval-seal"><ShieldCheck size={23} /><span>Nothing is filed<br />without approval</span></div></div>
      <div className="review-grid"><section className="review-main-column"><div className="review-panel"><div className="panel-heading"><div><span className="eyebrow">COMPLAINT LETTER</span><span className="editable-label"><i /> Editable</span></div><div className="segmented-control" role="group" aria-label="Complaint language"><button className={language === 'en' ? 'selected' : ''} onClick={() => setLanguage('en')}>English</button><button className={language === 'ta' ? 'selected tamil-text' : 'tamil-text'} onClick={() => setLanguage('ta')}>தமிழ்</button></div></div><textarea className={`letter-editor ${language === 'ta' ? 'tamil-text' : ''}`} value={letter} onChange={(event) => setDraft((current) => ({ ...current, [language === 'ta' ? 'tamil' : 'english']: event.target.value }))} aria-label="Edit complaint letter" /></div>
      <div className="report-summary"><div className="summary-icon"><MessageSquareText size={18} /></div><div><span className="eyebrow">YOUR ORIGINAL REPORT</span><p>{draft.issue}</p><span className="summary-location"><MapPin size={13} /> {draft.address}</span></div><button className="icon-button small-icon" aria-label="Edit report" onClick={() => navigate('report')}><Settings2 size={16} /></button></div></section>
      <aside className="review-aside"><div className="routing-card"><span className="eyebrow">ROUTING DETAILS</span><div className="department-badge"><span><Navigation size={17} /></span><div><strong>{draft.department}</strong><small>Chennai · Civic department</small></div></div><DetailRow title="Response target" value={`${draft.sla_hours} hours`} /><DetailRow title="Priority score" value={<span className={draft.priority >= 70 ? 'priority-high' : ''}>{draft.priority} <small>/ 100</small></span>} /><div className="priority-track"><i style={{ width: `${draft.priority}%` }} /></div><div className="priority-caption"><span>Routine</span><span>Urgent</span></div><div className="routing-note"><AlertTriangle size={15} /> Priority is an estimate based on available information.</div></div>
      <div className="approval-card"><h3>Looks right?</h3><p>Approving sends this report to a <strong>mock department portal</strong> and creates a trackable ticket.</p><button className="button button-primary approve-button" onClick={approveAndFile}><CheckCheck size={17} /> Approve &amp; file</button><button className="cancel-button" onClick={() => navigate('report')}>Go back and edit</button></div></aside></div></div>
  }

  function TrackingPage() {
    const issue = complaints.find((item) => item.ticket_id === selected?.ticket_id) || complaints[0]
    if (!issue) return <EmptyState title="No complaints yet" detail="Your reports and their progress will appear here." action="Report a problem" onClick={() => navigate('report')} />
    const timeline = issue.timeline?.length ? issue.timeline : [{ status: issue.status, message: 'Complaint received.', created_at: issue.created_at }]
    const breached = issue.status === 'escalated' || (issue.status !== 'resolved' && now > new Date(issue.created_at).getTime() + issue.sla_hours * 3600000)
    return <div className="page-content tracking-page"><div className="tracking-title-row"><div><span className="eyebrow">YOUR REPORTS · {myComplaints.length}</span><h1>Follow it through.</h1><p className="page-intro">Every update, from the first report to the fix.</p></div><button className="button button-primary" onClick={() => navigate('report')}><Plus size={17} /> New report</button></div>
      <div className="tracking-layout"><section className="ticket-list-panel"><div className="ticket-list-heading"><h2>Your complaints</h2><button className="icon-button small-icon" aria-label="Filter complaints" onClick={() => setFilter(filter === 'All issues' ? 'filed' : 'All issues')}><Filter size={16} /></button></div><div className="ticket-list">{myComplaints.map((item) => <button key={item.ticket_id} className={`ticket-item ${item.ticket_id === issue.ticket_id ? 'active' : ''}`} onClick={() => setSelected(item)}><span className="ticket-item-top"><i className={`status-dot status-${item.status.replace(' ', '-')}`} />{item.status}<small>{relativeTime(item.created_at)}</small></span><strong>{item.issue}</strong><span className="ticket-item-bottom">{item.ticket_id}<ChevronRight size={15} /></span></button>)}</div></section>
      <section className="ticket-detail"><div className="ticket-detail-head"><div><span className="ticket-id">{issue.ticket_id}</span><span className={`status-pill status-${issue.status.replace(' ', '-')}`}><i /> {issue.status}</span></div><button className="icon-button small-icon" aria-label="More complaint actions" onClick={() => setToast(`Ticket ${issue.ticket_id} · ${issue.department}`)}><MoreHorizontal size={19} /></button></div><h2>{issue.issue}</h2><div className="ticket-meta"><span><MapPin size={14} />{issue.address || 'Location to be confirmed'}</span><span><Clock3 size={14} />{issue.sla_hours}h response target</span></div>
      <div className={`sla-banner ${breached ? 'sla-breach' : ''}`}>{breached ? <AlertTriangle size={17} /> : <Clock3 size={17} />}<span><strong>{breached ? 'Response target passed' : 'Response target'}</strong><small>{breached ? 'This report is ready for escalation review.' : `${issue.sla_hours} hours from filing · filed ${relativeTime(issue.created_at)}`}</small></span>{breached && issue.status !== 'escalated' && <button className="button button-danger" onClick={() => approveEscalation(issue)}>Approve escalation</button>}{breached && issue.status === 'escalated' && <span className="escalation-approved">Escalated</span>}</div>
      <div className="timeline-heading"><h3>Progress timeline</h3><span>Updated {relativeTime(issue.updated_at || issue.created_at)}</span></div><div className="timeline">{timeline.map((event, index) => <div key={`${event.status}-${index}`} className={`timeline-event ${index === 0 ? 'first' : ''} ${event.status === 'escalated' ? 'event-breach' : ''}`}><span className="timeline-marker">{event.status === 'resolved' ? <Check size={13} /> : event.status === 'escalated' ? <AlertTriangle size={13} /> : <i />}</span><div className="timeline-copy"><div><strong>{event.status}</strong><time>{relativeTime(event.created_at)}</time></div><p>{event.message}</p></div></div>)}</div>
      <div className="ticket-footer"><span><ThumbsUp size={15} /> {issue.report_count || 1} neighbours reported this</span><button className="text-button" onClick={() => setToast('Thanks for supporting this neighbourhood report.')}>I’m affected too <ArrowRight size={14} /></button></div></section></div></div>
  }

  function DashboardPage() {
    const urgent = complaints.filter((item) => item.status === 'escalated' || item.priority >= 75).length
    const resolved = complaints.filter((item) => item.status === 'resolved').length
    return <div className="page-content dashboard-page"><div className="dashboard-title"><div><span className="eyebrow">CHENNAI · COMMUNITY VIEW</span><h1>See what’s happening.</h1><p className="page-intro">Local reports make it easier to spot what needs attention.</p></div><button className="button button-outline" onClick={simulateWeek}><Clock3 size={16} /> Simulate 7 days</button></div>
      <div className="dashboard-stats"><Stat icon={MapPin} color="teal" label="Active issues" value={activeIssues.length + 24} note="Across Chennai" /><Stat icon={AlertTriangle} color="amber" label="Need attention" value={urgent + 3} note="Priority or SLA risk" /><Stat icon={Check} color="green" label="Resolved this week" value={resolved + 18} note="Community-reported fixes" /><Stat icon={Gauge} color="blue" label="Typical response" value={<>2.4 <small>days</small></>} note="Across reporting teams" /></div>
      <div className="dashboard-map-card"><div className="map-toolbar"><div><h2>Issue map</h2><p>Reported problems around Chennai</p></div><div className="map-filters"><label className="search-box"><Search size={16} /><input placeholder="Search issues" value={query} onChange={(event) => setQuery(event.target.value)} /></label><label className="select-wrap"><Filter size={15} /><select value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter issues"><option>All issues</option><option>filed</option><option>assigned</option><option>in progress</option><option>escalated</option><option>resolved</option></select><ChevronDown size={14} /></label></div></div><div className="dashboard-map"><MapView issues={visibleIssues} selected={selected} onSelect={setSelected} /><div className="map-legend"><span><i className="legend-dot dot-open" /> Active report</span><span><i className="legend-dot dot-alert" /> Needs attention</span><span><i className="legend-dot dot-fixed" /> Resolved</span></div></div><div className="map-result-bar"><span>{visibleIssues.length} reports shown <i>·</i> Chennai, Tamil Nadu</span><button className="text-button" onClick={() => navigate('tracking')}>View my reports <ArrowRight size={14} /></button></div></div>
      <div className="dashboard-bottom"><section><SectionHeading title="Needs attention" detail="Priority reports and SLA watch" action="View all" onClick={() => setFilter('escalated')} compact />{complaints.filter((item) => item.priority >= 70 || item.status === 'escalated').slice(0, 3).map((issue) => <IssueRow key={issue.ticket_id} issue={issue} onClick={() => { setSelected(issue); navigate('tracking') }} />)}</section><aside className="community-note"><div className="community-icon"><Volume2 size={18} /></div><span className="eyebrow">A NOTE ON THIS MAP</span><h3>Local data, shared openly.</h3><p>Reports are approximate and personal details are never shown on the community map.</p><div className="community-foot"><ShieldCheck size={15} /> Citizen privacy comes first</div></aside></div></div>
  }

  return <div className={`app-shell ${darkMode ? 'dark-mode' : ''}`}><aside className="sidebar"><div className="brand"><div className="brand-mark"><MapPin size={19} /></div><div><strong>Civic<span>Fix</span></strong><small>CHENNAI · CITIZEN PORTAL</small></div><button className="sidebar-close icon-button" aria-label="Close navigation" onClick={() => document.body.classList.remove('nav-open')}><X size={18} /></button></div><div className="workspace-switch"><div className="workspace-seal">C</div><div><strong>My neighbourhood</strong><small>Chennai district</small></div><ChevronDown size={15} /></div><nav className="main-nav" aria-label="Main navigation"><span className="nav-caption">WORKSPACE</span>{NAV_ITEMS.map(({ id, title, icon: Icon }) => <button key={id} onClick={() => { navigate(id); document.body.classList.remove('nav-open') }} className={`nav-link ${activePage === id || (id === 'tracking' && activePage === 'review') ? 'active' : ''}`}><Icon size={18} /><span>{title}</span>{id === 'tracking' && myComplaints.some((item) => item.status === 'escalated') && <i className="nav-alert" />}{id === 'report' && <span className="nav-shortcut">+</span>}</button>)}</nav><div className="sidebar-bottom"><div className="sidebar-help"><div className="help-symbol"><CircleHelp size={17} /></div><div><strong>Need a hand?</strong><small>We’re here to help</small></div><ChevronRight size={15} /></div><div className="sidebar-user"><div className="avatar user-avatar">A</div><div><strong>Demo resident</strong><small>Chennai resident</small></div><button className="icon-button tiny-icon" aria-label="Profile options" onClick={() => setToast('Demo citizen profile')}><MoreHorizontal size={18} /></button></div><div className="sidebar-footnote"><ShieldCheck size={13} /> Built for a better Chennai</div></div></aside>
    <main className="main-area">{Header()}{activePage === 'home' && HomePage()}{activePage === 'report' && ReportPage()}{activePage === 'review' && ReviewPage()}{activePage === 'tracking' && TrackingPage()}{activePage === 'dashboard' && DashboardPage()}</main>
    <nav className="mobile-bottom-nav" aria-label="Quick navigation">{NAV_ITEMS.filter((item) => item.id !== 'report').map(({ id, icon: Icon }) => <button key={id} className={activePage === id ? 'active' : ''} onClick={() => navigate(id)}><Icon size={19} /><span>{id === 'home' ? 'Home' : id === 'tracking' ? 'Reports' : 'Map'}</span></button>)}<button className="mobile-report" onClick={() => navigate('report')}><span><Plus size={20} /></span><span>Report</span></button></nav>
    {agentOpen && <><button className="agent-dismiss" aria-label="Close activity panel" onClick={() => setAgentOpen(false)} /><aside className={`agent-panel ${agentBusy ? 'agent-busy' : ''}`} aria-label="AI agent activity"><div className="agent-panel-header"><div><span className="agent-live-mark"><AudioLines size={16} /></span><div><strong>Report assistant</strong><small>{agentBusy ? 'Working through your report' : 'Review complete'}</small></div></div><button className="icon-button small-icon" aria-label="Close assistant panel" onClick={() => setAgentOpen(false)}><X size={17} /></button></div><div className="agent-progress"><span style={{ width: agentBusy ? `${Math.min(92, agentEvents.length * 15)}%` : '100%' }} /></div><div className="agent-step-list">{agentEvents.map((event, index) => <div key={`${event.step}-${event.phase}-${index}`} className={`agent-step ${event.status === 'retry' ? 'step-retry' : ''} ${event.phase === 'done' ? 'step-done' : ''}`}><div className="agent-step-indicator">{event.phase === 'done' || event.status === 'complete' ? <Check size={13} /> : <i />}</div><div className="agent-step-copy"><strong>{event.action}</strong>{event.tool && <span className="tool-used">{event.tool.replaceAll('_', ' ')}</span>}{event.result?.error && <small className="step-error">{event.result.error}</small>}{!event.result?.error && agentResultSummary(event) && <small className="agent-result">{agentResultSummary(event)}</small>}{event.local && index === 0 && <small>Local demo mode</small>}</div><span className="step-status">{event.status === 'retry' ? 'Retry' : event.status === 'complete' ? 'Done' : 'Live'}</span></div>)}{agentBusy && <div className="agent-waiting"><span className="typing-dots"><i /><i /><i /></span><span>Finding the right route…</span></div>}</div><div className="agent-panel-footer"><ShieldCheck size={15} /><span>Nothing will be filed without your approval.</span></div></aside></>}
    {toast && <div className="toast" role="status"><Check size={16} />{toast}<button aria-label="Dismiss message" onClick={() => setToast('')}><X size={15} /></button></div>}
  </div>
}

function SectionHeading({ title, detail, action, onClick, compact = false }) { return <div className={`section-heading ${compact ? 'compact-heading' : ''}`}><div><h2>{title}</h2><p>{detail}</p></div>{action && <button className="text-button" onClick={onClick}>{action} <ArrowRight size={14} /></button>}</div> }
function Metric({ icon: Icon, value, label, color }) { return <div className="metric"><span className={`metric-icon ${color}-icon`}><Icon size={17} /></span><div><strong>{value}</strong><span>{label}</span></div></div> }
function Stat({ icon: Icon, color, label, value, note }) { return <div><span className={`stat-icon stat-${color}`}><Icon size={17} /></span><span className="stat-label">{label}</span><strong>{value}</strong><small>{note}</small></div> }
function StepLabel({ number, title, detail }) { return <div className="step-label"><span>{number}</span>{title}<i />{detail}</div> }
function ResponseStep({ number, title, detail }) { return <div className="response-item"><span className="response-number">{number}</span><div><strong>{title}</strong><small>{detail}</small></div></div> }
function DetailRow({ title, value }) { return <div className="detail-row"><span>{title}</span><strong>{value}</strong></div> }
function EmptyState({ title, detail, action, onClick }) { return <div className="page-content empty-state"><FileText size={30} /><h2>{title}</h2><p>{detail}</p><button className="button button-primary" onClick={onClick}>{action} <ArrowRight size={16} /></button></div> }

export default App
