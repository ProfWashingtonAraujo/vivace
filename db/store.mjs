import { createHash, randomUUID, scrypt as scryptCallback } from 'node:crypto';
import { adminOf, professionalOf, readAggregate, readMedications, readPatient } from './aggregate.mjs';
import { asAdmin, createPool, withSession } from './session.mjs';
import { brDateTime, brToday } from '../lib/br-time.mjs';
import { accessEnded, accessSeries, accessUntil, dayAfter, dayBefore } from '../lib/access.mjs';
import { reviewTimelineTitle } from '../lib/staff-actions.mjs';
import { defaultAvatar, postOpDay } from '../lib/patient.mjs';

const pool = createPool();

export const closeStore = () => pool.end();

const hashPassword = async (salt, password) => {
  const key = await new Promise((resolve, reject) => {
    scryptCallback(password, salt, 64, (error, derived) => (error ? reject(error) : resolve(derived)));
  });
  return `scrypt$${salt}$${key.toString('hex')}`;
};


const isHashed = value => typeof value === 'string' && value.startsWith('scrypt$');
const normalize = value => String(value ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .toLowerCase();

const photoImage = imageUrl => {
  const value = String(imageUrl ?? '');
  if (value.startsWith('data:image/')) {
    const comma = value.indexOf(',');
    if (comma > 0) {
      return { image: Buffer.from(value.slice(comma + 1), 'base64'), mime: value.slice('data:'.length, value.indexOf(';')), url: null };
    }
  }
  return { image: null, mime: null, url: value || null };
};

// Liga, so nesta transacao, a pausa do gatilho que recalcula a assinatura dos horarios
// (migracao 017). Quem grava horarios pelo app calcula e grava a assinatura sozinho.
const skipTimesSync = client => client.query("SELECT set_config('app.skip_times_sync', 'on', true)");

const medicationAdherence = medications => {
  const slots = medications.flatMap(medication => (medication.times ?? []).map(time => medication.takenToday?.[time]));
  return slots.length ? Math.round(slots.filter(Boolean).length / slots.length * 100) : 100;
};

// Saturacao: abaixo de 90% e critica, de 90 a 94% pede atencao. Pressao: 180/120 ou mais, ou
// abaixo de 90/60, e critica; 140/90 ou mais pede atencao. Sem aparelho (null), nao conta.
const severityFor = checkIn => {
  const { systolic, diastolic, spo2 } = checkIn;
  const hasPressure = systolic != null && diastolic != null;
  // Cuidado: `null < 90` e verdadeiro em JavaScript, por isso a saturacao so conta quando existe.
  const hasSpo2 = spo2 != null;
  if (checkIn.painLevel >= 7 || checkIn.temperature >= 37.8 || (hasSpo2 && spo2 < 90)
    || (hasPressure && (systolic >= 180 || diastolic >= 120 || systolic < 90 || diastolic < 60))) return 'critico';
  if (checkIn.painLevel >= 4 || checkIn.temperature >= 37.3 || (hasSpo2 && spo2 < 95)
    || (hasPressure && (systolic >= 140 || diastolic >= 90))) return 'atencao';
  return 'estavel';
};

const notFound = () => Object.assign(new Error('Patient not found'), { statusCode: 404 });
const denied = () => Object.assign(new Error('Insufficient permissions'), { statusCode: 403 });

// ------------------------------------------------------------------ leitura

// O RLS ja filtra: o que a sessao nao pode ver simplesmente nao volta.
export const readState = session => withSession(pool, session, client => readAggregate(client));

export const findAccount = async identifier => {
  // app_lookup_account e SECURITY DEFINER, entao ignora os GUCs de sessao e
  // alcanca a conta mesmo sem um papel definido. Precisa de um contexto porque
  // o runner sempre abre transacao.
  return withSession(pool, { role: '', userId: '' }, async client => {
    const result = await client.query('SELECT * FROM app_lookup_account($1)', [identifier]);
    const row = result.rows[0];
    if (!row) return null;
    return { role: row.role, userId: row.user_id, name: row.name, email: row.email, passwordHash: row.password_hash };
  });
};

// Quem pode receber eventos de um paciente no stream (SSE), pela mesma regra de
// app_can_access_patient: a equipe do paciente (e o admin). Paciente sem equipe não
// tem profissional com acesso. Contexto admin porque patient_care_team tem RLS e um
// profissional só veria as próprias linhas.
export const patientAudience = patientId => asAdmin(pool, async client => {
  const { rows } = await client.query('SELECT professional_id FROM patient_care_team WHERE patient_id = $1', [patientId]);
  return { professionalIds: rows.map(row => row.professional_id) };
});

// Cria o primeiro administrador quando ainda não existe nenhum. É app_bootstrap_admin
// (SECURITY DEFINER, migração 014) que decide e grava, de forma atômica, com o papel
// normal da aplicação: o runtime não precisa de conexão de dono. Devolve true só
// quando criou; se já havia admin, não toca em nada, nem na senha dele.
export const bootstrapAdmin = async ({ id, name, email, password }) => {
  const salt = randomUUID().replace(/-/g, '').slice(0, 16);
  const passwordHash = await hashPassword(salt, password);
  return withSession(pool, { role: '', userId: '' }, async client => {
    const result = await client.query('SELECT app_bootstrap_admin($1, $2, $3, $4) AS created', [id, name, email, passwordHash]);
    return result.rows[0].created === true;
  });
};

// Senha antiga em texto plano vira hash no primeiro login valido. Passa por
// app_set_credential, o mesmo caminho de escrita das senhas do PUT.
export const rehashAccount = async (account, password) => {
  if (isHashed(account.passwordHash)) return false;
  const salt = randomUUID().replace(/-/g, '').slice(0, 16);
  const passwordHash = await hashPassword(salt, password);
  await withSession(pool, { role: '', userId: '' }, client =>
    client.query('SELECT app_set_credential($1, $2, $3)', [account.userId, account.role, passwordHash]));
  return true;
};

// ------------------------------------------------------------------ sessoes
//
// Estas operações não usam withSession de propósito. A tabela de sessão não tem
// policy (a decisão e o comentário da 011 e da 012), então não existe papel para
// avaliar, e o BEGIN/set_config/COMMIT de withSession custaria três idas e voltas
// ao banco no caminho quente de toda requisição autenticada. Sem transação, um
// SELECT de sessão é uma ida só.

// O token em claro não é a chave: o banco guarda sha256 dele, e a linha é procurada
// pelo resumo. Uma leitura da base -- dump, réplica, backup, injeção em outra tabela
// -- devolve resumos, que não dá para reapresentar como token. Mesmo argumento da
// 006, que isolou o hash de senha em account_credentials.
//
// sha256 e não scrypt: o token tem 256 bits do CSPRNG e não tem dicionário, então
// não há o que forçar. O custo de um scrypt aqui (~100ms) pagaria em toda requisição
// autenticada para proteger algo que não sofre ataque de força bruta.
const tokenHash = token => createHash('sha256').update(token).digest('hex');

export const findSession = async token => {
  if (!token) return null;
  const { rows } = await pool.query(
    // A expiração é absoluta e quem decide é o relógio do banco. Traz só as três
    // colunas que o servidor usa: ler expires_at devolve timestamptz e não há ganho
    // em pagá-lo no Node.
    `SELECT role, user_id, name,
            CASE WHEN role = 'patient' THEN app_patient_access_ended(user_id) ELSE false END AS access_ended
       FROM sessions WHERE token_hash = $1 AND expires_at > now()`,
    [tokenHash(token)]
  );
  const row = rows[0];
  return row ? { role: row.role, userId: row.user_id, name: row.name, accessEnded: row.access_ended } : null;
};

// O TTL é absoluto: expires_at é gravado uma vez, no login. O TTL deslizante do
// Map reescrevia o vencimento a cada requisição, e isso viraria um UPDATE por
// request. O prazo também é calculado por now() no banco, para valer igual em
// qualquer réplica.
export const createSession = ({ token, role, userId, name, ttlMs }) =>
  pool.query(
    `INSERT INTO sessions (token_hash, role, user_id, name, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5::double precision / 1000))`,
    [tokenHash(token), role, userId, name, ttlMs]
  ).then(() => token);

export const deleteSession = token =>
  pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(token)]).then(() => undefined);

