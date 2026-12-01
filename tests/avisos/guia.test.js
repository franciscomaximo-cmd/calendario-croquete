// O guia AVISOS.md: os segredos entram antes de publicar a função (a função lê-os ao arrancar),
// e o diagnóstico mostra a resposta da função (o histórico do cron diz "sucesso" mesmo quando ela falha).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const guia = readFileSync(new URL('../../AVISOS.md', import.meta.url), 'utf8');

test('segredos da função antes de a publicar', () => {
  const segredos = guia.indexOf('| `VAPID_PRIVATE` |'), publicar = guia.indexOf('Deploy a new function');
  assert.ok(segredos > 0 && publicar > 0 && segredos < publicar, `segredos em ${segredos}, publicar em ${publicar}`);
});

test('diagnóstico mostra a resposta da função', () => {
  assert.match(guia, /net\._http_response/);
});
