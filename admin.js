{
// Página de admin: só funciona depois de correr admin.sql (ver README). Usa a mesma anon key
// pública do site; o que o admin pode fazer decide-se no Supabase (RLS + is_admin()).
const MES = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = s => String(s).trim().toLocaleLowerCase('pt').normalize('NFD').replace(/\p{M}/gu, '');
const data = t => { const d = new Date(t); return d.getDate()+' '+MES[d.getMonth()]+(d.getFullYear() !== new Date().getFullYear() ? ' '+d.getFullYear() : '') };
const marc = n => n+' '+(n === 1 ? 'marcação' : 'marcações');
const nomeDe = p => p.nome.trim() || 'Sem nome';

let sb = null, pessoas = [];

function status(t, erro){ const el = $('#status'); if (el.textContent !== t) el.textContent = t; el.classList.toggle('erro', !!erro) }
let toastTimer = null;
function toast(t, erro){
  const el = $('#toast');
  el.textContent = t; el.classList.toggle('erro', !!erro); el.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), erro ? 6000 : 2500);
}
function erroPt(acao, e){
  const m = String((e && e.message) || e);
  if (/fetch|network|Failed/i.test(m)) return `Sem ligação: não deu para ${acao}.`;
  if (e && e.code === '42501') return `Sem permissão para ${acao}.`;
  return `Não deu para ${acao}: ${m}`;
}

// Um ecrã de cada vez: login, esqueci-me, nova password (vinda do email) ou painel
function ecra(id){ ['#login', '#esquecif', '#recuperar', '#painel'].forEach(s => $(s).hidden = s !== id) }
function mostrarLogin(){ ecra('#login'); status(''); $('#email').focus() }
async function mostrarPainel(sessao){
  ecra('#painel');
  $('#quem').textContent = 'Entraste como '+sessao.user.email+'.';
  const { data: admin, error } = await sb.rpc('is_admin');
  if (error) return status('Falta correr o admin.sql no Supabase ('+error.message+').', true);
  if (!admin) { $('#lista').innerHTML = ''; return status('Esta conta não é admin: o email não está na tabela admins.', true) }
  carregar(); carregarIdeias();
}

async function carregar(){
  status('A carregar…');
  // contagem e última marcação feitas no Supabase: não traz as marcações todas (o limite é 1000 linhas por pedido)
  const { data: rows, error } = await sb.from('pessoas')
    .select('id,nome,criado_em,marcas:disponibilidade(count),ultima:disponibilidade(atualizado_em)')
    .order('atualizado_em', { referencedTable: 'ultima', ascending: false })
    .limit(1, { referencedTable: 'ultima' });
  if (error) return status(erroPt('carregar as pessoas', error), true);
  pessoas = rows.map(r => ({ id: r.id, nome: r.nome || '', criado_em: r.criado_em,
    n: (r.marcas[0] && r.marcas[0].count) || 0, ultima: r.ultima[0] && r.ultima[0].atualizado_em }));
  // nomes iguais (sem maiúsculas nem acentos) ficam juntos e destacados
  pessoas.sort((a,b) => norm(a.nome).localeCompare(norm(b.nome)) || a.criado_em.localeCompare(b.criado_em));
  const conta = {}; pessoas.forEach(p => conta[norm(p.nome)] = (conta[norm(p.nome)] || 0) + 1);
  const reps = pessoas.filter(p => conta[norm(p.nome)] > 1).length;
  render(conta);
  status(`${pessoas.length} ${pessoas.length === 1 ? 'pessoa' : 'pessoas'}${reps ? ` · ${reps} com nome repetido` : ''}.`);
}

