// Regras dos avisos: quem recebe o quê e quando (hora de Lisboa). Correr: cd tests/avisos && node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../supabase/functions/avisos/regras.js';

const P = [{ id: 'a', nome: 'Ana' }, { id: 'b', nome: 'Rui' }, { id: 'c', nome: 'Zé' }];
const m = (pessoa_id, dia, estado, atualizado_em = '2026-12-01T10:00:00Z') => ({ pessoa_id, dia, estado, atualizado_em, nota: null });
const sub = (o = {}) => ({ endpoint: 'https://push/' + (o.pessoa_id || 'a'), pessoa_id: 'a', so_fds: false, lembrete: true, bom_dia: true, resumo: false, ultimo_bom_dia: null, ...o });

test('horaLisboa: verão (UTC+1) e inverno (UTC+0)', () => {
  assert.deepEqual(R.horaLisboa(new Date('2026-07-05T18:00:00Z')), { dia: '2026-07-05', dow: 0, hora: 19 });
  assert.equal(R.horaLisboa(new Date('2026-12-06T19:00:00Z')).hora, 19);
});

test('emSilencio: 23h às 9h', () => {
  const l = h => new Date(`2026-12-06T${h}:00Z`);   // dezembro: Lisboa = UTC
  assert.equal(R.emSilencio(l('22:59')), false);
  assert.equal(R.emSilencio(l('23:00')), true);
  assert.equal(R.emSilencio(l('08:59')), true);
  assert.equal(R.emSilencio(l('09:00')), false);
});

test('tarefasDaHora: domingo 19h, quinta 18h, silêncio e mudanças de hora', () => {
  const dom19 = R.tarefasDaHora(new Date('2026-12-06T19:00:00Z'));
  assert.ok(dom19.includes('lembrete') && dom19.includes('bom_dia'));
  assert.ok(R.tarefasDaHora(new Date('2026-12-03T18:00:00Z')).includes('resumo'));
  assert.deepEqual(R.tarefasDaHora(new Date('2026-12-06T23:00:00Z')), []);
  assert.ok(R.tarefasDaHora(new Date('2026-10-25T19:00:00Z')).includes('lembrete'));   // depois de mudar para UTC+0
  assert.ok(R.tarefasDaHora(new Date('2026-03-29T18:00:00Z')).includes('lembrete'));   // depois de mudar para UTC+1
  assert.ok(!R.tarefasDaHora(new Date('2026-12-06T18:00:00Z')).includes('lembrete'));
});

test('proximaSemana e diasDaSemana', () => {
  assert.deepEqual(R.proximaSemana('2026-12-06'), { inicio: '2026-12-07', fim: '2026-12-13' });
  assert.deepEqual(R.proximaSemana('2026-12-03'), { inicio: '2026-12-07', fim: '2026-12-13' });
  assert.deepEqual(R.diasDaSemana('2026-12-07', true), ['2026-12-11', '2026-12-12', '2026-12-13']);
  assert.equal(R.diasDaSemana('2026-12-07', false).length, 7);
});

test('faltaMarcar respeita só fins de semana', () => {
  const s = { inicio: '2026-12-07', fim: '2026-12-13' };
  assert.equal(R.faltaMarcar(sub(), s, []), true);
  assert.equal(R.faltaMarcar(sub({ so_fds: true }), s, [m('a', '2026-12-09', 'y')]), true);
  assert.equal(R.faltaMarcar(sub({ so_fds: true }), s, [m('a', '2026-12-12', 'n')]), false);
  assert.equal(R.faltaMarcar(sub(), s, [m('a', '2026-12-09', 'm')]), false);
});

test('tamanhoGrupo: com nome ∪ com marcações', () => {
  const pessoas = [...P, { id: 'd', nome: '' }, { id: 'e', nome: ' ' }];
  assert.equal(R.tamanhoGrupo(pessoas, [m('d', '2026-12-12', 'y')]), 4);
});

test('avaliarDia: livres ≥ máx(4, grupo − 1)', () => {
  const pessoas = n => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, nome: 'P' + i }));
  const livres = (n, dia = '2026-12-12') => Array.from({ length: n }, (_, i) => m('p' + i, dia, 'y'));
  assert.equal(R.avaliarDia('2026-12-12', pessoas(7), livres(6)).bom, true);
  assert.equal(R.avaliarDia('2026-12-12', pessoas(7), livres(5)).bom, false);
  assert.equal(R.avaliarDia('2026-12-12', pessoas(4), livres(3)).bom, false);
  assert.equal(R.avaliarDia('2026-12-12', pessoas(5), livres(4)).bom, true);
  assert.equal(R.avaliarDia('2026-12-12', pessoas(7), livres(6)).grupo, 7);
});

test('diasBons só no intervalo', () => {
  const pessoas = Array.from({ length: 5 }, (_, i) => ({ id: 'p' + i, nome: 'P' + i }));
  const d = ['2026-12-12', '2026-12-20'].flatMap(dia => Array.from({ length: 4 }, (_, i) => m('p' + i, dia, 'y')));
  assert.deepEqual(R.diasBons('2026-12-06', '2026-12-13', pessoas, d), ['2026-12-12']);
});

