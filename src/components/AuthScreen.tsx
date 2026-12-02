import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ShieldCheck, Truck, User } from 'lucide-react';
import { apiRequest, setStoredToken } from '../services/api';
import type { City, Ward, Locality, Street, UserProfile, LangCode } from '../types/smartwaste';

interface AuthScreenProps {
  initialMode: 'login' | 'register';
  language: LangCode;
  onBack: () => void;
  onAuthenticated: (user: UserProfile) => void;
}

export function AuthScreen({ initialMode, language, onBack, onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [forgotStep, setForgotStep] = useState<'request' | 'verify'>('request');
  const [demoCodeNotice, setDemoCodeNotice] = useState<string | null>(null);

  const [cities, setCities] = useState<City[]>([]);
  const [wards, setWards] = useState<Ward[]>([]);
  const [localities, setLocalities] = useState<Locality[]>([]);
  const [streets, setStreets] = useState<Street[]>([]);

  const [cityId, setCityId] = useState('city-blr-01');
  const [wardId, setWardId] = useState('ward-80');
  const [localityId, setLocalityId] = useState('loc-ind-1');
  const [streetId, setStreetId] = useState('st-ind-100ft');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ data: City[] }>('/v1/cities').then((res) => setCities(res.data)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!cityId) return;
    apiRequest<{ data: Ward[] }>(`/v1/wards?cityId=${cityId}`)
      .then((res) => {
        setWards(res.data);
        if (res.data.length > 0 && !res.data.some((w) => w.id === wardId)) {
          setWardId(res.data[0].id);
        }
      })
      .catch(() => {});
  }, [cityId]);

  useEffect(() => {
    if (!wardId) return;
    apiRequest<{ data: Locality[] }>(`/v1/localities?wardId=${wardId}`)
      .then((res) => {
        setLocalities(res.data);
        if (res.data.length > 0 && !res.data.some((l) => l.id === localityId)) {
          setLocalityId(res.data[0].id);
        }
      })
      .catch(() => {});
  }, [wardId]);

  useEffect(() => {
    if (!localityId) return;
    apiRequest<{ data: Street[] }>(`/v1/streets?localityId=${localityId}`)
      .then((res) => {
        setStreets(res.data);
        if (res.data.length > 0 && !res.data.some((s) => s.id === streetId)) {
          setStreetId(res.data[0].id);
        }
      })
      .catch(() => {});
  }, [localityId]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setStoredToken(res.token);
      const me = await apiRequest<{ data: UserProfile }>('/v1/users/me');
      onAuthenticated(me.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          fullName,
          phone,
          cityId,
          wardId,
          localityId,
          streetId,
          addressLine,
          preferredLanguage: language,
        }),
      });
      setStoredToken(res.token);
      const me = await apiRequest<{ data: UserProfile }>('/v1/users/me');
      onAuthenticated(me.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    setLoading(true);
    try {
      if (forgotStep === 'request') {
        const res = await apiRequest<{ message: string; demoResetCode?: string }>('/v1/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setStatusMsg(res.message);
        if (res.demoResetCode) setDemoCodeNotice(res.demoResetCode);
        setForgotStep('verify');
      } else {
        const res = await apiRequest<{ message: string }>('/v1/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ email, resetCode, newPassword }),
        });
        setStatusMsg(res.message);
        setMode('login');
        setForgotStep('request');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const quickFillDemo = async (demoEmail: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string }>('/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: demoEmail, password: 'SmartWaste@2026' }),
      });
      setStoredToken(res.token);
      const me = await apiRequest<{ data: UserProfile }>('/v1/users/me');
      onAuthenticated(me.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F4] flex flex-col justify-center py-10 px-4">
      <div className="max-w-4xl w-full mx-auto">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-neutral-600 hover:text-[#11382B] mb-6 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to SmartWaste Overview</span>
        </button>

        <div className="grid md:grid-cols-12 bg-white border border-neutral-200 rounded-lg overflow-hidden">
          {/* Left Form Panel */}
          <div className="md:col-span-7 p-6 sm:p-8">
            <div className="flex items-center gap-2 mb-6 border-b border-neutral-200 pb-4">
              <button
                type="button"
                onClick={() => { setMode('login'); setError(null); }}
                className={`px-3 py-1.5 text-sm font-medium rounded-md cursor-pointer ${
                  mode === 'login' ? 'bg-[#11382B] text-white' : 'text-neutral-600 hover:bg-neutral-100'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setMode('register'); setError(null); }}
                className={`px-3 py-1.5 text-sm font-medium rounded-md cursor-pointer ${
                  mode === 'register' ? 'bg-[#11382B] text-white' : 'text-neutral-600 hover:bg-neutral-100'
                }`}
              >
                Citizen Registration
              </button>
              <button
                type="button"
                onClick={() => { setMode('forgot'); setError(null); }}
                className={`px-3 py-1.5 text-sm font-medium rounded-md cursor-pointer ${
                  mode === 'forgot' ? 'bg-[#11382B] text-white' : 'text-neutral-600 hover:bg-neutral-100'
                }`}
              >
                Reset Password
              </button>
            </div>

            {error && (
              <div role="alert" className="mb-4 p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                {error}
              </div>
            )}
            {statusMsg && (
              <div className="mb-4 p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
                {statusMsg}
                {demoCodeNotice && (
                  <div className="mt-1 font-mono">Demo Reset Code: {demoCodeNotice}</div>
                )}
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <h1 className="font-display text-2xl font-bold text-[#111827]">Sign in to SmartWaste</h1>
                <p className="text-xs text-neutral-500">
                  Your account automatically routes to your authorized Citizen, Worker, or Municipal portal.
                </p>

                <div>
                  <label htmlFor="login-email" className="block text-xs font-medium text-neutral-700 mb-1">
                    Email Address
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@smartwaste.city"
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#11382B]"
                  />
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-xs font-medium text-neutral-700 mb-1">
                    Password
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#11382B]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 bg-[#11382B] text-white text-sm font-semibold rounded-md hover:bg-[#0B281E] disabled:opacity-60 cursor-pointer"
                >
                  {loading ? 'Signing in...' : 'Sign In'}
                </button>
              </form>
            )}

            {mode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <h1 className="font-display text-2xl font-bold text-[#111827]">Create Citizen Account</h1>
                <p className="text-xs text-neutral-500">
                  Public registration provisions Citizen access only. Staff accounts require municipal administrator provisioning.
                </p>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="reg-name" className="block text-xs font-medium text-neutral-700 mb-1">Full Name</label>
                    <input
                      id="reg-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Priya Sharma"
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-phone" className="block text-xs font-medium text-neutral-700 mb-1">Phone</label>
                    <input
                      id="reg-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98450 00000"
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-md"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="reg-email" className="block text-xs font-medium text-neutral-700 mb-1">Email</label>
                    <input
                      id="reg-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="priya@example.com"
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-pass" className="block text-xs font-medium text-neutral-700 mb-1">Password (min 6 chars)</label>
                    <input
                      id="reg-pass"
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-md"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label htmlFor="reg-city" className="block text-xs font-medium text-neutral-700 mb-1">City</label>
                    <select
                      id="reg-city"
                      value={cityId}
                      onChange={(e) => setCityId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-md bg-white"
                    >
                      {cities.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="reg-ward" className="block text-xs font-medium text-neutral-700 mb-1">Ward</label>
                    <select
                      id="reg-ward"
                      value={wardId}
                      onChange={(e) => setWardId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-md bg-white"
                    >
                      {wards.map((w) => (
                        <option key={w.id} value={w.id}>Ward {w.ward_number} — {w.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="reg-loc" className="block text-xs font-medium text-neutral-700 mb-1">Locality</label>
                    <select
                      id="reg-loc"
                      value={localityId}
                      onChange={(e) => setLocalityId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-md bg-white"
                    >
                      {localities.map((l) => (
                        <option key={l.id} value={l.id}>{l.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="reg-street" className="block text-xs font-medium text-neutral-700 mb-1">Street</label>
                    <select
                      id="reg-street"
                      value={streetId}
                      onChange={(e) => setStreetId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-md bg-white"
                    >
                      {streets.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-addr" className="block text-xs font-medium text-neutral-700 mb-1">House / Street Address</label>
                  <input
                    id="reg-addr"
                    type="text"
                    value={addressLine}
                    onChange={(e) => setAddressLine(e.target.value)}
                    placeholder="Apt 4B, Green Residency"
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-md"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 bg-[#11382B] text-white text-sm font-semibold rounded-md hover:bg-[#0B281E] disabled:opacity-60 cursor-pointer"
                >
                  {loading ? 'Creating Account...' : 'Create Citizen Account'}
                </button>
              </form>
            )}

            {mode === 'forgot' && (
              <form onSubmit={handleForgot} className="space-y-4">
                <h1 className="font-display text-2xl font-bold text-[#111827]">Reset Account Password</h1>
                <div>
                  <label htmlFor="forgot-email" className="block text-xs font-medium text-neutral-700 mb-1">Account Email</label>
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-md"
                  />
                </div>

                {forgotStep === 'verify' && (
                  <>
                    <div>
                      <label htmlFor="forgot-code" className="block text-xs font-medium text-neutral-700 mb-1">6-Digit Reset Code</label>
                      <input
                        id="forgot-code"
                        type="text"
                        required
                        value={resetCode}
                        onChange={(e) => setResetCode(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label htmlFor="forgot-newpass" className="block text-xs font-medium text-neutral-700 mb-1">New Password</label>
                      <input
                        id="forgot-newpass"
                        type="password"
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-md"
                      />
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 bg-[#11382B] text-white text-sm font-semibold rounded-md hover:bg-[#0B281E] cursor-pointer"
                >
                  {forgotStep === 'request' ? 'Generate Reset Code' : 'Update Password'}
                </button>
              </form>
            )}
          </div>

          {/* Right Demo Accounts Panel */}
          <div className="md:col-span-5 bg-[#11382B] text-white p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="text-xs font-mono text-emerald-300 mb-2">DEMONSTRATION ACCOUNTS</div>
              <h2 className="font-display text-lg font-semibold mb-3">Quick Role Evaluation</h2>
              <p className="text-xs text-emerald-100/85 leading-relaxed mb-5">
                Launch any seeded Bengaluru Metro pilot persona immediately without creating test credentials. Password for all demo accounts: <span className="font-mono text-white">SmartWaste@2026</span>.
              </p>

              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => quickFillDemo('ananya.rao@smartwaste.city')}
                  disabled={loading}
                  className="w-full text-left p-3.5 rounded-md bg-white/10 hover:bg-white/15 border border-white/15 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <User className="w-4 h-4 text-emerald-300" />
                    <span>Citizen — Ananya Rao</span>
                  </div>
                  <div className="text-xs text-emerald-100/80 mt-1">
                    ananya.rao@smartwaste.city · Indiranagar 100ft Rd
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => quickFillDemo('ramesh.k@smartwaste.city')}
                  disabled={loading}
                  className="w-full text-left p-3.5 rounded-md bg-white/10 hover:bg-white/15 border border-white/15 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Truck className="w-4 h-4 text-emerald-300" />
                    <span>Sanitation Worker — Ramesh K.</span>
                  </div>
                  <div className="text-xs text-emerald-100/80 mt-1">
                    ramesh.k@smartwaste.city · Vehicle SW-EV-01
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => quickFillDemo('admin@smartwaste.city')}
                  disabled={loading}
                  className="w-full text-left p-3.5 rounded-md bg-white/10 hover:bg-white/15 border border-white/15 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <ShieldCheck className="w-4 h-4 text-emerald-300" />
                    <span>Municipal Admin — Dr. Kavitha Iyer</span>
                  </div>
                  <div className="text-xs text-emerald-100/80 mt-1">
                    admin@smartwaste.city · Full City Operations
                  </div>
                </button>
              </div>
            </div>

            <div className="text-xs text-emerald-200/75 pt-6 border-t border-white/15 mt-6">
              Server-side JWT + Role Authorization enforced on all API endpoints.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