function render(conta){
  $('#lista').innerHTML = pessoas.map(p => {
    const rep = conta[norm(p.nome)] > 1;
    const outros = pessoas.filter(o => o.id !== p.id)
      .map(o => `<option value="${o.id}">${esc(nomeDe(o))} (${marc(o.n)}, criada a ${data(o.criado_em)})</option>`).join('');
    return `<li class="pessoa${rep ? ' rep' : ''}" data-id="${p.id}">
      <form class="linha renomear">
        <label class="campo">Nome<input type="text" name="nome" maxlength="24" value="${esc(p.nome)}" required></label>
        <button class="sec" type="submit">Guardar</button>
      </form>
      <p class="meta">${rep ? '<b class="tag">repetido</b> ' : ''}criada a ${data(p.criado_em)} · ${marc(p.n)}${p.ultima ? ' · última a '+data(p.ultima) : ''}</p>
      <div class="linha">
        ${outros ? `<label class="campo">Juntar em<select name="destino"><option value="">Escolhe…</option>${outros}</select></label>
        <button class="sec" type="button" data-a="juntar">Juntar</button>` : ''}
        <button class="sec perigo" type="button" data-a="apagar">Apagar</button>
      </div>
    </li>`;
  }).join('') || '<li class="pessoa">Ainda não há pessoas.</li>';
}

// Pedidos que o RLS recusa não dão erro: devolvem 0 linhas. Por isso pede-se a linha de volta.
async function renomear(p, nome){
  const { data: r, error } = await sb.from('pessoas').update({ nome }).eq('id', p.id).select('id');
  if (error || !r.length) return toast(error ? erroPt('mudar o nome', error) : 'Sem permissão para mudar o nome.', true);
  toast(`Nome mudado para ${nome}.`); carregar();
}
async function apagar(p){
  if (!confirm(`Apagar ${nomeDe(p)}? Perde ${marc(p.n)}. Não dá para desfazer.`)) return;
  const { data: r, error } = await sb.from('pessoas').delete().eq('id', p.id).select('id');
  if (error || !r.length) return toast(error ? erroPt('apagar', error) : 'Sem permissão para apagar.', true);
  toast(`${nomeDe(p)} apagada.`); carregar();
}
async function juntar(p, d){
  if (!confirm(`Juntar ${nomeDe(p)} (${marc(p.n)}) em ${nomeDe(d)} (${marc(d.n)})?\n\nAs marcações passam para ${nomeDe(d)}; nos dias em comum fica a de ${nomeDe(d)}. Depois ${nomeDe(p)} é apagada.`)) return;
  const { data: passadas, error } = await sb.rpc('juntar_pessoas', { origem: p.id, destino: d.id });
  if (error) return toast(erroPt('juntar', error), true);
  toast(`Juntado: passaram ${marc(passadas)} para ${nomeDe(d)}.`); carregar();
}

// Ideias da última semana em diante (precisa do ideias.sql; sem ele, a secção fica a dizê-lo)
async function carregarIdeias(){
  const desde = new Date(); desde.setDate(desde.getDate() - 7);
  const { data: rows, error } = await sb.from('ideias').select('id,dia,texto,onde,pessoas(nome)')
    .gte('dia', desde.toISOString().slice(0, 10)).order('dia').order('criado_em');
  const ul = $('#ideias-lista');
  if (error) return ul.innerHTML = `<li class="pessoa">${esc(erroPt('carregar as ideias', error))}</li>`;
  ul.innerHTML = rows.map(i => `<li class="pessoa linha" data-id="${esc(i.id)}">
      <p class="meta">${data(i.dia + 'T12:00')} · <b>${esc(i.texto)}</b>${i.onde ? ' · 📍 ' + esc(i.onde) : ''} · ${esc(nomeDe(i.pessoas || { nome: '' }))}</p>
      <button class="sec perigo" type="button" data-a="apagar-ideia">Apagar</button>
    </li>`).join('') || '<li class="pessoa">Ainda não há ideias.</li>';
}
async function apagarIdeia(id){
  if (!confirm('Apagar esta ideia? Não dá para desfazer.')) return;
  const { data: r, error } = await sb.from('ideias').delete().eq('id', id).select('id');
  if (error || !r.length) return toast(error ? erroPt('apagar a ideia', error) : 'Sem permissão para apagar a ideia.', true);
  toast('Ideia apagada.'); carregarIdeias();
}
$('#ideias-lista').addEventListener('click', e => {
  const bt = e.target.closest('button[data-a="apagar-ideia"]');
  if (bt) apagarIdeia(bt.closest('li').dataset.id);
});

