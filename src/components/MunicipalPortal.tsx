import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Cpu,
  Download,
  FileCode2,
  LogOut,
  Map as MapIcon,
  MessageSquareWarning,
  Plus,
  RefreshCw,
  Route,
  Shield,
  Trash2,
  Truck,
  Users,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { apiRequest, getStoredToken } from '../services/api';
import { LeafletMap } from './LeafletMap';
import type {
  ComplaintRecord,
  ScheduleRecord,
  SmartBinRecord,
  Street,
  UserProfile,
  VehicleRecord,
  Ward,
  WardScoreRecord,
  WasteCategory,
} from '../types/smartwaste';

interface MunicipalPortalProps {
  user: UserProfile;
  wsConnected: boolean;
  lastWsEvent: { event: string; ts: number } | null;
  onLogout: () => void;
}

type AdminTab = 'overview' | 'schedules' | 'fleet' | 'bins' | 'complaints' | 'analytics' | 'governance';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const PIE_COLORS = ['#11382B', '#15803D', '#0D9488', '#D97706', '#DC2626', '#6B7280'];

export function MunicipalPortal({ user, wsConnected, lastWsEvent, onLogout }: MunicipalPortalProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<Record<string, number>>({});
  const [wards, setWards] = useState<Ward[]>([]);
  const [streets, setStreets] = useState<Street[]>([]);
  const [categories, setCategories] = useState<WasteCategory[]>([]);
  const [wardScores, setWardScores] = useState<WardScoreRecord[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [exceptions, setExceptions] = useState<Array<Record<string, unknown>>>([]);
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [routes, setRoutes] = useState<Array<Record<string, unknown>>>([]);
  const [bins, setBins] = useState<SmartBinRecord[]>([]);
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [workers, setWorkers] = useState<Array<Record<string, unknown>>>([]);
  const [usersList, setUsersList] = useState<Array<Record<string, unknown>>>([]);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [collectionStats, setCollectionStats] = useState<{ byCategory: Array<Record<string, unknown>>; byWard: Array<Record<string, unknown>> }>({
    byCategory: [],
    byWard: [],
  });
  const [complaintStats, setComplaintStats] = useState<{ byCategory: Array<Record<string, unknown>>; byStatus: Array<Record<string, unknown>> }>({
    byCategory: [],
    byStatus: [],
  });
  const [toast, setToast] = useState<string | null>(null);

  // Schedule Form
  const [schWard, setSchWard] = useState('ward-80');
  const [schStreet, setSchStreet] = useState('st-ind-100ft');
  const [schCat, setSchCat] = useState('cat-wet');
  const [schDay, setSchDay] = useState(1);
  const [schStart, setSchStart] = useState('10:00');
  const [schEnd, setSchEnd] = useState('11:00');
  const [schVeh, setSchVeh] = useState('veh-1');
  const [schWrk, setSchWrk] = useState('wrk-1');
  const [holDate, setHolDate] = useState('');
  const [holType, setHolType] = useState<'holiday' | 'rescheduled' | 'cancelled'>('holiday');
  const [holReason, setHolReason] = useState('');

  // Fleet & Optimizer
  const [selectedRouteId, setSelectedRouteId] = useState('route-80-am');
  const [optResult, setOptResult] = useState<Record<string, unknown> | null>(null);
  const [newVehReg, setNewVehReg] = useState('');
  const [newVehCode, setNewVehCode] = useState('');
  const [newVehType, setNewVehType] = useState('Electric Compactor');
  const [newVehCap, setNewVehCap] = useState(3000);

  // IoT Tester
  const [iotBinCode, setIotBinCode] = useState('SB-80-03');
  const [iotFill, setIotFill] = useState(95);
  const [binSearch, setBinSearch] = useState('');

  // Complaint Filters & Heatmap
  const [cmpWardFilter, setCmpWardFilter] = useState('');
  const [cmpStatusFilter, setCmpStatusFilter] = useState('');
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [assignWorkerMap, setAssignWorkerMap] = useState<Record<string, string>>({});

  // Governance forms
  const [wrkEmail, setWrkEmail] = useState('');
  const [wrkName, setWrkName] = useState('');
  const [wrkCode, setWrkCode] = useState('');
  const [annTitle, setAnnTitle] = useState('');
  const [annMsg, setAnnMsg] = useState('');

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 5000);
  };

  const loadAll = async () => {
    try {
      const [
        ovRes,
        wRes,
        stRes,
        catRes,
        wsRes,
        schRes,
        exRes,
        vehRes,
        rtRes,
        binRes,
        cmpRes,
        wrkRes,
        usrRes,
        audRes,
        colStRes,
        cmpStRes,
      ] = await Promise.all([
        apiRequest<{ data: Record<string, number> }>('/v1/analytics/overview'),
        apiRequest<{ data: Ward[] }>('/v1/wards'),
        apiRequest<{ data: Street[] }>('/v1/streets'),
        apiRequest<{ data: WasteCategory[] }>('/v1/waste-categories'),
        apiRequest<{ data: WardScoreRecord[] }>('/v1/analytics/wards'),
        apiRequest<{ data: ScheduleRecord[] }>('/v1/schedules'),
        apiRequest<{ data: Array<Record<string, unknown>> }>('/v1/schedule-exceptions'),
        apiRequest<{ data: VehicleRecord[] }>('/v1/vehicles'),
        apiRequest<{ data: Array<Record<string, unknown>> }>('/v1/routes'),
        apiRequest<{ data: SmartBinRecord[] }>('/v1/bins'),
        apiRequest<{ data: ComplaintRecord[] }>('/v1/complaints'),
        apiRequest<{ data: Array<Record<string, unknown>> }>('/v1/admin/workers'),
        apiRequest<{ data: Array<Record<string, unknown>> }>('/v1/admin/users'),
        apiRequest<{ data: Array<Record<string, unknown>> }>('/v1/admin/audit-logs'),
        apiRequest<{ data: typeof collectionStats }>('/v1/analytics/collections'),
        apiRequest<{ data: typeof complaintStats }>('/v1/analytics/complaints'),
      ]);

      setOverview(ovRes.data);
      setWards(wRes.data);
      setStreets(stRes.data);
      setCategories(catRes.data);
      setWardScores(wsRes.data);
      setSchedules(schRes.data);
      setExceptions(exRes.data);
      setVehicles(vehRes.data);
      setRoutes(rtRes.data);
      setBins(binRes.data);
      setComplaints(cmpRes.data);
      setWorkers(wrkRes.data);
      setUsersList(usrRes.data);
      setAuditLogs(audRes.data);
      setCollectionStats(colStRes.data);
      setComplaintStats(cmpStRes.data);
    } catch (err) {
      notify((err as Error).message);
    }
  };

  useEffect(() => {
    loadAll();
  }, [lastWsEvent?.ts]);

  const handleCreateSchedule = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/v1/schedules', {
        method: 'POST',
        body: JSON.stringify({
          wardId: schWard,
          streetId: schStreet || null,
          wasteCategoryId: schCat,
          dayOfWeek: schDay,
          startTime: schStart,
          endTime: schEnd,
          vehicleId: schVeh,
          workerId: schWrk,
        }),
      });
      notify('Schedule created and affected citizens notified.');
      await loadAll();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    try {
      await apiRequest(`/v1/schedules/${id}`, { method: 'DELETE' });
      notify('Schedule removed.');
      await loadAll();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const handleCreateException = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/v1/schedule-exceptions', {
        method: 'POST',
        body: JSON.stringify({
          wardId: schWard,
          exceptionDate: holDate,
          exceptionType: holType,
          reason: holReason,
        }),
      });
      setHolReason('');
      notify('Holiday / schedule exception published.');
      await loadAll();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const handleOptimizeRoute = async (apply: boolean) => {
    try {
      const res = await apiRequest<{ data: Record<string, unknown> }>('/v1/routes/optimize', {
        method: 'POST',
        body: JSON.stringify({ routeId: selectedRouteId, apply }),
      });
      setOptResult(res.data);
      notify(apply ? 'Optimized sequence saved to active route.' : 'Route optimization computed.');
      if (apply) await loadAll();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const handleRegisterVehicle = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/v1/vehicles', {
        method: 'POST',
        body: JSON.stringify({
          registrationNumber: newVehReg,
          vehicleCode: newVehCode,
          vehicleType: newVehType,
          capacityKg: newVehCap,
          wardId: schWard,
        }),
      });
      setNewVehReg('');
      setNewVehCode('');
      notify(`Vehicle ${newVehCode} registered.`);
      await loadAll();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const handleSimulateIot = async () => {
    await apiRequest('/v1/iot/simulate-step', { method: 'POST' });
    notify('Simulated IoT fill-level sweep completed (labelled Simulated).');
    await loadAll();
  };

  const handleSubmitSensorReading = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ data: { binCode: string; fillLevel: number; fillStatus: string; alertTriggered: boolean } }>(
        '/v1/iot/sensor-readings',
        {
          method: 'POST',
          body: JSON.stringify({
            binCode: iotBinCode,
            fillLevel: Number(iotFill),
            batteryLevel: 85,
            isSimulated: false,
          }),
        }
      );
      notify(
        `Sensor reading accepted: ${res.data.binCode} at ${res.data.fillLevel}% (${res.data.fillStatus})${
          res.data.alertTriggered ? ' — Alert triggered!' : ''
        }`
      );
      await loadAll();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const handleAssignComplaint = async (complaintId: string) => {
    const workerId = assignWorkerMap[complaintId] || String(workers[0]?.id || 'wrk-1');
    await apiRequest(`/v1/complaints/${complaintId}/assign`, {
      method: 'POST',
      body: JSON.stringify({ workerId, priority: 'high' }),
    });
    notify('Worker assigned and citizen notified.');
    await loadAll();
  };

  const handleUpdateComplaintStatus = async (complaintId: string, status: string) => {
    await apiRequest(`/v1/complaints/${complaintId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, resolutionNotes: `Municipal update: ${status}` }),
    });
    notify(`Complaint moved to ${status}.`);
    await loadAll();
  };

  const handleExportCsv = async () => {
    const token = getStoredToken();
    const res = await fetch('/api/v1/analytics/export', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const text = await res.text();
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'smartwaste-operational-report.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleProvisionWorker = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/v1/admin/workers', {
        method: 'POST',
        body: JSON.stringify({
          email: wrkEmail,
          fullName: wrkName,
          employeeCode: wrkCode,
          assignedWardId: schWard,
        }),
      });
      setWrkEmail('');
      setWrkName('');
      setWrkCode('');
      notify('Sanitation worker provisioned.');
      await loadAll();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const handlePublishAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/v1/announcements', {
      method: 'POST',
      body: JSON.stringify({ wardId: schWard, title: annTitle, message: annMsg, severity: 'info' }),
    });
    setAnnTitle('');
    setAnnMsg('');
    notify('Announcement published to ward residents.');
  };

  const handleResetDemo = async () => {
    await apiRequest('/v1/admin/reset-demo', { method: 'POST' });
    notify('Demonstration database reset to canonical Bengaluru Metro baseline.');
    await loadAll();
  };

  const filteredBins = useMemo(
    () =>
      bins.filter(
        (b) =>
          !binSearch ||
          b.bin_code.toLowerCase().includes(binSearch.toLowerCase()) ||
          b.name.toLowerCase().includes(binSearch.toLowerCase()) ||
          b.ward_name.toLowerCase().includes(binSearch.toLowerCase())
      ),
    [bins, binSearch]
  );

  const filteredComplaints = useMemo(
    () =>
      complaints.filter(
        (c) =>
          (!cmpWardFilter || c.ward_id === cmpWardFilter) &&
          (!cmpStatusFilter || c.status === cmpStatusFilter)
      ),
    [complaints, cmpWardFilter, cmpStatusFilter]
  );

  const activeRoute = routes.find((r) => String(r.id) === selectedRouteId);

  return (
    <div className="min-h-screen bg-[#F6F7F4] text-[#111827] flex flex-col lg:flex-row">
      {/* Sidebar Navigation */}
      <aside className="lg:w-64 bg-[#11382B] text-white shrink-0 flex flex-col justify-between">
        <div>
          <div className="px-5 py-5 border-b border-white/15">
            <div className="font-display text-lg font-bold tracking-tight">SmartWaste</div>
            <div className="text-xs text-emerald-200 mt-0.5">Municipal Operations Console</div>
          </div>

          <nav className="p-3 space-y-1">
            {(
              [
                { id: 'overview', label: 'Operations Overview', icon: Activity },
                { id: 'schedules', label: 'Schedules & Holidays', icon: Calendar },
                { id: 'fleet', label: 'Fleet & Route Optimizer', icon: Route },
                { id: 'bins', label: 'IoT Smart Bins', icon: Cpu },
                { id: 'complaints', label: 'Complaints & Heatmap', icon: MessageSquareWarning },
                { id: 'analytics', label: 'Analytics & CSV', icon: Download },
                { id: 'governance', label: 'Governance & Audit', icon: Shield },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-xs font-medium transition-colors text-left cursor-pointer ${
                    tab === item.id ? 'bg-white text-[#11382B] font-semibold' : 'text-emerald-100 hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-white/15 space-y-3 text-xs">
          <div>
            <div className="font-semibold text-white">{user.full_name}</div>
            <div className="text-emerald-200/80 capitalize">{user.role} · {wsConnected ? 'WS Live' : 'Polling'}</div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full py-2 px-3 bg-white/10 hover:bg-white/20 rounded-md inline-flex items-center justify-center gap-1.5 font-medium cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0">
        <header className="bg-white border-b border-neutral-200 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="text-sm font-medium text-neutral-600">
            Municipal Command <span className="mx-2 text-neutral-300">/</span>
            <span className="font-semibold text-[#111827] capitalize">{tab}</span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-neutral-300 rounded-md hover:bg-neutral-50 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#11382B] text-white rounded-md hover:bg-[#0B281E] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </header>

        <main className="p-6 space-y-6 max-w-7xl">
          {toast && (
            <div role="status" className="p-3.5 bg-white border border-emerald-400 rounded-md text-xs font-medium text-[#11382B]">
              {toast}
            </div>
          )}

          {/* OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                {[
                  { label: 'Registered Citizens', value: overview.totalCitizens ?? 0 },
                  { label: 'Active Vehicles', value: `${overview.activeVehicles ?? 0}/${overview.totalVehicles ?? 0}` },
                  { label: 'Completed Pickups', value: overview.completedCollections ?? 0 },
                  { label: 'Active Complaints', value: overview.activeComplaints ?? 0 },
                  { label: 'Critical Smart Bins', value: overview.criticalBins ?? 0, alert: (overview.criticalBins ?? 0) > 0 },
                ].map((k) => (
                  <div key={k.label} className="bg-white border border-neutral-200 rounded-lg p-4">
                    <div className="text-xs text-neutral-500">{k.label}</div>
                    <div className={`font-mono text-2xl font-bold tabular-nums mt-1 ${k.alert ? 'text-red-600' : 'text-[#11382B]'}`}>
                      {k.value}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white border border-neutral-200 rounded-lg p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-display font-semibold text-base text-[#111827] flex items-center gap-2">
                      <MapIcon className="w-4 h-4 text-[#11382B]" />
                      <span>Smart City Operations Map (Fleet, Bins & Incidents)</span>
                    </h2>
                    <span className="text-xs text-neutral-500 font-mono">Collection Efficiency: {overview.collectionEfficiency ?? 0}%</span>
                  </div>
                  <LeafletMap
                    center={[12.968, 77.635]}
                    zoom={12}
                    heightClass="h-[360px]"
                    vehicles={vehicles}
                    bins={bins}
                    complaints={complaints}
                  />
                </div>

                <div className="lg:col-span-5 bg-white border border-neutral-200 rounded-lg p-5">
                  <h2 className="font-display font-semibold text-base text-[#111827] mb-1">Ward Cleanliness Leaderboard</h2>
                  <p className="text-xs text-neutral-500 mb-4">Weighted from completion, missed rate, complaint resolution & bin health.</p>
                  <div className="space-y-3">
                    {wardScores.map((w, idx) => (
                      <div key={w.wardId} className="border-b border-neutral-100 pb-2.5 last:border-0">
                        <div className="flex justify-between text-xs font-semibold mb-1">
                          <span>#{idx + 1} · Ward {w.wardNumber} {w.wardName}</span>
                          <span className="font-mono text-[#11382B] tabular-nums">{w.score}/100</span>
                        </div>
                        <div className="h-1.5 bg-neutral-100 rounded overflow-hidden">
                          <div className="h-full bg-[#15803D]" style={{ width: `${w.score}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="bg-white border border-neutral-200 rounded-lg p-5">
                <h2 className="font-display font-semibold text-base text-[#111827] mb-4">Ward Collection Progress</h2>
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={collectionStats.byWard}>
                      <XAxis dataKey="ward" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Bar dataKey="completed" name="Completed" fill="#15803D" />
                      <Bar dataKey="pending" name="Pending" fill="#D97706" />
                      <Bar dataKey="missed" name="Missed/Blocked" fill="#DC2626" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {/* SCHEDULES & HOLIDAYS */}
          {tab === 'schedules' && (
            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-4 space-y-6">
                <form onSubmit={handleCreateSchedule} className="bg-white border border-neutral-200 rounded-lg p-5 space-y-3">
                  <h2 className="font-display font-semibold text-base text-[#111827] flex items-center gap-2">
                    <Plus className="w-4 h-4 text-[#11382B]" />
                    <span>Create Collection Schedule</span>
                  </h2>
                  <div>
                    <label className="block text-xs text-neutral-600 mb-1">Ward</label>
                    <select value={schWard} onChange={(e) => setSchWard(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white">
                      {wards.map((w) => <option key={w.id} value={w.id}>Ward {w.ward_number} — {w.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-neutral-600 mb-1">Street</label>
                    <select value={schStreet} onChange={(e) => setSchStreet(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white">
                      <option value="">All Ward Streets</option>
                      {streets.filter((s) => !schWard || s.ward_id === schWard).map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs text-neutral-600 mb-1">Category</label>
                      <select value={schCat} onChange={(e) => setSchCat(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white">
                        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-neutral-600 mb-1">Day</label>
                      <select value={schDay} onChange={(e) => setSchDay(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white">
                        {DAYS.map((d, idx) => <option key={d} value={idx}>{d}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs text-neutral-600 mb-1">Start Time</label>
                      <input type="time" value={schStart} onChange={(e) => setSchStart(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded" />
                    </div>
                    <div>
                      <label className="block text-xs text-neutral-600 mb-1">End Time</label>
                      <input type="time" value={schEnd} onChange={(e) => setSchEnd(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs text-neutral-600 mb-1">Vehicle</label>
                      <select value={schVeh} onChange={(e) => setSchVeh(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white">
                        {vehicles.map((v) => <option key={v.id} value={v.id}>{v.vehicle_code}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-neutral-600 mb-1">Worker</label>
                      <select value={schWrk} onChange={(e) => setSchWrk(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white">
                        {workers.map((w) => <option key={String(w.id)} value={String(w.id)}>{String(w.full_name)}</option>)}
                      </select>
                    </div>
                  </div>
                  <button type="submit" className="w-full py-2 bg-[#11382B] text-white text-xs font-semibold rounded cursor-pointer">
                    Publish Verified Schedule
                  </button>
                </form>

                <form onSubmit={handleCreateException} className="bg-white border border-neutral-200 rounded-lg p-5 space-y-3">
                  <h3 className="font-display font-semibold text-sm text-[#111827]">Public Holiday / Exception</h3>
                  <div className="grid grid-cols-2 gap-2">
                    <input type="date" required value={holDate} onChange={(e) => setHolDate(e.target.value)} className="px-2.5 py-1.5 text-xs border border-neutral-300 rounded" />
                    <select value={holType} onChange={(e) => setHolType(e.target.value as typeof holType)} className="px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white">
                      <option value="holiday">Holiday</option>
                      <option value="cancelled">Cancelled</option>
                      <option value="rescheduled">Rescheduled</option>
                    </select>
                  </div>
                  <input type="text" required placeholder="Reason (e.g., Public Holiday)" value={holReason} onChange={(e) => setHolReason(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded" />
                  <button type="submit" className="w-full py-2 bg-amber-600 text-white text-xs font-semibold rounded cursor-pointer">
                    Notify Citizens & Apply
                  </button>
                </form>
              </div>

              <div className="lg:col-span-8 bg-white border border-neutral-200 rounded-lg p-5 overflow-x-auto">
                <h2 className="font-display font-semibold text-base text-[#111827] mb-3">
                  Active Municipal Timetables ({schedules.length})
                </h2>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 text-neutral-500">
                      <th className="py-2 pr-3">Location</th>
                      <th className="py-2 pr-3">Day & Window</th>
                      <th className="py-2 pr-3">Category</th>
                      <th className="py-2 pr-3">Vehicle / Crew</th>
                      <th className="py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {schedules.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2 pr-3">
                          <div className="font-medium text-[#111827]">{s.ward_name}</div>
                          <div className="text-neutral-500">{s.street_name || 'All streets'}</div>
                        </td>
                        <td className="py-2 pr-3 font-mono tabular-nums">
                          {DAYS[s.day_of_week].slice(0, 3)} · {s.start_time}–{s.end_time}
                        </td>
                        <td className="py-2 pr-3">{s.waste_category_name}</td>
                        <td className="py-2 pr-3">{s.vehicle_code || '—'} · {s.worker_name || '—'}</td>
                        <td className="py-2">
                          <button
                            type="button"
                            onClick={() => handleDeleteSchedule(s.id)}
                            aria-label={`Delete schedule ${s.id}`}
                            className="text-red-600 hover:text-red-800 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {exceptions.length > 0 && (
                  <div className="mt-6 border-t border-neutral-200 pt-4">
                    <h3 className="text-xs font-semibold text-neutral-700 mb-2">Configured Holidays & Exceptions</h3>
                    {exceptions.map((ex) => (
                      <div key={String(ex.id)} className="text-xs text-neutral-600 py-1">
                        <span className="font-mono font-semibold text-amber-700">{String(ex.exception_date)}</span> · {String(ex.ward_name || 'All')} · {String(ex.reason)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* FLEET & ROUTE OPTIMIZER */}
          {tab === 'fleet' && (
            <div className="space-y-6">
              <div className="grid lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 bg-white border border-neutral-200 rounded-lg p-5 space-y-4">
                  <h2 className="font-display font-semibold text-base text-[#111827]">Dynamic Route Optimization</h2>
                  <p className="text-xs text-neutral-500">
                    Computes optimal collection sequence factoring road distance, vehicle location, and critical smart bins (OSRM + 2-opt fallback).
                  </p>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">Select Collection Route</label>
                    <select
                      value={selectedRouteId}
                      onChange={(e) => { setSelectedRouteId(e.target.value); setOptResult(null); }}
                      className="w-full px-3 py-2 text-xs border border-neutral-300 rounded bg-white"
                    >
                      {routes.map((r) => (
                        <option key={String(r.id)} value={String(r.id)}>
                          {String(r.name)} ({String(r.ward_name)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleOptimizeRoute(false)}
                      className="flex-1 py-2 bg-[#11382B] text-white text-xs font-semibold rounded cursor-pointer"
                    >
                      Compute Optimized Route
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOptimizeRoute(true)}
                      className="flex-1 py-2 bg-[#15803D] text-white text-xs font-semibold rounded cursor-pointer"
                    >
                      Apply Sequence
                    </button>
                  </div>

                  {optResult && (
                    <div className="p-3.5 rounded bg-[#F6F7F4] border border-neutral-200 text-xs space-y-1.5">
                      <div className="font-semibold text-[#11382B]">Optimization Comparison ({String(optResult.routingProvider)})</div>
                      <div className="flex justify-between font-mono tabular-nums">
                        <span>Original Distance:</span>
                        <span>{String(optResult.originalDistanceKm)} km</span>
                      </div>
                      <div className="flex justify-between font-mono tabular-nums">
                        <span>Optimized Distance:</span>
                        <span className="font-bold text-[#15803D]">{String(optResult.optimizedDistanceKm)} km</span>
                      </div>
                      <div className="flex justify-between font-mono tabular-nums">
                        <span>Computed Savings:</span>
                        <span>{String(optResult.distanceSavedKm)} km ({String(optResult.savingsPercent)}%)</span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-7 bg-white border border-neutral-200 rounded-lg p-4">
                  <LeafletMap
                    center={[12.9716, 77.62]}
                    zoom={13}
                    heightClass="h-[340px]"
                    vehicles={vehicles}
                    bins={bins.filter((b) => b.fill_status === 'Critical' || b.fill_status === 'High')}
                    routeOverlay={
                      optResult
                        ? {
                            originalPoints: optResult.originalOrder as Array<{ lat: number; lng: number; name: string }>,
                            optimizedPoints: optResult.optimizedOrder as Array<{ lat: number; lng: number; name: string }>,
                            osrmGeometry: optResult.osrmGeometry as Array<[number, number]> | null,
                          }
                        : activeRoute
                        ? {
                            optimizedPoints: activeRoute.points as Array<{ lat: number; lng: number; name: string }>,
                          }
                        : undefined
                    }
                  />
                </div>
              </div>

              <div className="grid lg:grid-cols-12 gap-6">
                <form onSubmit={handleRegisterVehicle} className="lg:col-span-4 bg-white border border-neutral-200 rounded-lg p-5 space-y-3">
                  <h3 className="font-display font-semibold text-sm text-[#111827] flex items-center gap-2">
                    <Truck className="w-4 h-4 text-[#11382B]" />
                    <span>Register Collection Vehicle</span>
                  </h3>
                  <input type="text" required placeholder="Reg No (e.g., KA-01-G-4899)" value={newVehReg} onChange={(e) => setNewVehReg(e.target.value)} className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded" />
                  <input type="text" required placeholder="Vehicle Code (e.g., SW-EV-07)" value={newVehCode} onChange={(e) => setNewVehCode(e.target.value)} className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded" />
                  <input type="text" required placeholder="Type" value={newVehType} onChange={(e) => setNewVehType(e.target.value)} className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded" />
                  <input type="number" required placeholder="Capacity (kg)" value={newVehCap} onChange={(e) => setNewVehCap(Number(e.target.value))} className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded" />
                  <button type="submit" className="w-full py-2 bg-[#11382B] text-white text-xs font-semibold rounded cursor-pointer">
                    Register Vehicle
                  </button>
                </form>

                <div className="lg:col-span-8 bg-white border border-neutral-200 rounded-lg p-5 overflow-x-auto">
                  <h3 className="font-display font-semibold text-base text-[#111827] mb-3">Municipal Fleet Registry ({vehicles.length})</h3>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-neutral-200 text-neutral-500">
                        <th className="py-2 pr-3">Code / Reg</th>
                        <th className="py-2 pr-3">Type / Cap</th>
                        <th className="py-2 pr-3">Ward & Driver</th>
                        <th className="py-2">Status & Telemetry</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {vehicles.map((v) => (
                        <tr key={v.id}>
                          <td className="py-2.5 pr-3">
                            <div className="font-mono font-bold text-[#11382B]">{v.vehicle_code}</div>
                            <div className="text-neutral-500">{v.registration_number}</div>
                          </td>
                          <td className="py-2.5 pr-3">{v.vehicle_type} · {v.capacity_kg} kg</td>
                          <td className="py-2.5 pr-3">{v.ward_name} · {v.assigned_worker_name || 'Unassigned'}</td>
                          <td className="py-2.5">
                            <span className="font-semibold">{v.operational_status}</span>
                            <div className="text-[11px] text-neutral-500">{v.is_simulated ? 'Simulation Mode' : 'Live GPS'}</div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* IoT SMART BINS */}
          {tab === 'bins' && (
            <div className="space-y-6">
              <div className="grid lg:grid-cols-12 gap-6">
                <form onSubmit={handleSubmitSensorReading} className="lg:col-span-5 bg-white border border-neutral-200 rounded-lg p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display font-semibold text-base text-[#111827]">IoT Sensor Ingestion Tester</h2>
                    <button
                      type="button"
                      onClick={handleSimulateIot}
                      className="px-3 py-1.5 bg-amber-600 text-white text-xs font-semibold rounded hover:bg-amber-700 cursor-pointer"
                    >
                      Simulate IoT Step
                    </button>
                  </div>
                  <p className="text-xs text-neutral-500">
                    Submits a real telemetry payload to <span className="font-mono">POST /api/v1/iot/sensor-readings</span>. Readings &ge; 91% trigger Critical Alerts.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-neutral-600 mb-1">Smart Bin</label>
                      <select value={iotBinCode} onChange={(e) => setIotBinCode(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white">
                        {bins.map((b) => <option key={b.id} value={b.bin_code}>{b.bin_code} ({b.fill_level}%)</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-neutral-600 mb-1">Fill Level (%)</label>
                      <input type="number" min={0} max={100} value={iotFill} onChange={(e) => setIotFill(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded font-mono" />
                    </div>
                  </div>
                  <button type="submit" className="w-full py-2 bg-[#11382B] text-white text-xs font-semibold rounded cursor-pointer">
                    Send Sensor Reading
                  </button>
                </form>

                <div className="lg:col-span-7 bg-white border border-neutral-200 rounded-lg p-4">
                  <LeafletMap center={[12.968, 77.635]} zoom={12} heightClass="h-[260px]" bins={bins} />
                </div>
              </div>

              <div className="bg-white border border-neutral-200 rounded-lg p-5 overflow-x-auto">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <h3 className="font-display font-semibold text-base text-[#111827]">Smart Bin Telemetry ({filteredBins.length})</h3>
                  <input
                    type="search"
                    placeholder="Filter bins by code, name, or ward..."
                    value={binSearch}
                    onChange={(e) => setBinSearch(e.target.value)}
                    className="px-3 py-1.5 text-xs border border-neutral-300 rounded w-64"
                  />
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 text-neutral-500">
                      <th className="py-2 pr-3">Bin ID & Location</th>
                      <th className="py-2 pr-3">Category</th>
                      <th className="py-2 pr-3">Fill Level</th>
                      <th className="py-2 pr-3">Classification</th>
                      <th className="py-2 pr-3">Device / Battery</th>
                      <th className="py-2">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {filteredBins.map((b) => (
                      <tr key={b.id}>
                        <td className="py-2.5 pr-3">
                          <div className="font-mono font-semibold text-[#11382B]">{b.bin_code}</div>
                          <div className="text-neutral-600">{b.name} · {b.ward_name}</div>
                        </td>
                        <td className="py-2.5 pr-3">{b.waste_category_name}</td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums font-bold">{b.fill_level}%</td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`font-semibold ${
                              b.fill_status === 'Critical'
                                ? 'text-red-600'
                                : b.fill_status === 'High'
                                ? 'text-amber-600'
                                : 'text-[#15803D]'
                            }`}
                          >
                            {b.fill_status}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[11px]">{b.device_uid} · {b.battery_level}% · {b.sensor_status}</td>
                        <td className="py-2.5 text-[11px] text-neutral-500">{b.is_simulated ? 'Simulated' : 'Live IoT'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* COMPLAINTS & HEATMAP */}
          {tab === 'complaints' && (
            <div className="space-y-6">
              <div className="bg-white border border-neutral-200 rounded-lg p-4">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <h2 className="font-display font-semibold text-base text-[#111827]">Complaint Cluster & Heatmap View</h2>
                  <button
                    type="button"
                    onClick={() => setShowHeatmap(!showHeatmap)}
                    className="px-3 py-1.5 text-xs font-medium border border-neutral-300 rounded hover:bg-neutral-50 cursor-pointer"
                  >
                    {showHeatmap ? 'Switch to Pin Markers' : 'Switch to Heatmap Density'}
                  </button>
                </div>
                <LeafletMap center={[12.968, 77.62]} zoom={12} heightClass="h-[280px]" complaints={filteredComplaints} showHeatmap={showHeatmap} />
              </div>

              <div className="bg-white border border-neutral-200 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display font-semibold text-base text-[#111827]">Complaint Triage Queue ({filteredComplaints.length})</h2>
                  <div className="flex gap-2">
                    <select value={cmpWardFilter} onChange={(e) => setCmpWardFilter(e.target.value)} className="px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white">
                      <option value="">All Wards</option>
                      {wards.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                    </select>
                    <select value={cmpStatusFilter} onChange={(e) => setCmpStatusFilter(e.target.value)} className="px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white">
                      <option value="">All Statuses</option>
                      {['Submitted', 'Acknowledged', 'Assigned', 'In Progress', 'Resolved', 'Reopened'].map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-3">
                  {filteredComplaints.map((c) => (
                    <div key={c.id} className="border border-neutral-200 rounded-md p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <div className="font-mono font-bold text-[#11382B]">
                          {c.complaint_code} · <span className="font-sans text-neutral-700">{c.ward_name}</span>
                        </div>
                        <div className="font-semibold">
                          {c.status} · Priority: {c.priority}
                          {c.duplicate_of_id && <span className="text-amber-700"> · Potential Duplicate</span>}
                        </div>
                      </div>
                      <p className="text-neutral-700 mb-3">{c.description}</p>
                      <div className="flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-3">
                        <select
                          value={assignWorkerMap[c.id] || c.assigned_worker_id || String(workers[0]?.id || 'wrk-1')}
                          onChange={(e) => setAssignWorkerMap({ ...assignWorkerMap, [c.id]: e.target.value })}
                          className="px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white"
                        >
                          {workers.map((w) => <option key={String(w.id)} value={String(w.id)}>{String(w.full_name)} ({String(w.employee_code)})</option>)}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleAssignComplaint(c.id)}
                          className="px-3 py-1.5 bg-[#11382B] text-white font-semibold rounded cursor-pointer"
                        >
                          Assign Worker
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateComplaintStatus(c.id, 'Acknowledged')}
                          className="px-3 py-1.5 border border-neutral-300 rounded font-medium cursor-pointer"
                        >
                          Acknowledge
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateComplaintStatus(c.id, 'Resolved')}
                          className="px-3 py-1.5 bg-[#15803D] text-white font-semibold rounded cursor-pointer"
                        >
                          Mark Resolved
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ANALYTICS & CSV */}
          {tab === 'analytics' && (
            <div className="grid lg:grid-cols-2 gap-6">
              <div className="bg-white border border-neutral-200 rounded-lg p-5">
                <h2 className="font-display font-semibold text-base text-[#111827] mb-4">Complaints by Lifecycle Status</h2>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={complaintStats.byStatus} dataKey="count" nameKey="status" cx="50%" cy="50%" outerRadius={90} label>
                        {complaintStats.byStatus.map((_entry, index) => (
                          <Cell key={index} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white border border-neutral-200 rounded-lg p-5">
                <h2 className="font-display font-semibold text-base text-[#111827] mb-4">Scheduled Windows by Waste Category</h2>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={collectionStats.byCategory}>
                      <XAxis dataKey="code" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Bar dataKey="scheduled_windows" name="Weekly Windows" fill="#11382B" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {/* GOVERNANCE, AUDIT & API DOCS */}
          {tab === 'governance' && (
            <div className="space-y-6">
              <div className="grid lg:grid-cols-2 gap-6">
                <form onSubmit={handleProvisionWorker} className="bg-white border border-neutral-200 rounded-lg p-5 space-y-3">
                  <h2 className="font-display font-semibold text-base text-[#111827] flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#11382B]" />
                    <span>Provision Sanitation Worker</span>
                  </h2>
                  <input type="text" required placeholder="Full Name" value={wrkName} onChange={(e) => setWrkName(e.target.value)} className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded" />
                  <input type="email" required placeholder="Work Email" value={wrkEmail} onChange={(e) => setWrkEmail(e.target.value)} className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded" />
                  <input type="text" required placeholder="Employee Code (e.g., SW-EMP-109)" value={wrkCode} onChange={(e) => setWrkCode(e.target.value)} className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded" />
                  <button type="submit" className="w-full py-2 bg-[#11382B] text-white text-xs font-semibold rounded cursor-pointer">
                    Create Worker Account
                  </button>
                </form>

                <form onSubmit={handlePublishAnnouncement} className="bg-white border border-neutral-200 rounded-lg p-5 space-y-3">
                  <h2 className="font-display font-semibold text-base text-[#111827] flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-[#11382B]" />
                    <span>Publish Ward Announcement</span>
                  </h2>
                  <input type="text" required placeholder="Announcement Title" value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded" />
                  <textarea required rows={2} placeholder="Message to citizens..." value={annMsg} onChange={(e) => setAnnMsg(e.target.value)} className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded" />
                  <button type="submit" className="w-full py-2 bg-[#15803D] text-white text-xs font-semibold rounded cursor-pointer">
                    Broadcast Announcement
                  </button>
                </form>
              </div>

              <div className="bg-white border border-neutral-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="font-display font-semibold text-base text-[#111827] flex items-center gap-2">
                    <FileCode2 className="w-4 h-4 text-[#11382B]" />
                    <span>OpenAPI Specification & Demo Reset</span>
                  </h3>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Inspect Swagger/OpenAPI JSON schema or safely restore the canonical Bengaluru Metro pilot dataset.
                  </p>
                </div>
                <div className="flex gap-3">
                  <a
                    href="/api/docs/openapi.json"
                    target="_blank"
                    rel="noreferrer"
                    className="px-4 py-2 text-xs font-semibold border border-neutral-300 rounded hover:bg-neutral-50"
                  >
                    View OpenAPI JSON
                  </a>
                  <button
                    type="button"
                    onClick={handleResetDemo}
                    className="px-4 py-2 text-xs font-semibold bg-red-600 text-white rounded hover:bg-red-700 cursor-pointer"
                  >
                    Reset Demo Data
                  </button>
                </div>
              </div>

              <div className="bg-white border border-neutral-200 rounded-lg p-5 overflow-x-auto">
                <h3 className="font-display font-semibold text-base text-[#111827] mb-3">
                  Registered System Users ({usersList.length})
                </h3>
                <table className="w-full text-left border-collapse text-xs mb-6">
                  <thead>
                    <tr className="border-b border-neutral-200 text-neutral-500">
                      <th className="py-2 pr-3">Name</th>
                      <th className="py-2 pr-3">Email</th>
                      <th className="py-2 pr-3">Role</th>
                      <th className="py-2">Ward / Code</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {usersList.map((u) => (
                      <tr key={String(u.id)}>
                        <td className="py-2 pr-3 font-medium">{String(u.full_name)}</td>
                        <td className="py-2 pr-3 font-mono">{String(u.email)}</td>
                        <td className="py-2 pr-3 capitalize font-semibold">{String(u.role)}</td>
                        <td className="py-2">{String(u.ward_name || u.employee_code || 'Citywide')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <h3 className="font-display font-semibold text-base text-[#111827] mb-3">
                  Administrative Audit Trail ({auditLogs.length})
                </h3>
                <div className="space-y-2">
                  {auditLogs.slice(0, 12).map((a) => (
                    <div key={String(a.id)} className="text-xs border-b border-neutral-100 pb-1.5 flex flex-wrap justify-between gap-2">
                      <span>
                        <strong className="font-mono text-[#11382B]">{String(a.action)}</strong> · {String(a.entity_type)} ({String(a.entity_id).slice(0, 12)}) · by {String(a.actor_name || 'System')}
                      </span>
                      <span className="font-mono text-neutral-400">{new Date(String(a.created_at)).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
