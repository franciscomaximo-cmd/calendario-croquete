// Serviço da função de avisos, com base de dados e envio falsos (nada sai para a rede).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import webpush from 'web-push';
import { criarServico } from '../../supabase/functions/avisos/servico.js';

const SEG = 's3gredo';
const PESSOAS = [['a', 'Ana'], ['b', 'Rui'], ['c', 'Zé'], ['d', 'Marta'], ['e', 'Inês']].map(([id, nome]) => ({ id, nome }));
const sub = (pessoa_id, o = {}) => ({ endpoint: 'https://push/' + pessoa_id, p256dh: 'k', auth: 'auth-' + pessoa_id, pessoa_id,
  so_fds: false, lembrete: true, bom_dia: true, resumo: false, ultimo_bom_dia: null, ...o });
const m = (pessoa_id, dia, estado, at = '2026-12-01T10:00:00Z') => ({ pessoa_id, dia, estado, atualizado_em: at });

const pausa = () => new Promise(r => setTimeout(r, 1));   // deixa chamadas simultâneas cruzarem-se, como no Supabase
function montar({ agora, subs = PESSOAS.map(p => sub(p.id)), disp = [], soPara = null, pessoas = PESSOAS, expiradas = [] } = {}) {
  const enviados = new Map(), testes = [], recebidos = [], apagadas = [];
  let relogio = agora;
  const db = {
    pessoas: async () => pessoas,
    disp: async (desde, ate) => disp.filter(r => r.dia >= desde && r.dia <= ate),
    subs: async () => subs,
    sub: async e => subs.find(s => s.endpoint === e) || null,
    config: async () => ({ so_para: soPara }),
    jaEnviado: async (tipo, chave) => { await pausa(); return enviados.has(tipo + '|' + chave) },
    registar: async (tipo, chave) => { await pausa(); enviados.set(tipo + '|' + chave, true) },
    // reivindicar: grava e diz se foi esta chamada a gravar (insert ... on conflict do nothing returning)
    reivindicar: async (tipo, chave) => { const k = tipo + '|' + chave; await pausa(); if (enviados.has(k)) return false; enviados.set(k, true); return true },
    libertar: async (tipo, chave) => { enviados.delete(tipo + '|' + chave) },
    // reservarBomDia: só uma chamada por subscrição e por dia de calendário consegue (update ... where ultimo_bom_dia is distinct from dia)
    reservarBomDia: async (e, dia) => { await pausa(); const s = subs.find(x => x.endpoint === e); if (!s || s.ultimo_bom_dia === dia) return false; s.ultimo_bom_dia = dia; return true },
    contarTestes: async (e, desde) => testes.filter(t => t.e === e && t.em >= desde).length,
    registarTeste: async e => { testes.push({ e, em: relogio.toISOString() }) },
    apagarSub: async e => { apagadas.push(e); subs = subs.filter(s => s.endpoint !== e) },
    marcarBomDia: async (e, dia) => { const s = subs.find(x => x.endpoint === e); if (s) s.ultimo_bom_dia = dia },
  };
  const enviar = async (s, msg) => { recebidos.push({ endpoint: s.endpoint, pessoa: s.pessoa_id, ...msg }); return { ok: true, expirada: expiradas.includes(s.endpoint) } };
  const sv = criarServico({ db, enviar, agora: () => relogio, env: { VAPID_PUBLIC: 'PUB', AVISOS_SEGREDO: SEG } });
  return { sv, recebidos, enviados, apagadas, mudarHora: d => { relogio = d }, subsAgora: () => subs };
}
const pedir = (sv, acao, corpo = {}, segredo = SEG, metodo = 'POST') => sv.tratar({ metodo, acao, corpo, segredo });
const DOM19 = new Date('2026-12-06T19:00:00Z'), QUI18 = new Date('2026-12-03T18:00:00Z');
const bom = dia => ['a', 'b', 'c', 'd'].map(p => m(p, dia, 'y'));   // 4 de 5 livres

test('chave devolve a pública; ações com segredo exigem o segredo certo', async () => {
  const { sv } = montar({ agora: DOM19 });
  assert.deepEqual(await pedir(sv, 'chave', {}, null, 'GET'), { status: 200, corpo: { chave: 'PUB' } });
  assert.equal((await pedir(sv, 'hora', {}, null)).status, 401);
  assert.equal((await pedir(sv, 'hora', {}, 'errado')).status, 401);
  assert.equal((await pedir(sv, 'forcar', { tipo: 'lembrete' }, null)).status, 401);
  assert.equal((await pedir(sv, 'bom_dia', { dia: '2026-12-12' }, '')).status, 401);
  assert.equal((await pedir(sv, 'nada')).status, 400);
});

