import { PredictionResult } from '../types';
import { historyService } from './historyService';

export const reportService = {
  async generatePdfReport(prediction: PredictionResult): Promise<void> {
    await historyService.getReport(prediction.id);
    window.print();
  },
};
