-- Relatorio de acessos (so admin): quando o paciente foi cadastrado e cada entrada com
-- senha. Os cadastros anteriores ficam sem data ('') e sem historico.
ALTER TABLE patients
  ADD COLUMN registered_on text NOT NULL DEFAULT ''
  CONSTRAINT patients_registered_on_format CHECK (registered_on ~ '^(\d{4}-\d{2}-\d{2})?$');
ALTER TABLE patients ALTER COLUMN registered_on SET DEFAULT to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD');

CREATE TABLE patient_logins (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_id text NOT NULL REFERENCES patients (id) ON DELETE CASCADE,
  logged_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX patient_logins_patient_idx ON patient_logins (patient_id, logged_at);

ALTER TABLE patient_logins ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_logins FORCE ROW LEVEL SECURITY;
CREATE POLICY patient_logins_admin_read ON patient_logins FOR SELECT USING (app_role_name() = 'admin');
REVOKE ALL ON patient_logins FROM PUBLIC;
GRANT SELECT ON patient_logins TO vivace_api;
GRANT INSERT ON patient_logins TO vivace_rls;

-- A escrita acontece no login, antes de haver papel no banco.
CREATE OR REPLACE FUNCTION app_record_patient_login(account_id text)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  INSERT INTO patient_logins (patient_id) VALUES (account_id)
$$;
ALTER FUNCTION app_record_patient_login(text) OWNER TO vivace_rls;
REVOKE ALL ON FUNCTION app_record_patient_login(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_record_patient_login(text) TO vivace_api;
