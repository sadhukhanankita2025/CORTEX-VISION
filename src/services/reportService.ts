import { PredictionResult } from '../types';
import { historyService } from './historyService';
import { adminService } from './adminService';

export const reportService = {
  async generatePdfReport(prediction: PredictionResult, adminMode = false): Promise<void> {
    if (adminMode) {
      await adminService.recordReportDownload(prediction.id);
    } else {
      await historyService.recordReportDownload(prediction.id);
    }
    window.print();
  },
};
