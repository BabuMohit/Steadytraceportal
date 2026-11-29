-- Enforce a unique queue position even when two prescribers submit together.
create unique index if not exists steadytrace_patient_step_unique
  on public.assignments (patient_code, step_order);
