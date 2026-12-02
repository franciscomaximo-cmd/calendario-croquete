// ideias.sql num Postgres local (PGlite), com os papéis do Supabase imitados. Nada toca no Supabase real.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const raiz = new URL('../../', import.meta.url);
const ler = f => readFileSync(new URL(f, raiz), 'utf8');
const A = '11111111-1111-1111-1111-111111111111', R = '22222222-2222-2222-2222-222222222222';
const K = 'k'.repeat(40);
let db, D, ONTEM, OUTRO;

const como = async (papel, sql, params) => { await db.exec(`set role ${papel}`); try { return await db.query(sql, params) } finally { await db.exec('reset role') } };
const anon = (sql, params) => como('anon', sql, params);
const criar = (pessoa, dia, texto = 'Croquetes', onde = null, chave = K) =>
  anon('select ideia_criar($1, $2, $3, $4, $5) as id', [pessoa, chave, dia, texto, onde]).then(r => r.rows[0].id);

before(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls; create publication supabase_realtime;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    create schema auth;
    create function auth.jwt() returns jsonb language sql as $$ select coalesce(nullif(current_setting('teste.jwt', true), ''), '{}')::jsonb $$;`);
  await db.exec(ler('supabase.sql'));
  await db.exec(ler('admin.sql').replaceAll('O-TEU-EMAIL', 'dono@exemplo.pt'));
  await db.exec(ler('nota.sql'));
  await db.exec(ler('ideias.sql'));
  await db.exec(ler('ideias.sql'));   // pode correr-se mais do que uma vez
  ({ rows: [{ d: D, o: ONTEM, x: OUTRO }] } = await db.query(`select (current_date + 3)::text d, (current_date - 1)::text o, (current_date + 4)::text x`));
  await db.exec(`insert into pessoas (id, nome) values ('${A}', 'Ana'), ('${R}', 'Rui');
    insert into disponibilidade (pessoa_id, dia, estado) values ('${A}', '${D}', 'y'), ('${R}', '${D}', 'n'), ('${A}', '${ONTEM}', 'y');`);
});

test('o site lê as ideias mas não o resumo da chave nem escreve direto', async () => {
  await anon('select id, texto, onde from ideias');
  await assert.rejects(anon('select chave_hash from ideias'), /permission denied/);
  await assert.rejects(anon(`insert into ideias (dia, pessoa_id, texto, chave_hash) values ('${D}', '${A}', 'x', '\\x00')`), /permission denied/);
  await assert.rejects(anon(`update ideias set texto = 'x'`), /permission denied/);
  await assert.rejects(anon('delete from ideias'), /permission denied/);
});

test('criar normaliza texto e local', async () => {
  const id = await criar(A, D, '  Croquetes   e imperiais ', ' Cervejaria do Largo ');
  const { rows: [l] } = await db.query('select texto, onde from ideias where id = $1', [id]);
  assert.deepEqual(l, { texto: 'Croquetes e imperiais', onde: 'Cervejaria do Largo' });
  const id2 = await criar(A, D, 'Piquenique', '  ');
  assert.equal((await db.query('select onde from ideias where id = $1', [id2])).rows[0].onde, null);
  await db.query('delete from ideias');
});

test('só Livre ou Talvez, dia futuro, limites', async () => {
  await assert.rejects(criar(R, D), /Só quem está Livre ou Talvez/);
  await assert.rejects(criar(A, OUTRO), /Só quem está Livre ou Talvez/);
  await assert.rejects(criar(A, ONTEM), /Esse dia já passou/);
  await assert.rejects(criar(A, D, 'x'.repeat(81)), /entre 1 e 80/);
  await assert.rejects(criar(A, D, '   '), /entre 1 e 80/);
  await assert.rejects(criar(A, D, 'ok', 'x'.repeat(61)), /no máximo 60/);
  await assert.rejects(criar(A, D, 'ok', null, 'abc'), /Chave inválida/);
  for (const t of ['um', 'dois', 'três']) await criar(A, D, t);
  await assert.rejects(criar(A, D, 'quatro'), /Já deste 3 ideias/);
  await db.query('delete from ideias');
});

test('editar e apagar só com a chave certa, mesmo depois de Ocupado', async () => {
  const id = await criar(A, D, 'Croquetes');
  const errada = 'z'.repeat(40);
  await assert.rejects(anon('select ideia_editar($1, $2, $3, $4)', [id, errada, 'outra', null]), /Não podes mudar esta ideia/);
  await assert.rejects(anon('select ideia_apagar($1, $2)', [id, errada]), /Não podes apagar esta ideia/);
  const antes = (await db.query('select atualizado_em from ideias where id = $1', [id])).rows[0].atualizado_em;
  await db.query(`update disponibilidade set estado = 'n' where pessoa_id = $1 and dia = $2`, [A, D]);
  await new Promise(r => setTimeout(r, 20));
  await anon('select ideia_editar($1, $2, $3, $4)', [id, K, ' Bifanas ', 'Tasca']);
  const { rows: [l] } = await db.query('select texto, onde, atualizado_em from ideias where id = $1', [id]);
  assert.equal(l.texto, 'Bifanas'); assert.equal(l.onde, 'Tasca'); assert.ok(l.atualizado_em > antes);
  await anon('select ideia_apagar($1, $2)', [id, K]);
  assert.equal((await db.query('select count(*)::int n from ideias where id = $1', [id])).rows[0].n, 0);
  await db.query(`update disponibilidade set estado = 'y' where pessoa_id = $1 and dia = $2`, [A, D]);
});

test('o admin apaga qualquer ideia; outra conta não', async () => {
  const id = await criar(A, D);
  const apagarComo = async email => {
    await db.exec(`set teste.jwt = '{"email":"${email}"}'`);
    try { return (await como('authenticated', 'delete from ideias where id = $1 returning id', [id])).rows.length }
    finally { await db.exec(`set teste.jwt = ''`) }
  };
  assert.equal(await apagarComo('outro@exemplo.pt'), 0);
  assert.equal(await apagarComo('dono@exemplo.pt'), 1);
});

test('service_role lê as ideias', async () => {
  await como('service_role', 'select * from ideias');
});

test('apagar a pessoa apaga as ideias dela', async () => {
  await db.exec(`insert into pessoas (id, nome) values ('33333333-3333-3333-3333-333333333333', 'Zé');
    insert into disponibilidade (pessoa_id, dia, estado) values ('33333333-3333-3333-3333-333333333333', '${D}', 'm');`);
  await criar('33333333-3333-3333-3333-333333333333', D);
  await db.exec(`delete from pessoas where id = '33333333-3333-3333-3333-333333333333'`);
  assert.equal((await db.query(`select count(*)::int n from ideias where pessoa_id = '33333333-3333-3333-3333-333333333333'`)).rows[0].n, 0);
});

test('ideias está no tempo real', async () => {
  const { rows } = await db.query(`select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'ideias'`);
  assert.equal(rows.length, 1);
});
