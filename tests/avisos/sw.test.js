// sw.js num ambiente de faz-de-conta: tocar num aviso tem de abrir o site mesmo quando
// o separador aberto ainda não é controlado pelo service worker (navigate() falha).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function carregar(janelas) {
  const ouvintes = {}, abertas = [], reclamado = [];
  const self = {
    registration: { scope: 'https://croquetada.exemplo/', showNotification: async () => {} },
    clients: { matchAll: async () => janelas, openWindow: async u => { abertas.push(u); return {} }, claim: async () => { reclamado.push(true) } },
    addEventListener: (t, f) => { ouvintes[t] = f },
  };
  vm.runInNewContext(readFileSync(new URL('../../sw.js', import.meta.url), 'utf8'), { self, URL });
  return { ouvintes, abertas, reclamado };
}
const evento = url => { let p; return { e: { notification: { close() {}, data: { url } }, waitUntil(x) { p = x } }, fim: () => p } };

test('separador não controlado: navigate falha e o aviso abre uma janela nova', async () => {
  const janela = { url: 'https://croquetada.exemplo/', navigate: async () => { throw new TypeError('não controlado') }, focus: async () => {} };
  const { ouvintes, abertas } = carregar([janela]);
  const ev = evento('/?semana=2026-12-07'); ouvintes.notificationclick(ev.e); await ev.fim();
  assert.deepEqual(abertas, ['https://croquetada.exemplo/?semana=2026-12-07']);
});

test('o service worker passa logo a controlar os separadores abertos', async () => {
  const { ouvintes, reclamado } = carregar([]);
  assert.ok(ouvintes.activate, 'sem activate');
  const ev = { waitUntil(p) { this.p = p } }; ouvintes.activate(ev); await ev.p;
  assert.equal(reclamado.length, 1);
});
