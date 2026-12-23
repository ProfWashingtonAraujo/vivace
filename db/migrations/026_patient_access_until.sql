-- Prazo de acesso do paciente: ultimo dia em que ele entra ('' = sem prazo), no fuso de
-- Sao Paulo. O paciente nao altera o proprio prazo: app_guard_patient_columns compara a
-- linha inteira, entao a coluna nova ja nasce protegida.
ALTER TABLE patients
  ADD COLUMN access_until text NOT NULL DEFAULT ''
  CONSTRAINT patients_access_until_format CHECK (access_until ~ '^(\d{4}-\d{2}-\d{2})?$');

-- A sessao e conferida antes de haver papel no banco, por isso SECURITY DEFINER.
CREATE OR REPLACE FUNCTION app_patient_access_ended(patient_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM patients p
     WHERE p.id = patient_id AND p.access_until <> ''
       AND p.access_until < to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD')
  )
$$;
ALTER FUNCTION app_patient_access_ended(text) OWNER TO vivace_rls;
REVOKE ALL ON FUNCTION app_patient_access_ended(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_patient_access_ended(text) TO vivace_api;
