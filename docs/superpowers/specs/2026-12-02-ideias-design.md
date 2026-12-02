# Ideias nos dias — desenho

## Porquê
Um amigo sugeriu que quem está disponível possa propor o que fazer e onde. Hoje os dias só dizem quem pode; a conversa sobre "o quê" acontece fora (Instagram) e perde-se. As ideias ficam no dia, à vista de todos, sem se confundirem com os motivos de Ocupado.

## O que é
- Uma **ideia é do dia**, não da marcação: tem **o quê** (texto), **onde** (opcional) e o **nome de quem a deu**.
- **Só quem marcou Livre ou Talvez** nesse dia pode propor.
- **Aspeto próprio**, nunca parecido com os motivos: ícone 💡, azul céu (opção C), linha/bloco próprio por baixo do motivo.
- **Fechadas por defeito** ("💡 2 ideias", abre ao tocar); **no Melhor dia, abertas**.
- **Cada um só edita ou apaga as suas**, a sério (chave secreta por telemóvel, verificada no Supabase). **O admin pode apagar qualquer ideia.**
- Se quem deu a ideia **passar a Ocupado**, a ideia **fica visível** com uma nota discreta "Rui já não pode". Não se esconde nem se apaga sozinha; o autor pode apagá-la.
- Se a ideia tiver local, aparece como **texto simples** ao lado da ideia ("📍 local"), sem link: todos sabem onde ficam os sítios.

## Fora do âmbito (para depois)
- Votos 👍 e a ideia mais votada no aviso de dia bom.
- Ideias no "Copiar resumo para o grupo" e nos avisos.

## Abordagens consideradas
1. **Como as marcações hoje** (tabela aberta ao anon; o site só esconde os botões dos outros). Simples, mas qualquer pessoa com as ferramentas do browser apaga ideias alheias. **Rejeitada** pelo dono.
2. **Chave secreta por telemóvel + funções no Supabase** (escolhida). O telemóvel guarda uma chave aleatória; a tabela guarda só o resumo (SHA-256) dela; criar, editar e apagar passam por funções que verificam a chave. A leitura é pública.
3. Login a sério (Supabase Auth) para todos. Resolve tudo mas obriga o grupo a criar contas. Desproporcionado.

## Decisões (do dono)
- Cor: azul céu C — claro `#d7f0ff` fundo / `#00466e` texto / `#0a7bbf` contorno; escuro `#0f3247` / `#9fdcff` / `#37a6e6` (contraste verificado: texto ≥ 8.5:1, contorno ≥ 4.1:1).
- Proteção a sério com chave por telemóvel; admin apaga qualquer ideia.
- Votos para depois. Ideia de quem passa a Ocupado fica, com "X já não pode".
- Local só como texto, com 📍 (o link para o Google Maps foi tirado a pedido do dono, depois de testar).

## Propostas minhas aceites pelo dono
- Texto 1–80 caracteres, local 1–60 (ou vazio); sem espaços a mais (como os motivos).
- No máximo 3 ideias por pessoa e por dia.
- O autor pode editar e apagar mesmo depois de passar a Ocupado.
- "Já não pode" só quando a pessoa está Ocupado nesse dia (sem marcação: nada).
- Dias passados: as ideias ficam, mas não se juntam novas (nem se editam).
- Tempo real como as marcações.
- Quem muda de telemóvel perde a chave: as ideias antigas ficam visíveis e só o admin as apaga.

## Restrições
- Não mexer em `config.js`, `supabase.sql`, `admin.sql`, `nota.sql`: tudo novo vai num `ideias.sql`.
- Permissões: anon só lê (sem a coluna do resumo da chave) e escreve só pelas funções; `service_role` com acesso explícito (projetos novos não o dão sozinhos); `authenticated` admin pode apagar (via `is_admin()`).
- Testes nunca escrevem no Supabase real. Nada de segredos no repositório.
- Texto dos utilizadores sempre escapado ao desenhar.

## Limitação conhecida (decisão minha)
- Juntar duas pessoas no admin (`juntar_pessoas`, em `admin.sql`, que não se altera) apaga a pessoa de origem; as ideias dela vão com ela (cascata). Raro e aceitável; o admin pode recriá-las.

## Fica para quem constrói
- Nomes das funções SQL e do elemento HTML, ordem das ideias (mais antigas primeiro), texto exato dos botões, onde fica o formulário de nova ideia dentro do dia, listagem de ideias no admin.
