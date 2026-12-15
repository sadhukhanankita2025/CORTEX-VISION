import { PatientInfo, PredictionResult, TumorType } from '../types';
import { apiRequest } from './api';

interface PredictionApiResponse {
  success: boolean;
  requires_authentication: boolean;
  report?: Partial<PredictionResult>;
  heatmap_url?: string;
  message?: string;
}

export type PredictionOutcome =
  | { status: 'authentication-required' }
  | { status: 'completed'; prediction: PredictionResult };

const isTumorType = (value: unknown): value is TumorType =>
  value === 'Glioma' ||
  value === 'Meningioma' ||
  value === 'Pituitary' ||
  value === 'No Tumor';

const isSeverity = (value: unknown): value is PredictionResult['severity'] =>
  value === 'Low' ||
  value === 'Moderate' ||
  value === 'High' ||
  value === 'Critical' ||
  value === 'None';

export const predictionService = {
  async predictTumor(
    patient: PatientInfo,
    mriImageFile: File
  ): Promise<PredictionOutcome> {
    if (!(mriImageFile instanceof File)) {
      throw new Error('Upload an MRI image before starting a prediction.');
    }

    const formData = new FormData();
    formData.append('file', mriImageFile);
    formData.append('patient', JSON.stringify(patient));

    const apiData = await apiRequest<PredictionApiResponse>('/api/predict', {
      method: 'POST',
      body: formData,
    });

    if (apiData.success !== true) {
      throw new Error('Prediction backend returned an invalid response.');
    }
    if (apiData.requires_authentication) {
      return { status: 'authentication-required' };
    }

    const report = apiData.report;
    if (
      !report ||
      typeof report.id !== 'string' ||
      !report.id ||
      !isTumorType(report.predictionClass) ||
      typeof report.confidence !== 'number' ||
      !Number.isFinite(report.confidence)
    ) {
      throw new Error('Prediction backend returned an invalid authenticated result.');
    }

    const imageUrl = typeof report.mriImageUrl === 'string' && report.mriImageUrl
      ? report.mriImageUrl
      : URL.createObjectURL(mriImageFile);
    const recommendations = Array.isArray(report.recommendations)
      ? report.recommendations.filter((item): item is string => typeof item === 'string')
      : ['Follow up with a qualified medical professional.'];

    return {
      status: 'completed',
      prediction: {
        id: report.id,
        disease: 'brain_tumor',
        result: report.result || report.predictionClass,
        patientId: report.patientId || '',
        patientName: report.patientName || '',
        age: report.age ?? '',
        gender: report.gender === 'Male' || report.gender === 'Female' || report.gender === 'Other'
          ? report.gender
          : 'Other',
        phone: report.phone || '',
        email: report.email || '',
        hospital: report.hospital || '',
        doctor: report.doctor || '',
        examinationDate: report.examinationDate || new Date().toISOString().slice(0, 10),
        symptoms: report.symptoms || '',
        notes: report.notes || '',
        tumorDetected: report.tumorDetected === true,
        predictionClass: report.predictionClass,
        confidence: report.confidence,
        inferenceTime: report.inferenceTime || 'Unavailable',
        modelUsed: report.modelUsed || 'Hybrid ResNet50 + EfficientNetB0',
        mriImageUrl: imageUrl,
        heatmapImageUrl: apiData.heatmap_url
          ? `data:image/png;base64,${apiData.heatmap_url}`
          : imageUrl,
        aiSummary: report.aiSummary || 'Analysis complete.',
        recommendations,
        severity: isSeverity(report.severity) ? report.severity : 'Moderate',
        status: 'Completed',
        createdAt: report.createdAt || new Date().toISOString(),
        reportSaved: true,
      },
    };
  },
};
