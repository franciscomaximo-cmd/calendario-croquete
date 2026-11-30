# Avisos no telemóvel (Web Push) — desenho

## Porquê
O grupo combina no Instagram e só abre o calendário quando se lembra. Dois problemas: há quem se esqueça de marcar a semana seguinte, e quando aparece um bom dia ninguém repara. Queremos **poucos avisos**, no próprio site (Web Push), mais um botão para colar um resumo no grupo do Instagram.

Sucesso: quem falta marcar recebe um lembrete; quando um dia fica bom, toda a gente que quer sabe logo; ninguém se sente bombardeado.
Falha (mesmo funcionando): avisos de madrugada, avisos repetidos para o mesmo dia, ou um iPhone que nunca recebe nada porque a pessoa não sabia do passo do ecrã principal.

## O que existe hoje
- Site estático (index.html, style.css, app.js, folhas.js) publicado no Render; dados no Supabase (`pessoas`, `disponibilidade` com `nota`), tempo real; sem contas: cada telemóvel guarda o id da pessoa em `localStorage` (`fds_id`), e "Já marcaste noutro dispositivo?" / "Quem és tu?" escolhem um nome existente.
- O dono corre o SQL e trata do painel do Supabase; o assistente nunca corre SQL nem mexe no `config.js` (tem a URL e a anon key).
- Não há manifesto, service worker nem ícones PNG.

## Avisos (decididos com o dono)
Hora sempre de Portugal (`Europe/Lisbon`). **Nada entre as 23h e as 9h**: o que cair nesse intervalo sai às 9h. Cada pessoa liga/desliga cada tipo separadamente.

1. **Lembrete** — domingo às 19h, a quem **não tem nenhuma marcação** na semana que começa na segunda seguinte. Se o telemóvel estiver em "Só fins de semana", conta só sexta a domingo dessa semana. Ligado por defeito.
   Texto: título "Croquetada: falta a tua semana", corpo "Ainda não marcaste 8 a 14 dez. Toca para marcar."
2. **Bom dia** — quando um dia (de hoje em diante, até ao fim das semanas que o site mostra por defeito: 6) fica com **livres ≥ máx(4, grupo − 1)**, onde *grupo* = número de linhas em `pessoas` com nome não vazio. Cada dia avisa **uma vez** (se descer e voltar a subir, não repete). No máximo **um aviso de bom dia por pessoa por dia de calendário** (se dois dias ficarem bons no mesmo dia, o segundo junta-se ao resumo de quinta e não gera outro aviso). Ligado por defeito.
   Texto: "Sábado, 13 dez está bom 🎉", corpo "6 de 7 livres: Ana, Rui, Zé e mais 3."
   **Quem recebe** (decidido com o dono): quem tem o aviso ligado e **não está Ocupado** nesse dia — ou seja, quem marcou Livre (confirmação), Talvez ou ainda não marcou. Exceções: **não** recebe a pessoa cuja marcação tornou o dia bom (a última marcação Livre desse dia, pela `atualizado_em`; o gatilho passa o `pessoa_id`, a varredura das 9h usa a mais recente); e um telemóvel em "Só fins de semana" (`so_fds`) só recebe para dias de sexta a domingo.
3. **Resumo semanal** — quinta às 18h: melhor dia do fim de semana que vem e o melhor dos dias seguintes (até ao fim da semana seguinte), com o mesmo critério do site (mais livres, depois mais talvez, depois o mais cedo). **Desligado por defeito.**
   Texto: "Resumo da croquetada", corpo "Fim de semana: sábado, 6 dez (5 livres). A seguir: quarta, 10 dez (4 livres)."

Tocar num aviso abre o site (na semana do dia em causa, quando houver: `/?semana=AAAA-MM-DD` → o site salta para essa folha).

