import React, { createContext, useContext, useEffect, useState } from 'react';
import { User } from './types';
import { apiRequest, ApiError, setCsrfToken } from './services/api';

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  ready: boolean;
  login: (credentials: LoginCredentials) => Promise<AuthResult>;
  logout: () => Promise<void>;
  signup: (details: {
    name: string;
    email: string;
    password: string;
    confirmPassword: string;
  }) => Promise<AuthResult>;
}

interface AuthResponse {
  user?: User;
  csrfToken?: string;
  pendingReportIds?: string[];
}

interface AuthResult {
  user?: User;
  pendingReportIds: string[];
}

type LoginCredentials =
  | { loginMode: 'user'; email: string; password: string }
  | { loginMode: 'admin'; adminName: string; password: string };

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    localStorage.removeItem('cortex_user');
    localStorage.removeItem('neurovision_user');
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      setUser(null);
      setCsrfToken(null);
    };
    window.addEventListener('cortex:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('cortex:unauthorized', handleUnauthorized);
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest<AuthResponse>('/api/auth/me')
      .then((response) => {
        if (!active) return;
        setUser(response.user);
        setCsrfToken(response.csrfToken);
      })
      .catch((error: unknown) => {
        setCsrfToken(null);
        if (!(error instanceof ApiError && error.status === 401)) {
          console.error('Unable to restore the authentication session:', error);
        }
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const login = async (credentials: LoginCredentials): Promise<AuthResult> => {
    const response = await apiRequest<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
    if (!response.user || !response.csrfToken) {
      throw new Error('The authentication service returned an invalid session.');
    }
    setCsrfToken(response.csrfToken);
    setUser(response.user);
    return {
      user: response.user,
      pendingReportIds: response.pendingReportIds || [],
    };
  };

  const signup = async (details: {
    name: string;
    email: string;
    password: string;
    confirmPassword: string;
  }): Promise<AuthResult> => {
    const response = await apiRequest<AuthResponse>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(details),
    });
    if (response.user || response.csrfToken) {
      if (!response.user || !response.csrfToken) {
        throw new Error('The authentication service returned an invalid session.');
      }
      setCsrfToken(response.csrfToken);
      setUser(response.user);
    }
    return {
      user: response.user,
      pendingReportIds: response.pendingReportIds || [],
    };
  };

  const logout = async () => {
    await apiRequest<{ message: string }>(user?.role === 'Admin' ? '/api/admin/logout' : '/api/auth/logout', {
      method: 'POST',
    });
    setUser(null);
    setCsrfToken(null);
  };

  return (
    <AuthContext.Provider value={{ user, isAuthenticated: !!user, ready, login, logout, signup }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
};