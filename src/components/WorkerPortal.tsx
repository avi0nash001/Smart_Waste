import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  LogOut,
  Navigation,
  Play,
  Route,
  Truck,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { LeafletMap } from './LeafletMap';
import { t } from '../i18n/translations';
import type { ComplaintRecord, LangCode, SmartBinRecord, UserProfile, VehicleRecord } from '../types/smartwaste';

interface WorkerPortalProps {
  user: UserProfile;
  language: LangCode;
  wsConnected: boolean;
  lastWsEvent: { event: string; ts: number } | null;
  onLogout: () => void;
}

interface CollectionPoint {
  id: string;
  route_id: string;
  name: string;
  sequence_order: number;
  lat: number;
  lng: number;
  status: 'pending' | 'completed' | 'missed' | 'blocked';
  completed_at: string | null;
}

export function WorkerPortal({ user, language, wsConnected, lastWsEvent, onLogout }: WorkerPortalProps) {
  const [worker, setWorker] = useState<Record<string, unknown> | null>(null);
  const [vehicle, setVehicle] = useState<VehicleRecord | null>(null);
  const [route, setRoute] = useState<Record<string, unknown> | null>(null);
  const [points, setPoints] = useState<CollectionPoint[]>([]);
  const [criticalBins, setCriticalBins] = useState<SmartBinRecord[]>([]);
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [gpsActive, setGpsActive] = useState(false);
  const [simStepIdx, setSimStepIdx] = useState(0);
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});

  const loadAssignments = async () => {
    try {
      const res = await apiRequest<{
        data: {
          worker: Record<string, unknown> | null;
          vehicle: VehicleRecord | null;
          route: Record<string, unknown> | null;
          points: CollectionPoint[];
          criticalBins: SmartBinRecord[];
          complaints: ComplaintRecord[];
        };
      }>('/v1/worker/assignments');
      setWorker(res.data.worker);
      setVehicle(res.data.vehicle);
      setRoute(res.data.route);
      setPoints(res.data.points || []);
      setCriticalBins(res.data.criticalBins || []);
      setComplaints(res.data.complaints || []);
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  useEffect(() => {
    loadAssignments();
  }, [lastWsEvent?.ts]);

  const handleStartRoute = async () => {
    if (!route) return;
    await apiRequest('/v1/collections/start', {
      method: 'POST',
      body: JSON.stringify({ routeId: route.id, vehicleId: vehicle?.id }),
    });
    setFeedback('Route started. Citizens in your ward have been notified.');
    await loadAssignments();
  };

  const handleCompleteRoute = async () => {
    if (!route) return;
    await apiRequest(`/v1/routes/${route.id}/complete`, { method: 'POST' });
    setFeedback('Route marked completed.');
    await loadAssignments();
  };

  const handleStopAction = async (pointId: string, action: 'complete' | 'missed' | 'blocked_road' | 'overflow_reported') => {
    if (action === 'complete') {
      await apiRequest(`/v1/collections/${pointId}/complete`, { method: 'POST' });
      setFeedback('Collection point marked completed.');
    } else {
      await apiRequest(`/v1/collections/${pointId}/report-issue`, {
        method: 'POST',
        body: JSON.stringify({ issueType: action, notes: `Reported by ${user.full_name} via Worker Portal` }),
      });
      setFeedback(`Reported ${action.replace('_', ' ')} to municipal control.`);
    }
    await loadAssignments();
  };

  const handleUpdateVehicleStatus = async (operationalStatus: string) => {
    if (!vehicle) return;
    await apiRequest(`/v1/vehicles/${vehicle.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ operationalStatus }),
    });
    setFeedback(`Vehicle status updated to ${operationalStatus}.`);
    await loadAssignments();
  };

  const handleShareLiveGps = () => {
    if (!vehicle || !('geolocation' in navigator)) {
      setFeedback('Browser geolocation unavailable. Use Simulation Step below.');
      return;
    }
    setGpsActive(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await apiRequest(`/v1/vehicles/${vehicle.id}/location`, {
            method: 'POST',
            body: JSON.stringify({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              speedKmh: Math.round((pos.coords.speed || 5) * 3.6),
              isSimulated: false,
              operationalStatus: 'On Route',
            }),
          });
          setFeedback('Live device GPS coordinates transmitted.');
          await loadAssignments();
        } catch (err) {
          setFeedback((err as Error).message);
        } finally {
          setGpsActive(false);
        }
      },
      () => {
        setGpsActive(false);
        setFeedback('GPS permission denied or unavailable; use Simulation Step for demonstration.');
      }
    );
  };

  const handleSimulateMovement = async () => {
    if (!vehicle || points.length === 0) return;
    const target = points[simStepIdx % points.length];
    const jitterLat = target.lat + (Math.random() - 0.5) * 0.0008;
    const jitterLng = target.lng + (Math.random() - 0.5) * 0.0008;
    await apiRequest(`/v1/vehicles/${vehicle.id}/location`, {
      method: 'POST',
      body: JSON.stringify({
        lat: Number(jitterLat.toFixed(6)),
        lng: Number(jitterLng.toFixed(6)),
        speedKmh: 18,
        isSimulated: true,
        operationalStatus: 'Approaching',
      }),
    });
    setSimStepIdx((i) => i + 1);
    setFeedback(`Simulation Mode: Moved ${vehicle.vehicle_code} near ${target.name}.`);
    await loadAssignments();
  };

  const handleResolveComplaint = async (complaintId: string, status: 'In Progress' | 'Resolved') => {
    await apiRequest(`/v1/complaints/${complaintId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        resolutionNotes: resolutionNotes[complaintId] || `Updated to ${status} by sanitation crew`,
      }),
    });
    setFeedback(`Complaint updated to ${status}.`);
    await loadAssignments();
  };

  const completedCount = points.filter((p) => p.status === 'completed').length;
  const pendingCount = points.filter((p) => p.status === 'pending').length;

  return (
    <div className="min-h-screen bg-[#F6F7F4] text-[#111827]">
      <header className="bg-[#11382B] text-white sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div>
            <div className="font-display text-lg font-bold">SmartWaste · Sanitation Worker Portal</div>
            <div className="text-xs text-emerald-200">
              {user.full_name} · {String(worker?.employee_code || 'CREW')} · {wsConnected ? 'Live Sync Active' : 'Offline Sync'}
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white/10 hover:bg-white/20 rounded-md cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t(language, 'logout')}</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {feedback && (
          <div className="p-3.5 rounded-md bg-white border border-emerald-300 text-xs font-medium text-[#11382B]">
            {feedback}
          </div>
        )}

        {/* Top Operational Counters */}
        <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-white border border-neutral-200 rounded-lg p-4">
            <div className="text-xs text-neutral-500">Assigned Vehicle</div>
            <div className="font-mono text-xl font-bold text-[#11382B] mt-1">{vehicle?.vehicle_code || 'None'}</div>
            <div className="text-[11px] text-neutral-500 mt-0.5">{vehicle?.operational_status}</div>
          </div>
          <div className="bg-white border border-neutral-200 rounded-lg p-4">
            <div className="text-xs text-neutral-500">Total Route Points</div>
            <div className="font-mono text-xl font-bold text-[#111827] tabular-nums mt-1">{points.length}</div>
          </div>
          <div className="bg-white border border-neutral-200 rounded-lg p-4">
            <div className="text-xs text-neutral-500">Completed Points</div>
            <div className="font-mono text-xl font-bold text-[#15803D] tabular-nums mt-1">{completedCount}</div>
          </div>
          <div className="bg-white border border-neutral-200 rounded-lg p-4">
            <div className="text-xs text-neutral-500">Pending Points</div>
            <div className="font-mono text-xl font-bold text-amber-600 tabular-nums mt-1">{pendingCount}</div>
          </div>
          <div className="bg-white border border-neutral-200 rounded-lg p-4">
            <div className="text-xs text-neutral-500">Critical Bins & Tickets</div>
            <div className="font-mono text-xl font-bold text-red-600 tabular-nums mt-1">
              {criticalBins.length} / {complaints.length}
            </div>
          </div>
        </section>

        {/* Primary Mobile-Friendly Route Controls */}
        <section className="bg-white border border-neutral-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-lg font-bold text-[#111827]">
                {String(route?.name || 'Daily Assigned Route')}
              </h1>
              <p className="text-xs text-neutral-500">
                Work Status: <span className="font-semibold text-[#11382B]">{String(route?.status || 'planned')}</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleStartRoute}
                className="px-4 py-3 bg-[#11382B] text-white text-xs font-semibold rounded-md hover:bg-[#0B281E] inline-flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>{t(language, 'startRoute')}</span>
              </button>
              <button
                type="button"
                onClick={handleCompleteRoute}
                className="px-4 py-3 bg-[#15803D] text-white text-xs font-semibold rounded-md hover:bg-emerald-700 inline-flex items-center gap-2 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{t(language, 'completeRoute')}</span>
              </button>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-3 border-t border-neutral-200 pt-4">
            <button
              type="button"
              onClick={handleShareLiveGps}
              disabled={gpsActive}
              className="py-2.5 px-3 border border-neutral-300 rounded-md text-xs font-semibold hover:bg-neutral-50 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Navigation className="w-4 h-4 text-[#11382B]" />
              <span>{gpsActive ? 'Locating GPS...' : 'Transmit Live GPS'}</span>
            </button>
            <button
              type="button"
              onClick={handleSimulateMovement}
              className="py-2.5 px-3 border border-amber-300 bg-amber-50 text-amber-900 rounded-md text-xs font-semibold hover:bg-amber-100 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Compass className="w-4 h-4" />
              <span>Advance Simulation Step</span>
            </button>
            <div>
              <label htmlFor="wrk-vstatus" className="sr-only">Vehicle Status</label>
              <select
                id="wrk-vstatus"
                value={vehicle?.operational_status || 'Not Started'}
                onChange={(e) => handleUpdateVehicleStatus(e.target.value)}
                className="w-full py-2.5 px-3 border border-neutral-300 rounded-md text-xs font-semibold bg-white"
              >
                <option value="Not Started">Status: Not Started</option>
                <option value="On Route">Status: On Route</option>
                <option value="Approaching">Status: Approaching</option>
                <option value="Collection in Progress">Status: Collection in Progress</option>
                <option value="Delayed">Status: Delayed</option>
                <option value="Completed">Status: Completed</option>
              </select>
            </div>
          </div>
        </section>

        {/* Route Map + Collection Stops */}
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white border border-neutral-200 rounded-lg p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display font-semibold text-base text-[#111827] flex items-center gap-2">
                <Route className="w-4 h-4 text-[#11382B]" />
                <span>Assigned Route Map</span>
              </h2>
              <span className="text-[11px] font-mono text-neutral-500">
                {vehicle?.is_simulated ? 'Simulation Mode' : 'Live GPS'}
              </span>
            </div>
            <LeafletMap
              center={vehicle ? [vehicle.lat, vehicle.lng] : [12.9784, 77.6408]}
              zoom={14}
              heightClass="h-[380px]"
              vehicles={vehicle ? [vehicle] : []}
              bins={criticalBins}
              routeOverlay={{ optimizedPoints: points }}
            />
          </div>

          <div className="lg:col-span-6 bg-white border border-neutral-200 rounded-lg p-5 space-y-3">
            <h2 className="font-display font-semibold text-base text-[#111827]">Collection Points Checklist</h2>
            {points.map((pt) => (
              <div key={pt.id} className="border border-neutral-200 rounded-md p-3.5">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-sm font-semibold text-[#111827]">
                    #{pt.sequence_order} · {pt.name}
                  </div>
                  <span
                    className={`text-xs font-mono font-semibold uppercase ${
                      pt.status === 'completed'
                        ? 'text-[#15803D]'
                        : pt.status === 'blocked' || pt.status === 'missed'
                        ? 'text-red-600'
                        : 'text-amber-600'
                    }`}
                  >
                    {pt.status}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => handleStopAction(pt.id, 'complete')}
                    className="py-2 px-2 bg-[#15803D] text-white text-[11px] font-semibold rounded hover:bg-emerald-700 cursor-pointer"
                  >
                    Complete
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStopAction(pt.id, 'missed')}
                    className="py-2 px-2 bg-neutral-100 text-neutral-800 border border-neutral-300 text-[11px] font-semibold rounded hover:bg-neutral-200 cursor-pointer"
                  >
                    Missed
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStopAction(pt.id, 'overflow_reported')}
                    className="py-2 px-2 bg-amber-50 text-amber-900 border border-amber-300 text-[11px] font-semibold rounded hover:bg-amber-100 cursor-pointer"
                  >
                    Overflow Bin
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStopAction(pt.id, 'blocked_road')}
                    className="py-2 px-2 bg-red-50 text-red-800 border border-red-300 text-[11px] font-semibold rounded hover:bg-red-100 cursor-pointer"
                  >
                    Blocked Road
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Assigned Complaints & Critical Bins */}
        <div className="grid lg:grid-cols-2 gap-6">
          <section className="bg-white border border-neutral-200 rounded-lg p-5">
            <h2 className="font-display font-semibold text-base text-[#111827] mb-3 flex items-center gap-2">
              <Truck className="w-4 h-4 text-[#11382B]" />
              <span>Assigned Sanitation Complaints ({complaints.length})</span>
            </h2>
            {complaints.length === 0 ? (
              <p className="text-xs text-neutral-500">All assigned complaints have been resolved.</p>
            ) : (
              <div className="space-y-3">
                {complaints.map((c) => (
                  <div key={c.id} className="border border-neutral-200 rounded-md p-3.5 text-xs space-y-2">
                    <div className="flex justify-between font-semibold">
                      <span className="font-mono text-[#11382B]">{c.complaint_code}</span>
                      <span>{c.status} · {c.priority}</span>
                    </div>
                    <p className="text-neutral-700">{c.description}</p>
                    <input
                      type="text"
                      placeholder="Add resolution notes..."
                      value={resolutionNotes[c.id] || ''}
                      onChange={(e) => setResolutionNotes({ ...resolutionNotes, [c.id]: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-neutral-300 rounded text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleResolveComplaint(c.id, 'In Progress')}
                        className="px-3 py-1.5 bg-neutral-100 border border-neutral-300 rounded font-semibold cursor-pointer"
                      >
                        Mark In Progress
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveComplaint(c.id, 'Resolved')}
                        className="px-3 py-1.5 bg-[#15803D] text-white rounded font-semibold cursor-pointer"
                      >
                        Mark Resolved
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white border border-neutral-200 rounded-lg p-5">
            <h2 className="font-display font-semibold text-base text-[#111827] mb-3 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600" />
              <span>Priority High/Critical Smart Bins in Ward ({criticalBins.length})</span>
            </h2>
            {criticalBins.length === 0 ? (
              <p className="text-xs text-neutral-500">No high or critical fill bins in this ward.</p>
            ) : (
              <div className="space-y-2.5">
                {criticalBins.map((b) => (
                  <div key={b.id} className="p-3 border border-neutral-200 rounded-md text-xs flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-[#111827]">{b.bin_code} — {b.name}</div>
                      <div className="text-neutral-500">{b.waste_category_name} · {b.is_simulated ? 'Simulated' : 'Live IoT'}</div>
                    </div>
                    <div className="font-mono font-bold text-red-600 tabular-nums">{b.fill_level}% ({b.fill_status})</div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
