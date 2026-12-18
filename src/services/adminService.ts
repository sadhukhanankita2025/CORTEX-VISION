import { PredictionResult, User } from '../types';
import { apiRequest } from './api';

export interface AdminAccount {
  id: string;
  name: string;
  email: string;
  role: User['role'];
  hospitalName: string;
  createdAt: string;
  totalPredictions: number;
  latestReportAt: string | null;
}

export interface AdminReportSummary {
  id: string;
  patientId: string;
  patientName: string;
  predictionClass: string;
  result: string;
  confidence: number;
  createdAt: string;
  mriAvailable: boolean;
  accountId: string;
  accountName: string;
  accountEmail: string;
  status?: string;
}

export interface AdminActivity {
  id: number;
  action: string;
  status: string;
  resourceId: string | null;
  ipAddress: string | null;
  createdAt: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
}

export interface AdminPage<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface AdminOverview {
  statistics: {
    clinic_accounts: number;
    predictions: number;
    scans: number;
    reports: number;
    glioma: number;
    meningioma: number;
    pituitary: number;
    no_tumor: number;
    reported_patients: number;
  };
  recentAccounts: Array<Pick<AdminAccount, 'id' | 'name' | 'email' | 'role' | 'hospitalName' | 'createdAt'>>;
}

export interface AdminAnalytics {
  dailyPredictions: Array<{ date: string; count: number }>;
  weeklyPredictions: Array<{ date: string; count: number }>;
  monthlyPredictions: Array<{ date: string; count: number }>;
  classifications: Array<{ classification: string; count: number }>;
  monthlyRegistrations: Array<{ date: string; count: number }>;
  monthlyReports: Array<{ date: string; count: number }>;
}

export interface AdminProfile {
  admin: User;
  role: 'ADMIN';
  lastLoginAt: string | null;
}

export interface AdminAccountDetails {
  account: Omit<AdminAccount, 'totalPredictions' | 'latestReportAt'>;
  predictions: AdminReportSummary[];
}

const queryString = (params: Record<string, string | number | undefined>) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== '') search.set(key, String(value));
  });
  const suffix = search.toString();
  return suffix ? `?${suffix}` : '';
};

export const adminService = {
  async getProfile(): Promise<AdminProfile> {
    return apiRequest<AdminProfile>('/api/admin/me');
  },

  async getOverview(): Promise<AdminOverview> {
    return apiRequest<AdminOverview>('/api/admin/overview');
  },

  async getAnalytics(): Promise<AdminAnalytics> {
    return apiRequest<AdminAnalytics>('/api/admin/analytics');
  },

  async getAccounts(params: Record<string, string | number | undefined> = {}): Promise<AdminPage<AdminAccount>> {
    return apiRequest<AdminPage<AdminAccount>>(`/api/admin/accounts${queryString(params)}`);
  },

  async getAccount(id: string): Promise<AdminAccountDetails> {
    return apiRequest<AdminAccountDetails>(`/api/admin/accounts/${encodeURIComponent(id)}`);
  },

  async getPredictions(params: Record<string, string | number | undefined> = {}): Promise<AdminPage<AdminReportSummary>> {
    return apiRequest<AdminPage<AdminReportSummary>>(`/api/admin/predictions${queryString(params)}`);
  },

  async getReports(params: Record<string, string | number | undefined> = {}): Promise<AdminPage<AdminReportSummary>> {
    return apiRequest<AdminPage<AdminReportSummary>>(`/api/admin/reports${queryString(params)}`);
  },

  async getReport(id: string, prediction = false): Promise<PredictionResult> {
    const resource = prediction ? 'predictions' : 'reports';
    const response = await apiRequest<{ report: PredictionResult }>(
      `/api/admin/${resource}/${encodeURIComponent(id)}`
    );
    return response.report;
  },

  async recordReportDownload(id: string): Promise<void> {
    await apiRequest<{ message: string }>(
      `/api/admin/reports/${encodeURIComponent(id)}/download`,
      { method: 'POST' }
    );
  },

  async getActivity(params: Record<string, string | number | undefined> = {}): Promise<AdminPage<AdminActivity>> {
    return apiRequest<AdminPage<AdminActivity>>(`/api/admin/activity${queryString(params)}`);
  },

  async updateProfile(name: string, hospitalName: string): Promise<User> {
    const response = await apiRequest<{ admin: User }>('/api/admin/profile', {
      method: 'PATCH',
      body: JSON.stringify({ name, hospitalName }),
    });
    return response.admin;
  },

  async updatePassword(currentPassword: string, newPassword: string, confirmPassword: string): Promise<void> {
    await apiRequest<{ message: string }>('/api/admin/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
    });
  },

  async logout(): Promise<void> {
    await apiRequest<{ message: string }>('/api/admin/logout', { method: 'POST' });
  },
};
