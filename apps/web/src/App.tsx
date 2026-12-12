import { useCallback, useState, type ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { ToastRegion, type ToastMessage } from './components/ToastRegion';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AdminPage } from './pages/AdminPage';
import { AuthPage } from './pages/AuthPage';
import { EventDetailPage } from './pages/EventDetailPage';
import { EventsDashboardPage } from './pages/EventsDashboardPage';
import { MyBookingsPage } from './pages/MyBookingsPage';
import { MyTicketsPage } from './pages/MyTicketsPage';
import { NotificationsPage } from './pages/NotificationsPage';

function PublicShell({ onNotify }: { onNotify: (type: 'success' | 'error', text: string) => void }) {
  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />
      <div className="flex-1">
        <Outlet />
      </div>
      <Footer onNotify={onNotify} />
    </div>
  );
}

function ProtectedLayout({ onNotify }: { onNotify: (type: 'success' | 'error', text: string) => void }) {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />
      <div className="flex-1">
        <Outlet />
      </div>
      <Footer onNotify={onNotify} />
    </div>
  );
}

function PublicAuthRoute({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  if (isAuthenticated) {
    return <Navigate to="/events" replace />;
  }
  return <>{children}</>;
}

export function AppRoutes() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((type: 'success' | 'error', text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <>
      <Routes>
        <Route
          path="/login"
          element={
            <PublicAuthRoute>
              <AuthPage mode="login" />
            </PublicAuthRoute>
          }
        />
        <Route
          path="/register"
          element={
            <PublicAuthRoute>
              <AuthPage mode="register" />
            </PublicAuthRoute>
          }
        />

        <Route element={<PublicShell onNotify={pushToast} />}>
          <Route path="/" element={<EventsDashboardPage onNotify={pushToast} />} />
          <Route path="/events" element={<EventsDashboardPage onNotify={pushToast} />} />
          <Route path="/events/:id" element={<EventDetailPage onNotify={pushToast} />} />
        </Route>

        <Route element={<ProtectedLayout onNotify={pushToast} />}>
          <Route path="/my-bookings" element={<MyBookingsPage onNotify={pushToast} />} />
          <Route path="/my-tickets" element={<MyTicketsPage onNotify={pushToast} />} />
          <Route path="/notifications" element={<NotificationsPage onNotify={pushToast} />} />
          <Route path="/admin" element={<AdminPage onNotify={pushToast} />} />
        </Route>

        <Route path="*" element={<Navigate to="/events" replace />} />
      </Routes>

      <ToastRegion toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
