# Avisos no telemóvel — guia para montar no Supabase

Este guia liga os avisos da Croquetada: o **lembrete de domingo** (19h, a quem falta marcar a semana seguinte), o **aviso de dia bom** (quando um dia tem pelo menos 4 livres e todos menos um) e o **resumo de quinta** (18h, desligado por defeito). Nada sai entre as 23h e as 9h.

Vais fazer tudo com calma, por esta ordem. Até ao passo 12, os avisos automáticos vão **só para os teus telemóveis** (modo de teste). O grupo só começa a receber quando fizeres o passo 12.

> **Segredos.** Há duas coisas secretas: a **chave privada** dos avisos e o **segredo dos avisos**. Geras ambas no teu computador e colas **diretamente** no painel do Supabase. Nunca as escrevas no chat, num ficheiro do projeto, no GitHub nem no Instagram. Nos passos abaixo aparecem marcadores como `O-TEU-SEGREDO`: trocas pelo valor verdadeiro **só no painel do Supabase**.

---

## Antes de começar

- O painel do Supabase aberto em <https://supabase.com/dashboard>, no projeto da Croquetada.
- O endereço do teu projeto: no painel, **Project Settings → Data API** (ou **API**) → **Project URL**. É algo como `https://abcdefgh.supabase.co`. A parte `abcdefgh` é o **id do projeto** (vais precisar dela).
- Um terminal no computador (PowerShell serve), com o Node instalado (já o tens).

---

## Passo 1 — Gerar as chaves dos avisos (no computador)

1. Abre o PowerShell e corre:
   ```
   npx web-push generate-vapid-keys
   ```
   Se perguntar "Ok to proceed?", escreve `y` e Enter.
2. Aparecem duas linhas: **Public Key** e **Private Key**. Deixa a janela aberta; vais copiá-las no passo 5.
   - A **Public Key** é pública (o site usa-a). Não faz mal ser vista.
   - A **Private Key** é secreta. Só vai para os segredos do Supabase.
3. Gera também o **segredo dos avisos** (uma frase aleatória):
   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   Guarda esta linha (vais usá-la nos passos 5 e 6). É secreta.

**Correu bem se:** tens três valores à vista: Public Key, Private Key e o segredo (64 letras e números).

## Passo 2 — Ligar o relógio e os pedidos na base de dados

1. No painel: menu da esquerda **Database → Extensions**.
2. Procura **pg_cron** e liga o interruptor (se perguntar o esquema, deixa o que sugerir).
3. Procura **pg_net** e liga o interruptor.

**Correu bem se:** as duas aparecem como ativas.

## Passo 3 — Descobrir o teu id de pessoa

1. Menu da esquerda **SQL Editor → New query**.
2. Cola e carrega em **Run**:
   ```sql
   select id, nome from pessoas order by nome;
   ```
3. Copia o `id` que está ao lado do teu nome (algo como `3f2a…-…`).

## Passo 4 — Criar as tabelas dos avisos (`avisos.sql`)

1. Abre o ficheiro `avisos.sql` do projeto num editor de texto e copia tudo.
2. No painel: **SQL Editor → New query** → cola.
3. Procura `O-TEU-ID` (aparece numa linha `insert into avisos_config …`) e troca pelo **teu id** do passo 3 (mantém as plicas: `'3f2a…'`).
4. Carrega em **Run**.

**Correu bem se:** aparece "Success. No rows returned". Se der erro a dizer que `pessoas` não existe, o `supabase.sql` ainda não foi corrido neste projeto.

## Passo 5 — Criar a função que envia os avisos

**Primeiro, os segredos da função** (a função lê-os quando arranca; se a publicares antes, fica com eles vazios até ser reiniciada):
1. **Edge Functions → Secrets** (ou **Project Settings → Edge Functions**, secção Secrets).
2. Acrescenta estes quatro (nome à esquerda, valor à direita) e guarda:

   | Nome | Valor |
   |---|---|
   | `VAPID_PUBLIC` | a **Public Key** do passo 1 |
   | `VAPID_PRIVATE` | a **Private Key** do passo 1 |
   | `VAPID_SUBJECT` | `mailto:` seguido do teu email (ex.: `mailto:eu@exemplo.pt`) |
   | `AVISOS_SEGREDO` | o **segredo** do passo 1 |

Depois, **publica a função**, por uma de duas formas:

**Opção A — pelo painel (sem instalar nada):**
1. Menu da esquerda **Edge Functions → Deploy a new function → Via Editor**.
2. Nome da função: `avisos` (exatamente assim).
3. O editor abre com um ficheiro `index.ts`. Apaga o que lá está e cola o conteúdo de `supabase/functions/avisos/index.ts` do projeto.
4. Acrescenta mais dois ficheiros com estes nomes exatos (botão para adicionar ficheiro, ao lado da lista de ficheiros) e cola o conteúdo dos ficheiros com o mesmo nome do projeto:
   - `servico.js` ← `supabase/functions/avisos/servico.js`
   - `regras.js` ← `supabase/functions/avisos/regras.js`
5. Carrega em **Deploy function**.
6. Na página da função, abre os detalhes/definições e **desliga "Verify JWT"** (pode chamar-se "Enforce JWT verification"). Guarda.

**Opção B — pela linha de comandos (se o editor não deixar juntar ficheiros):** no PowerShell, dentro da pasta do projeto:
```
npx supabase login
npx supabase functions deploy avisos --project-ref O-ID-DO-PROJETO --no-verify-jwt
```
(`O-ID-DO-PROJETO` é a parte `abcdefgh` do endereço. O `login` abre o browser para entrares.)

