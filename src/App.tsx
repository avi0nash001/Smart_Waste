import { useEffect, useState } from 'react';
import { apiRequest, connectSmartWasteSocket, getStoredToken, setStoredToken } from './services/api';
import { LandingPage } from './components/LandingPage';
import { AuthScreen } from './components/AuthScreen';
import { CitizenPortal } from './components/CitizenPortal';
import { WorkerPortal } from './components/WorkerPortal';
import { MunicipalPortal } from './components/MunicipalPortal';
import type { LangCode, UserProfile } from './types/smartwaste';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [authView, setAuthView] = useState<'none' | 'login' | 'register'>('none');
  const [language, setLanguage] = useState<LangCode>(() => {
    try {
      const saved = localStorage.getItem('smartwaste_lang');
      return saved === 'kn' || saved === 'hi' ? saved : 'en';
    } catch {
      return 'en';
    }
  });
  const [wsConnected, setWsConnected] = useState(false);
  const [lastWsEvent, setLastWsEvent] = useState<{ event: string; ts: number } | null>(null);

  const handleLanguageChange = (lang: LangCode) => {
    setLanguage(lang);
    try {
      localStorage.setItem('smartwaste_lang', lang);
    } catch {
      // ignore
    }
    if (user) {
      apiRequest('/v1/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ preferredLanguage: lang }),
      }).catch(() => {});
    }
  };

  const restoreOrAutostart = async () => {
    try {
      const token = getStoredToken();
      if (token) {
        const res = await apiRequest<{ data: UserProfile }>('/v1/users/me');
        setUser(res.data);
        setLoadingSession(false);
        return;
      }

      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        await handleDemoLogin('ananya.rao@smartwaste.city');
      }
    } catch {
      setStoredToken(null);
    } finally {
      setLoadingSession(false);
    }
  };

  useEffect(() => {
    restoreOrAutostart();
  }, []);

  useEffect(() => {
    if (!user) return;
    const disconnect = connectSmartWasteSocket(
      (event) => {
        setLastWsEvent({ event, ts: Date.now() });
      },
      (connected) => setWsConnected(connected)
    );
    return disconnect;
  }, [user?.id]);

  const handleDemoLogin = async (email: string) => {
    const res = await apiRequest<{ token: string }>('/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'SmartWaste@2026' }),
    });
    setStoredToken(res.token);
    const me = await apiRequest<{ data: UserProfile }>('/v1/users/me');
    setUser(me.data);
    setAuthView('none');
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setAuthView('none');
  };

  if (loadingSession) {
    return (
      <div className="min-h-screen bg-[#F6F7F4] flex items-center justify-center text-sm text-neutral-600">
        Loading SmartWaste workspace...
      </div>
    );
  }

  if (!user) {
    if (authView !== 'none') {
      return (
        <AuthScreen
          initialMode={authView}
          language={language}
          onBack={() => setAuthView('none')}
          onAuthenticated={(u) => {
            setUser(u);
            setAuthView('none');
          }}
        />
      );
    }
    return (
      <LandingPage
        language={language}
        onLanguageChange={handleLanguageChange}
        onOpenAuth={(mode) => setAuthView(mode)}
        onDemoLogin={handleDemoLogin}
      />
    );
  }

  if (user.role === 'worker') {
    return (
      <WorkerPortal
        user={user}
        language={language}
        wsConnected={wsConnected}
        lastWsEvent={lastWsEvent}
        onLogout={handleLogout}
      />
    );
  }

  if (user.role === 'admin' || user.role === 'supervisor') {
    return (
      <MunicipalPortal
        user={user}
        wsConnected={wsConnected}
        lastWsEvent={lastWsEvent}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <CitizenPortal
      user={user}
      language={language}
      wsConnected={wsConnected}
      lastWsEvent={lastWsEvent}
      onLanguageChange={handleLanguageChange}
      onUserUpdated={(updated) => setUser(updated)}
      onLogout={handleLogout}
    />
  );
}
