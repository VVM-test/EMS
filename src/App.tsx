import React from 'react';
import { AdminPortal } from './components/admin/AdminPortal';
import { LoginView } from './components/LoginView';
import { StudentPortal } from './components/student/StudentPortal';
import { AuthProvider, useAuth } from './contexts/AuthContext';

const AppRouter: React.FC = () => {
  const { session, isAdmin, isStudent } = useAuth();

  if (!session) return <LoginView />;
  if (isAdmin) return <AdminPortal />;
  if (isStudent) return <StudentPortal />;
  return <LoginView />;
};

export const App: React.FC = () => (
  <AuthProvider>
    <AppRouter />
  </AuthProvider>
);

export default App;
