-- Nome de usuario do paciente. Vazio nos cadastros anteriores, que continuam entrando por
-- nome ou e-mail; quando preenchido, tambem vale no login.
ALTER TABLE patients
  ADD COLUMN username text NOT NULL DEFAULT ''
  CONSTRAINT patients_username_format CHECK (username = '' OR username ~ '^[a-z0-9._-]{3,30}$');
CREATE UNIQUE INDEX patients_username_key ON patients (username) WHERE username <> '';

-- O usuario nao pode ser igual ao que outra pessoa digita para entrar. SECURITY DEFINER
-- porque o profissional so ve os proprios pacientes.
CREATE OR REPLACE FUNCTION app_username_taken(candidate text, except_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM admins WHERE username = candidate)
      OR EXISTS (SELECT 1 FROM professionals
                  WHERE app_normalize(name) = candidate OR starts_with(app_normalize(email), candidate || '@'))
      OR EXISTS (SELECT 1 FROM patients
                  WHERE id <> except_id
                    AND (username = candidate OR app_normalize(name) = candidate
                         OR starts_with(app_normalize(email), candidate || '@')))
$$;
ALTER FUNCTION app_username_taken(text, text) OWNER TO vivace_rls;
REVOKE ALL ON FUNCTION app_username_taken(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_username_taken(text, text) TO vivace_api;

-- Igual a 025, com o usuario do paciente na frente de nome e e-mail.
CREATE OR REPLACE FUNCTION app_lookup_account(identifier text)
RETURNS TABLE (role text, user_id text, name text, email text, password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  WITH wanted AS (
    SELECT app_normalize(identifier) AS value,
           replace(replace(replace(app_normalize(identifier), '\', '\'), '%', '\%'), '_', '\_') || '%' AS prefix
  ),
  matches AS (
    SELECT 1 AS rank, 'admin'::text AS role, a.id AS user_id, a.name, a.email::text, c.password_hash
      FROM admins a
      CROSS JOIN wanted w
      LEFT JOIN account_credentials c ON c.account_id = a.id AND c.role = 'admin'
     WHERE a.username = w.value
    UNION ALL
    SELECT 2, 'professional', p.id, p.name, p.email::text, c.password_hash
      FROM professionals p
      CROSS JOIN wanted w
      LEFT JOIN account_credentials c ON c.account_id = p.id AND c.role = 'professional'
     WHERE app_normalize(p.name) = w.value OR app_normalize(p.email) = w.value
    UNION ALL
    SELECT 3, 'patient', pt.id, pt.name, pt.email::text, c.password_hash
      FROM patients pt
      CROSS JOIN wanted w
      LEFT JOIN account_credentials c ON c.account_id = pt.id AND c.role = 'patient'
     WHERE pt.username = w.value AND pt.username <> ''
    UNION ALL
    SELECT 4, 'patient', pt.id, pt.name, pt.email::text, c.password_hash
      FROM patients pt
      CROSS JOIN wanted w
      LEFT JOIN account_credentials c ON c.account_id = pt.id AND c.role = 'patient'
     WHERE app_normalize(pt.name) = w.value
        OR app_normalize(pt.email) = w.value
        OR (length(w.value) >= 3
            AND app_normalize(pt.email) LIKE w.prefix
            AND (SELECT count(*) FROM patients other WHERE app_normalize(other.email) LIKE w.prefix) = 1)
  )
  SELECT m.role, m.user_id, m.name, m.email, m.password_hash
    FROM matches m
   WHERE m.user_id IS NOT NULL
   ORDER BY m.rank, m.user_id
   LIMIT 1
$$;
