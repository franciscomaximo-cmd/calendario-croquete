// Edge Function "avisos" (Supabase). Cola este ficheiro, o servico.js e o regras.js no editor do painel
// (Edge Functions → Deploy a new function → Via Editor) — ver AVISOS.md.
// Segredos (Edge Functions → Secrets): VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT, AVISOS_SEGREDO.
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY o Supabase já dá a todas as funções; nunca saem daqui.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import webpush from 'npm:web-push@3.6.7';
import { criarServico } from './servico.js';

const env = (k: string) => Deno.env.get(k) ?? '';
const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const vapid = { subject: env('VAPID_SUBJECT'), publicKey: env('VAPID_PUBLIC'), privateKey: env('VAPID_PRIVATE') };

const falhou = (e: unknown) => { if (e) throw e; };
const db = {
  pessoas: async () => { const { data, error } = await sb.from('pessoas').select('id,nome'); falhou(error); return data ?? []; },
  disp: async (desde: string, ate: string) => {
    const { data, error } = await sb.from('disponibilidade').select('pessoa_id,dia,estado,atualizado_em').gte('dia', desde).lte('dia', ate);
    falhou(error); return data ?? [];
  },
  subs: async () => { const { data, error } = await sb.from('avisos_subscricoes').select('*'); falhou(error); return data ?? []; },
  sub: async (endpoint: string) => {
    const { data, error } = await sb.from('avisos_subscricoes').select('*').eq('endpoint', endpoint).maybeSingle(); falhou(error); return data;
  },
  config: async () => { const { data, error } = await sb.from('avisos_config').select('so_para').eq('id', 1).maybeSingle(); falhou(error); return data ?? { so_para: null }; },
  registar: async (tipo: string, chave: string) => {
    const { error } = await sb.from('avisos_enviados').upsert({ tipo, chave }, { onConflict: 'tipo,chave', ignoreDuplicates: true }); falhou(error);
  },
  contarTestes: async (endpoint: string, desde: string) => {
    const { count, error } = await sb.from('avisos_testes').select('endpoint', { count: 'exact', head: true }).eq('endpoint', endpoint).gte('enviado_em', desde);
    falhou(error); return count ?? 0;
  },
  registarTeste: async (endpoint: string) => { const { error } = await sb.from('avisos_testes').insert({ endpoint }); falhou(error); },
  apagarSub: async (endpoint: string) => { const { error } = await sb.from('avisos_subscricoes').delete().eq('endpoint', endpoint); falhou(error); },
  // grava e diz se foi esta chamada a gravar (as já existentes não voltam): só uma de duas chamadas simultâneas ganha
  reivindicar: async (tipo: string, chave: string) => {
    const { data, error } = await sb.from('avisos_enviados').upsert({ tipo, chave }, { onConflict: 'tipo,chave', ignoreDuplicates: true }).select('chave');
    falhou(error); return (data ?? []).length > 0;
  },
  libertar: async (tipo: string, chave: string) => { const { error } = await sb.from('avisos_enviados').delete().eq('tipo', tipo).eq('chave', chave); falhou(error); },
  // só uma chamada por subscrição e por dia de calendário consegue (no máximo um aviso de dia bom por dia)
  reservarBomDia: async (endpoint: string, dia: string) => {
    const { data, error } = await sb.from('avisos_subscricoes').update({ ultimo_bom_dia: dia }).eq('endpoint', endpoint)
      .or(`ultimo_bom_dia.is.null,ultimo_bom_dia.neq.${dia}`).select('endpoint');
    falhou(error); return (data ?? []).length > 0;
  },
};

// Web Push: dura 12 h (um aviso velho não chega a meio da noite seguinte); 404/410 = telemóvel já não existe
async function enviar(s: { endpoint: string; p256dh: string; auth: string }, msg: unknown) {
  try {
    await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 43200, vapidDetails: vapid });
    return { ok: true, expirada: false };
  } catch (e) {
    const codigo = (e as { statusCode?: number }).statusCode;
    console.error('envio falhou', codigo, (e as Error).message);
    return { ok: false, expirada: codigo === 404 || codigo === 410 };
  }
}

const servico = criarServico({ db, enviar, agora: () => new Date(), env: { VAPID_PUBLIC: vapid.publicKey, AVISOS_SEGREDO: env('AVISOS_SEGREDO') } });
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-avisos-segredo, authorization, apikey',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const url = new URL(req.url);
    const corpo = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const acao = url.searchParams.get('acao') ?? corpo.acao ?? '';
    const r = await servico.tratar({ metodo: req.method, acao, corpo, segredo: req.headers.get('x-avisos-segredo') });
    return new Response(JSON.stringify(r.corpo), { status: r.status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  } catch (e) {
    console.error('erro', (e as Error).message);
    return new Response(JSON.stringify({ erro: 'interno' }), { status: 500, headers: { ...CORS, 'Content-Type': 'application/json' } });
  }
});