test('teste: só para a subscrição que pede (endpoint e auth), 3 por hora', async () => {
  const { sv, recebidos } = montar({ agora: DOM19 });
  assert.equal((await pedir(sv, 'teste', { endpoint: 'https://push/a', auth: 'errado' }, null)).status, 404);
  assert.equal(recebidos.length, 0);
  for (let i = 0; i < 3; i++) assert.equal((await pedir(sv, 'teste', { endpoint: 'https://push/a', auth: 'auth-a' }, null)).status, 200);
  const r = await pedir(sv, 'teste', { endpoint: 'https://push/a', auth: 'auth-a' }, null);
  assert.equal(r.status, 429); assert.equal(r.corpo.erro, 'limite');
  assert.ok(recebidos.every(x => x.endpoint === 'https://push/a') && recebidos.length === 3);
  assert.equal(recebidos[0].title, 'Aviso de teste ✅');
});

test('teste: uma hora depois pode outra vez', async () => {
  const { sv, mudarHora } = montar({ agora: DOM19 });
  for (let i = 0; i < 3; i++) await pedir(sv, 'teste', { endpoint: 'https://push/a', auth: 'auth-a' }, null);
  mudarHora(new Date('2026-12-06T20:01:00Z'));
  assert.equal((await pedir(sv, 'teste', { endpoint: 'https://push/a', auth: 'auth-a' }, null)).status, 200);
});

test('domingo 19h: lembrete só a quem falta marcar a semana seguinte; idempotente', async () => {
  const subs = [sub('a'), sub('b'), sub('c', { so_fds: true }), sub('d', { lembrete: false }), sub('e')];
  const disp = [m('a', '2026-12-09', 'y'), m('c', '2026-12-09', 'y'), m('e', '2026-12-30', 'y')];
  const { sv, recebidos } = montar({ agora: DOM19, subs, disp });
  await pedir(sv, 'hora');
  const lembretes = recebidos.filter(r => r.title.startsWith('Croquetada: falta'));
  assert.deepEqual(lembretes.map(r => r.pessoa).sort(), ['b', 'c', 'e']);   // c: só fds, marcou uma quarta
  assert.equal(lembretes[0].body, 'Ainda não marcaste 7 a 13 dez. Toca para marcar.');
  await pedir(sv, 'hora');
  assert.equal(recebidos.filter(r => r.title.startsWith('Croquetada: falta')).length, 3);
});

test('quinta 18h: resumo só a quem o ligou', async () => {
  const subs = [sub('a', { resumo: true }), sub('b')];
  const disp = [m('a', '2026-12-05', 'y'), m('b', '2026-12-05', 'y'), m('a', '2026-12-09', 'y')];
  const { sv, recebidos } = montar({ agora: QUI18, subs, disp });
  await pedir(sv, 'hora');
  const r = recebidos.filter(x => x.title === 'Resumo da croquetada');
  assert.deepEqual(r.map(x => x.pessoa), ['a']);
  assert.equal(r[0].body, 'Fim de semana: sábado, 5 dez (2 livres). A seguir: quarta, 9 dez (1 livre).');
});

test('silêncio: um dia bom às 23h ou às 2h não avisa; às 9h avisa', async () => {
  const { sv, recebidos, mudarHora } = montar({ agora: new Date('2026-12-06T23:00:00Z'), disp: bom('2026-12-12') });
  await pedir(sv, 'hora');
  mudarHora(new Date('2026-12-07T02:00:00Z'));
  assert.equal((await pedir(sv, 'bom_dia', { dia: '2026-12-12', pessoa_id: 'd' })).status, 200);
  assert.equal(recebidos.length, 0);
  mudarHora(new Date('2026-12-07T09:00:00Z'));
  await pedir(sv, 'hora');
  assert.ok(recebidos.length > 0 && recebidos.every(r => r.title === 'Sábado, 12 dez está bom 🎉'));
});

test('bom_dia: não Ocupados, sem quem o tornou bom, só uma vez', async () => {
  const disp = [...bom('2026-12-12'), m('e', '2026-12-12', 'n')];
  const { sv, recebidos } = montar({ agora: DOM19, disp });
  await pedir(sv, 'bom_dia', { dia: '2026-12-12', pessoa_id: 'd' });
  assert.deepEqual(recebidos.map(r => r.pessoa).sort(), ['a', 'b', 'c']);
  assert.equal(recebidos[0].body, '4 de 5 livres: Ana, Rui, Zé e mais 1.');
  await pedir(sv, 'bom_dia', { dia: '2026-12-12', pessoa_id: 'd' });
  await pedir(sv, 'hora');
  assert.equal(recebidos.length, 3);
});

test('dois dias bons no mesmo dia: o segundo fica para as 9h do dia seguinte', async () => {
  const disp = [...bom('2026-12-12'), ...bom('2026-12-13')];
  const subs = [sub('e')];
  const { sv, recebidos, mudarHora } = montar({ agora: new Date('2026-12-06T15:00:00Z'), disp, subs });
  await pedir(sv, 'bom_dia', { dia: '2026-12-12', pessoa_id: 'd' });
  await pedir(sv, 'bom_dia', { dia: '2026-12-13', pessoa_id: 'd' });
  await pedir(sv, 'hora');
  assert.equal(recebidos.length, 1);
  mudarHora(new Date('2026-12-07T09:00:00Z'));
  await pedir(sv, 'hora');
  assert.deepEqual(recebidos.map(r => r.title), ['Sábado, 12 dez está bom 🎉', 'Domingo, 13 dez está bom 🎉']);
});