test('quemTornouBom: o Livre mais recente', () => {
  const d = [m('a', '2026-12-12', 'y', '2026-12-01T10:00:00Z'), m('b', '2026-12-12', 'y', '2026-12-02T10:00:00Z'), m('c', '2026-12-12', 'n', '2026-12-03T10:00:00Z')];
  assert.equal(R.quemTornouBom('2026-12-12', d), 'b');
});

test('destinatariosBomDia: não Ocupados, sem quem o tornou bom, só fds, um por dia', () => {
  const dia = '2026-12-12', quarta = '2026-12-09';   // sábado e quarta
  const subs = [sub({ endpoint: 'e1', pessoa_id: 'a' }), sub({ endpoint: 'e2', pessoa_id: 'b' }), sub({ endpoint: 'e3', pessoa_id: 'c' }),
    sub({ endpoint: 'e4', pessoa_id: 'd' }), sub({ endpoint: 'e5', pessoa_id: 'e', bom_dia: false }), sub({ endpoint: 'e6', pessoa_id: 'f', so_fds: true }),
    sub({ endpoint: 'e7', pessoa_id: 'g', ultimo_bom_dia: '2026-12-06' })];
  const disp = [m('a', dia, 'y'), m('b', dia, 'm'), m('c', dia, 'n'), m('a', quarta, 'y')];
  const ids = l => l.map(s => s.endpoint).sort();
  assert.deepEqual(ids(R.destinatariosBomDia(dia, subs, disp, 'x', '2026-12-06')), ['e1', 'e2', 'e4', 'e6']);
  assert.deepEqual(ids(R.destinatariosBomDia(dia, subs, disp, 'a', '2026-12-06')), ['e2', 'e4', 'e6']);
  assert.ok(!ids(R.destinatariosBomDia(quarta, subs, disp, 'x', '2026-12-06')).includes('e6'));
  assert.ok(ids(R.destinatariosBomDia(dia, subs, disp, 'x', '2026-12-07')).includes('e7'));
});

test('melhorDia: livres, depois talvez, depois o mais cedo', () => {
  const d = [m('a', '2026-12-12', 'y'), m('b', '2026-12-12', 'y'), m('a', '2026-12-11', 'y'), m('b', '2026-12-11', 'y'), m('c', '2026-12-11', 'm'),
    m('a', '2026-12-13', 'y'), m('b', '2026-12-13', 'y'), m('c', '2026-12-13', 'm')];
  assert.equal(R.melhorDia(['2026-12-11', '2026-12-12', '2026-12-13'], P, d).dia, '2026-12-11');
  assert.equal(R.melhorDia(['2026-12-14'], P, d), null);
});

test('textos e chaves', () => {
  assert.equal(R.fmtDia('2026-12-13'), 'domingo, 13 dez');
  assert.equal(R.fmtIntervalo('2026-12-07', '2026-12-13'), '7 a 13 dez');
  const l = R.mensagemLembrete({ inicio: '2026-12-07', fim: '2026-12-13' });
  assert.equal(l.title, 'Croquetada: falta a tua semana');
  assert.equal(l.body, 'Ainda não marcaste 7 a 13 dez. Toca para marcar.');
  assert.equal(l.url, '/?semana=2026-12-07');
  const pessoas = ['Ana', 'Rui', 'Zé', 'Marta', 'Inês', 'Tó', 'Bia'].map((nome, i) => ({ id: 'p' + i, nome }));
  const aval = { bom: true, livres: ['p0', 'p1', 'p2', 'p3', 'p4', 'p5'], talvez: [], grupo: 7 };
  const b = R.mensagemBomDia('2026-12-12', aval, pessoas);
  assert.equal(b.title, 'Sábado, 12 dez está bom 🎉');
  assert.equal(b.body, '6 de 7 livres: Ana, Rui, Zé e mais 3.');
  assert.equal(b.url, '/?semana=2026-12-12');
  assert.equal(R.chaveRegisto('bom_dia', '2026-12-13', true), 'teste:bom_dia:2026-12-13');
  assert.equal(R.chaveRegisto('lembrete', '2026-12-07', false), 'lembrete:2026-12-07');
  assert.equal(R.mensagemTeste().title, 'Aviso de teste ✅');
  const r = R.mensagemResumo({ dia: '2026-12-05', livres: ['a', 'b', 'c', 'd', 'e'], talvez: [] }, { dia: '2026-12-09', livres: ['a', 'b', 'c', 'd'], talvez: [] });
  assert.equal(r.title, 'Resumo da croquetada');
  assert.equal(r.body, 'Fim de semana: sábado, 5 dez (5 livres). A seguir: quarta, 9 dez (4 livres).');
  assert.ok(R.mensagemResumo(null, null).body.length > 0);
});
