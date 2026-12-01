// avisos.sql num Postgres local (PGlite), com o que o Supabase tem imitado: papéis, auth.jwt(),
// Vault e net.http_post (que só grava os pedidos). Nada sai para a rede nem toca no Supabase real.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const raiz = new URL('../../', import.meta.url);
const ler = f => readFileSync(new URL(f, raiz), 'utf8');
const ID_DONO = '11111111-1111-1111-1111-111111111111', ID_RUI = '22222222-2222-2222-2222-222222222222';
const EP = 'https://fcm.googleapis.com/fcm/send/abc';
let db;

const comoAnon = async sql => { await db.exec('set role anon'); try { return await db.query(sql) } finally { await db.exec('reset role') } };
const falhaComoAnon = async (sql, re) => { await assert.rejects(comoAnon(sql), re) };
const guardar = (ep = EP, pessoa = ID_DONO, extra = 'false, true, true, false') =>
  `select avisos_guardar('${ep}', 'p256dh-x', 'auth-x', '${pessoa}', ${extra})`;

before(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create publication supabase_realtime;
    -- a função entra como service_role (passa o RLS); nos projetos novos as tabelas novas não lhe dão acesso sozinhas
    create role service_role bypassrls;
    -- como no Supabase: tabelas e funções novas ficam abertas ao anon por defeito (o avisos.sql tem de as fechar)
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    create schema auth; create function auth.jwt() returns jsonb language sql as $$ select '{}'::jsonb $$;
    create schema vault; create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
    create schema net; create table net.pedidos (id bigserial primary key, url text, body jsonb, headers jsonb);
    create function net.http_post(url text, body jsonb, headers jsonb) returns bigint language sql as
      $$ insert into net.pedidos (url, body, headers) values (url, body, headers) returning id $$;`);
  await db.exec(ler('supabase.sql'));
  await db.exec(ler('admin.sql').replace('O-TEU-EMAIL', 'dono@exemplo.pt'));
  await db.exec(ler('nota.sql'));
  const avisos = ler('avisos.sql').replaceAll('O-TEU-ID', ID_DONO);
  await db.exec(avisos);
  await db.exec(avisos);   // pode correr-se mais do que uma vez
  await db.exec(`insert into pessoas (id, nome) values ('${ID_DONO}', 'Dono'), ('${ID_RUI}', 'Rui')`);
});

test('o site (anon) não lê nem escreve as tabelas dos avisos diretamente', async () => {
  for (const t of ['avisos_subscricoes', 'avisos_enviados', 'avisos_testes', 'avisos_config']) {
    await falhaComoAnon(`select * from ${t}`, /permission denied/);
    await falhaComoAnon(`delete from ${t}`, /permission denied/);
  }
});

test('a função (service_role) lê e escreve o que precisa', async () => {
  await db.exec('set role service_role');
  try {
    for (const t of ['pessoas', 'disponibilidade', 'avisos_subscricoes', 'avisos_enviados', 'avisos_testes', 'avisos_config']) await db.query(`select * from ${t} limit 1`);
    await db.exec(`insert into avisos_enviados (tipo, chave) values ('t', 'k'); delete from avisos_enviados where tipo = 't';
      insert into avisos_testes (endpoint) values ('https://x'); delete from avisos_testes where endpoint = 'https://x';
      update avisos_subscricoes set ultimo_bom_dia = null where false; delete from avisos_subscricoes where false;`);
  } finally { await db.exec('reset role') }
});

test('modo de teste começa com o id do dono', async () => {
  assert.equal((await db.query('select so_para::text from avisos_config')).rows[0].so_para, ID_DONO);
});

test('guardar, ler e apagar a própria subscrição', async () => {
  await comoAnon(guardar());
  const l = await comoAnon(`select * from avisos_ler('${EP}')`);
  assert.deepEqual(l.rows[0], { pessoa_id: ID_DONO, so_fds: false, lembrete: true, bom_dia: true, resumo: false });
  await comoAnon(guardar(EP, ID_DONO, 'true, false, true, true'));
  const l2 = (await comoAnon(`select * from avisos_ler('${EP}')`)).rows[0];
  assert.equal(l2.so_fds, true); assert.equal(l2.lembrete, false); assert.equal(l2.resumo, true);
  assert.equal((await comoAnon(`select * from avisos_ler('https://outro/endpoint')`)).rows.length, 0);
  await comoAnon(`select avisos_apagar('${EP}')`);
  assert.equal((await comoAnon(`select * from avisos_ler('${EP}')`)).rows.length, 0);
});

test('validação: só https, tamanhos e pessoa que existe', async () => {
  await falhaComoAnon(guardar('http://inseguro/x'), /https/);
  await falhaComoAnon(guardar('https://' + 'x'.repeat(1001)), /endpoint/);
  await falhaComoAnon(`select avisos_guardar('${EP}', '${'p'.repeat(201)}', 'a', '${ID_DONO}', false, true, true, false)`, /chave/);
  await falhaComoAnon(guardar(EP, '99999999-9999-9999-9999-999999999999'), /pessoa/);
});

test('o site não pode forçar envios nem chamar a função de envio', async () => {
  await falhaComoAnon(`select avisos_forcar('lembrete')`, /permission denied/);
  await falhaComoAnon(`select avisos_chamar('{}'::jsonb)`, /permission denied/);
});

test('apagar a pessoa apaga as subscrições dela', async () => {
  await db.exec(`insert into pessoas (id, nome) values ('33333333-3333-3333-3333-333333333333', 'Sai')`);
  await comoAnon(guardar('https://push/sai', '33333333-3333-3333-3333-333333333333'));
  await db.exec(`delete from pessoas where id = '33333333-3333-3333-3333-333333333333'`);
  assert.equal((await db.query(`select count(*)::int n from avisos_subscricoes where endpoint = 'https://push/sai'`)).rows[0].n, 0);
});

test('gatilho do dia bom: sem Vault não faz nada e a marcação grava', async () => {
  await db.exec('delete from net.pedidos; delete from vault.decrypted_secrets');
  await comoAnon(`insert into disponibilidade (pessoa_id, dia, estado) values ('${ID_RUI}', current_date + 3, 'y')`);
  assert.equal((await db.query(`select count(*)::int n from disponibilidade where pessoa_id = '${ID_RUI}'`)).rows[0].n, 1);
  assert.equal((await db.query('select count(*)::int n from net.pedidos')).rows[0].n, 0);
});

test('gatilho do dia bom: com Vault chama a função com o segredo; Ocupado não chama', async () => {
  await db.exec(`delete from net.pedidos; insert into vault.decrypted_secrets values ('avisos_url', 'https://proj.supabase.co/functions/v1/avisos'), ('avisos_segredo', 's3gredo')`);
  await comoAnon(`insert into disponibilidade (pessoa_id, dia, estado) values ('${ID_DONO}', current_date + 4, 'y')`);
  const p = (await db.query('select url, body, headers from net.pedidos')).rows;
  assert.equal(p.length, 1);
  assert.equal(p[0].url, 'https://proj.supabase.co/functions/v1/avisos');
  assert.equal(p[0].body.acao, 'bom_dia'); assert.equal(p[0].body.pessoa_id, ID_DONO); assert.match(p[0].body.dia, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(p[0].headers['x-avisos-segredo'], 's3gredo');
  await comoAnon(`insert into disponibilidade (pessoa_id, dia, estado) values ('${ID_DONO}', current_date + 5, 'n')`);
  assert.equal((await db.query('select count(*)::int n from net.pedidos')).rows[0].n, 1);
  // o dono força um envio pelo SQL Editor
  await db.query(`select avisos_forcar('resumo')`);
  const f = (await db.query(`select body from net.pedidos order by id desc limit 1`)).rows[0].body;
  assert.deepEqual(f, { acao: 'forcar', tipo: 'resumo' });
});

test('avisos-ativar.sql liga o relógio de hora a hora', () => {
  const s = ler('avisos-ativar.sql');
  assert.match(s, /cron\.schedule\(\s*'avisos-hora'\s*,\s*'0 \* \* \* \*'/);
  assert.match(s, /"acao"\s*:\s*"hora"/);
});