test('modo de teste: só a pessoa so_para recebe; registo "teste:"; ao abrir, o grupo ainda recebe', async () => {
  const disp = bom('2026-12-12');
  const ctx = montar({ agora: new Date('2026-12-06T15:00:00Z'), disp, soPara: 'e' });
  await pedir(ctx.sv, 'hora');
  assert.deepEqual(ctx.recebidos.map(r => r.pessoa), ['e']);
  assert.ok([...ctx.enviados.keys()].every(k => k.includes('teste:')));
  // abrir ao grupo (so_para = null), com o mesmo registo
  const db2 = montar({ agora: new Date('2026-12-06T16:00:00Z'), disp });
  for (const k of ctx.enviados.keys()) db2.enviados.set(k, true);
  await pedir(db2.sv, 'hora');
  assert.ok(db2.recebidos.length >= 3 && db2.recebidos.some(r => r.pessoa === 'e'));   // o registo 'teste:' não gastou o aviso real
});

test('forcar: envia já, ignora hora, registo e preferências; respeita so_para', async () => {
  const subs = [sub('a', { resumo: false, lembrete: false }), sub('e')];
  const { sv, recebidos } = montar({ agora: new Date('2026-12-08T02:00:00Z'), subs, soPara: 'a' });
  await pedir(sv, 'forcar', { tipo: 'lembrete' });
  await pedir(sv, 'forcar', { tipo: 'resumo' });
  await pedir(sv, 'forcar', { tipo: 'bom_dia' });
  await pedir(sv, 'forcar', { tipo: 'lembrete' });
  assert.deepEqual(recebidos.map(r => r.pessoa), ['a', 'a', 'a', 'a']);
  assert.match(recebidos[2].body, /nenhum dia está bom/i);
  assert.equal((await pedir(sv, 'forcar', { tipo: 'outro' })).status, 400);
});

test('subscrição expirada é apagada; pessoa sem nome não rebenta', async () => {
  const pessoas = [...PESSOAS, { id: 'f', nome: '' }];
  const subs = [sub('f'), sub('a')];
  const { sv, apagadas, recebidos } = montar({ agora: DOM19, subs, pessoas, expiradas: ['https://push/a'] });
  const r = await pedir(sv, 'hora');
  assert.equal(r.status, 200);
  assert.deepEqual(apagadas, ['https://push/a']);
  assert.ok(recebidos.some(x => x.pessoa === 'f'));
});

test('chaves VAPID do guia geram um pedido Web Push válido', () => {
  const k = webpush.generateVAPIDKeys();
  const s = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } };
  const p = webpush.generateRequestDetails(s, '{"title":"x"}', { TTL: 43200, vapidDetails: { subject: 'mailto:dono@exemplo.pt', publicKey: k.publicKey, privateKey: k.privateKey } });
  assert.equal(p.method, 'POST');
  assert.match(p.headers.Authorization, /^vapid t=/);
  assert.equal(p.headers.TTL, 43200);
});

test('chamadas ao mesmo tempo não repetem avisos (gatilho duas vezes, dois dias bons)', async () => {
  const disp = [...bom('2026-12-12'), ...bom('2026-12-13')];
  const { sv, recebidos } = montar({ agora: new Date('2026-12-06T15:00:00Z'), disp, subs: [sub('e')] });
  await Promise.all([pedir(sv, 'bom_dia', { dia: '2026-12-12', pessoa_id: 'd' }), pedir(sv, 'bom_dia', { dia: '2026-12-12', pessoa_id: 'd' }),
    pedir(sv, 'bom_dia', { dia: '2026-12-13', pessoa_id: 'd' }), pedir(sv, 'hora')]);
  assert.equal(recebidos.length, 1, recebidos.map(r => r.title).join(' | '));
});

test('lembrete: duas chamadas da mesma hora ao mesmo tempo enviam uma vez', async () => {
  const { sv, recebidos } = montar({ agora: DOM19, subs: [sub('b')] });
  await Promise.all([pedir(sv, 'hora'), pedir(sv, 'hora')]);
  assert.equal(recebidos.filter(r => r.title.startsWith('Croquetada: falta')).length, 1);
});

test('dia que já passou nunca é anunciado', async () => {
  const { sv, recebidos } = montar({ agora: DOM19, disp: bom('2026-12-04') });
  await pedir(sv, 'bom_dia', { dia: '2026-12-04', pessoa_id: 'd' });
  await pedir(sv, 'hora');
  assert.equal(recebidos.filter(r => r.title.includes('está bom')).length, 0);
});