$('#lista').addEventListener('submit', e => {
  e.preventDefault();
  const p = pessoas.find(x => x.id === e.target.closest('.pessoa').dataset.id);
  const nome = e.target.nome.value.trim();
  if (p && nome && nome !== p.nome) renomear(p, nome);
});
$('#lista').addEventListener('click', e => {
  const bt = e.target.closest('button[data-a]'); if (!bt) return;
  const li = bt.closest('.pessoa'), p = pessoas.find(x => x.id === li.dataset.id);
  if (bt.dataset.a === 'apagar') return apagar(p);
  const d = pessoas.find(x => x.id === li.querySelector('select[name=destino]').value);
  if (!d) return toast('Escolhe primeiro em quem juntar.', true);
  juntar(p, d);
});

// ---- Password (nunca guardada nem escrita na consola: só passa dos campos para o Supabase) ----
function validarNova(nova, rep){
  if (nova.length < 8) return 'A nova password tem de ter pelo menos 8 caracteres.';
  if (nova !== rep) return 'As duas passwords novas não coincidem.';
  return '';
}
function erroPw(e){
  const m = String((e && e.message) || '');
  if (e && (e.code === 'same_password' || /different from the old/i.test(m))) return 'A nova password tem de ser diferente da atual.';
  if (e && e.code === 'weak_password') return 'O Supabase achou a nova password demasiado fraca. Escolhe outra mais longa.';
  if (/fetch|network|Failed/i.test(m)) return 'Sem ligação: a password não foi mudada.';
  return 'Não deu para mudar a password. Tenta outra vez.';
}
function erroEm(id, t){ const el = $(id); el.textContent = t; el.hidden = !t }
// Desativa o botão enquanto grava e repõe-no no fim, mesmo com erro
async function aGravar(form, fn){
  const bt = form.querySelector('button[type=submit]'), txt = bt.textContent;
  bt.disabled = true; bt.textContent = 'A guardar…';
  try { await fn() } finally { bt.disabled = false; bt.textContent = txt }
}

$('#mudarpw').addEventListener('submit', e => {
  e.preventDefault();
  const form = e.target, atual = $('#pwatual').value, nova = $('#pwnova').value;
  erroEm('#pwerro', '');
  if (!atual) return erroEm('#pwerro', 'Escreve a password atual.');
  const invalida = validarNova(nova, $('#pwrep').value);
  if (invalida) return erroEm('#pwerro', invalida);
  aGravar(form, async () => {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return mostrarLogin();
    // o updateUser não pede a password atual: confirma-se primeiro com um login
    const { error: e1 } = await sb.auth.signInWithPassword({ email: session.user.email, password: atual });
    if (e1) return erroEm('#pwerro', e1.status === 400 ? 'A password atual não está certa.' : erroPw(e1));
    const { error: e2 } = await sb.auth.updateUser({ password: nova });
    if (e2) return erroEm('#pwerro', erroPw(e2));
    form.reset(); toast('Password mudada.');
  });
});

// ---- Esqueci-me da password ----
const REDIRECT = 'https://calendario-croquete.onrender.com/admin.html';
const LINK_INVALIDO = 'Esta ligação já não é válida. Pede outra em «Esqueci-me da password».';
// lido já, antes de o cliente do Supabase tratar (e limpar) o endereço
const hashInicial = location.hash;
// sessionStorage: se a página for recarregada antes de gravar (o Supabase já limpou o endereço), continua a pedir a password nova
const marcaRec = { get(){ try { return sessionStorage.getItem('croquete-rec') === '1' } catch(e){ return false } },
                   set(on){ try { on ? sessionStorage.setItem('croquete-rec', '1') : sessionStorage.removeItem('croquete-rec') } catch(e){} } };
let emRecuperacao = /type=recovery/.test(hashInicial) || marcaRec.get();
const linkComErro = /error_code=|error_description=/.test(hashInicial);
const limparUrl = () => history.replaceState(null, '', location.pathname + location.search);