### Decisões do assistente (depois da revisão do desenho)
- **Modo de teste e `forcar` não gastam o registo real.** O que sai enquanto `so_para` está preenchido, ou por `forcar`, fica em `avisos_enviados` com a chave prefixada `teste:` (ex.: `teste:bom_dia:2026-12-13`). Assim o "só uma vez" vê-se a funcionar no teste, e ao abrir ao grupo nenhum dia nem domingo fica "já usado".
- **Segundo dia bom no mesmo dia de calendário:** não se perde; fica para a varredura das 9h do dia seguinte (se o dia ainda não tiver passado). Não depende do resumo.
- **"Grupo" e "livres" como no site:** grupo = pessoas com nome ∪ quem tem alguma marcação (igual à barra de cada dia, `app.js`); livres = marcações `y` nesse dia. Nomes antigos de quem saiu do grupo tornam "todos menos um" difícil: apagam-se na página de admin (o guia diz isto).
- **Fim de semana no resumo = sexta a domingo**, como em "Só fins de semana".

## Fora do âmbito (não-objetivos)
- Telegram, WhatsApp, email, SMS.
- Avisos a cada marcação individual.
- Contas/login para o grupo; prova de que um telemóvel "é" de uma pessoa (ids são públicos; alguém podia assinar avisos em nome de outro — só recebia os lembretes dessa pessoa; aceite).
- Lista de quem tem avisos na página de admin.
- Funcionar offline / cache do site no service worker.

## Abordagem escolhida (A: tudo no Supabase)
- **Site**: `manifest.json`, `sw.js` (só `push` e `notificationclick`; **sem** `fetch`/cache, para nunca servir versões velhas), ícones PNG (180, 192, 512; o croquete do favicon sobre violeta), ecrã "Avisos" e botão "Copiar resumo para o grupo".
- **Base de dados** (`avisos.sql`, o dono corre): tabelas e funções abaixo; o site **nunca** lê subscrições de outros.
- **Edge Function `avisos`** (Deno, colada pelo editor do painel — sem linha de comandos): envia os avisos com VAPID; lê a chave privada dos segredos.
- **Relógio**: `pg_cron` chama a função **de hora a hora, ao minuto 0** (o cron do Supabase é em UTC; a função decide pela hora de Lisboa, o que resolve a mudança de hora). **Gatilho** em `disponibilidade` (insert/update com estado `y`) chama a função logo, via `pg_net`, para o "bom dia".
- Rejeitadas: B (GitHub Actions: atrasos de 10–30 min, `service_role` no GitHub, desliga ao fim de 60 dias sem commits); C (serviço externo: dados fora, não poupa a lógica).

### Dados (`avisos.sql`)
- `avisos_subscricoes`: `endpoint text pk`, `p256dh text`, `auth text`, `pessoa_id uuid → pessoas(id) on delete cascade`, `so_fds boolean default false`, `lembrete boolean default true`, `bom_dia boolean default true`, `resumo boolean default false`, `criado_em`, `atualizado_em`, `ultimo_bom_dia date` (para o limite de 1 por dia). RLS ligado, **sem políticas e sem grants para anon**.
- `avisos_enviados`: `tipo text`, `chave text` (ex.: `lembrete:2026-12-07`, `bom_dia:2026-12-13`, `resumo:2026-12-04`), `enviado_em`, pk (tipo, chave). Garante que nada sai duas vezes. RLS, sem acesso anon.
- `avisos_config` (uma linha): `so_para uuid null` — **modo de teste**: enquanto não for nulo, todos os avisos automáticos vão **só** para os telemóveis dessa pessoa. Começa preenchido com o id do dono (o dono cola o seu id no SQL; o guia diz onde o ver). RLS, sem acesso anon.
- Funções `security definer` para o site (anon): `avisos_guardar(endpoint, p256dh, auth, pessoa_id, so_fds, lembrete, bom_dia, resumo)` (upsert por endpoint; recusa pessoa inexistente; valida tamanhos), `avisos_ler(endpoint)` (devolve as preferências desse endpoint), `avisos_apagar(endpoint)`. Saber o endpoint (segredo do próprio telemóvel) é o que autoriza mexer nessa linha.
- Gatilho `avisos_bom_dia_gatilho` → `net.http_post` para a função com `{acao:'bom_dia', dia}`; URL e segredo lidos do **Vault** (`vault.decrypted_secrets`, nomes `avisos_url` e `avisos_segredo`). Se o Vault não tiver os segredos, o gatilho não faz nada (nunca impede uma marcação).
- `cron.schedule('avisos-hora', '0 * * * *', ...)` → `{acao:'hora'}` — em ficheiro separado, `avisos-ativar.sql`, que o dono corre **só depois** de testar.

