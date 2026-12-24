-- Cirurgiao responsavel, quando quem acompanha no sistema e outra pessoa. So dados da
-- ficha (sem login). O telefone e da equipe: a API nao o entrega ao paciente.
ALTER TABLE patients
  ADD COLUMN surgeon_name text NOT NULL DEFAULT '',
  ADD COLUMN surgeon_phone text NOT NULL DEFAULT '';