$('#esqueci').addEventListener('click', () => {
  $('#emailrec').value = $('#email').value.trim();
  erroEm('#recerro', ''); $('#recmsg').hidden = true;
  ecra('#esquecif'); $('#emailrec').focus();
});
$('#voltar').addEventListener('click', mostrarLogin);
$('#esquecif').addEventListener('submit', e => {
  e.preventDefault();
  const email = $('#emailrec').value.trim();
  erroEm('#recerro', ''); $('#recmsg').hidden = true;
  if (!email) return erroEm('#recerro', 'Escreve o teu email.');
  aGravar(e.target, async () => {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: REDIRECT });
    const m = String((error && error.message) || '');
    // a mesma resposta exista ou não a conta; só falta de rede e excesso de pedidos têm mensagem própria (não revelam nada)
    if (error && /fetch|network|Failed/i.test(m)) return erroEm('#recerro', 'Sem ligação: tenta outra vez.');
    if (error && (error.status === 429 || /rate limit/i.test(m))) return erroEm('#recerro', 'Pediste muitas vezes. Espera uns minutos.');
    $('#recmsg').textContent = 'Se o email estiver registado, vais receber uma ligação.'; $('#recmsg').hidden = false;
  });
});

function mostrarRecuperar(){ emRecuperacao = true; marcaRec.set(true); ecra('#recuperar'); status(''); $('#recnova').focus() }
$('#recuperar').addEventListener('submit', e => {
  e.preventDefault();
  erroEm('#recpwerro', '');
  const invalida = validarNova($('#recnova').value, $('#recrep').value);
  if (invalida) return erroEm('#recpwerro', invalida);
  aGravar(e.target, async () => {
    const { error } = await sb.auth.updateUser({ password: $('#recnova').value });
    if (error && (error.status === 401 || error.status === 403)) { marcaRec.set(false); limparUrl(); mostrarLogin(); return erroEm('#loginerro', LINK_INVALIDO) }
    if (error) return erroEm('#recpwerro', erroPw(error));
    emRecuperacao = false; marcaRec.set(false); limparUrl(); e.target.reset();
    toast('Password nova guardada.');
    const { data: { session } } = await sb.auth.getSession();
    session ? mostrarPainel(session) : mostrarLogin();
  });
});

$('#login').addEventListener('submit', async e => {
  e.preventDefault();
  const erro = $('#loginerro'); erro.hidden = true;
  const { data: r, error } = await sb.auth.signInWithPassword({ email: $('#email').value.trim(), password: $('#pass').value });
  if (error) { erro.textContent = error.status === 400 ? 'Email ou password errados.' : erroPt('entrar', error); erro.hidden = false; return }
  $('#pass').value = ''; mostrarPainel(r.session);
});
$('#sair').addEventListener('click', async () => { await sb.auth.signOut(); pessoas = []; $('#lista').innerHTML = ''; $('#ideias-lista').innerHTML = ''; mostrarLogin() });

if (!window.supabase || !window.SUPABASE_URL || window.SUPABASE_URL.includes('O-TEU-PROJETO')) {
  $('#warn').innerHTML = '<div class="warn">Falta configurar o Supabase em <b>config.js</b>.</div>';
  status('');
} else {
  // sessão guardada com outro nome: o calendário, no mesmo browser, tem de continuar a fazer pedidos anónimos
  sb = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY, { auth: { storageKey: 'croquete-admin' } });
  // vinda da ligação do email: o mesmo cliente (mesmo storageKey) lê o token do endereço e avisa com PASSWORD_RECOVERY
  sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') mostrarRecuperar() });
  sb.auth.getSession().then(({ data: { session } }) => {
    if (linkComErro || (emRecuperacao && !session)) { marcaRec.set(false); limparUrl(); mostrarLogin(); return erroEm('#loginerro', LINK_INVALIDO) }
    if (emRecuperacao) return mostrarRecuperar();   // só a password nova; não pede a atual
    session ? mostrarPainel(session) : mostrarLogin();
  });
}
}
