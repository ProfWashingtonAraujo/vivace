-- Administrador entra somente por um nome de usuario. E-mail e nome ficam no cadastro,
-- mas deixam de autenticar a conta de admin. Profissional e paciente nao mudam.
SELECT set_config('app.role', 'admin', true), set_config('app.user_id', 'adm-1', true);

ALTER TABLE admins ADD COLUMN username text;

-- Contas que ja existem: as duas conhecidas primeiro; as demais saem do e-mail,
-- ajustadas ao formato e numeradas quando repetem.
UPDATE admins SET username = 'admin' WHERE id = 'adm-1';
UPDATE admins SET username = 'washington'
 WHERE username IS NULL AND lower(email::text) = 'washington@vivace.com.br';

DO $$
DECLARE
  account record;
  base text;
  candidate text;
  n integer;
BEGIN
  FOR account IN SELECT id, email::text AS email FROM admins WHERE username IS NULL ORDER BY position, id LOOP
    base := left(regexp_replace(lower(split_part(account.email, '@', 1)), '[^a-z0-9._-]', '', 'g'), 26);
    IF length(base) < 3 THEN base := base || 'adm'; END IF;
    candidate := base;
    n := 1;
    WHILE EXISTS (SELECT 1 FROM admins WHERE username = candidate) LOOP
      n := n + 1;
      candidate := base || n;
    END LOOP;
    UPDATE admins SET username = candidate WHERE id = account.id;
  END LOOP;
END $$;

ALTER TABLE admins
  ALTER COLUMN username SET NOT NULL,
  ADD CONSTRAINT admins_username_format CHECK (username ~ '^[a-z0-9._-]{3,30}$'),
  ADD CONSTRAINT admins_username_key UNIQUE (username);

-- Igual a 013, exceto o ramo do admin, que casa so pelo usuario.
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

-- Como na 021, agora gravando o usuario do administrador inicial.
CREATE OR REPLACE FUNCTION app_bootstrap_admin(admin_id text, admin_name text, admin_email text, new_hash text)
RETURNS boolean
LANGUAGE sql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  WITH created AS (
    INSERT INTO admins (id, name, email, position, is_super, username)
    SELECT admin_id, admin_name, admin_email, 0, true, 'admin'
     WHERE NOT EXISTS (SELECT 1 FROM admins)
    ON CONFLICT (id) DO NOTHING
    RETURNING id
  ),
  credential AS (
    INSERT INTO account_credentials (account_id, role, password_hash)
    SELECT id, 'admin', new_hash FROM created
    ON CONFLICT (account_id) DO UPDATE SET password_hash = EXCLUDED.password_hash
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM created)
$$;
