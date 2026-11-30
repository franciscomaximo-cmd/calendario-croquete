// Bloco de folhas: uma semana de cada vez, mudar de semana enrolando a folha (page curl).
// O app.js gera as folhas em #weeks; este motor trata da dobra (só pelas setas, teclas, pontinhos e lista), das setas e dos indicadores.
// Interface: Folhas.montar(caixa, { aoMudar(i), aoAcabar() }), atual(), irPara(i, { animar }), ocupado(), refazer().
// Durante a dobra só mudam transforms (camadas rodadas com overflow:hidden cortam a folha; o verso é o espelho
// na linha da dobra). Parada, a folha fica sem transform e o texto nítido.
window.Folhas = (() => {
  const reduz = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let caixa, semanas, aba, abaClip, abaPapel, abaCurva, op = {};
  let folhas = [], c = 0, W = 0, H = 0, animando = false, anim = null;   // anim.parar(): acaba já a animação em curso

  // ---- estado e indicadores ----
  function arrumar(mov = -1, baixo = c + 1){
    folhas.forEach((f, i) => {
      f.classList.toggle('ver', i === c || i === baixo || i === mov);
      f.classList.toggle('atual', i === c);
      f.classList.remove('dobrar', 'baixo');
      f.style.zIndex = i === mov ? 4 : i === c ? 3 : 1;
      f.inert = i !== c;
      // todas as camadas temporárias da dobra voltam ao repouso (sem transform nem tamanhos)
      f.querySelectorAll(':scope > .clip, :scope > .clip > .conteudo, :scope > .clip > .vinco, :scope > .sombra-baixo').forEach(x => x.removeAttribute('style'));
    });
    aba.classList.remove('on');
    [aba, abaClip, abaPapel, abaCurva].forEach(x => x.removeAttribute('style'));
    indicadores();
  }
  function indicadores(){
    const n = folhas.length, pontos = document.getElementById('pontos');
    pontos.hidden = n > 8;   // a partir de 8 folhas só "Semana x de N": 10 pontos já não cabem a 375 px
    pontos.innerHTML = Array.from({ length: n }, (_, k) =>
      `<button type="button" data-ir="${k}" aria-label="Semana ${k + 1}"${k === c ? ' class="on" aria-current="true"' : ''}><i></i></button>`).join('');
    const qual = document.getElementById('qual'), texto = `Semana ${c + 1} de ${n}`;
    if (qual.textContent !== texto) qual.textContent = texto;
    const sel = document.getElementById('irsem');   // "Semana x de N" abre a lista das semanas
    if (sel.options.length !== n) sel.innerHTML = folhas.map((f, k) => `<option value="${k}">${f.getAttribute('aria-label') || 'Semana ' + (k + 1)}</option>`).join('');
    sel.value = String(c);
    document.getElementById('ant').disabled = c === 0;
    document.getElementById('seg').disabled = c >= n - 1;
    document.getElementById('more').hidden = c < n - 1;   // "Ver mais semanas" só na última folha
  }
  function refazer(){
    folhas = [...semanas.children].filter(e => e.classList.contains('folha'));
    c = Math.max(0, Math.min(c, folhas.length - 1));
    arrumar();
  }
  function mudou(){ arrumar(); if (op.aoMudar) op.aoMudar(c); }
  function acabar(){ animando = false; if (op.aoAcabar) op.aoAcabar(); }

  // ---- geometria da dobra (coordenadas da folha: 0,0 no canto de cima à esquerda) ----
  function medir(){ const r = folhas[c].getBoundingClientRect(); W = r.width; H = r.height; }
  const S = () => 3 * Math.hypot(W, H);   // tamanho das camadas de corte: cobre sempre a folha
  // camada que mostra só o meio-plano {p : (p-M)·u >= 0}; o filho volta a pôr o conteúdo no sítio
  function meioPlano(clip, filho, M, ang){
    const s = S();
    clip.style.width = clip.style.height = s + 'px';
    clip.style.transform = `translate(${M.x}px,${M.y}px) rotate(${ang}rad) translate(0,${-s / 2}px)`;
    filho.style.transform = `translate(0,${s / 2}px) rotate(${-ang}rad) translate(${-M.x}px,${-M.y}px)`;
  }
  // G = ponto agarrado, F = onde está agora; a dobra é a mediatriz de GF; o lado de G vira para o lado de F
  function desenhar(i, G, F, j){
    const dx = F.x - G.x, dy = F.y - G.y, L = Math.hypot(dx, dy);
    const f = folhas[i], clip = f.querySelector(':scope > .clip'), cont = clip.firstElementChild;
    if (L < 0.5) { clip.style.cssText = ''; cont.style.cssText = ''; f.classList.remove('dobrar'); aba.classList.remove('on'); return; }
    const n = { x: dx / L, y: dy / L }, M = { x: (G.x + F.x) / 2, y: (G.y + F.y) / 2 }, ang = Math.atan2(n.y, n.x);
    f.classList.add('dobrar'); cont.style.width = W + 'px'; cont.style.height = H + 'px';
    meioPlano(clip, cont, M, ang);   // a parte que fica (lado de F)
    const mn = M.x * n.x + M.y * n.y;   // reflexão na linha da dobra
    aba.style.transform = `matrix(${1 - 2 * n.x * n.x},${-2 * n.x * n.y},${-2 * n.x * n.y},${1 - 2 * n.y * n.y},${2 * mn * n.x},${2 * mn * n.y})`;
    abaPapel.style.width = W + 'px'; abaPapel.style.height = H + 'px';
    meioPlano(abaClip, abaPapel, M, ang + Math.PI);
    const s = S();
    abaCurva.style.height = s + 'px';   // curvatura junto à dobra, cortada pelo papel
    abaCurva.style.transform = `translate(${M.x}px,${M.y}px) rotate(${ang + Math.PI}rad) translate(0,${-s / 2}px)`;
    aba.classList.add('on');
    const b = folhas[j];   // sombra na folha de baixo, do lado de G, junto à dobra
    if (b) {
      b.classList.add('baixo');
      const sb = b.querySelector(':scope > .sombra-baixo');
      sb.style.height = s + 'px';
      sb.style.transform = `translate(${M.x}px,${M.y}px) rotate(${ang + Math.PI}rad) translate(0,${-s / 2}px)`;
    }
  }

  // ---- geometria: dobra paralela à margem direita ----
  // Enrola a partir do canto de baixo à direita (G). F = G - (k, 0) (+ um pouco de inclinação no início, junto ao canto);
  // a dobra fica a k/2 da margem direita, paralela a ela. k = 2·W: a folha saiu toda.
  function pontoF(G, k, inclina = true){
    const t = inclina ? k * 0.12 * Math.max(0, 1 - k / W) : 0;
    return { x: G.x - k, y: G.y - t };
  }
  const canto = () => ({ x: W, y: H });
  // ---- animação curta das setas / pontos / lista: 250 ms, a abrandar no fim ----
  function corrida(k0, k1, desenharK, fim){
    animando = true;
    let t0 = null, raf = 0, feito = false;
    const acaba = () => { if (feito) return; feito = true; cancelAnimationFrame(raf); anim = null; fim(); };
    const passo = t => {
      if (t0 === null) t0 = t;
      const p = Math.min(1, (t - t0) / 250), e = 1 - Math.pow(1 - p, 3);
      if (p >= 1) return acaba();
      desenharK(k0 + (k1 - k0) * e); raf = requestAnimationFrame(passo);
    };
    anim = { parar: acaba };
    raf = requestAnimationFrame(passo);
  }
  // termina já a animação em curso (toque seguido nas setas, nos pontos ou na lista)
  function terminar(){ if (animando && anim) anim.parar(); }

  // ---- mudar de folha (setas, teclado, pontos, lista, ligações): uma só animação curta, mesmo a saltar várias ----
  function irPara(i, { animar = true } = {}){
    terminar();
    if (animando || i === c || i < 0 || i >= folhas.length) return;
    medir();
    if (!animar || reduz()) { c = i; mudou(); acabar(); return; }
    const G = canto(), de = c, fim = () => { c = i; mudou(); acabar(); };
    if (i > c) {   // a atual enrola a partir da margem direita; a de destino fica por baixo
      arrumar(de, i);
      corrida(2, 2 * W + 40, k => desenhar(de, G, pontoF(G, k), i), fim);
    } else {       // a de destino desenrola-se por cima, vinda da esquerda
      arrumar(i, de);
      corrida(2 * W + 40, 0, k => desenhar(i, G, pontoF(G, k, false), de), fim);
    }
  }
  const saltar = d => { terminar(); irPara(c + d) };   // relativo à folha onde se vai ficar, não à que está a sair

  function montar(cx, opcoes = {}){
    op = opcoes; caixa = cx;
    semanas = caixa.querySelector('#weeks');
    aba = caixa.querySelector('.aba'); abaClip = aba.querySelector('.aba-clip'); abaPapel = aba.querySelector('.aba-papel'); abaCurva = aba.querySelector('.aba-curva');
    document.getElementById('seg').addEventListener('click', () => saltar(1));
    document.getElementById('ant').addEventListener('click', () => saltar(-1));
    document.getElementById('pontos').addEventListener('click', e => { const b = e.target.closest('[data-ir]'); if (b) irPara(Number(b.dataset.ir)) });
    document.getElementById('irsem').addEventListener('change', e => irPara(Number(e.target.value)));
    addEventListener('keydown', e => {
      if (e.altKey || e.ctrlKey || e.metaKey || (e.target.closest && e.target.closest('input,textarea,select,[contenteditable]'))) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); saltar(1) }
      if (e.key === 'ArrowLeft') { e.preventDefault(); saltar(-1) }
    });
    refazer();
  }

  return { montar, refazer, irPara, atual: () => c, ocupado: () => animando };
})();
