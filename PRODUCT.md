# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Um grupo de cerca de 8 amigos, quase todos estudantes universitários. Usam sobretudo o telemóvel, em visitas rápidas: abrir o link, marcar, fechar.

## Product Purpose

Marcar em segundos os dias em que cada um está livre e ver logo qual é o melhor dia para estarem juntos. Sucesso: toda a gente marca as próximas semanas sem esforço e o grupo combina o dia sem trocar mensagens.

## Positioning

Um calendário só do grupo, sem contas: cada um escreve o nome e marca Livre / Talvez / Ocupado por dia; o melhor dia (mais livres, desempate por talvez) aparece calculado e atualiza em tempo real para todos.

## Operating Context

- Link partilhado no grupo; aberto no browser do telemóvel, às vezes no computador.
- Visitas curtas e frequentes; a pessoa volta quando o plano muda.
- Língua: português de Portugal.

## Capabilities and Constraints

- Semanas de segunda a domingo: a atual e as seguintes (6 por omissão), uma de cada vez, como folhas de um bloco (abre na semana atual; mudar pelas setas, ← →, pontinhos ou pela lista das semanas); na última folha "Ver mais semanas" acrescenta 4. Filtro "Semana toda / Só fins de semana" (sexta a domingo).
- Dias já passados da semana atual não se podem marcar.
- Três estados por dia e por pessoa: Livre, Talvez, Ocupado; tocar outra vez no estado ativo remove a marcação.
- Melhor dia (com os nomes de quem pode) e mais dois que também dão, só de hoje em diante.
- Sem contas: identidade por id guardado no browser; "Já marcaste noutro dispositivo?" recupera um nome existente.
- Avisos no telemóvel (Web Push): lembrete ao domingo às 19h a quem falta marcar a semana seguinte, aviso quando um dia fica bom (pelo menos 4 livres e todos menos um; não vai a quem está Ocupado nem a quem o tornou bom) e resumo à quinta às 18h (desligado por defeito); nada entre as 23h e as 9h; cada aviso liga-se e desliga-se por telemóvel. No iPhone só funciona com o site no ecrã principal (iOS 16.4+). Montagem e testes: `AVISOS.md`.
- "Copiar resumo para o grupo": texto com o melhor dia e quem falta marcar, para colar no Instagram.
- Supabase (tabelas `pessoas`, `disponibilidade` e as dos avisos; Edge Function `avisos`) com tempo real; HTML/CSS/JS estático sem build, publicado como site estático.

## Brand Commitments

- Prático e claro primeiro, com alguma personalidade: a cor do grupo (violeta, escolhida pelo grupo), uma fonte própria nos títulos e pequenos efeitos que se notam sem atrasar ninguém.
- O nome "croquete"/"croquetada" fica no título, como identidade do grupo; piadas só onde o grupo as pediu (ex.: a etiqueta do motivo do Ocupado), nunca espalhadas pela interface.
- Evitar: cartões e sombras genéricas, ilustrações decorativas, texto a mais, efeitos que distraiam de marcar.

## Evidence on Hand

Nenhum logótipo, fotografia ou material de marca. Não inventar testemunhos nem números.

## Product Principles

1. Marcar primeiro: a ação de marcar um dia é a coisa mais rápida e óbvia da página.
2. A resposta à vista: o melhor dia é a informação principal, legível num relance.
3. Telemóvel antes de tudo: pensado para uma mão e visitas de segundos.
4. Só o necessário: cada texto e elemento tem de servir a marcação ou a decisão.
