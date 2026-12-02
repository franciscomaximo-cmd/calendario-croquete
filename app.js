{
const MES = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const DIAS = ['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'];
const LABEL = {y:'Livre', m:'Talvez', n:'Ocupado'};
const $ = s => document.querySelector(s);
const iso = d => d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const fmt = d => d.getDate()+' '+MES[d.getMonth()];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// Estado
let weeksShown = 6;
let pessoas = {};   // id -> nome
let disp = {};      // id -> { 'AAAA-MM-DD': 'y'|'m'|'n' }
let notas = {};     // id -> { 'AAAA-MM-DD': motivo do "Ocupado" }
let notaAberta = null;   // dia com o campo "Porquê?" aberto: só um de cada vez
let temNota = true;      // false se a coluna "nota" ainda não existir no Supabase (nota.sql por correr)
let sb = null;
let souNovo = false;  // escolheu "Sou novo no grupo" (ou tocou num dia): não mostrar o "Quem és tu?"
let ideias = {};      // dia -> [{ id, pessoa_id, texto, onde, criado_em }], das mais antigas para as mais novas
let temIdeias = true; // false se a tabela "ideias" ainda não existir no Supabase (ideias.sql por correr)
const ideiasAbertas = new Set();   // dias com as ideias abertas (o melhor dia abre sozinho)
let ideiaRascunho = null;          // ideia a ser escrita: { k, id (null = nova), texto, onde }; sobrevive aos redesenhos

// Identidade: um id aleatório guardado neste browser
const store = {
  get(k){ try { return localStorage.getItem(k) } catch(e){ return null } },
  set(k,v){ try { localStorage.setItem(k,v) } catch(e){} }
};
let myId = store.get('fds_id');
if (!myId) { myId = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())+Math.random().toString(16).slice(2)); store.set('fds_id', myId); }

let soFds = store.get('fds_vista') === 'fds';

function mondays(n){
  const t = new Date(); t.setHours(0,0,0,0);
  const seg = new Date(t); seg.setDate(t.getDate() - (t.getDay()+6)%7);   // getDay: 0=domingo
  return Array.from({length:n}, (_,i) => { const d = new Date(seg); d.setDate(seg.getDate()+7*i); return d });
}
// avisos.js ouve estes eventos para manter a subscrição deste telemóvel certa (pessoa e vista)
const avisar = (nome, detail) => document.dispatchEvent(new CustomEvent(nome, { detail }));
const nameOf = id => (pessoas[id] && pessoas[id].trim()) || 'Sem nome';
const mine = () => disp[myId] || (disp[myId] = {});
// Texto escrito por pessoas: espaços juntos, sem pontas, no máximo 40 caracteres (contados como o Postgres)
const limpa = (s, n) => Array.from(String(s || '').replace(/\s+/g, ' ').trim()).slice(0, n).join('').trim();
const limpaNota = s => limpa(s, 40);
const notaDe = (id, k) => limpaNota((notas[id] || {})[k]);
const poeNota = (k, t) => { const n = notas[myId] || (notas[myId] = {}); if (t) n[k] = t; else delete n[k] };
const rotulo = k => { const d = new Date(k+'T00:00'); return DIAS[(d.getDay()+6)%7].toLowerCase()+', '+fmt(d) };