### Função `avisos` (ações)
- `chave` (GET, sem segredo): devolve a chave pública VAPID (o site precisa dela para subscrever). Evita mexer no `config.js`.
- `teste` (site, anon): `{endpoint, auth}` → envia "Aviso de teste ✅" **só** para a subscrição que fez o pedido: a linha tem de existir com esse `endpoint` **e** o mesmo segredo `auth` da subscrição (que só esse telemóvel conhece); nunca envia para outra. Limite (pedido do dono): **no máximo 3 por hora por subscrição**, contado em `avisos_enviados` (chave `teste-manual:<endpoint>:<hora>`) ou numa coluna própria; acima disso responde 429 e o site diz "Já enviaste 3 testes nesta hora."
- `hora` (cron, com segredo): se for domingo 19h em Lisboa → lembretes; quinta 18h → resumos; e sempre (fora de 23h–9h) → varre dias bons ainda não avisados. Às 9h apanha o que ficou retido da noite.
- `bom_dia` (gatilho, com segredo): verifica esse dia; fora de 23h–9h envia já; dentro, não faz nada (a varredura das 9h apanha).
- `forcar` (dono, com segredo; chamado pelo SQL do guia): `{tipo: 'lembrete'|'resumo'|'bom_dia'}` envia já esse tipo **ignorando a hora e o registo de enviados**, respeitando `so_para`. Serve para testar.
- Pedidos "com segredo" levam o cabeçalho `x-avisos-segredo` igual ao segredo `AVISOS_SEGREDO`; sem ele → 401.
- **Onde vive o segredo (pedido do dono):** `AVISOS_SEGREDO` e `VAPID_PRIVATE` existem **só** nos segredos do Supabase (Edge Functions → Secrets e, o `AVISOS_SEGREDO`, também no Vault para o cron e o gatilho). Nunca no código do site, no `config.js`, nos ficheiros SQL do repositório nem no chat: o dono gera-os no seu computador e cola-os diretamente no painel. Os ficheiros do repositório só têm marcadores (`O-TEU-SEGREDO`) nas instruções. Um teste automático do repositório falha se algum ficheiro do site ou SQL tiver algo com ar de chave privada VAPID ou um valor no lugar do marcador.
- Envio: Web Push com VAPID (`VAPID_PUBLIC`, `VAPID_PRIVATE`, `VAPID_SUBJECT` = `mailto:` do dono, nos segredos da função). Respostas 404/410 → apaga a subscrição. TTL 12 h (um aviso velho não chega a meio da noite seguinte).
- Lê e escreve com a service role (variável que o Supabase já dá às funções); nunca a devolve.

### Site
- **Botão 🔔 "Avisos"** na linha do nome (44 px, ao lado do ⇄), abre um painel (`<dialog>`):
  - **iPhone no Safari** (não instalado): os 4 passos ilustrados (Partilhar → "Adicionar ao ecrã principal" → abrir pelo ícone → "Ativar avisos"), nota "No ícone vais escolher outra vez quem és", e nota de iOS 16.4+.
  - **Sem suporte** (browser antigo): "Este browser não recebe avisos."
  - **Pode ativar**: botão "Ativar avisos" (pede autorização só ao tocar — o iPhone exige um toque).
  - **Ativo**: três interruptores (Lembrete ao domingo, Dia bom, Resumo à quinta), "Enviar aviso de teste", "Desligar avisos neste telemóvel".
  - **Recusado**: como voltar a permitir (Definições → Notificações → Croquetada, no iPhone; ícone do cadeado, no Android).
