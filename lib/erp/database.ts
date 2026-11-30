import {
  createClient,
  type Client,
  type InStatement,
  type InValue,
  type Transaction,
} from '@libsql/client';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export type Database = Client;
export type Query = Pick<Client, 'execute'>;

const schema = `
CREATE TABLE IF NOT EXISTS school (
      id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS class_section (
      id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES school(id),
      grade TEXT NOT NULL COLLATE NOCASE, section TEXT NOT NULL COLLATE NOCASE,
      effective_on TEXT NOT NULL, UNIQUE(school_id, grade, section)
    );
    CREATE TABLE IF NOT EXISTS enrolment (
      id TEXT PRIMARY KEY, class_id TEXT NOT NULL REFERENCES class_section(id),
      name TEXT NOT NULL, roll TEXT NOT NULL COLLATE NOCASE, effective_on TEXT NOT NULL,
      UNIQUE(class_id, roll)
    );
    CREATE TABLE IF NOT EXISTS account (
      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('administrator','teacher','principal','officer','commissioner','parent','clerk','accountant','librarian','support')),
      password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS school_assignment (
      account_id TEXT NOT NULL REFERENCES account(id), school_id TEXT NOT NULL REFERENCES school(id),
      PRIMARY KEY(account_id, school_id)
    );
    CREATE TABLE IF NOT EXISTS class_assignment (
      account_id TEXT NOT NULL REFERENCES account(id), class_id TEXT NOT NULL REFERENCES class_section(id),
      PRIMARY KEY(account_id, class_id)
    );
    CREATE TABLE IF NOT EXISTS session (
      token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES account(id), expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS login_limit (
      key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS register (
      id TEXT PRIMARY KEY, class_id TEXT NOT NULL REFERENCES class_section(id), day TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('submitted','reviewed','returned')),
      version INTEGER NOT NULL CHECK(version > 0),
      entries TEXT NOT NULL CHECK(json_valid(entries)), UNIQUE(class_id, day)
    );
    CREATE TABLE IF NOT EXISTS register_event (
      register_id TEXT NOT NULL REFERENCES register(id), version INTEGER NOT NULL,
      actor_id TEXT NOT NULL REFERENCES account(id), actor_name TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('submitted','reviewed','returned','resubmitted')),
      happened_at TEXT NOT NULL, note TEXT NOT NULL, changed_marks INTEGER NOT NULL,
      entries TEXT NOT NULL CHECK(json_valid(entries)), PRIMARY KEY(register_id, version)
    );
    CREATE TABLE IF NOT EXISTS teaching_period (
      id TEXT PRIMARY KEY, teacher_id TEXT NOT NULL REFERENCES account(id), class_id TEXT NOT NULL REFERENCES class_section(id),
      weekday INTEGER NOT NULL CHECK(weekday BETWEEN 1 AND 7), start TEXT NOT NULL, end TEXT NOT NULL,
      subject TEXT NOT NULL, room TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0)
    );
    CREATE INDEX IF NOT EXISTS period_teacher ON teaching_period(teacher_id,weekday);
    CREATE TABLE IF NOT EXISTS assessment (
      id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES enrolment(id), subject TEXT NOT NULL,
      exam TEXT NOT NULL, day TEXT NOT NULL, score REAL NOT NULL CHECK(score>=0),
      maximum REAL NOT NULL CHECK(maximum>0 AND score<=maximum), feedback TEXT NOT NULL,
      published INTEGER NOT NULL CHECK(published IN (0,1)), author_id TEXT NOT NULL REFERENCES account(id), version INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS assessment_student ON assessment(student_id,day);
    CREATE TABLE IF NOT EXISTS homework (
      id TEXT PRIMARY KEY, class_id TEXT NOT NULL REFERENCES class_section(id), subject TEXT NOT NULL,
      title TEXT NOT NULL, body TEXT NOT NULL, due TEXT NOT NULL, happened_at TEXT NOT NULL,
      author_id TEXT NOT NULL REFERENCES account(id), version INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS homework_class ON homework(class_id,due);
    CREATE TABLE IF NOT EXISTS homework_submission (
      homework_id TEXT NOT NULL REFERENCES homework(id), student_id TEXT NOT NULL REFERENCES enrolment(id),
      note TEXT NOT NULL, feedback TEXT NOT NULL, happened_at TEXT NOT NULL, version INTEGER NOT NULL,
      PRIMARY KEY(homework_id,student_id)
    );
    CREATE TABLE IF NOT EXISTS guardian_link (
      account_id TEXT NOT NULL REFERENCES account(id), enrolment_id TEXT NOT NULL REFERENCES enrolment(id),
      PRIMARY KEY(account_id, enrolment_id)
    );
    CREATE TABLE IF NOT EXISTS school_notice (
      id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES school(id), title TEXT NOT NULL, body TEXT NOT NULL,
      audience TEXT NOT NULL CHECK(audience IN ('all','parents','staff')), author_id TEXT NOT NULL REFERENCES account(id), happened_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS school_request (
      id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES school(id), account_id TEXT NOT NULL REFERENCES account(id),
      enrolment_id TEXT REFERENCES enrolment(id), category TEXT NOT NULL CHECK(category IN ('leave','general','finance','library','maintenance')),
      title TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','resolved','declined')),
      response TEXT NOT NULL, happened_at TEXT NOT NULL, version INTEGER NOT NULL CHECK(version > 0)
    );
    CREATE TABLE IF NOT EXISTS staff_task (
      id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES school(id), assigned_to TEXT NOT NULL REFERENCES account(id),
      title TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','completed')),
      note TEXT NOT NULL, version INTEGER NOT NULL CHECK(version > 0)
    );
    CREATE TABLE IF NOT EXISTS school_operation (
      id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES school(id),
      kind TEXT NOT NULL CHECK(kind IN ('staff-attendance','leave','admission','payroll','grant','expense','inventory','movement','calendar')),
      record_key TEXT NOT NULL, status TEXT NOT NULL,
      data TEXT NOT NULL CHECK(json_valid(data)), author_id TEXT NOT NULL REFERENCES account(id),
      happened_at TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0),
      UNIQUE(school_id,kind,record_key)
    );
    CREATE INDEX IF NOT EXISTS operation_school ON school_operation(school_id,kind,happened_at);
    CREATE TABLE IF NOT EXISTS library_book (
      id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES school(id),
      code TEXT NOT NULL COLLATE NOCASE, title TEXT NOT NULL, author TEXT NOT NULL,
      category TEXT NOT NULL, language TEXT NOT NULL, isbn TEXT NOT NULL, shelf TEXT NOT NULL,
      version INTEGER NOT NULL CHECK(version>0), UNIQUE(school_id,code), UNIQUE(id,school_id)
    );
    CREATE TABLE IF NOT EXISTS library_copy (
      id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES school(id), book_id TEXT NOT NULL,
      accession TEXT NOT NULL COLLATE NOCASE, state TEXT NOT NULL CHECK(state IN ('active','damaged','lost','withdrawn')),
      version INTEGER NOT NULL CHECK(version>0), UNIQUE(school_id,accession), UNIQUE(id,school_id),
      FOREIGN KEY(book_id,school_id) REFERENCES library_book(id,school_id)
    );
    CREATE TABLE IF NOT EXISTS library_loan (
      id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES school(id), copy_id TEXT NOT NULL,
      student_id TEXT NOT NULL REFERENCES enrolment(id), issued_on TEXT NOT NULL, due_on TEXT NOT NULL,
      closed_on TEXT, outcome TEXT CHECK(outcome IN ('returned','damaged','lost')),
      issue_note TEXT NOT NULL, close_note TEXT NOT NULL,
      issuer_id TEXT NOT NULL REFERENCES account(id), closer_id TEXT REFERENCES account(id),
      version INTEGER NOT NULL CHECK(version>0), FOREIGN KEY(copy_id,school_id) REFERENCES library_copy(id,school_id),
      CHECK(due_on>=issued_on), CHECK(closed_on IS NULL OR closed_on>=issued_on),
      CHECK((closed_on IS NULL AND outcome IS NULL) OR (closed_on IS NOT NULL AND outcome IS NOT NULL))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS library_open_copy ON library_loan(copy_id) WHERE closed_on IS NULL;
    CREATE INDEX IF NOT EXISTS library_school_due ON library_loan(school_id,closed_on,due_on);
    CREATE INDEX IF NOT EXISTS library_student ON library_loan(student_id,issued_on);
    CREATE INDEX IF NOT EXISTS library_book_school ON library_book(school_id,title);
    CREATE TABLE IF NOT EXISTS municipal_priority (
      id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES school(id),
      officer_id TEXT NOT NULL REFERENCES account(id), title TEXT NOT NULL, category TEXT NOT NULL,
      priority TEXT NOT NULL CHECK(priority IN ('normal','high')), due TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('assigned','in-progress','reported','closed')),
      instructions TEXT NOT NULL, progress TEXT NOT NULL, verification TEXT NOT NULL,
      author_id TEXT NOT NULL REFERENCES account(id), happened_at TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0)
    );
    CREATE INDEX IF NOT EXISTS municipal_school ON municipal_priority(school_id,status,due);
    CREATE INDEX IF NOT EXISTS municipal_officer ON municipal_priority(officer_id,status);
    CREATE TABLE IF NOT EXISTS education_record (
      id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES school(id),
      kind TEXT NOT NULL CHECK(kind IN ('inspection','request','circular')), status TEXT NOT NULL,
      data TEXT NOT NULL CHECK(json_valid(data)), author_id TEXT NOT NULL REFERENCES account(id),
      happened_at TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0)
    );
    CREATE INDEX IF NOT EXISTS operation_item ON school_operation(school_id,kind,json_extract(data,'$.itemId'));
    CREATE INDEX IF NOT EXISTS assignment_school ON school_assignment(school_id,account_id);
    CREATE INDEX IF NOT EXISTS assignment_class ON class_assignment(class_id,account_id);
    CREATE INDEX IF NOT EXISTS education_school ON education_record(school_id,kind,status);
    CREATE TABLE IF NOT EXISTS maintenance_ticket (
      id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES school(id),
      title TEXT NOT NULL, category TEXT NOT NULL, location TEXT NOT NULL,
      priority TEXT NOT NULL CHECK(priority IN ('normal','high','urgent')),
      status TEXT NOT NULL CHECK(status IN ('open','assigned','in-progress','blocked','reported','closed','cancelled')),
      reporter_id TEXT NOT NULL REFERENCES account(id), assignee_id TEXT REFERENCES account(id), due TEXT,
      details TEXT NOT NULL, progress TEXT NOT NULL, verification TEXT NOT NULL,
      request_id TEXT REFERENCES education_record(id), created_at TEXT NOT NULL,
      version INTEGER NOT NULL CHECK(version>0)
    );
    CREATE INDEX IF NOT EXISTS maintenance_school ON maintenance_ticket(school_id,status,due);
    CREATE INDEX IF NOT EXISTS maintenance_assignee ON maintenance_ticket(assignee_id,status);
    CREATE INDEX IF NOT EXISTS maintenance_reporter ON maintenance_ticket(reporter_id,created_at);
    CREATE TABLE IF NOT EXISTS school_activity (
      id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES school(id), actor_id TEXT NOT NULL REFERENCES account(id),
      target_id TEXT NOT NULL, action TEXT NOT NULL, note TEXT NOT NULL, happened_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS activity_target ON school_activity(target_id,happened_at);
    CREATE INDEX IF NOT EXISTS request_school ON school_request(school_id, account_id);
    CREATE INDEX IF NOT EXISTS task_assignee ON staff_task(assigned_to, school_id);
    CREATE INDEX IF NOT EXISTS notice_school ON school_notice(school_id, happened_at);
    CREATE INDEX IF NOT EXISTS register_day ON register(day, class_id);
`;