// O teu motivo num dia em que estás Ocupado: campo aberto, ou texto com "editar"/"acrescentar motivo"
function motivoHtml(k){
  if (!temNota || mine()[k] !== 'n') return '';
  const nota = notaDe(myId, k);
  if (notaAberta === k) return `<div class="motivo">
    <label class="nota-lbl" for="nota-${k}">Estás ausente porque vais praticar o coito ou vais à saída de solteiros? Se quiseres, justifica a tua ausência.<span class="vh"> (${rotulo(k)})</span></label>
    <input type="text" class="nota-in" id="nota-${k}" data-k="${k}" maxlength="40" value="${esc(nota)}" placeholder="ex.: exame"
      aria-describedby="vis-${k}" enterkeyhint="done" autocomplete="off">
    <small id="vis-${k}">Visível para todo o grupo.</small></div>`;
  return `<div class="motivo">${nota ? `<span>Motivo: <b>${esc(nota)}</b></span>` : ''}
    <button type="button" class="linkbtn mini" data-nota="${k}" aria-label="${nota ? 'Editar o teu motivo' : 'Acrescentar motivo'} de ${rotulo(k)}">${nota ? 'editar' : 'acrescentar motivo'}</button></div>`;
}
// Etiqueta de quem respondeu; no Ocupado, o motivo fica à vista ("Rui · exame"), sem depender de hover
function chipHtml(a, k){
  const nota = a.v === 'n' ? notaDe(a.id, k) : '';
  return `<span class="chip ${a.v}${nota ? ' com-nota' : ''}" data-id="${a.id}" title="${LABEL[a.v]}"><span class="nm">${esc(nameOf(a.id))}</span>`
    + (a.v === 'm' ? '<span aria-hidden="true">?</span>' : '')
    + (nota ? `<span class="nt" aria-hidden="true"> · ${esc(nota)}</span>` : '')
    + `<span class="vh"> (${LABEL[a.v].toLowerCase()}${nota ? ': '+esc(nota) : ''})</span></span>`;
}
// ---- Ideias do dia (o quê e onde), de quem está Livre ou Talvez ----
// Chave secreta deste telemóvel: o Supabase só deixa editar ou apagar uma ideia com a chave de quem a deu
function chave(){
  let c = store.get('fds_chave');
  if (!/^[0-9a-f]{64}$/.test(c || '')) {
    c = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
    store.set('fds_chave', c);
  }
  return c;
}
function ideiaFormHtml(k){
  const r = ideiaRascunho, id = 'ideia-' + k;
  // título focável: ao abrir, o foco vai para aqui (o leitor de ecrã anuncia-o) e o teclado só abre ao tocar no campo
  return `<form class="ideia-form" data-k="${k}" aria-labelledby="${id}-titulo">
    <p class="ideia-form-t" id="${id}-titulo" tabindex="-1">${r.id ? 'Editar ideia' : 'Nova ideia'}</p>
    <label for="${id}-t">O quê?</label><input type="text" id="${id}-t" name="texto" maxlength="80" required value="${esc(r.texto)}" placeholder="ex.: beber minis e comer bananas" autocomplete="off" enterkeyhint="next">
    <label for="${id}-o">Onde? (opcional)</label><input type="text" id="${id}-o" name="onde" maxlength="60" value="${esc(r.onde)}" placeholder="ex.: junto à linha férrea" autocomplete="off" enterkeyhint="done">
    <div class="botoes"><button type="submit">Guardar</button><button type="button" class="linkbtn" data-ideia-cancelar="${k}">Cancelar</button></div></form>`;
}
// topo = é o melhor dia: as ideias ficam abertas e sem "Fechar"
function ideiasHtml(k, topo){
  if (!temIdeias) return '';
  const lista = ideias[k] || [];
  const form = !!ideiaRascunho && ideiaRascunho.k === k;
  const podeDar = (mine()[k] === 'y' || mine()[k] === 'm') && lista.filter(i => i.pessoa_id === myId).length < 3;
  if (!lista.length && !podeDar && !form) return '';
  const quando = `<span class="vh"> para ${rotulo(k)}</span>`;
  if (!(topo || form || ideiasAbertas.has(k))) return lista.length
    ? `<button type="button" class="ideias-btn" data-ideias="${k}" aria-expanded="false">💡 ${lista.length} ${lista.length === 1 ? 'ideia' : 'ideias'}${quando}</button>`
    : `<button type="button" class="ideias-btn" data-ideia-nova="${k}">💡 Dar uma ideia${quando}</button>`;
  const itens = lista.map(i => {
    if (form && ideiaRascunho.id === i.id) return ideiaFormHtml(k);
    const id = esc(i.id);
    return `<div class="ideia" data-id="${id}"><b>${esc(i.texto)}</b>${i.onde ? ` · <span class="onde">📍 ${esc(i.onde)}</span>` : ''}
      <br><span class="quem">${esc(nameOf(i.pessoa_id))}</span>${(disp[i.pessoa_id] || {})[k] === 'n' ? '<span class="ja"> · já não pode</span>' : ''}
      ${i.pessoa_id === myId ? `<span class="ideia-acoes"><button type="button" class="linkbtn mini" data-ideia-editar="${id}" data-k="${k}">editar</button><button type="button" class="linkbtn mini" data-ideia-apagar="${id}">apagar</button></span>` : ''}</div>`;
  }).join('');
  const nova = form && !ideiaRascunho.id ? ideiaFormHtml(k) : podeDar && !form ? `<button type="button" class="linkbtn" data-ideia-nova="${k}">+ Dar uma ideia</button>` : '';
  const fechar = topo ? '' : `<button type="button" class="linkbtn" data-ideias-fechar="${k}" aria-expanded="true">Fechar</button>`;
  return `<div class="ideias" id="ideias-${k}"><p class="t">💡 Ideias</p>${itens}${nova}${fechar}</div>`;
}
// Só troca as ideias desse dia (como o motivo): um render completo perdia o toque
function atualizarIdeias(k, focar){
  const s = document.querySelector(`.ideias-slot[data-k="${k}"]`);
  if (s) s.innerHTML = ideiasHtml(k, !!melhorAtual && melhorAtual.k === k);
  const f = focar && s && s.querySelector(focar); if (f) f.focus();
}
let aGuardarIdeia = false;   // dois toques seguidos em Guardar não criam a ideia duas vezes
async function guardarIdeia(){
  const r = ideiaRascunho; if (!r || aGuardarIdeia) return;
  const texto = limpa(r.texto, 80), onde = limpa(r.onde, 60);
  if (!texto) return toast('Escreve a ideia.', true);
  if (!sb) return toast('Sem Supabase: as ideias não ficam guardadas.', true);
  aGuardarIdeia = true;
  let error;
  try {
    if (!r.id && !(await ensurePessoa())) return;
    ({ error } = r.id
      ? await sb.rpc('ideia_editar', { p_id: r.id, p_chave: chave(), p_texto: texto, p_onde: onde || null })
      : await sb.rpc('ideia_criar', { p_pessoa: myId, p_chave: chave(), p_dia: r.k, p_texto: texto, p_onde: onde || null }));
  } finally { aGuardarIdeia = false }
  if (error) return toast(error.code === 'P0001' ? error.message : erroPt('guardar a ideia', error), true);   // P0001: frase do ideias.sql
  if (ideiaRascunho === r) ideiaRascunho = null;
  ideiasAbertas.add(r.k);
  toast('Ideia guardada.');
  carregar().catch(err => status('Erro a atualizar: '+(err.message || err), true));
}
async function apagarIdeia(id){
  if (!sb) return;
  const { error } = await sb.rpc('ideia_apagar', { p_id: id, p_chave: chave() });
  if (error) return toast(error.code === 'P0001' ? error.message : erroPt('apagar a ideia', error), true);
  if (ideiaRascunho && ideiaRascunho.id === id) ideiaRascunho = null;
  toast('Ideia apagada.');
  carregar().catch(err => status('Erro a atualizar: '+(err.message || err), true));
}
document.addEventListener('input', e => {
  const f = ideiaRascunho && e.target.closest && e.target.closest('.ideia-form');
  if (f && f.dataset.k === ideiaRascunho.k) ideiaRascunho[e.target.name] = e.target.value;
});
document.addEventListener('submit', e => {
  const f = e.target.closest('.ideia-form'); if (!f) return;
  e.preventDefault(); if (ideiaRascunho && f.dataset.k === ideiaRascunho.k) guardarIdeia();
});