**Correu bem se:** ao abrir no browser `https://O-ID-DO-PROJETO.supabase.co/functions/v1/avisos?acao=chave` aparece `{"chave":"B…"}` com a tua Public Key. Se aparecer `401` ou "Invalid JWT", o "Verify JWT" ainda está ligado (passo 5.6).

## Passo 6 — Guardar o endereço e o segredo no cofre (Vault)

O relógio e o aviso de dia bom chamam a função a partir da base de dados; precisam do endereço e do segredo.
1. **SQL Editor → New query**, cola:
   ```sql
   select vault.create_secret('https://O-ID-DO-PROJETO.supabase.co/functions/v1/avisos', 'avisos_url');
   select vault.create_secret('O-TEU-SEGREDO', 'avisos_segredo');
   ```
2. Troca `O-ID-DO-PROJETO` e `O-TEU-SEGREDO` (o **mesmo** segredo do passo 5) **aqui no editor do Supabase** e carrega em **Run**. Depois apaga o texto do editor.

**Correu bem se:** cada linha devolve um id. Se disser que o nome já existe, foi criado antes: apaga-o em **Project Settings → Vault** (ou **Integrations → Vault**) e corre outra vez.

## Passo 7 — Publicar o site novo no Render

O site precisa da versão com os avisos (painel 🔔, `sw.js`, ícones).
1. Quando o código estiver no `main`, abre o Render → o serviço da Croquetada → **Manual Deploy → Deploy latest commit**.
2. Espera que diga "Live".

## Passo 8 — Ativar os avisos no teu telemóvel

- **iPhone (iOS 16.4 ou mais recente):** abre o site no **Safari** → Partilhar (o quadrado com a seta) → **Adicionar ao ecrã principal** → abre a Croquetada **pelo ícone novo** → escolhe quem és → toca no **sino 🔔** → **Ativar avisos** → **Permitir**.
- **Android:** abre no **Chrome** → sino 🔔 → **Ativar avisos** → **Permitir**.

**Correu bem se:** o painel mostra os três interruptores.

## Passo 9 — Aviso de teste (só para este telemóvel)

1. No painel 🔔, toca em **Enviar aviso de teste**.
2. Deve chegar "Aviso de teste ✅" em poucos segundos (bloqueia o telemóvel para veres melhor).
3. Podes repetir até 3 vezes por hora.

**Se não chegar:** vê a lista "Quando um aviso não chega", no fim.

## Passo 10 — Forçar cada aviso (continua só para ti)

No **SQL Editor**, corre uma linha de cada vez e espera uns segundos entre elas:
```sql
select avisos_forcar('lembrete');
select avisos_forcar('bom_dia');
select avisos_forcar('resumo');
```
Cada uma envia logo esse aviso, **só para os teus telemóveis** (o modo de teste está ligado), mesmo fora das horas e mesmo que tenhas esse aviso desligado. Se não houver nenhum dia bom, o de dia bom diz isso mesmo.

## Passo 11 — Ligar o relógio (`avisos-ativar.sql`)

1. Copia o conteúdo de `avisos-ativar.sql`, cola no **SQL Editor** e **Run**.
2. A partir daqui a função corre de hora a hora. Ainda só para ti: se quiseres, espera por um domingo às 19h para ver o lembrete a sério.

**Correu bem se:** `select jobname, schedule from cron.job;` mostra `avisos-hora` com `0 * * * *`.

## Passo 12 — Abrir ao grupo

1. Antes, apaga na página de admin os nomes de quem já não está no grupo (contam para "todos menos um").
2. **SQL Editor**:
   ```sql
   update avisos_config set so_para = null;
   ```
3. Cola no grupo do Instagram:

   > 🔔 A Croquetada agora avisa: lembrete ao domingo se te faltar marcar a semana, e aviso quando um dia fica bom.
   > **iPhone:** abre o link no Safari → Partilhar → «Adicionar ao ecrã principal» → abre pelo ícone novo → escolhe o teu nome → sino 🔔 → Ativar avisos.
   > **Android:** abre no Chrome → sino 🔔 → Ativar avisos.
   > https://calendario-croquete.onrender.com

---

## Desligar tudo de urgência

```sql
select cron.unschedule('avisos-hora');                                               -- para o relógio
update avisos_config set so_para = '00000000-0000-0000-0000-000000000000';           -- ninguém recebe nada
```
Para voltar: corre outra vez o `avisos-ativar.sql` e `update avisos_config set so_para = null;`.

## Quando um aviso não chega

1. **iPhone:** abriste pelo **ícone do ecrã principal** (não pelo Safari)? É iOS 16.4 ou mais recente? Em Definições → Notificações → Croquetada, está permitido?
2. **Android:** no Chrome, o cadeado ao lado do endereço → Notificações → Permitir.
3. **Modo concentração / não incomodar** ligado no telemóvel esconde os avisos.
4. **Registos da função:** Edge Functions → `avisos` → **Logs** (ou Invocations). Erros como `envio falhou 403` querem dizer chaves trocadas (vê o passo 5); `401` no relógio quer dizer que o segredo do Vault (passo 6) não é igual ao `AVISOS_SEGREDO` (passo 5).
5. **O relógio corre?** `select * from cron.job_run_details order by start_time desc limit 5;` mostra as últimas execuções do relógio. Atenção: aí aparece "succeeded" mesmo quando a função respondeu com erro.
6. **O que a função respondeu** (ao relógio e ao gatilho): `select status_code, content from net._http_response order by created desc limit 5;` — `200` é bom; `401` = o segredo do Vault não é igual ao `AVISOS_SEGREDO`; `500` = vê os Logs da função.
7. **Projeto em pausa:** um projeto gratuito do Supabase sem uso durante muito tempo é posto em pausa e deixa de enviar avisos. Reativa-o no painel.