// ------------------------------------------------- bloqueio de login

// O pior caso entre as chaves (o IP e a conta). bigint volta como string no
// node-postgres, daí o Number.
export const loginLockoutRemaining = async keys => {
  const { rows } = await pool.query('SELECT app_login_lockout_ms($1::text[]) AS remaining', [keys]);
  return Number(rows[0].remaining);
};

// A contagem mora em app_record_login_failure porque precisa ser um
// read-modify-write atômico. As várias chaves vão na mesma instrução, via unnest,
// para que registrar a falha continue custando uma ida ao banco.
export const recordLoginFailure = (keys, { windowMs, lockoutMs, maxAttempts }) =>
  pool.query(
    'SELECT app_record_login_failure(k, $1, $2, $3) FROM unnest($4::text[]) AS k',
    [windowMs, lockoutMs, maxAttempts, keys]
  ).then(() => undefined);

export const clearLoginFailures = keys =>
  pool.query('DELETE FROM login_attempts WHERE key = ANY($1::text[])', [keys]).then(() => undefined);

// O que sweepLoginAttempts fazia no Map, agora em dois DELETEs indexados. As
// leituras já expiram sozinhas (o filtro de janela e de locked_until estão nas
// queries), então isto é só higiene: sem isso, sessões mortas e chaves
// esquecidas ficariam para sempre.
export const purgeExpiredAuth = windowMs =>
  pool.query(
    `WITH purged AS (DELETE FROM sessions WHERE expires_at <= now())
     DELETE FROM login_attempts
     WHERE first_attempt_at <= now() - make_interval(secs => $1::double precision / 1000)`,
    [windowMs]
  ).then(() => undefined);

// ------------------------------------------------------------------ escrita

// account_credentials nao tem SELECT para a aplicacao (nem privilegio, nem
// policy). Isso impede ate um UPDATE ... WHERE, porque citar coluna no WHERE
// exige SELECT sobre ela. A escrita passa por app_set_credential, que e
// SECURITY DEFINER, como o login ja usava app_lookup_account.
const storePassword = async (client, accountId, role, password) => {
  if (typeof password !== 'string' || !password) return;
  const passwordHash = isHashed(password)
    ? password
    : await hashPassword(randomUUID().replace(/-/g, '').slice(0, 16), password);
  await client.query('SELECT app_set_credential($1, $2, $3)', [accountId, role, passwordHash]);
};

export const insertMessage = (session, { patientId, text, sender, senderName, clientMessageId }) =>
  withSession(pool, session, async client => {
    const visible = await client.query('SELECT 1 FROM patients WHERE id = $1', [patientId]);
    if (!visible.rows.length) throw notFound();
    const messageId = typeof clientMessageId === 'string' && clientMessageId ? clientMessageId : `msg-${randomUUID()}`;
    const existing = await client.query('SELECT * FROM messages WHERE patient_id = $1 AND id = $2', [patientId, messageId]);
    if (existing.rows[0]) return existing.rows[0];
    const timestamp = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date());
    const { rows } = await client.query(
      `INSERT INTO messages (patient_id, id, position, sender, sender_name, timestamp, text, is_read)
       VALUES ($1,$2,$3,$4,$5,$6,$7,false)
       RETURNING id, sender, sender_name, timestamp, text, is_read`,
      [patientId, messageId,
        (await client.query('SELECT coalesce(max(position) + 1, 0) AS next FROM messages WHERE patient_id = $1', [patientId])).rows[0].next,
        sender, senderName, timestamp, text]
    );
    return rows[0];
  });

const patientTimestamp = date => new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo'
}).format(date);