// Só troca o bloco do motivo (e a tua etiqueta) desse dia: um render completo substituía o botão em que se tocou a seguir e o clique perdia-se
function atualizarMotivo(k){
  const m = document.querySelector(`#d-${k} .motivo`);
  if (m) m.outerHTML = motivoHtml(k);
  const c = document.querySelector(`#d-${k} .chip[data-id="${myId}"]`);
  if (c && mine()[k]) c.outerHTML = chipHtml({ id: myId, v: mine()[k] }, k);
}

let aRedesenhar = false, renderPendente = false, maisPendente = false;

// ---- "Copiar resumo para o grupo": texto para colar no Instagram ----
let melhorAtual = null;
const BOTAO_COPIAR = '<button type="button" class="linkbtn copiar" id="copiar">Copiar resumo para o grupo</button>';
function textoResumo(){
  const lista = l => new Intl.ListFormat('pt-PT').format(l);
  const nomesDe = v => melhorAtual.ans.filter(a => a.v === v).map(a => nameOf(a.id));
  const l1 = melhorAtual
    ? `🗓️ Croquetada — melhor dia: ${melhorAtual.name.toLowerCase()}, ${fmt(melhorAtual.d)} (${lista(nomesDe('y'))}${melhorAtual.m ? '; talvez ' + lista(nomesDe('m')) : ''}).`
    : '🗓️ Croquetada — ainda ninguém está livre.';
  // quem tem nome e não marcou nada na próxima semana (segunda a domingo), como o lembrete de domingo
  const seg = mondays(2)[1], dom = new Date(seg); dom.setDate(seg.getDate() + 6);
  const dias = Array.from({ length: 7 }, (_, i) => { const d = new Date(seg); d.setDate(seg.getDate() + i); return iso(d) });
  const intervalo = seg.getMonth() === dom.getMonth() ? `${seg.getDate()} a ${fmt(dom)}` : `${fmt(seg)} a ${fmt(dom)}`;
  const falta = Object.keys(pessoas).filter(id => pessoas[id].trim() && !dias.some(k => (disp[id] || {})[k]))
    .map(nameOf).sort((a, b) => a.localeCompare(b, 'pt'));
  const l2 = falta.length ? `Ainda falta marcar a semana de ${intervalo}: ${lista(falta)}.` : `Já toda a gente marcou a semana de ${intervalo}.`;
  return [l1, l2, location.origin + '/'].join('\n');
}
async function copiarResumo(){
  const texto = textoResumo();
  try { await navigator.clipboard.writeText(texto); toast('Copiado.') }
  catch (e) {   // sem acesso à área de transferência: mostrar o texto já selecionado para copiar à mão
    const b = $('#best'); let caixa = b.querySelector('.copia-mao');
    if (!caixa) { caixa = document.createElement('div'); caixa.className = 'copia-mao'; caixa.innerHTML = '<p>Copia à mão:</p><textarea readonly rows="4" aria-label="Resumo para copiar"></textarea>'; b.append(caixa) }
    const t = caixa.querySelector('textarea'); t.value = texto; t.focus(); t.select();
  }
}
// "Ver mais semanas": +4 folhas e avança para a primeira nova
function maisSemanas(){ const antes = weeksShown; weeksShown += 4; render(); Folhas.irPara(antes) }
function render(){
  // a meio de uma dobra o DOM das folhas não pode ser refeito: redesenha quando a folha assentar (aoAcabar)
  if (Folhas.ocupado()) { renderPendente = true; return }
  renderPendente = false;
  // quem está a escrever o motivo não perde o texto, o foco nem o cursor quando a página se redesenha (ex.: tempo real)
  const ativo = document.activeElement;
  const rascunho = ativo && ativo.classList.contains('nota-in') ? { k: ativo.dataset.k, v: ativo.value, a: ativo.selectionStart, b: ativo.selectionEnd } : null;
  const folhaFoco = ativo && ativo.classList.contains('folha') ? ativo.dataset.i : null;   // foco no teclado fica na folha refeita
  const campoIdeia = ativo && ativo.closest && ativo.closest('.ideia-form') ? { n: ativo.name, t: ativo.classList.contains('ideia-form-t'), a: ativo.selectionStart, b: ativo.selectionEnd } : null;   // o texto vem do ideiaRascunho
  aRedesenhar = true;
  try { desenhar() } finally { aRedesenhar = false }
  const ci = campoIdeia && ideiaRascunho && document.querySelector(`.ideia-form[data-k="${ideiaRascunho.k}"] ${campoIdeia.t ? '.ideia-form-t' : `input[name="${campoIdeia.n}"]`}`);
  if (ci) { ci.focus({ preventScroll: true }); if (!campoIdeia.t) ci.setSelectionRange(campoIdeia.a, campoIdeia.b) }
  if (folhaFoco !== null) { const f = document.querySelector(`#weeks > .folha[data-i="${folhaFoco}"]`); if (f) f.focus({ preventScroll: true }) }
  const i = rascunho && document.querySelector(`.nota-in[data-k="${rascunho.k}"]`);
  if (i) { i.value = rascunho.v; i.focus({ preventScroll: true }); i.setSelectionRange(rascunho.a, rascunho.b) }
}
function desenhar(){
  const ids = Object.keys(disp).filter(id => Object.keys(disp[id]).length);
  const grupo = new Set([...Object.keys(pessoas), ...ids]).size || 1;
  const hoje = iso(new Date());
  const cands = [];
  $('#weeks').classList.toggle('only-we', soFds);
  $('#weeks').innerHTML = mondays(weeksShown).map((seg,wi) => {
    const dom = new Date(seg); dom.setDate(seg.getDate()+6);
    const passados = []; let porMarcar = 0, marcados = 0;
    const days = DIAS.map((name,off) => {
      if (soFds && off < 4) return '';
      const d = new Date(seg); d.setDate(seg.getDate()+off); const k = iso(d);
      const past = k < hoje;
      if (past) passados.push(name); else { porMarcar++; if (mine()[k]) marcados++ }
      const ans = ids.map(id => ({id, v: disp[id][k]})).filter(a => a.v)
                     .sort((a,b) => 'ymn'.indexOf(a.v)-'ymn'.indexOf(b.v) || nameOf(a.id).localeCompare(nameOf(b.id)));
      const y = ans.filter(a => a.v==='y').length, m = ans.filter(a => a.v==='m').length;
      if (!past && y > 0) cands.push({y, m, k, name, d, ans});
      const my = mine()[k] || '';
      return `<div class="day${off>=5 ? ' we' : ''}${past ? ' past' : ''}" data-k="${k}" id="d-${k}">
        <div class="dname">${name}<span class="n">${fmt(d)}</span></div>
        <div class="bar" role="img" aria-label="${y} ${y===1 ? 'livre' : 'livres'}, ${m} talvez, de ${grupo}"><i class="m" style="--v:${(y+m)/grupo}"></i><i class="y" style="--v:${y/grupo}"></i></div>
        <div class="who">${ans.map(a => chipHtml(a, k)).join('')}</div>
        ${past ? '' : `<div class="pick" role="group" aria-label="A tua disponibilidade, ${name} ${fmt(d)}">
          ${['y','m','n'].map(v => `<button type="button" class="${v}" data-k="${k}" data-v="${v}" aria-pressed="${my===v}"><svg class="ok" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8"/></svg>${LABEL[v]}</button>`).join('')}
        </div>${motivoHtml(k)}<div class="ideias-slot" data-k="${k}">${ideiasHtml(k, false)}</div>`}</div>`;
    }).join('');
    const title = wi===0 ? 'Esta semana' : wi===1 ? 'Próxima semana' : 'Semana de '+fmt(seg);
    const range = wi < 2 ? `${fmt(seg)} – ${fmt(dom)}` : `até ${fmt(dom)}`;
    // no telemóvel os dias passados ficam numa só linha (o CSS esconde os .day.past)
    const pastline = passados.length ? `<p class="pastline">${passados.length===1 ? passados[0]+' já passou.' : passados[0]+' a '+passados.at(-1).toLowerCase()+' já passaram.'}</p>` : '';
    const feito = !porMarcar ? '' : marcados === porMarcar ? ' · <b class="feito">marcaste tudo</b>' : ` · marcaste ${marcados} de ${porMarcar}`;
    // cada semana é uma folha do bloco (folhas.js trata da dobra); .clip/.conteudo/.vinco/.sombra-baixo são do motor
    return `<article class="folha wk" data-i="${wi}" role="group" aria-label="${title}, ${fmt(seg)} a ${fmt(dom)}" tabindex="-1"><div class="clip"><div class="conteudo"><header><h2>${title}</h2><small>${range}${feito}</small></header><div class="days">${pastline}${days}</div></div><div class="vinco"></div></div><div class="sombra-baixo"></div></article>`;
  }).join('');
  Folhas.refazer();

  // Mais livres primeiro, depois mais "talvez", depois o mais cedo
  cands.sort((a,b) => b.y-a.y || b.m-a.m || a.k.localeCompare(b.k));
  const best = cands[0];
  melhorAtual = best || null;
  const b = $('#best');
  if (best) {
    b.className = 'best';
    const conta = c => `${c.y} ${c.y===1 ? 'livre' : 'livres'}${c.m ? ` e ${c.m} talvez` : ''}`;
    const nomes = v => new Intl.ListFormat('pt-PT').format(best.ans.filter(a => a.v===v).map(a => esc(nameOf(a.id))));
    b.innerHTML = `<h2 class="t"><span class="lbl">Melhor dia:</span> <a href="#d-${best.k}">${best.name}, ${fmt(best.d)}</a></h2>
      <p class="s"><span class="nomes">${nomes('y')}</span>${best.m ? ` · talvez ${nomes('m')}` : ''}</p>
      ${cands.length > 1 ? `<p class="top3"><b>Também dá:</b> ${cands.slice(1,3).map(c =>
        `<a href="#d-${c.k}">${c.name}, ${fmt(c.d)}</a> (${conta(c)})`).join(' · ')}</p>` : ''}${BOTAO_COPIAR}`;
    const el = document.querySelector(`.day[data-k="${best.k}"]`); if (el) el.classList.add('top');
    atualizarIdeias(best.k);   // no melhor dia as ideias ficam abertas
  } else {
    b.className = 'best empty';
    // curto: numa linha; a explicação só enquanto ninguém marcou nada
    b.innerHTML = '<h2 class="t">Ainda ninguém está livre</h2>' + (ids.length ? '' : '<p class="s">Marca os dias em que podes.</p>') + BOTAO_COPIAR;
  }

  const outros = Object.keys(pessoas).filter(id => id !== myId && pessoas[id].trim())
    .sort((a,b) => nameOf(a).localeCompare(nameOf(b)));
  const sel = $('#claim'), cur = sel.value;
  sel.innerHTML = '<option value="">Escolhe o teu nome</option>' +
    outros.map(id => `<option value="${id}">${esc(nameOf(id))}</option>`).join('');
  sel.value = cur;

  // "Quem és tu?": dispositivo sem nome num grupo que já tem pessoas
  const ola = !souNovo && !$('#nick').value.trim() && outros.length > 0;
  $('#ola').hidden = !ola; $('.me').hidden = ola;
  const botoes = outros.map(id => `<button class="sec" type="button" data-id="${id}">${esc(nameOf(id))}</button>`).join('');
  if (ola && $('#olanomes').innerHTML !== botoes) $('#olanomes').innerHTML = botoes;   // só refaz se mudou: não tirar o foco a quem usa o teclado
}

