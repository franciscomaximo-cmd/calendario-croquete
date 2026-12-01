// Regras dos avisos: quem recebe o quê e quando. Sem dependências e sem APIs do Deno,
// para se testar no Node (tests/avisos). Datas como 'AAAA-MM-DD'; contas de dias em UTC.

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const FDS = new Set([5, 6, 0]);   // sexta, sábado, domingo

const paraData = dia => new Date(dia + 'T00:00:00Z');
const paraDia = d => d.toISOString().slice(0, 10);
export const somaDias = (dia, n) => { const d = paraData(dia); d.setUTCDate(d.getUTCDate() + n); return paraDia(d); };
const dow = dia => paraData(dia).getUTCDay();

// ---- horas de Lisboa ----
const fmtLisboa = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
export function horaLisboa(date) {
  const p = Object.fromEntries(fmtLisboa.formatToParts(date).map(x => [x.type, x.value]));
  const dia = `${p.year}-${p.month}-${p.day}`;
  return { dia, dow: dow(dia), hora: Number(p.hour) };
}
export const emSilencio = date => { const h = horaLisboa(date).hora; return h >= 23 || h < 9; };
export function tarefasDaHora(date) {
  if (emSilencio(date)) return [];
  const { dow: d, hora } = horaLisboa(date), t = [];
  if (d === 0 && hora === 19) t.push('lembrete');
  if (d === 4 && hora === 18) t.push('resumo');
  t.push('bom_dia');   // varredura dos dias bons ainda por avisar (às 9h apanha os da noite)
  return t;
}

// ---- semanas ----
export function proximaSemana(diaLocal) {
  const d = dow(diaLocal), ateSegunda = d === 1 ? 7 : (8 - d) % 7 || 7;
  const inicio = somaDias(diaLocal, ateSegunda);
  return { inicio, fim: somaDias(inicio, 6) };
}
export const diasDaSemana = (inicio, soFds) =>
  Array.from({ length: 7 }, (_, i) => somaDias(inicio, i)).filter(dia => !soFds || FDS.has(dow(dia)));
export function faltaMarcar(sub, semana, disp) {
  const dias = new Set(diasDaSemana(semana.inicio, sub.so_fds));
  return !disp.some(r => r.pessoa_id === sub.pessoa_id && dias.has(r.dia));
}

// ---- dias bons (o mesmo critério da barra do site) ----
export function tamanhoGrupo(pessoas, disp) {
  const ids = new Set(pessoas.filter(p => (p.nome || '').trim()).map(p => p.id));
  disp.forEach(r => ids.add(r.pessoa_id));
  return ids.size;
}
export function avaliarDia(dia, pessoas, disp) {
  const doDia = disp.filter(r => r.dia === dia);
  const livres = doDia.filter(r => r.estado === 'y').map(r => r.pessoa_id);
  const talvez = doDia.filter(r => r.estado === 'm').map(r => r.pessoa_id);
  const grupo = tamanhoGrupo(pessoas, disp);
  return { bom: livres.length >= Math.max(4, grupo - 1), livres, talvez, grupo };
}
export function diasBons(desde, ate, pessoas, disp) {
  const dias = [...new Set(disp.filter(r => r.dia >= desde && r.dia <= ate).map(r => r.dia))].sort();
  return dias.filter(dia => avaliarDia(dia, pessoas, disp).bom);
}
export function quemTornouBom(dia, disp) {
  const y = disp.filter(r => r.dia === dia && r.estado === 'y').sort((a, b) => String(b.atualizado_em).localeCompare(String(a.atualizado_em)));
  return y.length ? y[0].pessoa_id : null;
}
// quem tem o aviso ligado e não está Ocupado; nunca quem tornou o dia bom; "só fins de semana" só de sexta a domingo;
// no máximo um aviso de dia bom por subscrição por dia de calendário
export function destinatariosBomDia(dia, subs, disp, excluirPessoa, hojeLocal) {
  const ocupados = new Set(disp.filter(r => r.dia === dia && r.estado === 'n').map(r => r.pessoa_id));
  return subs.filter(s => s.bom_dia && !ocupados.has(s.pessoa_id) && s.pessoa_id !== excluirPessoa
    && (!s.so_fds || FDS.has(dow(dia))) && s.ultimo_bom_dia !== hojeLocal);
}
export function melhorDia(dias, pessoas, disp) {
  const c = dias.map(dia => ({ dia, ...avaliarDia(dia, pessoas, disp) })).filter(x => x.livres.length > 0);
  c.sort((a, b) => b.livres.length - a.livres.length || b.talvez.length - a.talvez.length || a.dia.localeCompare(b.dia));
  return c.length ? { dia: c[0].dia, livres: c[0].livres, talvez: c[0].talvez } : null;
}

// ---- textos ----
export const fmtDia = dia => { const d = paraData(dia); return `${DIAS[d.getUTCDay()]}, ${d.getUTCDate()} ${MES[d.getUTCMonth()]}`; };
export function fmtIntervalo(inicio, fim) {
  const a = paraData(inicio), b = paraData(fim);
  return a.getUTCMonth() === b.getUTCMonth() ? `${a.getUTCDate()} a ${b.getUTCDate()} ${MES[b.getUTCMonth()]}`
    : `${a.getUTCDate()} ${MES[a.getUTCMonth()]} a ${b.getUTCDate()} ${MES[b.getUTCMonth()]}`;
}
const maiuscula = s => s.charAt(0).toUpperCase() + s.slice(1);
const nomeDe = (pessoas, id) => ((pessoas.find(p => p.id === id) || {}).nome || '').trim();
export const mensagemLembrete = semana => ({ title: 'Croquetada: falta a tua semana',
  body: `Ainda não marcaste ${fmtIntervalo(semana.inicio, semana.fim)}. Toca para marcar.`, url: '/?semana=' + semana.inicio });
export function mensagemBomDia(dia, aval, pessoas) {
  const nomes = aval.livres.map(id => nomeDe(pessoas, id)).filter(Boolean);
  const mostra = nomes.slice(0, 3), resto = aval.livres.length - mostra.length;
  const lista = resto > 0 ? `${mostra.join(', ')} e mais ${resto}` : new Intl.ListFormat('pt-PT').format(mostra);
  return { title: `${maiuscula(fmtDia(dia))} está bom 🎉`, body: `${aval.livres.length} de ${aval.grupo} livres${lista ? ': ' + lista : ''}.`, url: '/?semana=' + dia };
}
export function mensagemResumo(fds, seguinte) {
  const parte = x => `${fmtDia(x.dia)} (${x.livres.length} ${x.livres.length === 1 ? 'livre' : 'livres'})`;
  const partes = [];
  if (fds) partes.push(`Fim de semana: ${parte(fds)}.`);
  if (seguinte) partes.push(`A seguir: ${parte(seguinte)}.`);
  return { title: 'Resumo da croquetada', body: partes.join(' ') || 'Ainda não há nenhum dia com gente livre. Marca os teus dias.',
    url: fds ? '/?semana=' + fds.dia : seguinte ? '/?semana=' + seguinte.dia : '/' };
}
export const mensagemTeste = () => ({ title: 'Aviso de teste ✅', body: 'Os avisos da croquetada chegam a este telemóvel.', url: '/' });
export const chaveRegisto = (tipo, ref, teste) => (teste ? 'teste:' : '') + tipo + ':' + ref;
