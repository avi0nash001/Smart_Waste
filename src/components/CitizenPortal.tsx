import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Bell,
  Calendar,
  Camera,
  Check,
  Clock,
  Cpu,
  Languages,
  LogOut,
  MapPin,
  MessageSquare,
  Send,
  Sparkles,
  Truck,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { LeafletMap } from './LeafletMap';
import { t } from '../i18n/translations';
import type {
  City,
  ComplaintRecord,
  LangCode,
  Locality,
  NextPickup,
  NotificationRecord,
  ScheduleRecord,
  SmartBinRecord,
  Street,
  UserProfile,
  VehicleRecord,
  Ward,
  WardScoreRecord,
} from '../types/smartwaste';

interface CitizenPortalProps {
  user: UserProfile;
  language: LangCode;
  wsConnected: boolean;
  lastWsEvent: { event: string; ts: number } | null;
  onLanguageChange: (lang: LangCode) => void;
  onUserUpdated: (user: UserProfile) => void;
  onLogout: () => void;
}

type CitizenTab = 'overview' | 'timetable' | 'tracking' | 'bins' | 'complaints' | 'ai' | 'notifications';

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function CitizenPortal({
  user,
  language,
  wsConnected,
  lastWsEvent,
  onLanguageChange,
  onUserUpdated,
  onLogout,
}: CitizenPortalProps) {
  const [tab, setTab] = useState<CitizenTab>('overview');
  const [nextPickup, setNextPickup] = useState<NextPickup | null>(null);
  const [holidays, setHolidays] = useState<Array<{ id: string; exception_date: string; exception_type: string; reason: string }>>([]);
  const [lastCompleted, setLastCompleted] = useState<{ recorded_at: string; notes: string; vehicle_code: string } | null>(null);
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<Array<Record<string, unknown>>>([]);
  const [calendarView, setCalendarView] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [bins, setBins] = useState<SmartBinRecord[]>([]);
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [announcements, setAnnouncements] = useState<Array<{ id: string; title: string; message: string; severity: string }>>([]);
  const [wardScore, setWardScore] = useState<WardScoreRecord | null>(null);

  // Location picker
  const [cities, setCities] = useState<City[]>([]);
  const [wards, setWards] = useState<Ward[]>([]);
  const [localities, setLocalities] = useState<Locality[]>([]);
  const [streets, setStreets] = useState<Street[]>([]);
  const [selWard, setSelWard] = useState(user.ward_id || 'ward-80');
  const [selLoc, setSelLoc] = useState(user.locality_id || 'loc-ind-1');
  const [selStreet, setSelStreet] = useState(user.street_id || 'st-ind-100ft');
  const [savingLoc, setSavingLoc] = useState(false);

  // Complaint Form
  const [cmpCategory, setCmpCategory] = useState('missed_collection');
  const [cmpDesc, setCmpDesc] = useState('');
  const [cmpImage, setCmpImage] = useState<string | null>(null);
  const [cmpCoords, setCmpCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [cmpSubmitting, setCmpSubmitting] = useState(false);
  const [cmpFeedback, setCmpFeedback] = useState<string | null>(null);

  // AI Segregation & Assistant
  const [aiImage, setAiImage] = useState<string | null>(null);
  const [aiHint, setAiHint] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<Record<string, unknown> | null>(null);
  const [aiHistory, setAiHistory] = useState<Array<Record<string, unknown>>>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLog, setChatLog] = useState<Array<{ role: 'user' | 'assistant'; text: string; provider?: string }>>([]);
  const [chatLoading, setChatLoading] = useState(false);

  // Notification Prefs
  const [prefs, setPrefs] = useState({
    in_app_enabled: 1,
    browser_push_enabled: 0,
    email_enabled: 1,
    sms_enabled: 0,
    reminder_minutes_before: 60,
  });

  const activeWardId = user.ward_id || selWard;
  const activeStreetId = user.street_id || selStreet;

  const loadPortalData = async () => {
    try {
      const [nextRes, schRes, calRes, vehRes, binRes, cmpRes, notRes, annRes, scoreRes, prefRes, aiHistRes] =
        await Promise.all([
          apiRequest<{ data: { nextPickup: NextPickup | null; upcomingHolidays: typeof holidays; lastCompleted: typeof lastCompleted } }>(
            `/v1/schedules/next?wardId=${activeWardId}&streetId=${activeStreetId}`
          ),
          apiRequest<{ data: ScheduleRecord[] }>(`/v1/schedules?wardId=${activeWardId}&streetId=${activeStreetId}`),
          apiRequest<{ data: Array<Record<string, unknown>> }>(`/v1/schedules/calendar?wardId=${activeWardId}&streetId=${activeStreetId}&days=30`),
          apiRequest<{ data: VehicleRecord[] }>('/v1/vehicles'),
          apiRequest<{ data: SmartBinRecord[] }>(`/v1/bins?wardId=${activeWardId}`),
          apiRequest<{ data: ComplaintRecord[] }>('/v1/complaints'),
          apiRequest<{ data: NotificationRecord[]; unreadCount: number }>('/v1/notifications'),
          apiRequest<{ data: typeof announcements }>(`/v1/announcements?wardId=${activeWardId}`),
          apiRequest<{ data: WardScoreRecord[] }>('/v1/analytics/wards'),
          apiRequest<{ data: typeof prefs }>('/v1/notifications/preferences'),
          apiRequest<{ data: Array<Record<string, unknown>> }>('/v1/ai/classifications'),
        ]);

      setNextPickup(nextRes.data.nextPickup);
      setHolidays(nextRes.data.upcomingHolidays || []);
      setLastCompleted(nextRes.data.lastCompleted || null);
      setSchedules(schRes.data);
      setCalendarEvents(calRes.data);
      setVehicles(vehRes.data);
      setBins(binRes.data);
      setComplaints(cmpRes.data);
      setNotifications(notRes.data);
      setUnreadCount(notRes.unreadCount);
      setAnnouncements(annRes.data);
      setWardScore(scoreRes.data.find((w) => w.wardId === activeWardId) || scoreRes.data[0] || null);
      if (prefRes.data) setPrefs(prefRes.data);
      setAiHistory(aiHistRes.data);
    } catch {
      // handled gracefully
    }
  };

  useEffect(() => {
    loadPortalData();
  }, [activeWardId, activeStreetId, lastWsEvent?.ts]);

  useEffect(() => {
    apiRequest<{ data: City[] }>('/v1/cities').then((r) => setCities(r.data)).catch(() => {});
    apiRequest<{ data: Ward[] }>('/v1/wards').then((r) => setWards(r.data)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!selWard) return;
    apiRequest<{ data: Locality[] }>(`/v1/localities?wardId=${selWard}`)
      .then((r) => {
        setLocalities(r.data);
        if (r.data.length > 0 && !r.data.some((l) => l.id === selLoc)) setSelLoc(r.data[0].id);
      })
      .catch(() => {});
  }, [selWard]);

  useEffect(() => {
    if (!selLoc) return;
    apiRequest<{ data: Street[] }>(`/v1/streets?localityId=${selLoc}`)
      .then((r) => {
        setStreets(r.data);
        if (r.data.length > 0 && !r.data.some((s) => s.id === selStreet)) setSelStreet(r.data[0].id);
      })
      .catch(() => {});
  }, [selLoc]);

  const handleSaveLocation = async () => {
    setSavingLoc(true);
    try {
      const res = await apiRequest<{ data: UserProfile }>('/v1/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ wardId: selWard, localityId: selLoc, streetId: selStreet }),
      });
      onUserUpdated(res.data);
    } finally {
      setSavingLoc(false);
    }
  };

  const nearbyVehicle = useMemo(() => {
    const wardVehs = vehicles.filter((v) => v.ward_id === activeWardId);
    return wardVehs[0] || vehicles[0] || null;
  }, [vehicles, activeWardId]);

  const distanceToVehicleKm = useMemo(() => {
    if (!nearbyVehicle || typeof user.street_lat !== 'number' || typeof user.street_lng !== 'number') return null;
    return haversineKm(user.street_lat, user.street_lng, nearbyVehicle.lat, nearbyVehicle.lng);
  }, [nearbyVehicle, user.street_lat, user.street_lng]);

  const liveEtaLabel = useMemo(() => {
    if (!nearbyVehicle) return 'No active telemetry';
    if (nearbyVehicle.operational_status === 'Completed') return 'Round Completed';
    if (nearbyVehicle.operational_status === 'Not Started') return 'At Depot (Not Started)';
    if (distanceToVehicleKm !== null && nearbyVehicle.speed_kmh > 0) {
      const mins = Math.max(2, Math.round((distanceToVehicleKm / nearbyVehicle.speed_kmh) * 60));
      return `~${mins} min (${distanceToVehicleKm.toFixed(2)} km away)`;
    }
    return nearbyVehicle.operational_status;
  }, [nearbyVehicle, distanceToVehicleKm]);

  const countdownFormatted = useMemo(() => {
    if (!nextPickup) return '—';
    const mins = nextPickup.minutesUntilStart;
    if (mins === 0) return 'Window Active Now';
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    if (hrs >= 24) {
      const days = Math.floor(hrs / 24);
      return `${days}d ${hrs % 24}h ${remMins}m`;
    }
    return `${hrs}h ${remMins}m`;
  }, [nextPickup]);

  const handleFileToBase64 = (e: ChangeEvent<HTMLInputElement>, setter: (val: string | null) => void) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setCmpFeedback('File exceeds 5MB limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setter(typeof reader.result === 'string' ? reader.result : null);
    reader.readAsDataURL(file);
  };

  const handleSubmitComplaint = async (e: FormEvent) => {
    e.preventDefault();
    setCmpSubmitting(true);
    setCmpFeedback(null);
    try {
      const res = await apiRequest<{ data: { complaintCode: string; duplicateOfId: string | null } }>('/v1/complaints', {
        method: 'POST',
        body: JSON.stringify({
          wardId: activeWardId,
          streetId: activeStreetId,
          category: cmpCategory,
          description: cmpDesc,
          lat: cmpCoords?.lat,
          lng: cmpCoords?.lng,
          imageBase64: cmpImage,
        }),
      });
      setCmpDesc('');
      setCmpImage(null);
      setCmpCoords(null);
      setCmpFeedback(
        res.data.duplicateOfId
          ? `Report ${res.data.complaintCode} submitted (linked to a nearby active report in your area).`
          : `Report ${res.data.complaintCode} submitted and routed to ward operations.`
      );
      await loadPortalData();
    } catch (err) {
      setCmpFeedback((err as Error).message);
    } finally {
      setCmpSubmitting(false);
    }
  };

  const handleClassifyWaste = async (e: FormEvent) => {
    e.preventDefault();
    if (!aiImage) return;
    setAiLoading(true);
    try {
      const res = await apiRequest<{ data: Record<string, unknown> }>('/v1/ai/classify-waste', {
        method: 'POST',
        body: JSON.stringify({ imageBase64: aiImage, hintText: aiHint }),
      });
      setAiResult(res.data);
      await loadPortalData();
    } finally {
      setAiLoading(false);
    }
  };

  const handleAskAssistant = async (promptOverride?: string) => {
    const q = (promptOverride ?? chatInput).trim();
    if (!q) return;
    setChatLog((prev) => [...prev, { role: 'user', text: q }]);
    if (!promptOverride) setChatInput('');
    setChatLoading(true);
    try {
      const res = await apiRequest<{ data: { answer: string; provider: string } }>('/v1/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({ question: q, language }),
      });
      setChatLog((prev) => [...prev, { role: 'assistant', text: res.data.answer, provider: res.data.provider }]);
    } catch (err) {
      setChatLog((prev) => [...prev, { role: 'assistant', text: (err as Error).message }]);
    } finally {
      setChatLoading(false);
    }
  };

  const handleMarkNotificationRead = async (id: string) => {
    await apiRequest(`/v1/notifications/${id}/read`, { method: 'PATCH' });
    await loadPortalData();
  };

  const handleSavePrefs = async () => {
    await apiRequest('/v1/notifications/preferences', {
      method: 'POST',
      body: JSON.stringify({
        inAppEnabled: Boolean(prefs.in_app_enabled),
        browserPushEnabled: Boolean(prefs.browser_push_enabled),
        emailEnabled: Boolean(prefs.email_enabled),
        smsEnabled: Boolean(prefs.sms_enabled),
        reminderMinutesBefore: prefs.reminder_minutes_before,
      }),
    });
    if (prefs.browser_push_enabled && 'Notification' in window) {
      Notification.requestPermission().catch(() => {});
    }
  };

  const filteredCalendar = useMemo(() => {
    if (calendarView === 'daily') return calendarEvents.slice(0, 3);
    if (calendarView === 'weekly') return calendarEvents.slice(0, 12);
    return calendarEvents;
  }, [calendarEvents, calendarView]);

  const mapCenter: [number, number] = [user.street_lat || 12.9784, user.street_lng || 77.6408];

  return (
    <div className="min-h-screen bg-[#F6F7F4] text-[#111827]">
      {/* Portal Header */}
      <header className="bg-white border-b border-neutral-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <span className="font-display text-lg font-bold text-[#11382B] whitespace-nowrap">SmartWaste</span>
            <span className="text-neutral-300 hidden sm:inline">|</span>
            <span className="text-xs font-medium text-neutral-600 truncate hidden sm:inline">
              Citizen Portal · {user.street_name || 'Indiranagar'} ({user.ward_name || 'Ward 80'})
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-1.5 text-xs text-neutral-500">
              <span
                className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-600' : 'bg-amber-500'}`}
                title={wsConnected ? 'Live WebSocket Connected' : 'Polling Fallback'}
              />
              <span className="hidden md:inline">{wsConnected ? 'Live Sync' : 'Reconnecting'}</span>
            </div>

            <div className="flex items-center gap-1 border border-neutral-200 rounded-md p-0.5">
              <Languages className="w-3.5 h-3.5 text-neutral-500 ml-1.5" />
              {(['en', 'kn', 'hi'] as LangCode[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onLanguageChange(c)}
                  className={`px-2 py-1 text-xs font-medium rounded cursor-pointer ${
                    language === c ? 'bg-[#11382B] text-white' : 'text-neutral-600 hover:bg-neutral-100'
                  }`}
                >
                  {c.toUpperCase()}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setTab('notifications')}
              aria-label={`Notifications (${unreadCount} unread)`}
              className="relative p-2 rounded-md border border-neutral-200 hover:bg-neutral-50 cursor-pointer"
            >
              <Bell className="w-4 h-4 text-neutral-700" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-600 text-white text-[10px] font-mono px-1 rounded">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-700 border border-neutral-200 rounded-md hover:bg-neutral-50 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t(language, 'logout')}</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto border-t border-neutral-100">
          {(
            [
              { id: 'overview', label: t(language, 'overview'), icon: Clock },
              { id: 'timetable', label: t(language, 'timetable'), icon: Calendar },
              { id: 'tracking', label: t(language, 'liveTracking'), icon: Truck },
              { id: 'bins', label: t(language, 'smartBins'), icon: Cpu },
              { id: 'complaints', label: t(language, 'complaints'), icon: MessageSquare },
              { id: 'ai', label: t(language, 'aiSegregation'), icon: Sparkles },
              { id: 'notifications', label: `${t(language, 'notifications')} (${unreadCount})`, icon: Bell },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === item.id
                    ? 'border-[#11382B] text-[#11382B]'
                    : 'border-transparent text-neutral-500 hover:text-neutral-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Location Selector Bar */}
        <section className="bg-white border border-neutral-200 rounded-lg p-4 flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#11382B] mr-2 py-2">
            <MapPin className="w-4 h-4" />
            <span>Residential Street:</span>
          </div>
          <div className="min-w-[140px]">
            <label htmlFor="cit-city" className="block text-[11px] text-neutral-500 mb-1">City</label>
            <select id="cit-city" className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white" disabled>
              {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="min-w-[160px]">
            <label htmlFor="cit-ward" className="block text-[11px] text-neutral-500 mb-1">Ward</label>
            <select
              id="cit-ward"
              value={selWard}
              onChange={(e) => setSelWard(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white"
            >
              {wards.map((w) => (
                <option key={w.id} value={w.id}>Ward {w.ward_number} — {w.name}</option>
              ))}
            </select>
          </div>
          <div className="min-w-[160px]">
            <label htmlFor="cit-loc" className="block text-[11px] text-neutral-500 mb-1">Locality</label>
            <select
              id="cit-loc"
              value={selLoc}
              onChange={(e) => setSelLoc(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white"
            >
              {localities.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
          <div className="min-w-[190px] flex-1">
            <label htmlFor="cit-street" className="block text-[11px] text-neutral-500 mb-1">Street</label>
            <select
              id="cit-street"
              value={selStreet}
              onChange={(e) => setSelStreet(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white"
            >
              {streets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <button
            type="button"
            onClick={handleSaveLocation}
            disabled={savingLoc}
            className="px-4 py-1.5 text-xs font-semibold bg-[#11382B] text-white rounded hover:bg-[#0B281E] cursor-pointer whitespace-nowrap"
          >
            {savingLoc ? 'Saving...' : 'Update Street'}
          </button>
        </section>

        {/* OVERVIEW TAB */}
        {tab === 'overview' && (
          <div className="space-y-6">
            {/* Prominent NEXT COLLECTION Hero Card */}
            <section
              data-testid="next-collection-card"
              className="bg-[#11382B] text-white rounded-lg p-6 sm:p-8 grid lg:grid-cols-12 gap-6 items-center"
            >
              <div className="lg:col-span-7">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-emerald-300 mb-2">
                  <span>{t(language, 'nextCollection').toUpperCase()}</span>
                  <span aria-hidden="true">·</span>
                  <span>{nextPickup?.isVerified ? t(language, 'verifiedSchedule') : 'Unverified Schedule'}</span>
                </div>

                {nextPickup ? (
                  <>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight mb-2">
                      {nextPickup.dayLabel} | {nextPickup.startTime} – {nextPickup.endTime}
                    </h1>
                    <div className="text-base text-emerald-100 font-medium mb-4">
                      {nextPickup.wasteCategoryName} · Status: <span className="text-white font-semibold">{nextPickup.status}</span>
                    </div>
                    <div className="flex flex-wrap gap-6 text-xs text-emerald-100/90 border-t border-white/15 pt-4">
                      <div>
                        <span className="text-emerald-300 block font-mono">SCHEDULED WINDOW</span>
                        <span className="font-mono text-sm text-white tabular-nums">{nextPickup.date} · {nextPickup.startTime}–{nextPickup.endTime}</span>
                      </div>
                      <div>
                        <span className="text-emerald-300 block font-mono">COUNTDOWN</span>
                        <span className="font-mono text-sm text-white tabular-nums">{countdownFormatted}</span>
                      </div>
                      <div>
                        <span className="text-emerald-300 block font-mono">
                          LIVE VEHICLE ETA {nearbyVehicle?.is_simulated ? '(SIMULATED)' : ''}
                        </span>
                        <span className="font-mono text-sm text-white tabular-nums">{liveEtaLabel}</span>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-emerald-100">No verified upcoming collection found for this street.</p>
                )}
              </div>

              <div className="lg:col-span-5 bg-white/10 border border-white/15 rounded-md p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-emerald-200">Assigned Fleet Unit</span>
                  <span className="font-mono font-semibold">{nearbyVehicle?.vehicle_code || 'Unassigned'}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-emerald-200">Vehicle Status</span>
                  <span className="font-semibold">{nearbyVehicle?.operational_status || 'Offline'}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-emerald-200">Telemetry Source</span>
                  <span className="font-mono">{nearbyVehicle?.is_simulated ? 'Simulation Mode' : 'Live GPS'}</span>
                </div>
                <div className="pt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setTab('tracking')}
                    className="px-3.5 py-2 text-xs font-semibold bg-white text-[#11382B] rounded hover:bg-emerald-50 cursor-pointer"
                  >
                    Track Vehicle on Map
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('complaints')}
                    className="px-3.5 py-2 text-xs font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-500 cursor-pointer"
                  >
                    {t(language, 'reportIssue')}
                  </button>
                </div>
              </div>
            </section>

            {/* 3-Column Summary Row */}
            <div className="grid lg:grid-cols-3 gap-6">
              {/* Ward Cleanliness Score */}
              <div className="bg-white border border-neutral-200 rounded-lg p-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-display font-semibold text-base text-[#111827]">{t(language, 'cleanlinessScore')}</h2>
                  <span className="font-mono text-2xl font-bold text-[#11382B] tabular-nums">
                    {wardScore ? `${wardScore.score}/100` : '—'}
                  </span>
                </div>
                <p className="text-xs text-neutral-500 mb-3">
                  Transparent indicator breakdown for {wardScore?.wardName || 'your ward'}:
                </p>
                <div className="space-y-2">
                  {wardScore?.breakdown.map((b) => (
                    <div key={b.label} className="text-xs">
                      <div className="flex justify-between text-neutral-700 mb-0.5">
                        <span>{b.label}</span>
                        <span className="font-mono tabular-nums">{b.value}%</span>
                      </div>
                      <div className="h-1.5 bg-neutral-100 rounded overflow-hidden">
                        <div className="h-full bg-[#15803D]" style={{ width: `${b.value}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Latest Notifications */}
              <div className="bg-white border border-neutral-200 rounded-lg p-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-display font-semibold text-base text-[#111827]">Latest Notifications</h2>
                  <button type="button" onClick={() => setTab('notifications')} className="text-xs text-[#15803D] font-medium cursor-pointer">
                    View all
                  </button>
                </div>
                {notifications.length === 0 ? (
                  <p className="text-xs text-neutral-500">No notifications yet.</p>
                ) : (
                  <div className="divide-y divide-neutral-100">
                    {notifications.slice(0, 4).map((n) => (
                      <div key={n.id} className="py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-xs font-semibold ${n.is_read ? 'text-neutral-600' : 'text-[#111827]'}`}>
                            {n.title}
                          </span>
                          {!n.is_read && (
                            <button
                              type="button"
                              onClick={() => handleMarkNotificationRead(n.id)}
                              className="text-[11px] text-[#15803D] hover:underline cursor-pointer shrink-0"
                            >
                              Mark read
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-neutral-500 mt-0.5">{n.message}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Complaints & Ward Announcements */}
              <div className="bg-white border border-neutral-200 rounded-lg p-5 space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h2 className="font-display font-semibold text-base text-[#111827]">Your Complaints</h2>
                    <button type="button" onClick={() => setTab('complaints')} className="text-xs text-[#15803D] font-medium cursor-pointer">
                      New Report
                    </button>
                  </div>
                  {complaints.length === 0 ? (
                    <p className="text-xs text-neutral-500">No sanitation issues reported.</p>
                  ) : (
                    <div className="divide-y divide-neutral-100">
                      {complaints.slice(0, 3).map((c) => (
                        <div key={c.id} className="py-2.5 text-xs">
                          <div className="flex justify-between font-medium">
                            <span className="font-mono text-[#11382B]">{c.complaint_code}</span>
                            <span>{c.status}</span>
                          </div>
                          <div className="text-neutral-600 mt-0.5 truncate">{c.description}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-neutral-200 pt-3">
                  <h3 className="text-xs font-semibold text-neutral-700 mb-2">Municipal Announcements</h3>
                  {announcements.map((a) => (
                    <div key={a.id} className="text-xs text-neutral-600 mb-2">
                      <span className="font-semibold text-[#111827]">{a.title}: </span>
                      <span>{a.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TIMETABLE TAB */}
        {tab === 'timetable' && (
          <div className="space-y-6">
            <div className="bg-white border border-neutral-200 rounded-lg p-6">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
                <div>
                  <h2 className="font-display text-xl font-bold text-[#111827]">Verified Collection Timetable</h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Last completed sweep: {lastCompleted ? `${lastCompleted.vehicle_code} · ${new Date(lastCompleted.recorded_at).toLocaleString()}` : 'Recorded daily'}
                  </p>
                </div>
                <div className="flex items-center gap-1 bg-neutral-100 p-1 rounded-md">
                  {(['daily', 'weekly', 'monthly'] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setCalendarView(v)}
                      className={`px-3 py-1.5 text-xs font-medium rounded capitalize cursor-pointer ${
                        calendarView === v ? 'bg-white text-[#11382B] shadow-sm' : 'text-neutral-600'
                      }`}
                    >
                      {v} View
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 text-neutral-500">
                      <th className="py-2.5 pr-4 font-medium">Date</th>
                      <th className="py-2.5 pr-4 font-medium">Window</th>
                      <th className="py-2.5 pr-4 font-medium">Waste Category</th>
                      <th className="py-2.5 pr-4 font-medium">Vehicle</th>
                      <th className="py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {filteredCalendar.map((ev, idx) => (
                      <tr key={`${String(ev.date)}-${String(ev.scheduleId)}-${idx}`} className="hover:bg-neutral-50">
                        <td className="py-2.5 pr-4 font-mono tabular-nums text-[#111827]">{String(ev.date)}</td>
                        <td className="py-2.5 pr-4 font-mono tabular-nums">{String(ev.startTime)} – {String(ev.endTime)}</td>
                        <td className="py-2.5 pr-4 font-medium">{String(ev.wasteCategoryName)}</td>
                        <td className="py-2.5 pr-4 font-mono">{String(ev.vehicleCode || 'Assigned')}</td>
                        <td className="py-2.5">
                          <span className={ev.status === 'holiday' ? 'text-amber-700 font-semibold' : 'text-[#15803D] font-medium'}>
                            {String(ev.status)} {ev.exceptionReason ? `· ${String(ev.exceptionReason)}` : ''}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {holidays.length > 0 && (
              <div className="bg-white border border-neutral-200 rounded-lg p-5">
                <h3 className="font-display font-semibold text-sm text-[#111827] mb-2">Upcoming Holidays & Schedule Exceptions</h3>
                <div className="space-y-2">
                  {holidays.map((h) => (
                    <div key={h.id} className="text-xs text-neutral-700 flex items-center gap-3">
                      <span className="font-mono font-semibold text-amber-700">{h.exception_date}</span>
                      <span>{h.exception_type.toUpperCase()}</span>
                      <span className="text-neutral-500">— {h.reason}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* LIVE VEHICLE TRACKING TAB */}
        {tab === 'tracking' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 bg-white border border-neutral-200 rounded-lg p-4">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="font-display font-semibold text-base text-[#111827]">Live Ward Collection Fleet</h2>
                  <p className="text-xs text-neutral-500">
                    OpenStreetMap live view · Simulated vehicles are explicitly labelled Simulation Mode
                  </p>
                </div>
              </div>
              <LeafletMap
                center={mapCenter}
                zoom={13}
                heightClass="h-[420px]"
                vehicles={vehicles}
                bins={bins}
                userPin={
                  user.street_lat && user.street_lng
                    ? { lat: user.street_lat, lng: user.street_lng, label: user.street_name || 'Your Street' }
                    : null
                }
              />
            </div>

            <div className="lg:col-span-4 space-y-4">
              {vehicles.map((v) => (
                <div key={v.id} className="bg-white border border-neutral-200 rounded-lg p-4 text-xs">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono font-bold text-sm text-[#11382B]">{v.vehicle_code}</span>
                    <span className="font-semibold text-neutral-800">{v.operational_status}</span>
                  </div>
                  <div className="text-neutral-500 mb-2">
                    {v.vehicle_type} · {v.ward_name || 'City Fleet'}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-neutral-500 border-t border-neutral-100 pt-2">
                    <span>Source: {v.is_simulated ? 'Simulation Mode' : 'Live GPS'}</span>
                    <span className="font-mono tabular-nums">{Math.round(v.speed_kmh || 0)} km/h</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SMART BINS TAB */}
        {tab === 'bins' && (
          <div className="space-y-6">
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-neutral-200 rounded-lg p-4">
                <div className="text-xs text-neutral-500">Ward Smart Bins</div>
                <div className="font-mono text-2xl font-bold text-[#11382B] tabular-nums mt-1">{bins.length}</div>
              </div>
              <div className="bg-white border border-neutral-200 rounded-lg p-4">
                <div className="text-xs text-neutral-500">Critical (91–100%)</div>
                <div className="font-mono text-2xl font-bold text-red-600 tabular-nums mt-1">
                  {bins.filter((b) => b.fill_status === 'Critical').length}
                </div>
              </div>
              <div className="bg-white border border-neutral-200 rounded-lg p-4">
                <div className="text-xs text-neutral-500">High Fill (76–90%)</div>
                <div className="font-mono text-2xl font-bold text-amber-600 tabular-nums mt-1">
                  {bins.filter((b) => b.fill_status === 'High').length}
                </div>
              </div>
              <div className="bg-white border border-neutral-200 rounded-lg p-4">
                <div className="text-xs text-neutral-500">Normal / Moderate</div>
                <div className="font-mono text-2xl font-bold text-[#15803D] tabular-nums mt-1">
                  {bins.filter((b) => b.fill_status === 'Normal' || b.fill_status === 'Moderate').length}
                </div>
              </div>
            </div>

            <div className="bg-white border border-neutral-200 rounded-lg p-6">
              <h2 className="font-display font-semibold text-base text-[#111827] mb-4">Ward IoT Bin Stations</h2>
              <div className="grid md:grid-cols-2 gap-4">
                {bins.map((b) => (
                  <div key={b.id} className="border border-neutral-200 rounded-md p-4 text-xs">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-sm text-[#111827]">{b.bin_code} — {b.name}</span>
                      <span
                        className={`font-mono font-semibold ${
                          b.fill_status === 'Critical'
                            ? 'text-red-600'
                            : b.fill_status === 'High'
                            ? 'text-amber-600'
                            : 'text-[#15803D]'
                        }`}
                      >
                        {b.fill_level}% · {b.fill_status}
                      </span>
                    </div>
                    <div className="text-neutral-500 mb-2">
                      {b.waste_category_name} · Sensor: {b.sensor_status} · {b.is_simulated ? 'Simulated' : 'Live IoT'}
                    </div>
                    <div className="h-2 bg-neutral-100 rounded overflow-hidden">
                      <div
                        className={`h-full ${
                          b.fill_status === 'Critical'
                            ? 'bg-red-600'
                            : b.fill_status === 'High'
                            ? 'bg-amber-500'
                            : 'bg-[#15803D]'
                        }`}
                        style={{ width: `${b.fill_level}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* COMPLAINTS TAB */}
        {tab === 'complaints' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white border border-neutral-200 rounded-lg p-6">
              <h2 className="font-display text-lg font-bold text-[#111827] mb-1">Report Sanitation Issue</h2>
              <p className="text-xs text-neutral-500 mb-4">
                Reports are checked for nearby duplicates and routed directly to your ward supervisor.
              </p>

              {cmpFeedback && (
                <div className="mb-4 p-3 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
                  {cmpFeedback}
                </div>
              )}

              <form onSubmit={handleSubmitComplaint} className="space-y-3.5">
                <div>
                  <label htmlFor="cmp-cat" className="block text-xs font-medium text-neutral-700 mb-1">Issue Category</label>
                  <select
                    id="cmp-cat"
                    value={cmpCategory}
                    onChange={(e) => setCmpCategory(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-md bg-white"
                  >
                    <option value="missed_collection">Missed Garbage Collection</option>
                    <option value="overflowing_bin">Overflowing Smart Bin</option>
                    <option value="illegal_dumping">Illegal Dumping</option>
                    <option value="uncollected_wet">Uncollected Wet Waste</option>
                    <option value="uncollected_dry">Uncollected Dry Waste</option>
                    <option value="roadside_garbage">Roadside Garbage Accumulation</option>
                    <option value="other">Other Sanitation Issue</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="cmp-desc" className="block text-xs font-medium text-neutral-700 mb-1">Description</label>
                  <textarea
                    id="cmp-desc"
                    required
                    minLength={5}
                    rows={3}
                    value={cmpDesc}
                    onChange={(e) => setCmpDesc(e.target.value)}
                    placeholder="Describe exact landmark or street segment..."
                    className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-md"
                  />
                </div>

                <div>
                  <label htmlFor="cmp-photo" className="block text-xs font-medium text-neutral-700 mb-1">
                    Photograph Evidence (Optional, max 5MB)
                  </label>
                  <input
                    id="cmp-photo"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => handleFileToBase64(e, setCmpImage)}
                    className="w-full text-xs text-neutral-600"
                  />
                  {cmpImage && (
                    <img src={cmpImage} alt="Complaint upload preview" className="mt-2 h-24 rounded border border-neutral-200 object-cover" />
                  )}
                </div>

                <div>
                  <div className="text-xs font-medium text-neutral-700 mb-1">
                    Pin Exact Spot (Optional — click map to adjust)
                  </div>
                  <LeafletMap
                    center={mapCenter}
                    zoom={14}
                    heightClass="h-40"
                    userPin={cmpCoords ? { ...cmpCoords, label: 'Issue Spot' } : null}
                    onMapClick={(lat, lng) => setCmpCoords({ lat, lng })}
                  />
                </div>

                <button
                  type="submit"
                  disabled={cmpSubmitting}
                  className="w-full py-2.5 bg-[#11382B] text-white text-xs font-semibold rounded-md hover:bg-[#0B281E] cursor-pointer"
                >
                  {cmpSubmitting ? 'Submitting...' : t(language, 'submitComplaint')}
                </button>
              </form>
            </div>

            <div className="lg:col-span-7 bg-white border border-neutral-200 rounded-lg p-6">
              <h2 className="font-display text-lg font-bold text-[#111827] mb-4">Your Complaint History</h2>
              {complaints.length === 0 ? (
                <p className="text-xs text-neutral-500">You have not filed any complaints yet.</p>
              ) : (
                <div className="space-y-4">
                  {complaints.map((c) => (
                    <div key={c.id} className="border border-neutral-200 rounded-md p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <span className="font-mono font-bold text-[#11382B]">{c.complaint_code}</span>
                        <span className="font-semibold text-neutral-800">
                          {c.status} · Priority: {c.priority}
                        </span>
                      </div>
                      <p className="text-neutral-700 mb-2">{c.description}</p>
                      <div className="text-[11px] text-neutral-500 mb-2">
                        {c.ward_name} {c.street_name ? `· ${c.street_name}` : ''} · {c.category.replace('_', ' ')}
                        {c.duplicate_of_id && (
                          <span className="text-amber-700 font-medium"> · Linked to nearby active report</span>
                        )}
                      </div>
                      {c.attachments && c.attachments.length > 0 && (
                        <div className="flex gap-2 mb-2">
                          {c.attachments.map((att) => (
                            <img
                              key={att.id}
                              src={att.file_url}
                              alt={`${c.complaint_code} ${att.attachment_type}`}
                              className="h-16 w-20 object-cover rounded border border-neutral-200"
                            />
                          ))}
                        </div>
                      )}
                      {c.history && c.history.length > 0 && (
                        <div className="border-t border-neutral-100 pt-2 mt-2 space-y-1">
                          {c.history.map((h) => (
                            <div key={h.id} className="text-[11px] text-neutral-500 flex justify-between gap-2">
                              <span>{h.to_status} — {h.note}</span>
                              <span className="font-mono shrink-0">{new Date(h.created_at).toLocaleDateString()}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* AI SEGREGATION & ASSISTANT TAB */}
        {tab === 'ai' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 bg-white border border-neutral-200 rounded-lg p-6">
              <h2 className="font-display text-lg font-bold text-[#111827] mb-1">AI Waste Segregation Assistant</h2>
              <p className="text-xs text-neutral-500 mb-4">
                Upload a waste photo for Gemini Vision classification into Wet, Dry, Recyclable, Hazardous, or Special E-Waste.
              </p>

              <form onSubmit={handleClassifyWaste} className="space-y-3">
                <div>
                  <label htmlFor="ai-file" className="block text-xs font-medium text-neutral-700 mb-1">Upload Waste Image</label>
                  <input
                    id="ai-file"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => handleFileToBase64(e, setAiImage)}
                    className="w-full text-xs text-neutral-600"
                  />
                </div>
                <div>
                  <label htmlFor="ai-hint" className="block text-xs font-medium text-neutral-700 mb-1">Optional Item Note</label>
                  <input
                    id="ai-hint"
                    type="text"
                    value={aiHint}
                    onChange={(e) => setAiHint(e.target.value)}
                    placeholder="e.g., Old lithium battery pack or rinsed bottle"
                    className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-md"
                  />
                </div>

                {aiImage && (
                  <img src={aiImage} alt="Waste item preview" className="h-36 w-full object-cover rounded border border-neutral-200" />
                )}

                <button
                  type="submit"
                  disabled={!aiImage || aiLoading}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#11382B] text-white text-xs font-semibold rounded-md hover:bg-[#0B281E] disabled:opacity-50 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{aiLoading ? 'Analyzing Image...' : 'Classify Waste Item'}</span>
                </button>
              </form>

              {aiResult && (
                <div className="mt-5 p-4 rounded-md bg-[#F6F7F4] border border-neutral-200 text-xs space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="font-display font-bold text-sm uppercase text-[#11382B]">
                      {String(aiResult.predictedCategory)} Waste
                    </span>
                    <span className="font-mono text-neutral-600">
                      Confidence: {Math.round(Number(aiResult.confidence || 0) * 100)}% · {String(aiResult.provider)}
                    </span>
                  </div>
                  {!aiResult.aiAvailable && (
                    <div className="flex items-center gap-1.5 text-amber-700 font-medium">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{String(aiResult.uncertaintyNote || 'Manual fallback used — AI provider key unavailable.')}</span>
                    </div>
                  )}
                  <div><strong>Disposal:</strong> {String(aiResult.disposalGuidance)}</div>
                  <div><strong>Recycling:</strong> {String(aiResult.recyclingGuidance)}</div>
                  <div><strong>Safety:</strong> {String(aiResult.safetyPrecautions)}</div>
                </div>
              )}

              {aiHistory.length > 0 && (
                <div className="mt-5 border-t border-neutral-200 pt-4">
                  <div className="text-xs font-semibold text-neutral-700 mb-2">Recent Classification History</div>
                  <div className="space-y-1.5">
                    {aiHistory.slice(0, 4).map((h) => (
                      <div key={String(h.id)} className="text-[11px] text-neutral-600 flex justify-between">
                        <span className="font-medium capitalize">{String(h.predicted_category)} — {String(h.disposal_guidance).slice(0, 48)}...</span>
                        <span className="font-mono">{String(h.provider)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Conversational Assistant */}
            <div className="lg:col-span-6 bg-white border border-neutral-200 rounded-lg p-6 flex flex-col">
              <h2 className="font-display text-lg font-bold text-[#111827] mb-1">SmartWaste Multilingual Assistant</h2>
              <p className="text-xs text-neutral-500 mb-3">
                Answers in English, Kannada, or Hindi using your verified street schedule, complaints, and ward bins.
              </p>

              <div className="flex flex-wrap gap-1.5 mb-3">
                {[
                  'When will garbage be collected in my street?',
                  'Where should I dispose of batteries?',
                  'What is the status of my complaint?',
                  'What does the cleanliness score mean?',
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleAskAssistant(q)}
                    className="text-[11px] px-2.5 py-1 bg-[#F6F7F4] border border-neutral-200 rounded hover:border-[#11382B] text-left cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <div className="flex-1 min-h-[220px] max-h-[320px] overflow-y-auto border border-neutral-200 rounded-md p-3 space-y-3 bg-[#F6F7F4] mb-3">
                {chatLog.length === 0 && (
                  <p className="text-xs text-neutral-500">Ask a question above or type your own query below.</p>
                )}
                {chatLog.map((m, idx) => (
                  <div key={idx} className={`text-xs ${m.role === 'user' ? 'text-right' : 'text-left'}`}>
                    <div
                      className={`inline-block max-w-[90%] px-3 py-2 rounded-md ${
                        m.role === 'user' ? 'bg-[#11382B] text-white' : 'bg-white border border-neutral-200 text-neutral-800'
                      }`}
                    >
                      <div>{m.text}</div>
                      {m.provider && <div className="text-[10px] text-neutral-400 mt-1 font-mono">{m.provider}</div>}
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAskAssistant();
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ask about pickup times, waste rules, or complaints..."
                  className="flex-1 px-3 py-2 text-xs border border-neutral-300 rounded-md"
                />
                <button
                  type="submit"
                  disabled={chatLoading}
                  aria-label="Send assistant question"
                  className="px-4 py-2 bg-[#11382B] text-white text-xs font-semibold rounded-md hover:bg-[#0B281E] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{chatLoading ? '...' : 'Ask'}</span>
                </button>
              </form>
            </div>
          </div>
        )}

        {/* NOTIFICATIONS & PREFERENCES TAB */}
        {tab === 'notifications' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 bg-white border border-neutral-200 rounded-lg p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-lg font-bold text-[#111827]">Notification Center</h2>
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest('/v1/notifications/read-all', { method: 'POST' });
                    await loadPortalData();
                  }}
                  className="text-xs font-medium text-[#15803D] hover:underline cursor-pointer"
                >
                  Mark all as read
                </button>
              </div>
              <div className="divide-y divide-neutral-100">
                {notifications.map((n) => (
                  <div key={n.id} className="py-3 flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className={`font-semibold ${n.is_read ? 'text-neutral-600' : 'text-[#111827]'}`}>{n.title}</span>
                        <span className="text-neutral-400 font-mono">{n.event_type}</span>
                      </div>
                      <p className="text-xs text-neutral-600 mt-1">{n.message}</p>
                      <span className="text-[11px] font-mono text-neutral-400">{new Date(n.created_at).toLocaleString()}</span>
                    </div>
                    {!n.is_read && (
                      <button
                        type="button"
                        onClick={() => handleMarkNotificationRead(n.id)}
                        className="inline-flex items-center gap-1 text-xs text-[#15803D] font-medium shrink-0 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" /> Read
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-4 bg-white border border-neutral-200 rounded-lg p-6 space-y-4">
              <h3 className="font-display font-semibold text-base text-[#111827]">Delivery Preferences</h3>
              <label className="flex items-center justify-between text-xs">
                <span>In-App Notifications</span>
                <input
                  type="checkbox"
                  checked={Boolean(prefs.in_app_enabled)}
                  onChange={(e) => setPrefs({ ...prefs, in_app_enabled: e.target.checked ? 1 : 0 })}
                />
              </label>
              <label className="flex items-center justify-between text-xs">
                <span>Browser Push Alerts</span>
                <input
                  type="checkbox"
                  checked={Boolean(prefs.browser_push_enabled)}
                  onChange={(e) => setPrefs({ ...prefs, browser_push_enabled: e.target.checked ? 1 : 0 })}
                />
              </label>
              <label className="flex items-center justify-between text-xs">
                <span>Email Reminders</span>
                <input
                  type="checkbox"
                  checked={Boolean(prefs.email_enabled)}
                  onChange={(e) => setPrefs({ ...prefs, email_enabled: e.target.checked ? 1 : 0 })}
                />
              </label>
              <label className="flex items-center justify-between text-xs">
                <span>SMS Alerts (Provider Ready)</span>
                <input
                  type="checkbox"
                  checked={Boolean(prefs.sms_enabled)}
                  onChange={(e) => setPrefs({ ...prefs, sms_enabled: e.target.checked ? 1 : 0 })}
                />
              </label>
              <div>
                <label htmlFor="rem-mins" className="block text-xs text-neutral-600 mb-1">
                  Reminder Lead Time (minutes)
                </label>
                <input
                  id="rem-mins"
                  type="number"
                  min={15}
                  max={720}
                  value={prefs.reminder_minutes_before}
                  onChange={(e) => setPrefs({ ...prefs, reminder_minutes_before: Number(e.target.value) })}
                  className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded"
                />
              </div>
              <button
                type="button"
                onClick={handleSavePrefs}
                className="w-full py-2 bg-[#11382B] text-white text-xs font-semibold rounded cursor-pointer"
              >
                Save Preferences
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