function status(t, erro){
  const el = $('#status');
  if (el.textContent !== t) el.textContent = t;   // role=status: não repetir o anúncio a cada atualização
  el.classList.toggle('erro', !!erro);
}

// Aviso curto em baixo do ecrã, perto de onde se toca
let toastTimer = null, toastAcao = null;
function toast(t, erro, acao){   // acao = { label, fn }: botão no aviso, que recebe o foco
  const el = $('#toast');
  el.textContent = t; el.classList.toggle('erro', !!erro); el.classList.add('on');
  // campo do motivo aberto na zona de baixo do ecrã: o aviso aparece em cima para não o tapar
  const campo = document.querySelector('.nota-in'), r = campo && campo.getBoundingClientRect();
  el.classList.toggle('cima', !!r && r.bottom > innerHeight - 110 && r.top < innerHeight);
  toastAcao = acao || null;
  el.classList.toggle('acao', !!acao);
  if (acao) { const b = document.createElement('button'); b.type = 'button'; b.textContent = acao.label; el.append(' ', b); b.focus() }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => {
    if (el.contains(document.activeElement)) $('#claim').focus();   // não deixar o foco perdido num aviso escondido
    el.classList.remove('on', 'acao'); toastAcao = null;
  }, acao ? 8000 : erro ? 6000 : 2200);
}
function erroPt(acao, e){
  console.error(acao, e);
  const m = String((e && e.message) || e);
  if (/fetch|network|Failed/i.test(m)) return `Sem ligação: não deu para ${acao}. Tenta outra vez.`;
  if (e && (e.code === '42501' || e.code === 'PGRST301')) return `Sem permissão para ${acao}.`;
  return `Não deu para ${acao}. Tenta outra vez.`;
}
// Toque feito sem nome: fica guardado e aplica-se quando o nome estiver escrito
let pendente = null;
function pedirNome(k, v){
  const n = $('#nick');
  pendente = { k, v };
  if (!souNovo) { souNovo = true; render() }   // fecha o "Quem és tu?" para mostrar o campo do nome
  const dn = document.getElementById('d-'+k).querySelector('.dname');
  $('#nickdica').textContent = `Escreve o teu nome: o teu "${LABEL[v]}" de ${dn.firstChild.textContent.toLowerCase()}, ${dn.querySelector('.n').textContent} fica marcado a seguir.`;
  $('#nickdica').hidden = false;
  n.setAttribute('aria-invalid', 'true');
  n.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  n.focus({ preventScroll: true });
}