export async function initializeDatabase(db: Database) {
  // Rebuild the original role CHECK atomically; existing IDs, credentials, sessions,
  // assignments and attendance-event references remain unchanged.
  await write(db, async (tx) => {
    const previous = await one<{ sql: string }>(
      tx,
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'account'",
    );
    if (previous && !previous.sql.includes("'parent'")) {
      await tx.execute('PRAGMA defer_foreign_keys = ON');
      await tx.execute(`CREATE TABLE account_expanded (
        id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('administrator','teacher','principal','officer','commissioner','parent','clerk','accountant','librarian','support')),
        password_hash TEXT NOT NULL
      )`);
      await tx.execute(
        'INSERT INTO account_expanded SELECT id, username, name, role, password_hash FROM account',
      );
      await tx.execute('DROP TABLE account');
      await tx.execute('ALTER TABLE account_expanded RENAME TO account');
      const integrity = await tx.execute('PRAGMA foreign_key_check');
      if (integrity.rows.length)
        throw new Error(
          'Account migration failed referential integrity checks.',
        );
      // DROP records deferred violations against the removed table. After checking
      // the replacement, clear that deferred counter before the atomic commit.
      await tx.execute('PRAGMA defer_foreign_keys = OFF');
    }
  });
  await db.batch(
    schema
      .split(';')
      .map((sql) => sql.trim())
      .filter(Boolean),
    'write',
  );
  // Rename only the original demo fixtures so existing deployments keep their records.
  await db.batch(
    [
      ...['a', 'b'].map((suffix) => {
        const label = suffix.toUpperCase();
        return {
          sql: 'UPDATE school SET name=? WHERE id=? AND code=? AND name=?',
          args: [
            `ZP Demo School ${label} · Fictional`,
            `school-${suffix}`,
            `DEMO-${label}`,
            `NMC Demo School ${label} · Fictional`,
          ],
        };
      }),
      {
        sql: 'UPDATE account SET name=? WHERE id=? AND username=? AND role=? AND name=?',
        args: [
          'Demo Chief Executive Officer',
          'commissioner',
          'commissioner',
          'commissioner',
          'Demo Commissioner',
        ],
      },
      {
        sql: 'UPDATE municipal_priority SET verification=? WHERE id GLOB ? AND author_id=? AND verification=?',
        args: [
          'Chief Executive Officer reviewed the officer summary and accepted closure.',
          'ss49-sample-priority-[0-7]-[0-3]',
          'commissioner',
          'Commissioner reviewed the officer summary and accepted closure.',
        ],
      },
    ],
    'write',
  );
}

