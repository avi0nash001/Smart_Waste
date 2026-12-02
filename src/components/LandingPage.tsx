import { useEffect, useState } from 'react';
import {
  CalendarClock,
  Truck,
  BellRing,
  Cpu,
  MessageSquareWarning,
  BarChart3,
  Camera,
  Languages,
  ChevronDown,
  ArrowRight,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import type { LangCode, SmartBinRecord, VehicleRecord } from '../types/smartwaste';
import { t } from '../i18n/translations';
import { apiRequest } from '../services/api';
import { LeafletMap } from './LeafletMap';
import heroCityImg from '../assets/images/hero_smart_city_waste_1794564644112.jpg';
import smartBinImg from '../assets/images/smart_bin_iot_station_1794564644844.jpg';
import aiSegregationImg from '../assets/images/ai_waste_segregation_1794564644832.jpg';

interface LandingPageProps {
  language: LangCode;
  onLanguageChange: (lang: LangCode) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onDemoLogin: (email: string) => void;
}

const impactChartData = [
  { ward: 'Jayanagar', score: 91.4, recycledPct: 68 },
  { ward: 'Indiranagar', score: 87.2, recycledPct: 64 },
  { ward: 'Malleswaram', score: 84.8, recycledPct: 61 },
  { ward: 'Koramangala', score: 81.5, recycledPct: 57 },
  { ward: 'Whitefield', score: 78.6, recycledPct: 52 },
];

const faqs = [
  {
    q: 'How does SmartWaste guarantee accurate street-level pickup times?',
    a: 'Municipal administrators publish verified ward and street timetables directly into the platform. When a holiday or route exception is scheduled, the next-pickup engine recalculates arrival windows automatically and notifies affected residents.',
  },
  {
    q: 'What is the difference between Scheduled Window and Live Vehicle ETA?',
    a: 'The Scheduled Window (for example, 07:30 AM – 08:30 AM) is the official municipal slot for your street. Live Vehicle ETA is computed only when an assigned truck is transmitting verified GPS telemetry; simulated vehicles are always explicitly labelled Simulation Mode.',
  },
  {
    q: 'How do IoT smart bins integrate with field operations?',
    a: 'Ultrasonic ESP32 sensors report fill percentage and battery health to POST /api/v1/iot/sensor-readings. When a bin crosses 76% (High) or 91% (Critical), SmartWaste creates an operational alert and prioritizes that stop in route optimization.',
  },
  {
    q: 'Can citizens register without municipal approval, and how are admin roles protected?',
    a: 'Yes, residents can self-register and select their City, Ward, Locality, and Street immediately. Sanitation worker and municipal administrator accounts can never be created via public registration and require authorized provisioning.',
  },
];

export function LandingPage({ language, onLanguageChange, onOpenAuth, onDemoLogin }: LandingPageProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [bins, setBins] = useState<SmartBinRecord[]>([]);

  useEffect(() => {
    Promise.all([
      apiRequest<{ data: VehicleRecord[] }>('/v1/vehicles'),
      apiRequest<{ data: SmartBinRecord[] }>('/v1/bins'),
    ])
      .then(([vehRes, binRes]) => {
        setVehicles(vehRes.data || []);
        setBins(binRes.data || []);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-screen bg-[#F6F7F4] text-[#111827]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#F6F7F4]/95 backdrop-blur-sm border-b border-neutral-200">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a href="#top" className="font-display text-xl font-bold tracking-tight text-[#11382B] whitespace-nowrap shrink-0">
            SmartWaste
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-neutral-600">
            <a href="#features" className="hover:text-[#11382B] transition-colors whitespace-nowrap shrink-0">
              {t(language, 'navTimetable')}
            </a>
            <a href="#workflow" className="hover:text-[#11382B] transition-colors whitespace-nowrap shrink-0">
              {t(language, 'navTracking')}
            </a>
            <a href="#iot-ai" className="hover:text-[#11382B] transition-colors whitespace-nowrap shrink-0">
              {t(language, 'navSmartBins')}
            </a>
            <a href="#impact" className="hover:text-[#11382B] transition-colors whitespace-nowrap shrink-0">
              {t(language, 'navImpact')}
            </a>
            <a href="#faq" className="hover:text-[#11382B] transition-colors whitespace-nowrap shrink-0">
              {t(language, 'navFaq')}
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#11382B] rounded-md hover:bg-[#0B281E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t(language, 'signIn')}
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero Section */}
        <section className="max-w-7xl mx-auto px-6 pt-10 pb-14 lg:pt-14 lg:pb-20">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-8 border-b border-neutral-200">
            <div className="flex items-center gap-3 text-xs font-medium text-neutral-600">
              <span>Bengaluru Metro Pilot</span>
              <span aria-hidden="true">·</span>
              <span>5 Wards Connected</span>
              <span aria-hidden="true">·</span>
              <span>Citizen, Worker & Municipal Portals</span>
            </div>

            <div className="flex items-center gap-2" aria-label="Language selector">
              <Languages className="w-4 h-4 text-neutral-500" />
              {(['en', 'kn', 'hi'] as LangCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => onLanguageChange(code)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    language === code
                      ? 'bg-[#11382B] text-white'
                      : 'bg-white text-neutral-700 border border-neutral-200 hover:bg-neutral-100'
                  }`}
                >
                  {code === 'en' ? 'English' : code === 'kn' ? 'ಕನ್ನಡ' : 'हिन्दी'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-10 items-stretch pt-10">
            <div className="lg:col-span-6 flex flex-col justify-between">
              <div>
                <p className="text-xs font-semibold tracking-wide text-[#15803D] mb-3">
                  Municipal Sanitation & Civic Operations Platform
                </p>
                <h1
                  className="font-display font-bold tracking-tight text-[#111827] leading-[1.08] mb-5"
                  style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', textWrap: 'balance' }}
                >
                  Predictable waste collection for every street.
                </h1>
                <p className="text-base text-neutral-600 leading-relaxed max-w-xl mb-8">
                  SmartWaste unifies street-level pickup timetables, live collection vehicle tracking, IoT smart bin
                  monitoring, citizen issue reporting, and AI waste segregation in a single civic platform.
                </p>

                <div className="flex flex-wrap items-center gap-3 mb-8">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register')}
                    className="px-6 py-3 bg-[#11382B] text-white text-sm font-semibold rounded-md hover:bg-[#0B281E] transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    <span>{t(language, 'getStarted')}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDemoLogin('admin@smartwaste.city')}
                    className="px-5 py-3 bg-white text-[#11382B] border border-neutral-300 text-sm font-semibold rounded-md hover:bg-neutral-50 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Explore Municipal Console
                  </button>
                </div>
              </div>

              {/* Instant Role Access Strip */}
              <div className="border-t border-neutral-200 pt-5">
                <p className="text-xs font-medium text-neutral-500 mb-3">
                  Interactive Demonstration Portals (One-Click Judge Access)
                </p>
                <div className="grid sm:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => onDemoLogin('ananya.rao@smartwaste.city')}
                    className="text-left p-3 bg-white border border-neutral-200 rounded-md hover:border-[#11382B] transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-[#11382B]">Citizen Portal</div>
                    <div className="text-xs text-neutral-500 mt-0.5">Indiranagar · Ward 80</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDemoLogin('ramesh.k@smartwaste.city')}
                    className="text-left p-3 bg-white border border-neutral-200 rounded-md hover:border-[#11382B] transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-[#11382B]">Worker Portal</div>
                    <div className="text-xs text-neutral-500 mt-0.5">Vehicle SW-EV-01</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDemoLogin('admin@smartwaste.city')}
                    className="text-left p-3 bg-white border border-neutral-200 rounded-md hover:border-[#11382B] transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-[#11382B]">Municipal Admin</div>
                    <div className="text-xs text-neutral-500 mt-0.5">City Operations</div>
                  </button>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 flex">
              <div className="relative w-full rounded-lg overflow-hidden border border-neutral-200 bg-[#11382B] min-h-[340px]">
                <img
                  src={heroCityImg}
                  alt="Electric municipal waste collection vehicle operating on a clean tree-lined city street"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent flex flex-col justify-end p-6">
                  <div className="bg-white/95 backdrop-blur-sm rounded-md p-4 border border-neutral-200 max-w-md">
                    <div className="flex items-center justify-between text-xs text-neutral-500 mb-1">
                      <span>100 Feet Road · Ward 80 Indiranagar</span>
                      <span className="font-mono text-[#15803D] font-semibold">VERIFIED</span>
                    </div>
                    <div className="font-display font-semibold text-base text-[#111827]">
                      Next Collection: Tomorrow · 07:30 – 08:30 AM
                    </div>
                    <div className="text-xs text-neutral-600 mt-1">
                      Wet Organic Waste · Assigned Truck SW-EV-01 · 340m away
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 4-Column KPI Strip Below Hero */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-10 pt-8 border-t border-neutral-200">
            <div>
              <div className="font-mono text-2xl font-semibold text-[#11382B] tabular-nums">5 Wards</div>
              <div className="text-xs text-neutral-600 mt-1">11 mapped street corridors</div>
            </div>
            <div>
              <div className="font-mono text-2xl font-semibold text-[#11382B] tabular-nums">16 Smart Bins</div>
              <div className="text-xs text-neutral-600 mt-1">ESP32 ultrasonic fill telemetry</div>
            </div>
            <div>
              <div className="font-mono text-2xl font-semibold text-[#11382B] tabular-nums">6 EV Trucks</div>
              <div className="text-xs text-neutral-600 mt-1">GPS + 2-opt route optimization</div>
            </div>
            <div>
              <div className="font-mono text-2xl font-semibold text-[#11382B] tabular-nums">3 Languages</div>
              <div className="text-xs text-neutral-600 mt-1">English, Kannada & Hindi support</div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="workflow" className="bg-white border-y border-neutral-200 py-16">
          <div className="max-w-7xl mx-auto px-6">
            <div className="max-w-2xl mb-10">
              <h2 className="font-display text-2xl lg:text-3xl font-bold text-[#111827] tracking-tight">
                How SmartWaste closes the civic sanitation loop
              </h2>
              <p className="text-sm text-neutral-600 mt-2">
                Every action in one portal updates the others in real time via WebSocket synchronization and PostgreSQL-backed APIs.
              </p>
            </div>

            <div className="grid md:grid-cols-3 gap-8">
              <div className="border-t-2 border-[#11382B] pt-4">
                <div className="font-mono text-xs text-neutral-500 mb-2">01. CITIZEN CLARITY</div>
                <h3 className="font-display font-semibold text-lg text-[#111827] mb-2">
                  Select street & see exact windows
                </h3>
                <p className="text-sm text-neutral-600 leading-relaxed">
                  Residents pick their City, Ward, Locality, and Street to view verified category timetables, holiday overrides, countdowns, and truck progress.
                </p>
              </div>
              <div className="border-t-2 border-[#15803D] pt-4">
                <div className="font-mono text-xs text-neutral-500 mb-2">02. FIELD ACCOUNTABILITY</div>
                <h3 className="font-display font-semibold text-lg text-[#111827] mb-2">
                  Workers log stops & resolve issues
                </h3>
                <p className="text-sm text-neutral-600 leading-relaxed">
                  Sanitation crews start routes from mobile-ready controls, mark stops complete, report road blockages, and upload resolution evidence for assigned tickets.
                </p>
              </div>
              <div className="border-t-2 border-neutral-800 pt-4">
                <div className="font-mono text-xs text-neutral-500 mb-2">03. MUNICIPAL INTELLIGENCE</div>
                <h3 className="font-display font-semibold text-lg text-[#111827] mb-2">
                  Authorities optimize & audit operations
                </h3>
                <p className="text-sm text-neutral-600 leading-relaxed">
                  Supervisors monitor critical IoT bins, triage duplicate complaints, optimize collection sequences, and track transparent ward cleanliness scores.
                </p>
              </div>
            </div>

            <div className="mt-12 bg-[#F6F7F4] border border-neutral-200 rounded-lg p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h3 className="font-display font-semibold text-base text-[#111827]">
                    Live Bengaluru Pilot Mapping — Fleet & Smart Bins
                  </h3>
                  <p className="text-xs text-neutral-600 mt-0.5">
                    Real OpenStreetMap & Satellite imagery showing {vehicles.length || 6} electric collection vehicles and {bins.length || 16} IoT smart bins across Indiranagar, Koramangala, Jayanagar, Malleswaram & Whitefield.
                  </p>
                </div>
                <span className="font-mono text-[11px] text-neutral-500">Click any truck or bin marker for live status</span>
              </div>
              <LeafletMap
                center={[12.9716, 77.615]}
                zoom={12}
                heightClass="h-[360px]"
                vehicles={vehicles}
                bins={bins}
              />
            </div>
          </div>
        </section>

        {/* Six Core Features */}
        <section id="features" className="max-w-7xl mx-auto px-6 py-16">
          <div className="max-w-2xl mb-10">
            <h2 className="font-display text-2xl lg:text-3xl font-bold text-[#111827] tracking-tight">
              Six integrated municipal modules
            </h2>
            <p className="text-sm text-neutral-600 mt-2">
              Designed as one connected operational fabric rather than isolated static widgets.
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              {
                icon: CalendarClock,
                title: '01. Smart Collection Timetable',
                desc: 'Dynamic location-based schedules across Wet, Dry, Recyclable, Hazardous, and Special waste with automatic holiday recalculation and duplicate prevention.',
              },
              {
                icon: Truck,
                title: '02. Live Vehicle Tracking',
                desc: 'OpenStreetMap + Leaflet tracking with throttled GPS ingestion, route completion progress, freshness timestamps, and clearly labelled simulation mode.',
              },
              {
                icon: BellRing,
                title: '03. Intelligent Notifications',
                desc: 'Idempotent reminders for upcoming pickups, schedule changes, approaching vehicles, complaint updates, and critical bin alerts.',
              },
              {
                icon: Cpu,
                title: '04. IoT Smart Bin Monitoring',
                desc: 'Authenticated ESP32 ultrasonic sensor ingestion classifying fill levels (Normal, Moderate, High, Critical) with non-duplicate threshold alerts.',
              },
              {
                icon: MessageSquareWarning,
                title: '05. Citizen Complaint Lifecycle',
                desc: 'Photo-backed reporting with Haversine duplicate detection, complaint heatmaps, worker assignment, and full audit history through resolution.',
              },
              {
                icon: BarChart3,
                title: '06. Municipal Operations Console',
                desc: 'Fleet, worker, ward, and schedule governance paired with OSRM/2-opt route optimization, CSV report exports, and role-based audit logs.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="bg-white border border-neutral-200 rounded-lg p-6">
                  <Icon className="w-5 h-5 text-[#11382B] mb-4" />
                  <h3 className="font-display font-semibold text-base text-[#111827] mb-2">{item.title}</h3>
                  <p className="text-sm text-neutral-600 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* AI & IoT Capabilities */}
        <section id="iot-ai" className="bg-white border-y border-neutral-200 py-16">
          <div className="max-w-7xl mx-auto px-6 grid lg:grid-cols-2 gap-10 items-stretch">
            <div className="border border-neutral-200 rounded-lg overflow-hidden bg-[#F6F7F4] flex flex-col">
              <div className="h-64 overflow-hidden bg-neutral-100">
                <img
                  src={smartBinImg}
                  alt="Modern three-compartment municipal smart bin station for wet, dry, and hazardous e-waste"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6 flex-1 flex flex-col justify-between">
                <div>
                  <div className="text-xs font-mono text-[#15803D] mb-2">IoT TELEMETRY PIPELINE</div>
                  <h3 className="font-display text-xl font-bold text-[#111827] mb-2">
                    Ultrasonic Bin Fill Monitoring & Alerting
                  </h3>
                  <p className="text-sm text-neutral-600 leading-relaxed">
                    Hardware-ready REST endpoint <span className="font-mono text-xs bg-neutral-100 px-1.5 py-0.5 rounded">POST /api/v1/iot/sensor-readings</span> validates device identity, classifies capacity across 4 thresholds, and dispatches crews before bins overflow.
                  </p>
                </div>
              </div>
            </div>

            <div className="border border-neutral-200 rounded-lg overflow-hidden bg-[#F6F7F4] flex flex-col">
              <div className="h-64 overflow-hidden bg-neutral-100">
                <img
                  src={aiSegregationImg}
                  alt="Overhead studio view of segregated organic scraps, clean plastic bottle, aluminum can, and battery circuit board"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6 flex-1 flex flex-col justify-between">
                <div>
                  <div className="text-xs font-mono text-[#15803D] mb-2">GEMINI VISION & MULTILINGUAL ASSISTANT</div>
                  <h3 className="font-display text-xl font-bold text-[#111827] mb-2">
                    AI Waste Segregation & Grounded Civic Q&A
                  </h3>
                  <p className="text-sm text-neutral-600 leading-relaxed">
                    Citizens upload item photos for instant category classification and safety advice, or ask questions in English, Kannada, or Hindi grounded strictly in verified municipal schedules and live complaint records.
                  </p>
                </div>
                <div className="mt-4 flex items-center gap-4 text-xs text-neutral-600">
                  <span className="inline-flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-[#11382B]" /> Vision Classification
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#11382B]" /> Zero-Hallucination Grounding
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Environmental Impact & Ward Cleanliness Visualization */}
        <section id="impact" className="max-w-7xl mx-auto px-6 py-16">
          <div className="grid lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-5">
              <div className="text-xs font-mono text-[#15803D] mb-2">TRANSPARENT BENCHMARKING</div>
              <h2 className="font-display text-2xl lg:text-3xl font-bold text-[#111827] tracking-tight mb-4">
                Measurable ward cleanliness scores
              </h2>
              <p className="text-sm text-neutral-600 leading-relaxed mb-6">
                SmartWaste never uses opaque or arbitrary cleanliness ratings. Each ward score (0–100) is computed transparently from five operational indicators:
              </p>
              <ul className="space-y-2.5 text-sm text-neutral-700">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                  <span>35% Collection route completion rate</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                  <span>25% Citizen complaint resolution rate</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                  <span>20% On-time pickup reliability (100 − missed %)</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                  <span>10% Smart bin capacity health & 10% Inspection audit</span>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-7 bg-white border border-neutral-200 rounded-lg p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-display font-semibold text-base text-[#111827]">
                    Pilot Ward Cleanliness Index & Source Segregation (%)
                  </h3>
                  <p className="text-xs text-neutral-500">Bengaluru Metro 5-Ward Seed Baseline</p>
                </div>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={impactChartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                    <XAxis dataKey="ward" tick={{ fontSize: 12, fill: '#4B5563' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#4B5563' }} />
                    <Tooltip />
                    <Bar dataKey="score" name="Cleanliness Score" fill="#11382B" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="recycledPct" name="Segregation %" fill="#10B981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </section>

        {/* Citizen & Municipal Access Callout */}
        <section className="bg-[#11382B] text-white py-14">
          <div className="max-w-7xl mx-auto px-6 grid md:grid-cols-2 gap-8 items-center">
            <div>
              <h2 className="font-display text-2xl font-bold mb-2">For Residents & Neighbourhoods</h2>
              <p className="text-sm text-emerald-100/90 leading-relaxed mb-5">
                Register with your street address to receive upcoming pickup reminders, track collection vehicles, classify tricky waste items, and track sanitation reports.
              </p>
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="px-5 py-2.5 bg-white text-[#11382B] text-sm font-semibold rounded-md hover:bg-emerald-50 transition-colors cursor-pointer"
              >
                Register Citizen Account
              </button>
            </div>
            <div className="border-t md:border-t-0 md:border-l border-emerald-800 pt-6 md:pt-0 md:pl-8">
              <h2 className="font-display text-2xl font-bold mb-2">For Sanitation Crews & Municipalities</h2>
              <p className="text-sm text-emerald-100/90 leading-relaxed mb-5">
                Access the Sanitation Worker Portal or Municipal Operations Dashboard to manage schedules, dispatch fleet routes, respond to critical IoT bin alerts, and export reports.
              </p>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="px-5 py-2.5 bg-emerald-600 text-white text-sm font-semibold rounded-md hover:bg-emerald-500 transition-colors cursor-pointer"
              >
                Sign In to Operations Portal
              </button>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="max-w-4xl mx-auto px-6 py-16">
          <h2 className="font-display text-2xl font-bold text-[#111827] mb-6">Frequently Asked Questions</h2>
          <div className="divide-y divide-neutral-200 border-y border-neutral-200 bg-white rounded-lg px-6">
            {faqs.map((item, idx) => (
              <div key={item.q} className="py-4">
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  aria-expanded={openFaq === idx}
                  className="w-full flex items-center justify-between text-left gap-4 font-medium text-sm text-[#111827] cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown className={`w-4 h-4 text-neutral-500 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`} />
                </button>
                {openFaq === idx && <p className="text-sm text-neutral-600 mt-3 leading-relaxed">{item.a}</p>}
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-neutral-200 bg-white py-8">
        <div className="max-w-7xl mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-neutral-500">
          <div>SmartWaste — Intelligent Smart City Waste Management System</div>
          <div className="flex items-center gap-6">
            <a href="/api/docs/openapi.json" target="_blank" rel="noreferrer" className="hover:text-[#11382B]">
              OpenAPI Specification
            </a>
            <a href="/api/health" target="_blank" rel="noreferrer" className="hover:text-[#11382B]">
              API Health
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