// ---- Escritas ----
let pessoaGuardada = false;
async function ensurePessoa(){
  if (pessoaGuardada) return true;
  const nome = $('#nick').value.trim();
  const { error } = await sb.from('pessoas').upsert({ id: myId, nome });
  if (error) { toast(erroPt('guardar o teu nome', error), true); return false }
  pessoas[myId] = nome; pessoaGuardada = true; return true;
}

async function setDia(k, v){
  if (!$('#nick').value.trim()) { pedirNome(k, v); return }   // sem nome, os outros não sabem quem marcou
  const antes = mine()[k], notaAntes = notaDe(myId, k);
  if (antes === v) delete mine()[k]; else mine()[k] = v;
  poeNota(k, '');   // mudar de estado (ou desmarcar) apaga o motivo
  notaAberta = mine()[k] === 'n' ? k : (notaAberta === k ? null : notaAberta);   // acabaste de marcar Ocupado: abre o "Porquê?"
  const repor = () => { if (antes) mine()[k] = antes; else delete mine()[k]; poeNota(k, notaAntes); if (notaAberta === k) notaAberta = null; render() };
  render();
  const tocado = document.querySelector(`.pick button[data-k="${k}"][data-v="${v}"][aria-pressed="true"]`);
  if (tocado) tocado.classList.add('pop');   // só o botão tocado anima (o CSS desliga com movimento reduzido)
  if (!sb) return;
  if (!(await ensurePessoa())) return repor();
  const novo = mine()[k];
  const gravar = () => novo
    ? sb.from('disponibilidade').upsert({ pessoa_id: myId, dia: k, estado: novo, atualizado_em: new Date().toISOString(), ...(temNota ? { nota: null } : {}) })
    : sb.from('disponibilidade').delete().eq('pessoa_id', myId).eq('dia', k);
  let { error } = await gravar();
  if (error && error.code === 'PGRST204' && temNota) { temNota = false; render(); ({ error } = await gravar()) }   // coluna "nota" ainda não existe: grava sem ela
  if (error && error.code === '23503') { // a linha em "pessoas" desapareceu (ex.: apagada no Supabase): recria e tenta de novo
    pessoaGuardada = false;
    if (await ensurePessoa()) ({ error } = await gravar());
  }
  if (error) { repor(); toast(erroPt('guardar', error), true) }   // repõe se falhou
  else toast(mine()[k] ? 'Guardado.' : 'Marcação removida.');
}