export function openFileDatabase(path: string) {
  if (path === ':memory:')
    throw new Error('ERP requires a persistent database file.');
  const absolutePath = resolve(path);
  mkdirSync(dirname(absolutePath), { recursive: true, mode: 0o700 });
  return createClient({ url: pathToFileURL(absolutePath).href });
}

export function configuredDatabase(
  env: Record<string, string | undefined> = process.env,
) {
  if (
    env.TURSO_DATABASE_URL ||
    env.TURSO_AUTH_TOKEN ||
    env.RENDER === 'true' ||
    env.RENDER_EXTERNAL_URL
  ) {
    const { TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: authToken } = env;
    const endpoint = url && new URL(url);
    if (
      !endpoint ||
      !authToken ||
      !['libsql:', 'https:'].includes(endpoint.protocol) ||
      endpoint.searchParams.getAll('tls').includes('0')
    )
      throw new Error(
        'Configure TURSO_DATABASE_URL and TURSO_AUTH_TOKEN for shared storage.',
      );
    return createClient({ url: endpoint.href, authToken });
  }
  if (!env.ERP_DB_PATH)
    throw new Error('Set ERP_DB_PATH for local development.');
  return openFileDatabase(env.ERP_DB_PATH);
}

export async function one<T>(db: Query, sql: string, ...args: InValue[]) {
  return (await db.execute({ sql, args })).rows[0] as T | undefined;
}

export async function many<T>(db: Query, sql: string, ...args: InValue[]) {
  return (await db.execute({ sql, args })).rows as T[];
}

export async function run(db: Query, sql: string, ...args: InValue[]) {
  await db.execute({ sql, args });
}

// A single app process queues writes instead of competing with its own open write transactions.
const pendingWrites = new WeakMap<Database, Promise<unknown>>();

// Atomic server-side batches avoid holding a hosted interactive transaction open
// while the app generates fixture content or makes network round trips.
export function atomicBatch(db: Database, statements: InStatement[]) {
  return queueWrite(db, () => db.batch(statements, 'write'));
}

export function write<T>(
  db: Database,
  action: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return queueWrite(db, async () => {
    const tx = await db.transaction('write');
    try {
      const value = await action(tx);
      await tx.commit();
      return value;
    } finally {
      tx.close();
    }
  });
}

function queueWrite<T>(db: Database, action: () => Promise<T>): Promise<T> {
  const previous = pendingWrites.get(db) ?? Promise.resolve();
  const result = previous.then(action);
  const settled = result.catch(() => undefined);
  pendingWrites.set(db, settled);
  void settled.then(() => {
    if (pendingWrites.get(db) === settled) pendingWrites.delete(db);
  });
  return result;
}
