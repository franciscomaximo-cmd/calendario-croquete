// Serviço da função "avisos": decide o que enviar e a quem. A base de dados (db) e o envio (enviar)
// chegam de fora — no Supabase vêm do index.ts; nos testes são falsos. Ver regras.js para as regras.
import * as R from './regras.js';

const SEMANAS = 6;   // dias bons: de hoje até ao fim das semanas que o site mostra por defeito

// comparação sem atalhos (não revela pelo tempo quantos caracteres acertaram)
function igual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function criarServico({ db, enviar, agora, env }) {
  const ok = corpo => ({ status: 200, corpo });

  // envia e trata das subscrições que já não existem (404/410)
  async function mandar(sub, msg) {
    const r = await enviar(sub, msg);
    if (r && r.expirada) await db.apagarSub(sub.endpoint);
    return !!(r && r.ok && !r.expirada);
  }

  async function contexto() {
    const now = agora(), hoje = R.horaLisboa(now).dia;
    const [pessoas, todasSubs, config] = await Promise.all([db.pessoas(), db.subs(), db.config()]);
    const disp = await db.disp(R.somaDias(hoje, -7), R.somaDias(hoje, SEMANAS * 7 + 7));
    const teste = !!(config && config.so_para);
    const subs = teste ? todasSubs.filter(s => s.pessoa_id === config.so_para) : todasSubs;
    return { now, hoje, pessoas, disp, subs, teste };
  }

  async function lembretes(cx, forcar = false) {
    const semana = R.proximaSemana(cx.hoje), chave = R.chaveRegisto('lembrete', semana.inicio, cx.teste);
    // reivindicar antes de enviar: se duas chamadas correrem ao mesmo tempo, só uma ganha
    if (!forcar && !(await db.reivindicar('lembrete', chave))) return 0;
    const alvo = forcar ? cx.subs : cx.subs.filter(s => s.lembrete && R.faltaMarcar(s, semana, cx.disp));
    let n = 0; for (const s of alvo) if (await mandar(s, R.mensagemLembrete(semana))) n++;
    return n;
  }

  async function resumos(cx, forcar = false) {
    const chave = R.chaveRegisto('resumo', cx.hoje, cx.teste);
    if (!forcar && !(await db.reivindicar('resumo', chave))) return 0;
    // fim de semana = a próxima sexta a domingo (à quinta: amanhã a domingo); a seguir = daí até ao fim da semana seguinte
    const dow = R.horaLisboa(cx.now).dow, ateSexta = (5 - dow + 7) % 7;
    const sexta = R.somaDias(cx.hoje, ateSexta), domingo = R.somaDias(sexta, 2);
    const fds = R.melhorDia([sexta, R.somaDias(sexta, 1), domingo], cx.pessoas, cx.disp);
    const seguinte = R.melhorDia(Array.from({ length: 7 }, (_, i) => R.somaDias(domingo, i + 1)), cx.pessoas, cx.disp);
    const msg = R.mensagemResumo(fds, seguinte);
    const alvo = forcar ? cx.subs : cx.subs.filter(s => s.resumo);
    let n = 0; for (const s of alvo) if (await mandar(s, msg)) n++;
    return n;
  }

  // avisa um dia bom a quem ainda não o recebeu; quem o tornou bom fica registado como "já tratado"
  async function avisarDia(cx, dia, excluir) {
    const aval = R.avaliarDia(dia, cx.pessoas, cx.disp);
    if (!aval.bom) return 0;
    const chaveDe = s => R.chaveRegisto('bom_dia', dia + ':' + s.endpoint, cx.teste);
    for (const s of cx.subs.filter(s => s.pessoa_id === excluir)) await db.registar('bom_dia', chaveDe(s));
    let n = 0;
    for (const s of R.destinatariosBomDia(dia, cx.subs, cx.disp, excluir, cx.hoje)) {
      // reservar este dia para esta subscrição e o lugar de hoje (no máximo um aviso de dia bom por dia de calendário);
      // as duas reservas são atómicas na base de dados, por isso chamadas simultâneas não repetem avisos
      if (!(await db.reivindicar('bom_dia', chaveDe(s)))) continue;
      if (!(await db.reservarBomDia(s.endpoint, cx.hoje))) { await db.libertar('bom_dia', chaveDe(s)); continue; }   // já houve um hoje: fica para amanhã
      s.ultimo_bom_dia = cx.hoje;
      if (await mandar(s, R.mensagemBomDia(dia, aval, cx.pessoas))) n++;
    }
    return n;
  }
  async function varrerDiasBons(cx) {
    let n = 0;
    for (const dia of R.diasBons(cx.hoje, R.somaDias(cx.hoje, SEMANAS * 7), cx.pessoas, cx.disp))
      n += await avisarDia(cx, dia, R.quemTornouBom(dia, cx.disp));
    return n;
  }

  async function tratar({ metodo, acao, corpo = {}, segredo }) {
    if (acao === 'chave') return ok({ chave: env.VAPID_PUBLIC });

    if (acao === 'teste') {   // só para a subscrição que pede, no máximo 3 por hora
      const s = corpo.endpoint ? await db.sub(corpo.endpoint) : null;
      if (!s || !igual(s.auth, corpo.auth)) return { status: 404, corpo: { erro: 'sem-subscricao' } };
      const umaHora = new Date(agora().getTime() - 3600e3).toISOString();
      if (await db.contarTestes(s.endpoint, umaHora) >= 3) return { status: 429, corpo: { erro: 'limite' } };
      await db.registarTeste(s.endpoint);
      return (await mandar(s, R.mensagemTeste())) ? ok({ enviado: true }) : { status: 410, corpo: { erro: 'expirada' } };
    }

    if (!['hora', 'bom_dia', 'forcar'].includes(acao)) return { status: 400, corpo: { erro: 'acao' } };
    if (!igual(segredo || '', env.AVISOS_SEGREDO || '') || !env.AVISOS_SEGREDO) return { status: 401, corpo: { erro: 'segredo' } };
    const cx = await contexto();

    if (acao === 'hora') {
      const feito = {};
      for (const t of R.tarefasDaHora(cx.now))
        feito[t] = t === 'lembrete' ? await lembretes(cx) : t === 'resumo' ? await resumos(cx) : await varrerDiasBons(cx);
      return ok(feito);
    }
    if (acao === 'bom_dia') {
      if (R.emSilencio(cx.now) || !/^\d{4}-\d{2}-\d{2}$/.test(corpo.dia || '')) return ok({ adiado: true });   // as 9h apanham
      if (corpo.dia < cx.hoje) return ok({ passado: true });   // um dia que já passou nunca é anunciado
      return ok({ bom_dia: await avisarDia(cx, corpo.dia, corpo.pessoa_id || null) });
    }
    // forcar: para testar a entrega; ignora a hora, o registo e as preferências (respeita o modo de teste)
    if (corpo.tipo === 'lembrete') return ok({ lembrete: await lembretes(cx, true) });
    if (corpo.tipo === 'resumo') return ok({ resumo: await resumos(cx, true) });
    if (corpo.tipo === 'bom_dia') {
      const dia = R.diasBons(cx.hoje, R.somaDias(cx.hoje, SEMANAS * 7), cx.pessoas, cx.disp)[0];
      const msg = dia ? R.mensagemBomDia(dia, R.avaliarDia(dia, cx.pessoas, cx.disp), cx.pessoas)
        : { title: 'Teste: dia bom', body: 'Agora nenhum dia está bom, mas o aviso chega a este telemóvel.', url: '/' };
      let n = 0; for (const s of cx.subs) if (await mandar(s, msg)) n++;
      return ok({ bom_dia: n });
    }
    return { status: 400, corpo: { erro: 'tipo' } };
  }

  return { tratar };
}