async function guardarNota(k, texto){
  const nova = limpaNota(texto), antes = notaDe(myId, k);
  notaAberta = null;
  if (mine()[k] !== 'n' || nova === antes) return atualizarMotivo(k);
  poeNota(k, nova); atualizarMotivo(k);
  if (!sb) return;
  const { error } = await sb.from('disponibilidade')
    .upsert({ pessoa_id: myId, dia: k, estado: 'n', nota: nova || null, atualizado_em: new Date().toISOString() });
  if (!error) return toast(nova ? 'Motivo guardado.' : 'Motivo apagado.');
  poeNota(k, antes);
  if (error.code === 'PGRST204') { temNota = false; render(); return toast('Os motivos ainda não estão ligados no Supabase.', true) }
  atualizarMotivo(k); toast(erroPt('guardar o motivo', error), true);
}
// Grava ao sair do campo (Enter também sai); Escape desiste do que se escreveu
document.addEventListener('focusout', e => {
  if (e.target.classList && e.target.classList.contains('nota-in') && !aRedesenhar) guardarNota(e.target.dataset.k, e.target.value);
});
document.addEventListener('keydown', e => {
  if (!e.target.classList || !e.target.classList.contains('nota-in')) return;
  if (e.key === 'Escape') e.target.value = notaDe(myId, e.target.dataset.k);
  if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.target.blur() }
});

let nickTimer = null;
$('#nick').addEventListener('input', e => {
  const nome = e.target.value.slice(0,24);
  store.set('fds_nome', nome);
  if (nome.trim()) { $('#nickdica').hidden = true; e.target.removeAttribute('aria-invalid') }
  pessoas[myId] = nome.trim(); render();
  avisar('croquetada:pessoa', { id: myId, nome: nome.trim() });
  clearTimeout(nickTimer);
  // nome igual ao de outra pessoa: provavelmente é ela noutro dispositivo; não gravar um duplicado sem perguntar
  const norm = s => s.trim().toLocaleLowerCase('pt').normalize('NFD').replace(/\p{M}/gu, '');
  dupId = nome.trim() ? Object.keys(pessoas).find(id => id !== myId && norm(pessoas[id]) === norm(nome)) : undefined;
  const dup = $('#nickdup');
  dup.hidden = !dupId;
  if (dupId) { dup.innerHTML = `<span>Já existe <b>${esc(pessoas[dupId].trim())}</b> no grupo. É o teu nome?</span> <button type="button" id="soueu">Sou eu</button>`; return }
  nickTimer = setTimeout(async () => {
    if (!sb) return;
    const { error } = await sb.from('pessoas').upsert({ id: myId, nome: nome.trim() });
    if (error) toast(erroPt('guardar o teu nome', error), true);
    else { pessoaGuardada = true; if (!pendente) toast('Nome guardado.') }
  }, 600);
});
let dupId;
function aplicarPendente(){
  if (!pendente || !$('#nick').value.trim() || dupId) return;   // com nome repetido, espera pelo "Sou eu"
  const { k, v } = pendente; pendente = null;
  clearTimeout(nickTimer); pessoaGuardada = false;   // o setDia grava o nome e a marcação de uma vez
  if (mine()[k] !== v) setDia(k, v);   // setDia alterna: não desmarcar se já estava assim
  const reduz = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById('d-'+k).scrollIntoView({ block: 'center', behavior: reduz ? 'auto' : 'smooth' });
}
$('#nick').addEventListener('change', aplicarPendente);   // Enter ou sair do campo

