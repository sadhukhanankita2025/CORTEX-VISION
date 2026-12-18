import { PredictionResult } from '../types';
import { apiRequest } from './api';

interface ReportsResponse {
  reports: PredictionResult[];
}

interface ReportResponse {
  report: PredictionResult;
}

export const historyService = {
  async getHistory(): Promise<PredictionResult[]> {
    const response = await apiRequest<ReportsResponse>('/api/reports');
    return response.reports.map((report) => ({
      ...report,
      mriImageUrl: report.mriImageUrl || '',
    }));
  },

  async addPrediction(prediction: PredictionResult): Promise<PredictionResult> {
    const response = await apiRequest<ReportResponse>('/api/reports', {
      method: 'POST',
      body: JSON.stringify({
        ...prediction,
        disease: prediction.disease || 'brain_tumor',
      }),
    });
    return {
      ...prediction,
      ...response.report,
      mriImageUrl: prediction.mriImageUrl,
      heatmapImageUrl: prediction.heatmapImageUrl,
    };
  },

  async getReport(id: string): Promise<PredictionResult> {
    const response = await apiRequest<ReportResponse>(`/api/reports/${encodeURIComponent(id)}`);
    return { ...response.report, mriImageUrl: response.report.mriImageUrl || '' };
  },

  async recordReportDownload(id: string): Promise<void> {
    await apiRequest<{ message: string }>(
      `/api/reports/${encodeURIComponent(id)}/download`,
      { method: 'POST' }
    );
  },

  async getPatientRecord(patientId: string): Promise<PredictionResult | undefined> {
    const reports = await this.getHistory();
    return reports.find((item) => item.patientId === patientId || item.id === patientId);
  },

  async deletePrediction(id: string): Promise<void> {
    await apiRequest<{ message: string }>(`/api/reports/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};
