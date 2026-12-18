CREATE TABLE IF NOT EXISTS public.clinic_appointments (
    id TEXT PRIMARY KEY,
    doctor_user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    patient_id TEXT NOT NULL,
    patient_name TEXT NOT NULL,
    scheduled_at TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'scheduled'
        CHECK (status IN ('scheduled', 'completed', 'cancelled')),
    created_by_admin_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS appointments_by_doctor_date
    ON public.clinic_appointments (doctor_user_id, scheduled_at);

CREATE INDEX IF NOT EXISTS appointments_by_patient
    ON public.clinic_appointments (patient_id);