function serComo(id, nome){
  myId = id; store.set('fds_id', id); pessoaGuardada = pessoas[id] !== undefined;
  $('#nick').value = nome; store.set('fds_nome', nome);
  avisar('croquetada:pessoa', { id, nome: (nome || '').trim() });
  $('#nickdica').hidden = true; $('#nick').removeAttribute('aria-invalid');
  dupId = undefined; $('#nickdup').hidden = true;
  notaAberta = null; ideiaRascunho = null;
  render();
}
function trocarPara(id){
  const antes = { id: myId, nome: $('#nick').value };
  serComo(id, pessoas[id] || '');
  toast('Agora marcas como '+nameOf(id)+'.', false, { label: 'Desfazer', fn: () => {
    serComo(antes.id, antes.nome);
    toast(antes.nome.trim() ? 'Voltaste a marcar como '+antes.nome.trim()+'.' : 'Troca desfeita.');
    ($('#ola').hidden ? $('#nick') : $('#olanomes button')).focus();
  }});
  aplicarPendente();
}
// Escolher um nome não troca logo: pede "Sou eu" e depois oferece "Desfazer"
$('#claim').addEventListener('change', e => {
  const id = e.target.value; e.target.value = ''; if (!id) return;
  $('.alt').open = false;
  toast('Marcar como '+nameOf(id)+'?', false, { label: 'Sou eu', fn: () => trocarPara(id) });
});

document.addEventListener('click', e => {
  if ($('.alt').open && !e.target.closest('.alt')) $('.alt').open = false;   // menu do "outro dispositivo" fecha ao tocar fora
  if (e.target.closest('.toast button') && toastAcao) { toastAcao.fn(); return }
  if (e.target.id === 'soueu' && dupId) { trocarPara(dupId); return }
  const ola = e.target.closest('#olanomes button');
  if (ola) { trocarPara(ola.dataset.id); return }
  if (e.target.id === 'novo') { souNovo = true; render(); $('#nick').focus(); return }
  const ed = e.target.closest('button[data-nota]');
  if (ed) {   // abre o campo nesse dia e fecha o que estiver aberto noutro
    const antes = notaAberta; notaAberta = ed.dataset.nota;
    if (antes && antes !== notaAberta) atualizarMotivo(antes);
    atualizarMotivo(notaAberta);
    const i = document.querySelector(`.nota-in[data-k="${notaAberta}"]`); if (i) i.focus();
    return;
  }
  // ideias: abrir, fechar, dar, editar, apagar (com confirmação no aviso), cancelar
  const ia = e.target.closest('[data-ideias]');
  if (ia) { ideiasAbertas.add(ia.dataset.ideias); atualizarIdeias(ia.dataset.ideias, '.ideia a, .ideia button, [data-ideia-nova], [data-ideias-fechar]'); return }
  const ifc = e.target.closest('[data-ideias-fechar]');
  if (ifc) { const k = ifc.dataset.ideiasFechar; ideiasAbertas.delete(k); if (ideiaRascunho && ideiaRascunho.k === k) ideiaRascunho = null; atualizarIdeias(k, '.ideias-btn'); return }
  const inv = e.target.closest('[data-ideia-nova]');
  // um formulário de cada vez: o do outro dia fecha-se, senão o que lá se escrevesse ia para este
  const abrirForm = r => { const antes = ideiaRascunho && ideiaRascunho.k; ideiaRascunho = r; if (antes && antes !== r.k) atualizarIdeias(antes); atualizarIdeias(r.k, '.ideia-form-t') };
  if (inv) { const k = inv.dataset.ideiaNova; ideiasAbertas.add(k); abrirForm({ k, id: null, texto: '', onde: '' }); return }
  const ied = e.target.closest('[data-ideia-editar]');
  if (ied) {
    const k = ied.dataset.k, i = (ideias[k] || []).find(x => x.id === ied.dataset.ideiaEditar);
    if (i) abrirForm({ k, id: i.id, texto: i.texto, onde: i.onde || '' });
    return;
  }
  const iap = e.target.closest('[data-ideia-apagar]');
  if (iap) { const id = iap.dataset.ideiaApagar; toast('Apagar esta ideia?', false, { label: 'Apagar', fn: () => apagarIdeia(id) }); return }
  const icn = e.target.closest('[data-ideia-cancelar]');
  if (icn) { ideiaRascunho = null; atualizarIdeias(icn.dataset.ideiaCancelar); return }
  const bt = e.target.closest('.pick button');
  if (bt) { setDia(bt.dataset.k, bt.dataset.v); return }
  if (e.target.id === 'copiar') { copiarResumo(); return }
  if (e.target.id === 'more') { if (Folhas.ocupado()) maisPendente = true; else maisSemanas(); return }   // a meio de um ressalto: quando a folha assentar
  // "Melhor dia" e "Também dá": mudar para a folha desse dia e destacá-lo
  const lig = e.target.closest('a[href^="#d-"]');
  if (lig) {
    const dia = document.getElementById(lig.getAttribute('href').slice(1)), folha = dia && dia.closest('.folha');
    if (!folha) return;
    e.preventDefault();
    if (Folhas.ocupado()) return;   // a meio de uma dobra: não deslizar para um dia de outra folha
    Folhas.irPara(Number(folha.dataset.i), { animar: false });
    dia.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    dia.classList.add('destaque'); setTimeout(() => dia.classList.remove('destaque'), 1500);
  }
});