export const insertCheckIn = (session, { patientId, checkIn, photo }) =>
  withSession(pool, session, async client => {
    const patient = await readPatient(client, patientId);
    if (!patient) throw notFound();
    // Dois envios ao mesmo tempo do mesmo paciente passam um de cada vez, senão os dois
    // veriam "ainda não fez hoje" e gravariam.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`check-in:${patientId}`]);
    const already = await client.query('SELECT 1 FROM check_ins WHERE patient_id = $1 AND id = $2', [patientId, checkIn.id]);
    if (already.rows.length) return patient;

    const now = new Date();
    const time = patientTimestamp(now);
    const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(now);
    // Um check-in por dia (no fuso de São Paulo), a menos que a equipe tenha reaberto o de hoje
    // depois do último envio. O histórico guarda todos.
    const today = await client.query('SELECT created_at FROM check_ins WHERE patient_id = $1 AND date = $2', [patientId, date]);
    if (today.rows.length && !patient.checkInReopened) {
      throw conflict('Daily check-in already done', 'O check-in de hoje já foi feito. Se precisar refazer, peça à equipe para reabri-lo.');
    }
    const dayLabel = checkIn.dayLabel || `D+${patient.postOpDay}`;

    // A UI le checkIns[0] como "hoje", entao o novo entra no inicio da lista.
    await client.query(
      `UPDATE check_ins SET position = position + 1 WHERE patient_id = $1`, [patientId]
    );
    await client.query(
      `INSERT INTO check_ins (patient_id, id, position, date, day_label, pain_level, temperature,
         mobility_score, symptoms, notes, mood, photo_uploaded, spo2, systolic, diastolic, pulse)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [patientId, checkIn.id, 0, date, dayLabel, checkIn.painLevel, checkIn.temperature,
        checkIn.mobilityScore ?? 'repouso_absoluto', checkIn.symptoms ?? [], checkIn.notes ?? '',
        checkIn.mood ?? 'bem', Boolean(photo?.imageUrl), checkIn.spo2 ?? null,
        checkIn.systolic ?? null, checkIn.diastolic ?? null, checkIn.pulse ?? null]
    );
    await client.query(
      `UPDATE patients SET current_pain = $1, current_temp = $2, last_check_in_time = $3, status = $4,
         current_spo2 = coalesce($6, current_spo2),
         blood_pressure = coalesce($7, blood_pressure), heart_rate = coalesce($8, heart_rate)
       WHERE id = $5`,
      [checkIn.painLevel, checkIn.temperature, `Hoje às ${time}`,
        severityFor({
          painLevel: checkIn.painLevel, temperature: checkIn.temperature, spo2: checkIn.spo2 ?? null,
          systolic: checkIn.systolic ?? null, diastolic: checkIn.diastolic ?? null
        }), patientId,
        checkIn.spo2 ?? null,
        checkIn.systolic == null ? null : `${checkIn.systolic}/${checkIn.diastolic} mmHg`,
        checkIn.pulse ?? null]
    );
    await appendTimeline(client, patientId, {
      id: `tl-${checkIn.id}`,
      date: `${date} ${time}`,
      dayLabel,
      title: `Check-in Diário (${dayLabel})`,
      description: `Dor ${checkIn.painLevel}/10, Temp ${checkIn.temperature}°C${checkIn.spo2 == null ? '' : `, Sat ${checkIn.spo2}%`}${checkIn.systolic == null ? '' : `, PA ${checkIn.systolic}/${checkIn.diastolic}`}. ${checkIn.notes ?? ''}`.trim(),
      author: `${patient.name} (Paciente)`,
      type: 'checkin'
    });

    if (photo?.imageUrl) {
      const photoId = photo.id || `wp-${checkIn.id}`;
      await client.query('UPDATE wound_photos SET position = position + 1 WHERE patient_id = $1', [patientId]);
      const { image, mime, url } = photoImage(photo.imageUrl);
      await client.query(
        `INSERT INTO wound_photos (patient_id, id, position, date, day_label, image, image_mime,
           image_source_url, patient_notes, review_status, review_feedback, reviewed_by, reviewed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pendente','','','')
         ON CONFLICT (patient_id, id) DO NOTHING`,
        [patientId, photoId, 0, date, dayLabel, image, mime, url, photo.patientNotes ?? '']
      );
      await client.query('UPDATE patients SET wound_review_pending = true WHERE id = $1', [patientId]);
      await appendTimeline(client, patientId, {
        id: `tl-${photoId}`,
        date: `${date} ${time}`,
        dayLabel,
        title: 'Nova Foto da Ferida Cirúrgica Enviada',
        description: photo.patientNotes || 'Registro fotográfico enviado para avaliação.',
        author: `${patient.name} (Paciente)`,
        type: 'curativo'
      });
    }
    return readPatient(client, patientId);
  });

// A timeline e lida na ordem em que os eventos aconteceram, entao o novo entra
// no fim, diferente de check_ins e wound_photos.
const appendTimeline = async (client, patientId, event) => {
  const position = (await client.query(
    'SELECT coalesce(max(position) + 1, 0) AS next FROM timeline_events WHERE patient_id = $1', [patientId]
  )).rows[0].next;
  await client.query(
    `INSERT INTO timeline_events (patient_id, id, position, date, day_label, title, description, author, type)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (patient_id, id) DO NOTHING`,
    [patientId, event.id, position, event.date, event.dayLabel, event.title, event.description, event.author, event.type]
  );
};

export const toggleMedicationTaken = (session, { patientId, medicationId, time }) =>
  withSession(pool, session, async client => {
    const patient = await readPatient(client, patientId);
    if (!patient) throw notFound();
    const medication = patient.medications.find(item => item.id === medicationId);
    if (!medication || !medication.times.includes(time)) return patient;
    // Marca a dose de hoje, ou desfaz a de hoje. Uma marca de outro dia não conta como tomada:
    // clicar nela marca a de hoje, em vez de "desmarcar" algo que não está em vigor.
    const today = brToday();
    await client.query(
      `INSERT INTO medication_doses (patient_id, medication_id, time, taken, taken_on) VALUES ($1,$2,$3,true,$4)
       ON CONFLICT (patient_id, medication_id, time) DO UPDATE
         SET taken = NOT coalesce(medication_doses.taken AND medication_doses.taken_on = $4, false), taken_on = $4`,
      [patientId, medicationId, time, today]
    );
    const updated = medicationAdherence((await readPatient(client, patientId)).medications);
    await client.query('UPDATE patients SET medication_adherence_percent = $1 WHERE id = $2', [updated, patientId]);
    return readPatient(client, patientId);
  });

// ------------------------------------------------- acoes que so a equipe faz
//
// Cada uma decide no servidor o que o cliente não pode decidir: autor, revisor, data
// e id vêm da sessão e do relógio do servidor, e o corpo só traz a intenção.

// Nota clínica. `clientId` é a chave de idempotência: repetir a chamada com o mesmo
// valor devolve a nota que já existe em vez de criar outra.
export const addClinicalNote = (session, { patientId, text, clientId }) =>
  withSession(pool, session, async client => {
    if (session.role === 'patient') throw denied();
    const visible = await client.query('SELECT 1 FROM patients WHERE id = $1', [patientId]);
    if (!visible.rows.length) throw notFound();

    const id = clientId ?? `cn-${randomUUID()}`;
    const { date, time } = brDateTime();
    // ON CONFLICT DO NOTHING: duas chamadas simultâneas com o mesmo clientId não
    // quebram na chave primária, a segunda só não insere e cai na leitura abaixo.
    const inserted = await client.query(
      `INSERT INTO clinical_notes (patient_id, id, position, author, date, text)
       VALUES ($1, $2, (SELECT coalesce(min(position), 1) - 1 FROM clinical_notes WHERE patient_id = $1), $3, $4, $5)
       ON CONFLICT (patient_id, id) DO NOTHING
       RETURNING id, author, date, text`,
      [patientId, id, session.name, `${date} ${time}`, text]
    );
    if (inserted.rows[0]) return { note: inserted.rows[0], created: true };
    const existing = await client.query(
      'SELECT id, author, date, text FROM clinical_notes WHERE patient_id = $1 AND id = $2', [patientId, id]
    );
    return { note: existing.rows[0], created: false };
  });

const photoNotFound = () => Object.assign(new Error('Photo not found'), { statusCode: 404, publicMessage: 'Photo not found' });

// Avaliação de uma foto da ferida. O revisor é o usuário da sessão, a hora é a do
// servidor, e o evento da linha do tempo e a marca de "revisão pendente" do paciente
// são consequências da avaliação, registradas na mesma transação.
export const reviewWoundPhoto = (session, { patientId, photoId, status, feedback }) =>
  withSession(pool, session, async client => {
    if (session.role === 'patient') throw denied();
    const patient = await client.query('SELECT post_op_day FROM patients WHERE id = $1', [patientId]);
    if (!patient.rows.length) throw notFound();
    const photo = await client.query('SELECT 1 FROM wound_photos WHERE patient_id = $1 AND id = $2', [patientId, photoId]);
    if (!photo.rows.length) throw photoNotFound();

    const { date, time } = brDateTime();
    const reviewedAt = `${date} às ${time}`;
    await client.query(
      `UPDATE wound_photos
          SET review_status = $3, review_feedback = $4, reviewed_by = $5, reviewed_at = $6
        WHERE patient_id = $1 AND id = $2`,
      [patientId, photoId, status, feedback, session.name, reviewedAt]
    );

    const timelineEventId = `tl-${randomUUID()}`;
    await appendTimeline(client, patientId, {
      id: timelineEventId,
      date: `${date} ${time}`,
      dayLabel: `D+${patient.rows[0].post_op_day}`,
      title: reviewTimelineTitle(status),
      description: feedback,
      author: session.name,
      type: 'curativo'
    });

    // Mesma regra do front (isRealWoundPhoto): foto de demonstração, que só tem URL do
    // unsplash, não conta como pendente.
    const pending = (await client.query(
      `SELECT EXISTS (
         SELECT 1 FROM wound_photos
          WHERE patient_id = $1 AND review_status = 'pendente'
            AND coalesce(image_source_url, '') NOT LIKE '%images.unsplash.com%') AS pending`,
      [patientId]
    )).rows[0].pending;
    await client.query('UPDATE patients SET wound_review_pending = $2 WHERE id = $1', [patientId, pending]);

    return {
      photo: { id: photoId, reviewStatus: status, reviewFeedback: feedback, reviewedBy: session.name, reviewedAt },
      timelineEventId,
      woundReviewPending: pending
    };
  });

// ---------------------------------------- medicacoes e instrucoes (fase 2, area 2)
//
// Criar, editar e apagar por chamadas proprias. Editar e apagar exigem a versao que o
// cliente leu (If-Match): a escrita so acontece se a versao ainda e a mesma, e isso e
// decidido pelo proprio UPDATE/DELETE (`... AND version = $n`), de forma atomica; duas
// edicoes concorrentes sobre a mesma versao nao passam as duas.

const notFoundOf = what => Object.assign(new Error(`${what} not found`), { statusCode: 404, publicMessage: `${what} not found` });
const versionConflict = current => Object.assign(new Error('Version conflict'), {
  statusCode: 409,
  current,
  publicMessage: 'Outra pessoa alterou este item. Recarregue e tente de novo.'
});

const requireStaffWithAccess = async (client, session, patientId) => {
  if (session.role === 'patient') throw denied();
  const visible = await client.query('SELECT 1 FROM patients WHERE id = $1', [patientId]);
  if (!visible.rows.length) throw notFound();
};

const readMedication = async (client, patientId, medicationId) => {
  const rows = await client.query('SELECT * FROM medications WHERE patient_id = $1 AND id = $2', [patientId, medicationId]);
  if (!rows.rows[0]) return null;
  const times = await client.query('SELECT * FROM medication_times WHERE patient_id = $1 AND medication_id = $2', [patientId, medicationId]);
  const doses = await client.query('SELECT * FROM medication_doses WHERE patient_id = $1 AND medication_id = $2', [patientId, medicationId]);
  return readMedications(rows.rows, times.rows, doses.rows)[0];
};

// A aderencia do paciente depende das medicacoes e das doses: recalcula ao criar e ao apagar.
const refreshAdherence = async (client, patientId) => {
  const medications = await client.query('SELECT * FROM medications WHERE patient_id = $1', [patientId]);
  const times = await client.query('SELECT * FROM medication_times WHERE patient_id = $1', [patientId]);
  const doses = await client.query('SELECT * FROM medication_doses WHERE patient_id = $1', [patientId]);
  const percent = medicationAdherence(readMedications(medications.rows, times.rows, doses.rows));
  await client.query('UPDATE patients SET medication_adherence_percent = $2 WHERE id = $1', [patientId, percent]);
};

const MEDICATION_COLUMNS = { name: 'name', dose: 'dose', frequency: 'frequency', purpose: 'purpose', instructions: 'instructions' };

export const createMedication = (session, { patientId, values, clientId }) =>
  withSession(pool, session, async client => {
    await requireStaffWithAccess(client, session, patientId);
    await skipTimesSync(client);
    const id = clientId ?? `med-${randomUUID()}`;
    const inserted = await client.query(
      `INSERT INTO medications (patient_id, id, position, name, dose, frequency, purpose, instructions, times_signature)
       VALUES ($1, $2, (SELECT coalesce(max(position) + 1, 0) FROM medications WHERE patient_id = $1), $3, $4, $5, $6, $7, $8)
       ON CONFLICT (patient_id, id) DO NOTHING
       RETURNING id`,
      [patientId, id, values.name, values.dose, values.frequency, values.purpose, values.instructions, values.times.join(',')]
    );
    if (!inserted.rows[0]) return { medication: await readMedication(client, patientId, id), created: false };
    for (const [index, time] of values.times.entries()) {
      await client.query(
        'INSERT INTO medication_times (patient_id, medication_id, time, position) VALUES ($1, $2, $3, $4)',
        [patientId, id, time, index]
      );
      await client.query(
        'INSERT INTO medication_doses (patient_id, medication_id, time, taken) VALUES ($1, $2, $3, false)',
        [patientId, id, time]
      );
    }
    await refreshAdherence(client, patientId);
    return { medication: await readMedication(client, patientId, id), created: true };
  });

export const updateMedication = (session, { patientId, medicationId, values, version }) =>
  withSession(pool, session, async client => {
    await requireStaffWithAccess(client, session, patientId);
    await skipTimesSync(client);
    const before = await readMedication(client, patientId, medicationId);
    if (!before) throw notFoundOf('Medication');

    const assignments = [];
    const params = [patientId, medicationId, version];
    for (const [field, column] of Object.entries(MEDICATION_COLUMNS)) {
      if (field in values) {
        params.push(values[field]);
        assignments.push(`${column} = $${params.length}`);
      }
    }
    if (values.times) {
      params.push(values.times.join(','));
      assignments.push(`times_signature = $${params.length}`);
    }
    // Sem campo nenhum a mudar ainda confere a versao: o UPDATE de `name = name` nao
    // altera o conteudo (a versao nao sobe) mas falha se a versao nao for a esperada.
    const updated = await client.query(
      `UPDATE medications SET ${assignments.length ? assignments.join(', ') : 'name = name'}
        WHERE patient_id = $1 AND id = $2 AND version = $3
        RETURNING id`,
      params
    );
    if (!updated.rows[0]) throw versionConflict(await readMedication(client, patientId, medicationId));

    if (values.times) {
      const keep = new Set(values.times);
      for (const time of before.times) {
        if (keep.has(time)) continue;
        await client.query('DELETE FROM medication_times WHERE patient_id = $1 AND medication_id = $2 AND time = $3', [patientId, medicationId, time]);
        await client.query('DELETE FROM medication_doses WHERE patient_id = $1 AND medication_id = $2 AND time = $3', [patientId, medicationId, time]);
      }
      for (const [index, time] of values.times.entries()) {
        await client.query(
          `INSERT INTO medication_times (patient_id, medication_id, time, position) VALUES ($1, $2, $3, $4)
           ON CONFLICT (patient_id, medication_id, time) DO UPDATE SET position = EXCLUDED.position`,
          [patientId, medicationId, time, index]
        );
        // Dose ja existente (tomada ou nao) fica como esta; horario novo nasce nao tomado.
        await client.query(
          `INSERT INTO medication_doses (patient_id, medication_id, time, taken) VALUES ($1, $2, $3, false)
           ON CONFLICT (patient_id, medication_id, time) DO NOTHING`,
          [patientId, medicationId, time]
        );
      }
      await refreshAdherence(client, patientId);
    }
    const medication = await readMedication(client, patientId, medicationId);
    return { medication, changed: medication.version !== version };
  });

export const deleteMedication = (session, { patientId, medicationId, version }) =>
  withSession(pool, session, async client => {
    await requireStaffWithAccess(client, session, patientId);
    const removed = await client.query(
      'DELETE FROM medications WHERE patient_id = $1 AND id = $2 AND version = $3 RETURNING id',
      [patientId, medicationId, version]
    );
    if (!removed.rows[0]) {
      const current = await readMedication(client, patientId, medicationId);
      if (!current) throw notFoundOf('Medication');
      throw versionConflict(current);
    }
    await refreshAdherence(client, patientId);
    return { id: medicationId };
  });

const instructionOf = row => row && ({
  id: row.id,
  category: row.category,
  title: row.title,
  content: row.content,
  iconName: row.icon_name,
  important: row.important,
  version: row.version
});

const readInstruction = async (client, patientId, instructionId) => {
  const { rows } = await client.query('SELECT * FROM instructions WHERE patient_id = $1 AND id = $2', [patientId, instructionId]);
  return instructionOf(rows[0]);
};

const INSTRUCTION_COLUMNS = { category: 'category', title: 'title', content: 'content', iconName: 'icon_name', important: 'important' };

export const createInstruction = (session, { patientId, values, clientId }) =>
  withSession(pool, session, async client => {
    await requireStaffWithAccess(client, session, patientId);
    const id = clientId ?? `inst-${randomUUID()}`;
    const inserted = await client.query(
      `INSERT INTO instructions (patient_id, id, position, category, title, content, icon_name, important)
       VALUES ($1, $2, (SELECT coalesce(max(position) + 1, 0) FROM instructions WHERE patient_id = $1), $3, $4, $5, $6, $7)
       ON CONFLICT (patient_id, id) DO NOTHING
       RETURNING id`,
      [patientId, id, values.category, values.title, values.content, values.iconName ?? values.category, values.important]
    );
    return { instruction: await readInstruction(client, patientId, id), created: Boolean(inserted.rows[0]) };
  });

export const updateInstruction = (session, { patientId, instructionId, values, version }) =>
  withSession(pool, session, async client => {
    await requireStaffWithAccess(client, session, patientId);
    if (!(await readInstruction(client, patientId, instructionId))) throw notFoundOf('Instruction');

    const assignments = [];
    const params = [patientId, instructionId, version];
    for (const [field, column] of Object.entries(INSTRUCTION_COLUMNS)) {
      if (field in values) {
        params.push(values[field]);
        assignments.push(`${column} = $${params.length}`);
      }
    }
    const updated = await client.query(
      `UPDATE instructions SET ${assignments.length ? assignments.join(', ') : 'title = title'}
        WHERE patient_id = $1 AND id = $2 AND version = $3
        RETURNING id`,
      params
    );
    if (!updated.rows[0]) throw versionConflict(await readInstruction(client, patientId, instructionId));
    const instruction = await readInstruction(client, patientId, instructionId);
    return { instruction, changed: instruction.version !== version };
  });

export const deleteInstruction = (session, { patientId, instructionId, version }) =>
  withSession(pool, session, async client => {
    await requireStaffWithAccess(client, session, patientId);
    const removed = await client.query(
      'DELETE FROM instructions WHERE patient_id = $1 AND id = $2 AND version = $3 RETURNING id',
      [patientId, instructionId, version]
    );
    if (!removed.rows[0]) {
      const current = await readInstruction(client, patientId, instructionId);
      if (!current) throw notFoundOf('Instruction');
      throw versionConflict(current);
    }
    return { id: instructionId };
  });

// ------------------------------------------- cadastro de paciente (fase 2, area 3b)
//
// Criar, editar e apagar o cadastro por chamadas proprias. O servidor decide id, versao,
// status, sinais e dia de pos-operatorio; o corpo so traz os campos do cadastro. A senha
// e a equipe tem chamadas separadas.

const conflict = (message, publicMessage) => Object.assign(new Error(message), { statusCode: 409, publicMessage });

// Violacao de unicidade vira 409 com a mensagem certa; o resto segue como erro.
const rethrowPatientError = error => {
  if (error?.code === '23505') {
    if (error.constraint === 'admins_username_key') throw conflict('Username already registered', 'Usuário já cadastrado');
    if (error.constraint === 'patients_username_key') throw conflict('Username already registered', 'Usuário já cadastrado');
    throw /email/i.test(`${error.constraint ?? ''} ${error.detail ?? ''}`)
      ? conflict('Email already registered', 'E-mail já cadastrado')
      : conflict('Patient id already used', 'Identificador já usado');
  }
  if (error?.code === '23503') throw notFoundOf('Professional');
  throw error;
};

const assertPatientUsernameFree = async (client, username, patientId) => {
  if (!username) return;
  const { rows } = await client.query('SELECT app_username_taken($1, $2) AS taken', [username, patientId]);
  if (rows[0].taken) throw conflict('Username already registered', 'Este nome de usuário já está em uso');
};

const staffOrThrow = session => {
  if (session.role === 'patient') throw denied();
};

// Consultado no login, depois de a senha conferir.
export const patientAccessEnded = async patientId =>
  (await pool.query('SELECT app_patient_access_ended($1) AS ended', [patientId])).rows[0].ended;

export const createPatient = (session, { values, password, clientId, professionalIds = [], accessDays = null }) =>
  withSession(pool, session, async client => {
    staffOrThrow(session);
    const id = clientId ?? `pat-${randomUUID()}`;
    const existing = await client.query('SELECT 1 FROM patients WHERE id = $1', [id]);
    if (existing.rows.length) return { patient: await readPatient(client, id), created: false };
    await assertPatientUsernameFree(client, values.username, id);

    try {
      await client.query(
        `INSERT INTO patients (
           id, name, age, gender, avatar, email, phone, cpf, procedure, surgery_date, discharge_date, hospital,
           anesthesia_type, allergies, status, post_op_day, last_check_in_time, current_pain, current_temp,
           blood_pressure, heart_rate, wound_review_pending, medication_adherence_percent,
           emergency_contact_name, emergency_contact_phone, emergency_contact_relationship, position, surgeon_label, username, surgeon_name, surgeon_phone)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'Não informado','{}','estavel',$13,'Aguardando primeiro check-in',0,36.5,
                 'Não informado',0,false,100,'Não informado','','',
                 (SELECT coalesce(max(position) + 1, 0) FROM patients),'',$14,$15,$16)`,
        [id, values.name, values.age, values.gender, values.avatar || defaultAvatar(values.name), values.email, values.phone,
          values.cpf, values.procedure, values.surgeryDate, values.dischargeDate, values.hospital, postOpDay(values.surgeryDate), values.username,
          values.surgeonName, values.surgeonPhone]
      );
      await storePassword(client, id, 'patient', password);
      // Depois do INSERT: o profissional ja esta na equipe e alcanca a linha.
      if (accessDays !== null) {
        await client.query('UPDATE patients SET access_until = $2 WHERE id = $1', [id, accessUntil(accessDays, brToday())]);
      }
      // Profissional: o gatilho app_join_team_on_create ja o colocou na equipe. Admin: a equipe
      // que ele informou, em ordem (o primeiro e o cirurgiao); sem lista, o paciente fica sem equipe.
      for (const [index, professionalId] of professionalIds.entries()) {
        await client.query(
          'INSERT INTO patient_care_team (patient_id, professional_id, role, position) VALUES ($1, $2, $3, $4)',
          [id, professionalId, index === 0 ? 'cirurgiao' : 'equipe', index]
        );
      }
    } catch (error) {
      rethrowPatientError(error);
    }
    return { patient: await readPatient(client, id), created: true };
  });

const PATIENT_FIELD_COLUMNS = {
  username: 'username', name: 'name', surgeonName: 'surgeon_name', surgeonPhone: 'surgeon_phone', email: 'email', age: 'age', gender: 'gender', phone: 'phone', cpf: 'cpf', procedure: 'procedure',
  hospital: 'hospital', surgeryDate: 'surgery_date', dischargeDate: 'discharge_date', avatar: 'avatar'
};

export const updatePatient = (session, { patientId, values, version }) =>
  withSession(pool, session, async client => {
    staffOrThrow(session);
    const current = await client.query('SELECT name, username FROM patients WHERE id = $1', [patientId]);
    if (!current.rows[0]) throw notFound();

    if (values.username !== current.rows[0].username) await assertPatientUsernameFree(client, values.username, patientId);

    const assignments = [];
    const params = [patientId, version];
    const set = (column, value) => {
      params.push(value);
      assignments.push(`${column} = $${params.length}`);
    };
    for (const [field, column] of Object.entries(PATIENT_FIELD_COLUMNS)) {
      if (!(field in values)) continue;
      // Avatar vazio volta ao padrao, que depende do nome (o novo, se vier junto).
      set(column, field === 'avatar' && values.avatar === '' ? defaultAvatar(values.name ?? current.rows[0].name) : values[field]);
    }
    if ('surgeryDate' in values) set('post_op_day', postOpDay(values.surgeryDate));

    try {
      const updated = await client.query(
        `UPDATE patients SET ${assignments.length ? assignments.join(', ') : 'name = name'}
          WHERE id = $1 AND version = $2
          RETURNING id`,
        params
      );
      if (!updated.rows[0]) throw versionConflict(await readPatient(client, patientId));
    } catch (error) {
      if (error.statusCode) throw error;
      rethrowPatientError(error);
    }
    const patient = await readPatient(client, patientId);
    return { patient, changed: patient.version !== version };
  });

export const deletePatient = (session, { patientId, version }) =>
  withSession(pool, session, async client => {
    staffOrThrow(session);
    const removed = await client.query('DELETE FROM patients WHERE id = $1 AND version = $2 RETURNING id', [patientId, version]);
    if (!removed.rows[0]) {
      const current = await readPatient(client, patientId);
      if (!current) throw notFound();
      throw versionConflict(current);
    }
    await dropSessions(client, 'patient', patientId);
    return { id: patientId };
  });

export const setPatientPassword = (session, { patientId, password }) =>
  withSession(pool, session, async client => {
    staffOrThrow(session);
    const visible = await client.query('SELECT 1 FROM patients WHERE id = $1', [patientId]);
    if (!visible.rows.length) throw notFound();
    await storePassword(client, patientId, 'patient', password);
    // Quem estava logado com a senha antiga sai: trocar a senha encerra as sessoes do paciente.
    await client.query("DELETE FROM sessions WHERE role = 'patient' AND user_id = $1", [patientId]);
    return { id: patientId };
  });

// Renovar (conta de hoje), tirar o prazo (days null) ou encerrar agora (ultimo dia = ontem).
export const setPatientAccess = (session, { patientId, days, ended }) =>
  withSession(pool, session, async client => {
    staffOrThrow(session);
    const until = ended ? dayBefore(brToday()) : accessUntil(days, brToday());
    const updated = await client.query('UPDATE patients SET access_until = $2 WHERE id = $1 RETURNING id', [patientId, until]);
    if (!updated.rows[0]) throw notFound();
    return { id: patientId, accessUntil: until };
  });

// Entrada com senha de um paciente, para o relatorio do admin.
export const recordPatientLogin = patientId => pool.query('SELECT app_record_patient_login($1)', [patientId]);

// Relatorio de acessos: so o admin, e so dados de uso (nada clinico). days limita a contagem
// (null = tudo); o ultimo acesso e os totais consideram o historico inteiro.
export const patientAccessReport = (session, { days }) =>
  withSession(pool, session, async client => {
    adminOrThrow(session);
    const today = brToday();
    const since = days === null ? '' : dayAfter(today, 1 - days);
    const { rows } = await client.query(
      `SELECT p.id, p.name, p.registered_on, p.access_until, max(l.logged_at) AS last_access,
              count(l.id) FILTER (WHERE $1 = '' OR to_char(l.logged_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') >= $1)::int AS access_count
         FROM patients p LEFT JOIN patient_logins l ON l.patient_id = p.id
        GROUP BY p.id
        ORDER BY max(l.logged_at) DESC NULLS LAST, p.name`,
      [since]
    );
    const counts = await client.query(
      `SELECT to_char(logged_at AT TIME ZONE 'America/Sao_Paulo', $2) AS key, count(*)::int AS count
         FROM patient_logins
        WHERE $1 = '' OR to_char(logged_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') >= $1
        GROUP BY 1`,
      [since, days === null ? 'YYYY-MM' : 'YYYY-MM-DD']
    );
    const soon = dayAfter(today, 2);
    const ended = rows.filter(row => accessEnded(row.access_until, today)).length;
    return {
      series: accessSeries(counts.rows, { days, today }),
      totals: {
        registered: rows.length,
        active: rows.length - ended,
        ended,
        endingSoon: rows.filter(row => row.access_until && !accessEnded(row.access_until, today) && row.access_until <= soon).length
      },
      patients: rows.map(row => ({
        id: row.id, name: row.name, registeredOn: row.registered_on, accessUntil: row.access_until,
        lastAccess: row.last_access ? row.last_access.toISOString() : '', accessCount: row.access_count
      }))
    };
  });

// So o admin define a equipe. A lista substitui a atual; o primeiro e o cirurgiao e os demais
// sao equipe. Lista vazia deixa o paciente sem equipe (so o admin o ve).
export const setCareTeam = (session, { patientId, professionalIds }) =>
  withSession(pool, session, async client => {
    if (session.role !== 'admin') throw denied();
    const patient = await client.query('SELECT 1 FROM patients WHERE id = $1', [patientId]);
    if (!patient.rows.length) throw notFound();
    if (professionalIds.length) {
      const found = await client.query('SELECT id FROM professionals WHERE id = ANY($1::text[])', [professionalIds]);
      if (found.rows.length !== professionalIds.length) throw notFoundOf('Professional');
    }
    await client.query('DELETE FROM patient_care_team WHERE patient_id = $1', [patientId]);
    for (const [index, professionalId] of professionalIds.entries()) {
      await client.query(
        'INSERT INTO patient_care_team (patient_id, professional_id, role, position) VALUES ($1, $2, $3, $4)',
        [patientId, professionalId, index === 0 ? 'cirurgiao' : 'equipe', index]
      );
    }
    return { careTeam: professionalIds.map((professionalId, index) => ({ professionalId, role: index === 0 ? 'cirurgiao' : 'equipe' })) };
  });

// -------------------------------- profissionais, administradores e status (areas 4 e 5)
//
// Cadastro de profissionais e administradores por chamadas proprias, so para o admin, com
// a mesma versao (If-Match) das demais entidades. Apagar uma conta tambem encerra as
// sessoes dela. O status do paciente tem chamada propria, sem versao: dois lados o
// escrevem (a equipe e o recalculo do check-in) e vale o ultimo.

const adminOrThrow = session => {
  if (session.role !== 'admin') throw denied();
};

const dropSessions = (client, role, userId) =>
  client.query('DELETE FROM sessions WHERE role = $1 AND user_id = $2', [role, userId]);

// Estrutura comum a profissional e administrador: so muda a tabela, as colunas e o papel.
const people = {
  professional: {
    table: 'professionals', role: 'professional', label: 'Professional', of: professionalOf, prefix: 'prof',
    columns: { name: 'name', email: 'email', role: 'job_title', crmCoren: 'crm_coren', specialty: 'specialty', avatar: 'avatar' }
  },
  admin: {
    table: 'admins', role: 'admin', label: 'Administrator', of: adminOf, prefix: 'adm',
    columns: { name: 'name', username: 'username', email: 'email', isSuper: 'is_super', avatar: 'avatar' }
  }
};

// Super admin: so ele cria e apaga administradores e muda o `is_super`. Um admin comum edita
// so a propria conta (nome, e-mail e senha). O lock serializa as mudancas, para que duas
// ao mesmo tempo nao deixem o sistema sem nenhum super admin.
const lockAdmins = client => client.query("SELECT pg_advisory_xact_lock(hashtext('vivace-admins'))");

const callerIsSuper = async (client, session) => {
  const { rows } = await client.query('SELECT is_super FROM admins WHERE id = $1', [session.userId]);
  return rows[0]?.is_super === true;
};

const otherSuperAdmins = async (client, id) =>
  (await client.query('SELECT count(*)::int AS total FROM admins WHERE is_super AND id <> $1', [id])).rows[0].total;

// O login procura o administrador primeiro. Um usuario igual ao que um profissional ou paciente
// digita (nome, e-mail ou comeco do e-mail) deixaria essa pessoa sem conseguir entrar.
const assertUsernameFree = async (client, username) => {
  if (username === undefined) return;
  const { rows } = await client.query(
    `SELECT 1 FROM professionals WHERE app_normalize(name) = $1 OR starts_with(app_normalize(email), $1 || '@')
      UNION ALL
     SELECT 1 FROM patients WHERE username = $1 OR app_normalize(name) = $1 OR starts_with(app_normalize(email), $1)
      LIMIT 1`,
    [username]
  );
  if (rows.length) throw conflict('Username shadows another login', 'Este usuário já é usado no login de um paciente ou profissional');
};

const readPerson = async (client, kind, id) => {
  const { rows } = await client.query(`SELECT * FROM ${people[kind].table} WHERE id = $1`, [id]);
  return rows[0] ? people[kind].of(rows[0]) : null;
};

const createPerson = (kind, session, { values, password, clientId }) =>
  withSession(pool, session, async client => {
    adminOrThrow(session);
    if (kind === 'admin' && !(await callerIsSuper(client, session))) throw denied();
    const config = people[kind];
    const id = clientId ?? `${config.prefix}-${randomUUID()}`;
    const existing = await readPerson(client, kind, id);
    if (existing) return { [kind]: existing, created: false };
    if (kind === 'admin') await assertUsernameFree(client, values.username);
    try {
      if (kind === 'professional') {
        await client.query(
          `INSERT INTO professionals (id, name, job_title, crm_coren, avatar, email, specialty, position)
           VALUES ($1, $2, $3, $4, $5, $6, $7, (SELECT coalesce(max(position) + 1, 0) FROM professionals))`,
          [id, values.name, values.role, values.crmCoren, values.avatar || defaultAvatar(values.name), values.email, values.specialty]
        );
      } else {
        await client.query(
          'INSERT INTO admins (id, name, email, position, is_super, avatar, username) VALUES ($1, $2, $3, (SELECT coalesce(max(position) + 1, 0) FROM admins), $4, $5, $6)',
          [id, values.name, values.email, values.isSuper === true, values.avatar ?? '', values.username]
        );
      }
      await storePassword(client, id, config.role, password);
    } catch (error) {
      rethrowPatientError(error);
    }
    return { [kind]: await readPerson(client, kind, id), created: true };
  });

const updatePerson = (kind, session, { id, values, version }) =>
  withSession(pool, session, async client => {
    adminOrThrow(session);
    if (kind === 'admin') {
      await lockAdmins(client);
      const isSuper = await callerIsSuper(client, session);
      if (!isSuper && (id !== session.userId || 'isSuper' in values)) throw denied();
    }
    const config = people[kind];
    const before = await readPerson(client, kind, id);
    if (!before) throw notFoundOf(config.label);
    if (kind === 'admin' && before.isSuper && values.isSuper === false && await otherSuperAdmins(client, id) === 0) {
      throw conflict('Last super administrator', 'Não é possível retirar o último superadministrador');
    }
    // So quando o usuario muda: uma colisao que surgiu depois nao pode travar outras edicoes.
    if (kind === 'admin' && values.username !== before.username) await assertUsernameFree(client, values.username);
    const assignments = [];
    const params = [id, version];
    for (const [field, column] of Object.entries(config.columns)) {
      if (!(field in values)) continue;
      params.push(kind === 'professional' && field === 'avatar' && values.avatar === '' ? defaultAvatar(values.name ?? before.name) : values[field]);
      assignments.push(`${column} = $${params.length}`);
    }
    try {
      const updated = await client.query(
        `UPDATE ${config.table} SET ${assignments.length ? assignments.join(', ') : 'name = name'}
          WHERE id = $1 AND version = $2 RETURNING id`,
        params
      );
      if (!updated.rows[0]) throw versionConflict(await readPerson(client, kind, id));
    } catch (error) {
      if (error.statusCode) throw error;
      rethrowPatientError(error);
    }
    const item = await readPerson(client, kind, id);
    return { [kind]: item, changed: item.version !== version };
  });

const setPersonPassword = (kind, session, { id, password }) =>
  withSession(pool, session, async client => {
    adminOrThrow(session);
    if (kind === 'admin' && id !== session.userId && !(await callerIsSuper(client, session))) throw denied();
    if (!(await readPerson(client, kind, id))) throw notFoundOf(people[kind].label);
    await storePassword(client, id, people[kind].role, password);
    await dropSessions(client, people[kind].role, id);
    return { id };
  });

export const createProfessional = (session, input) => createPerson('professional', session, input);
export const updateProfessional = (session, input) => updatePerson('professional', session, input);
export const setProfessionalPassword = (session, input) => setPersonPassword('professional', session, input);
export const createAdmin = (session, input) => createPerson('admin', session, input);
export const updateAdmin = (session, input) => updatePerson('admin', session, input);
export const setAdminPassword = (session, input) => setPersonPassword('admin', session, input);

// Apagar um profissional leva a equipe dele junto (cascata); os pacientes em que ele era o
// unico membro ficam sem equipe e so o admin os ve. A lista volta na resposta, para o admin
// saber a quem atribuir uma equipe.
export const deleteProfessional = (session, { id, version }) =>
  withSession(pool, session, async client => {
    adminOrThrow(session);
    const orphaned = await client.query(
      `SELECT t.patient_id FROM patient_care_team t
        WHERE t.professional_id = $1
          AND NOT EXISTS (SELECT 1 FROM patient_care_team o WHERE o.patient_id = t.patient_id AND o.professional_id <> $1)
        ORDER BY t.patient_id`,
      [id]
    );
    const removed = await client.query('DELETE FROM professionals WHERE id = $1 AND version = $2 RETURNING id', [id, version]);
    if (!removed.rows[0]) {
      const current = await readPerson(client, 'professional', id);
      if (!current) throw notFoundOf('Professional');
      throw versionConflict(current);
    }
    await dropSessions(client, 'professional', id);
    return { id, patientsWithoutTeam: orphaned.rows.map(row => row.patient_id) };
  });

// Nunca apaga o ultimo administrador. O lock serializa duas exclusoes simultaneas: sem ele,
// cada uma veria dois administradores e as duas passariam, deixando zero.
export const deleteAdmin = (session, { id, version }) =>
  withSession(pool, session, async client => {
    adminOrThrow(session);
    await lockAdmins(client);
    if (!(await callerIsSuper(client, session))) throw denied();
    const current = await readPerson(client, 'admin', id);
    if (!current) throw notFoundOf('Administrator');
    if (current.version !== version) throw versionConflict(current);
    if (current.isSuper && await otherSuperAdmins(client, id) === 0) {
      throw conflict('Last super administrator', 'Não é possível apagar o último superadministrador');
    }
    const total = (await client.query('SELECT count(*)::int AS total FROM admins')).rows[0].total;
    if (total <= 1) throw conflict('Last administrator', 'Não é possível apagar o último administrador');
    await client.query('DELETE FROM admins WHERE id = $1', [id]);
    await dropSessions(client, 'admin', id);
    return { id };
  });

// A equipe libera mais um check-in hoje. Nada é apagado: o envio anterior fica no histórico.
export const reopenCheckIn = (session, { patientId }) =>
  withSession(pool, session, async client => {
    staffOrThrow(session);
    const patient = await client.query('SELECT post_op_day FROM patients WHERE id = $1', [patientId]);
    if (!patient.rows.length) throw notFound();
    await client.query('UPDATE patients SET check_in_reopened_at = now() WHERE id = $1', [patientId]);
    const { date, time } = brDateTime();
    await appendTimeline(client, patientId, {
      id: `tl-${randomUUID()}`,
      date: `${date} ${time}`,
      dayLabel: `D+${patient.rows[0].post_op_day}`,
      title: 'Check-in reaberto',
      description: `${session.name} liberou um novo check-in para hoje.`,
      author: session.name,
      type: 'checkin'
    });
    return readPatient(client, patientId);
  });

export const setPatientStatus = (session, { patientId, status }) =>
  withSession(pool, session, async client => {
    staffOrThrow(session);
    const updated = await client.query('UPDATE patients SET status = $2 WHERE id = $1 RETURNING status', [patientId, status]);
    if (!updated.rows[0]) throw notFound();
    return { status: updated.rows[0].status };
  });
