// Avisos no telemóvel (Web Push): o painel 🔔, a faixa do iPhone e a subscrição deste telemóvel.
// Fala com o Supabase só por três funções (avisos_guardar / avisos_ler / avisos_apagar) e pela função
// "avisos" (chave pública e aviso de teste). Nenhum segredo vive aqui: a anon key é pública.
(() => {
  const $ = s => document.querySelector(s);
  const dlg = $('#avisos'), corpo = $('#avisos-corpo'), msg = $('#avisos-msg'), faixa = $('#faixa-iphone');
  if (!dlg) return;
  const URL_SB = window.SUPABASE_URL || '', CHAVE_ANON = window.SUPABASE_ANON_KEY || '';
  const comSupabase = !!(window.supabase && URL_SB && !URL_SB.includes('O-TEU-PROJETO'));
  const ls = { get(k){ try { return localStorage.getItem(k) } catch (e) { return null } }, set(k, v){ try { localStorage.setItem(k, v) } catch (e) {} } };
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const instalado = navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  const suporta = !!(navigator.serviceWorker && 'PushManager' in window && 'Notification' in window);

  // ---- Supabase ----
  const cab = { apikey: CHAVE_ANON, Authorization: 'Bearer ' + CHAVE_ANON, 'Content-Type': 'application/json' };
  async function rpc(fn, corpo){
    const r = await fetch(`${URL_SB}/rest/v1/rpc/${fn}`, { method: 'POST', headers: cab, body: JSON.stringify(corpo) });
    if (!r.ok) throw new Error(`${fn} ${r.status}: ${await r.text()}`);
    return r.status === 204 ? null : r.json();
  }
  const funcao = (acao, corpo) => fetch(`${URL_SB}/functions/v1/avisos?acao=${acao}`,
    corpo ? { method: 'POST', headers: cab, body: JSON.stringify(corpo) } : { headers: cab });
  async function ler(endpoint){ const l = await rpc('avisos_ler', { p_endpoint: endpoint }); return l && l[0] ? l[0] : null }
  function guardar(sub, prefs){
    const j = sub.toJSON();
    return rpc('avisos_guardar', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_pessoa: ls.get('fds_id'),
      p_so_fds: ls.get('fds_vista') === 'fds', p_lembrete: prefs.lembrete, p_bom_dia: prefs.bom_dia, p_resumo: prefs.resumo });
  }
  async function subscricao(){
    if (!suporta) return null;
    const reg = await navigator.serviceWorker.getRegistration();
    return reg ? reg.pushManager.getSubscription() : null;
  }
  const paraBytes = b64 => { const s = (b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(s), c => c.charCodeAt(0)) };

  // ---- estados do painel ----
  let atual = null;   // { sub, prefs } quando este telemóvel tem avisos ligados
  async function estado(){
    if (!comSupabase) return 'sem-supabase';
    if (ios && !instalado) return 'iphone-safari';
    if (!suporta) return 'sem-suporte';
    if (!(ls.get('fds_nome') || '').trim()) return 'sem-nome';
    if (Notification.permission === 'denied') return 'recusado';
    const sub = await subscricao();
    if (sub && Notification.permission === 'granted') { const prefs = await ler(sub.endpoint); if (prefs) { atual = { sub, prefs }; return 'ativo' } }
    atual = null;
    return 'pode-ativar';
  }
  // com err: por baixo da frase, o erro real (para a pessoa o poder copiar e enviar)
  const dizer = (t, err) => {
    msg.textContent = t;
    if (!err) return;
    const d = document.createElement('small');
    d.className = 'avisos-erro';
    d.textContent = `${err.passo ? '[' + err.passo + '] ' : ''}${err.name || 'Erro'}: ${err.message || err}`.slice(0, 400);
    msg.append(d);
  };
  const INTERRUPTORES = [
    ['lembrete', 'av-lembrete', 'Lembrete ao domingo', 'às 19h, se ainda não marcaste a semana seguinte'],
    ['bom_dia', 'av-bom-dia', 'Quando um dia fica bom', 'quando quase todos estão livres (não se estiveres Ocupado)'],
    ['resumo', 'av-resumo', 'Resumo à quinta', 'às 18h, o melhor dia do fim de semana e dos dias seguintes'],
  ];
  const TEXTOS = {
    'sem-supabase': '<p>Os avisos precisam do Supabase ligado. Nesta versão local não há avisos.</p>',
    'iphone-safari': `<p>No iPhone, os avisos só chegam com a Croquetada no ecrã principal:</p>
      <ol class="passos"><li>Toca em Partilhar (o quadrado com a seta) no Safari</li><li>Escolhe «Adicionar ao ecrã principal»</li>
      <li>Abre a Croquetada pelo ícone novo</li><li>Escolhe quem és e toca em «Ativar avisos»</li></ol>
      <p class="nota">No ícone tens de escolher outra vez quem és. Precisa de iOS 16.4 ou mais recente.</p>`,
    'sem-suporte': '<p>Este browser não recebe avisos. No iPhone usa o Safari (e depois o ícone no ecrã principal); no Android, o Chrome.</p>',
    'sem-nome': '<p>Primeiro diz quem és: escreve o teu nome (ou escolhe-o em «Quem és tu?») e volta aqui.</p>',
    'recusado': `<p>Os avisos estão bloqueados neste telemóvel.</p>
      <p class="nota">No iPhone: Definições → Notificações → Croquetada → Permitir notificações. No Android: toca no cadeado ao lado do endereço → Notificações → Permitir. Depois volta aqui.</p>`,
    'pode-ativar': `<p>Recebe um lembrete ao domingo se te faltar marcar a semana, e um aviso quando um dia fica bom. Podes mudar isto depois.</p>
      <button type="button" class="btn" id="avisos-ativar">Ativar avisos</button>`,
  };
  function desenharAtivo(){
    const p = atual.prefs;
    corpo.innerHTML = `<div class="interruptores">${INTERRUPTORES.map(([k, id, titulo, sub]) =>
      `<div class="interruptor"><input type="checkbox" role="switch" id="${id}" data-pref="${k}"${p[k] ? ' checked' : ''}>
        <label for="${id}">${titulo}<small>${sub}</small></label></div>`).join('')}</div>
      <p class="nota">Nada entre as 23h e as 9h.</p>
      <div class="avisos-acoes"><button type="button" class="sec" id="avisos-teste">Enviar aviso de teste</button>
      <button type="button" class="linkbtn" id="avisos-desligar">Desligar avisos neste telemóvel</button></div>`;
  }
  async function mostrar(e){
    dlg.dataset.estado = e;
    $('#avisos-t').textContent = e === 'iphone-safari' ? 'Avisos no iPhone' : 'Avisos';
    if (e === 'ativo') desenharAtivo(); else corpo.innerHTML = TEXTOS[e];
  }
  async function abrir(){
    dizer('');
    if (!dlg.open) dlg.showModal();
    try { await mostrar(await estado()) } catch (err) { console.error(err); await mostrar('pode-ativar'); dizer('Não deu para ver o estado dos avisos. Tenta outra vez.', err) }
  }

  // ---- ações ----
  async function ativar(){
    dizer('');
    let passo = 'permissão';
    try {
      const perm = await Notification.requestPermission();   // tem de ser a primeira coisa depois do toque (o iPhone exige)
      if (perm !== 'granted') return mostrar(perm === 'denied' ? 'recusado' : 'pode-ativar');
      passo = 'service worker';
      const reg = await navigator.serviceWorker.register('sw.js');
      passo = 'chave';
      const r = await funcao('chave');
      if (!r.ok) throw new Error(`avisos ${r.status}: ${await r.text()}`);
      const { chave } = await r.json();
      passo = 'subscrição';
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: paraBytes(chave) });
      passo = 'guardar';
      const prefs = { lembrete: true, bom_dia: true, resumo: false };
      await guardar(sub, prefs);
      atual = { sub, prefs }; await mostrar('ativo'); dizer('Avisos ligados neste telemóvel.');
    } catch (err) {
      console.error(err);
      try { err.passo = passo } catch (_) {}
      dizer(/pessoa não existe/.test(err.message) ? 'Marca primeiro um dia (ou espera uns segundos que o teu nome fique guardado) e tenta outra vez.'
        : 'Não deu para ligar os avisos. Tenta outra vez.', err);
    }
  }
  async function mudarPref(input){
    const k = input.dataset.pref, antes = atual.prefs[k];
    atual.prefs = { ...atual.prefs, [k]: input.checked };
    try { await guardar(atual.sub, atual.prefs); dizer('') }
    catch (err) { console.error(err); atual.prefs = { ...atual.prefs, [k]: antes }; input.checked = antes; dizer('Não deu para guardar. Tenta outra vez.', err) }
  }
  async function testar(){
    const j = atual.sub.toJSON();
    try {
      const r = await funcao('teste', { endpoint: j.endpoint, auth: j.keys.auth });
      dizer(r.ok ? 'Aviso de teste enviado.' : r.status === 429 ? 'Já enviaste 3 testes nesta hora.'
        : r.status === 404 ? 'Este telemóvel não está registado. Desliga e volta a ativar os avisos.' : 'Não deu para enviar o teste. Tenta outra vez.',
        r.ok || r.status === 429 || r.status === 404 ? undefined : new Error(`avisos ${r.status}: ${await r.text()}`));
    } catch (err) { console.error(err); dizer('Não deu para enviar o teste. Tenta outra vez.', err) }
  }
  async function desligar(){
    try {
      await rpc('avisos_apagar', { p_endpoint: atual.sub.endpoint });
      await atual.sub.unsubscribe();
      atual = null; await mostrar('pode-ativar'); dizer('Avisos desligados neste telemóvel.');
    } catch (err) { console.error(err); dizer('Não deu para desligar. Tenta outra vez.', err) }
  }
  // trocar de nome ou de vista: a subscrição deste telemóvel acompanha
  async function acompanhar(){
    if (!comSupabase || !suporta || Notification.permission !== 'granted') return;
    try {
      const sub = await subscricao(); if (!sub) return;
      const prefs = await ler(sub.endpoint); if (!prefs) return;
      await guardar(sub, prefs); if (atual) atual = { sub, prefs };
    } catch (err) { console.error(err) }
  }

  $('#avisos-btn').addEventListener('click', abrir);
  $('#avisos-fechar').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', e => {
    if (e.target === dlg) return dlg.close();   // toque fora do painel
    if (e.target.id === 'avisos-ativar') return ativar();
    if (e.target.id === 'avisos-teste') return testar();
    if (e.target.id === 'avisos-desligar') return desligar();
  });
  dlg.addEventListener('change', e => { if (e.target.dataset && e.target.dataset.pref && atual) mudarPref(e.target) });
  document.addEventListener('croquetada:pessoa', acompanhar);
  document.addEventListener('croquetada:vista', acompanhar);

  // faixa: só no Safari do iPhone, até ser fechada
  if (faixa && comSupabase && ios && !instalado && ls.get('avisos_faixa') !== 'fechada') faixa.hidden = false;
  $('#faixa-ver').addEventListener('click', abrir);
  $('#faixa-fechar').addEventListener('click', () => { faixa.hidden = true; ls.set('avisos_faixa', 'fechada') });
})();