$('#vista').value = soFds ? 'fds' : 'all';
$('#vista').addEventListener('change', e => {
  soFds = e.target.value === 'fds'; store.set('fds_vista', e.target.value); render();
  avisar('croquetada:vista', { soFds });
});

// ---- Leitura e tempo real ----
async function carregar(){
  const desde = iso(mondays(1)[0]);
  const [p, d, ii] = await Promise.all([
    sb.from('pessoas').select('id,nome'),
    sb.from('disponibilidade').select('*').gte('dia', desde),   // '*': não falha se a coluna "nota" ainda não existir
    sb.from('ideias').select('id,dia,pessoa_id,texto,onde,criado_em').gte('dia', desde).order('criado_em')
  ]);
  if (p.error || d.error) throw (p.error || d.error);
  // tabela das ideias ainda por criar (ideias.sql): o site funciona sem ideias
  const semTabela = ii.error && (ii.error.code === 'PGRST205' || ii.error.code === '42P01');
  if (ii.error && !semTabela) throw ii.error;
  temIdeias = !semTabela;
  ideias = {}; (ii.data || []).forEach(r => (ideias[r.dia] ||= []).push(r));
  pessoas = {}; p.data.forEach(r => pessoas[r.id] = r.nome || '');
  disp = {}; notas = {};
  d.data.forEach(r => {
    (disp[r.pessoa_id] ||= {})[r.dia] = r.estado;
    if (r.estado === 'n' && r.nota) (notas[r.pessoa_id] ||= {})[r.dia] = r.nota;
  });
  if (d.data.length) temNota = 'nota' in d.data[0];
  if (pessoas[myId] !== undefined) { pessoaGuardada = true; if (!$('#nick').value) $('#nick').value = pessoas[myId] }
  const n = Object.keys(pessoas).length;
  status(n ? `${n} ${n===1 ? 'pessoa no grupo' : 'pessoas no grupo'}. Atualiza sozinho quando alguém marca.` : 'Ainda ninguém respondeu. Sê o primeiro.');
  render();
}

$('#nick').value = store.get('fds_nome') || '';
if ($('#nick').value) pessoas[myId] = $('#nick').value.trim();
Folhas.montar($('#caixa'), {
  aoMudar(i){   // folha nova: se o topo do bloco ficou acima do ecrã, a página sobe até ele; o foco vai para a folha, exceto se veio das setas
    const f = document.querySelector(`#weeks > .folha[data-i="${i}"]`); if (!f) return;
    const bloco = $('#bloco');
    if (bloco.getBoundingClientRect().top < 0) bloco.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const a = document.activeElement;
    if (!(a && (a.id === 'ant' || a.id === 'seg') && !a.disabled)) f.focus({ preventScroll: true });
  },
  aoAcabar(){ if (renderPendente) render(); if (maisPendente) { maisPendente = false; maisSemanas() } }
});
render();
// ?semana=AAAA-MM-DD (os avisos abrem aqui): saltar para a folha dessa semana, até 26 semanas à frente
(function(){
  const q = new URLSearchParams(location.search).get('semana');
  if (!q || !/^\d{4}-\d{2}-\d{2}$/.test(q)) return;
  const d = new Date(q + 'T00:00'); if (isNaN(d)) return;
  const i = Math.floor((d - mondays(1)[0]) / (7 * 864e5));
  if (i < 1 || i >= 26) return;
  if (i >= weeksShown) { weeksShown = i + 1; render() }
  Folhas.irPara(i, { animar: false });
})();

if (!window.supabase || !window.SUPABASE_URL || window.SUPABASE_URL.includes('O-TEU-PROJETO')) {
  $('#warn').innerHTML = '<div class="warn">Falta configurar o Supabase em <b>config.js</b>. Por agora as marcações ficam só nesta janela.</div>';
  status('Modo local.');
} else {
  sb = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
  carregar().catch(err => status('Erro a ligar ao Supabase: '+(err.message || err), true));
  let t = null;
  const recarregar = () => { clearTimeout(t); t = setTimeout(() => carregar().catch(err => status('Erro a atualizar: '+(err.message || err), true)), 300) };
  sb.channel('fds')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'disponibilidade' }, recarregar)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'pessoas' }, recarregar)
    .subscribe((s, err) => {
      if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') status('Tempo real indisponível ('+s+'). Recarrega a página para veres alterações dos outros.', true);
      if (s === 'SUBSCRIBED') recarregar();   // apanha o que mudou enquanto a ligação esteve em baixo
    });
  // ideias num canal à parte: se o ideias.sql ainda não correu, o erro deste canal não estraga o tempo real das marcações
  sb.channel('ideias').on('postgres_changes', { event: '*', schema: 'public', table: 'ideias' }, recarregar).subscribe();
}
}