- **Faixa única no Safari do iPhone** (não instalado, ainda sem avisos): "Recebe avisos no iPhone — ver como" + fechar; fechada fica fechada (`localStorage`).
- Mudar "Semana toda / Só fins de semana" ou trocar de nome atualiza a subscrição deste telemóvel (`so_fds`, `pessoa_id`).
- Sem nome escolhido: o painel pede primeiro o nome.
- **"Copiar resumo para o grupo"** (por baixo do melhor dia; funciona sem avisos): copia, por exemplo,
  `🗓️ Croquetada — melhor dia: sábado, 6 dez (Ana, Rui e Zé; talvez Marta).`
  `Ainda falta marcar a semana de 8 a 14 dez: Inês, Tó.`
  `https://calendario-croquete.onrender.com`
  "Falta marcar" = pessoas com nome sem nenhuma marcação na semana seguinte (como o lembrete, semana toda). Sem melhor dia: "Ainda ninguém está livre." Confirma com "Copiado." no aviso; se a cópia falhar, mostra o texto selecionado para copiar à mão.
- `/?semana=AAAA-MM-DD` abre na folha dessa semana.

## Guia para o dono (`AVISOS.md`, principiante, passo a passo com onde clicar)
1. Gerar as chaves VAPID no computador: `npx web-push generate-vapid-keys` (explica o que é público e o que é privado; o privado nunca vai para o chat nem para o repositório).
2. Database → Extensions: ligar `pg_cron` e `pg_net`.
3. SQL Editor: correr `avisos.sql` (com o teu id de pessoa colado no sítio indicado; como encontrar o id).
4. Edge Functions → Deploy a new function → Via editor: nome `avisos`, colar o código, Deploy; nas definições da função, **desligar "Verify JWT"** (as ações perigosas exigem o `x-avisos-segredo`; as abertas são só a chave pública e o teste para o próprio telemóvel). Assim o relógio e o gatilho só precisam do URL e do segredo no Vault.
5. Edge Functions → Secrets: `VAPID_PUBLIC`, `VAPID_PRIVATE`, `VAPID_SUBJECT`, `AVISOS_SEGREDO` (gerar uma frase aleatória).
6. SQL Editor: guardar no Vault `avisos_url` e `avisos_segredo` (com o mesmo segredo).
7. **Testar só no teu telemóvel** (modo de teste está ligado): ativar avisos no site; "Enviar aviso de teste"; depois, no SQL Editor, `select avisos_forcar('lembrete')`, `'bom_dia'`, `'resumo'` → cada um chega só a ti. O que fazer se não chegar (checklist: permissão, ícone no iPhone, logs da função em Edge Functions → avisos → Logs).
8. Correr `avisos-ativar.sql` (liga o relógio de hora a hora) e esperar por um domingo 19h com o modo de teste ainda ligado, se quiseres.
9. Abrir ao grupo: `update avisos_config set so_para = null;` e colar no Instagram a mensagem pronta com os passos para iPhone/Android.
10. Desligar tudo de urgência: `select cron.unschedule('avisos-hora');` e `update avisos_config set so_para = '00000000-0000-0000-0000-000000000000';` (ninguém recebe).

## O que cada pessoa faz no telemóvel
- **iPhone (iOS 16.4+)**: abrir o link no **Safari** → Partilhar → "Adicionar ao ecrã principal" → abrir a Croquetada pelo ícone → escolher quem é → 🔔 → "Ativar avisos" → Permitir. Pelo Safari normal ou por outro browser no iPhone nunca recebe.
- **Android**: abrir no Chrome → 🔔 → "Ativar avisos" → Permitir. (Instalar no ecrã principal é opcional.)
- **Computador**: igual ao Android, com o browser aberto ou em segundo plano.

## Limites e riscos aceites
- iPhone abaixo de 16.4 não recebe avisos (o painel diz).
- Os avisos dependem de o Supabase estar ativo; um projeto gratuito em pausa por inatividade não envia nada.
- O Web Push no iPhone pode atrasar quando o telemóvel está em poupança de energia.

## O que fica para o construtor
- Biblioteca de Web Push na Edge Function (Deno): uma que funcione no runtime do Supabase (ex.: `jsr:@negrel/webpush` ou `npm:web-push`), testada antes de escrever o guia.
- Desenho exato do painel e dos ícones, dentro do sistema visual atual (Violeta, Poppins, tokens).
- Testes: Playwright para o site (painel em cada estado, cópia do resumo, `?semana=`), com o push simulado; funções SQL e a lógica de "quem recebe o quê" testadas com dados de exemplo **sem tocar no Supabase de produção** (lógica da função em módulo separado testável localmente).
