-- Avisos no telemóvel (Web Push). Corre isto no Supabase DEPOIS do supabase.sql, do admin.sql
-- e do nota.sql: SQL Editor → New query → cola tudo → Run. Pode correr-se mais do que uma vez.
--
-- Antes de correr: troca O-TEU-ID (mais abaixo, em avisos_config) pelo teu id de pessoa
-- (o guia AVISOS.md diz como o encontrar). Enquanto lá estiver o teu id, os avisos automáticos
-- vão SÓ para os teus telemóveis (modo de teste).
--
-- Segurança: o site (anon) não lê nem escreve estas tabelas; só usa as três funções
-- avisos_guardar / avisos_ler / avisos_apagar, e só mexe na subscrição cujo endpoint conhece
-- (o endpoint é secreto: só o telemóvel que o criou o tem).

-- Telemóveis que querem avisos (uma linha por telemóvel/browser)
create table if not exists avisos_subscricoes (
  endpoint       text primary key,
  p256dh         text not null,
  auth           text not null,
  pessoa_id      uuid not null references pessoas(id) on delete cascade,
  so_fds         boolean not null default false,   -- "Só fins de semana": lembrete e dia bom só de sexta a domingo
  lembrete       boolean not null default true,
  bom_dia        boolean not null default true,
  resumo         boolean not null default false,
  ultimo_bom_dia date,                             -- no máximo um aviso de dia bom por dia de calendário
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);

-- O que já saiu (para nada sair duas vezes). Em modo de teste a chave começa por "teste:".
create table if not exists avisos_enviados (
  tipo       text not null,
  chave      text not null,
  enviado_em timestamptz not null default now(),
  primary key (tipo, chave)
);

-- Avisos de teste pedidos pelo site (no máximo 3 por hora por telemóvel)
create table if not exists avisos_testes (
  endpoint   text not null,
  enviado_em timestamptz not null default now()
);
create index if not exists avisos_testes_endpoint on avisos_testes (endpoint, enviado_em);

-- Modo de teste: enquanto so_para tiver um id, os avisos automáticos vão só para essa pessoa.
-- Abrir ao grupo:  update avisos_config set so_para = null;
create table if not exists avisos_config (
  id      int primary key check (id = 1),
  so_para uuid
);
insert into avisos_config (id, so_para) values (1, 'O-TEU-ID') on conflict (id) do nothing;

-- Ninguém de fora lê nem escreve estas tabelas (o Supabase dá acesso por defeito a tabelas novas).
alter table avisos_subscricoes enable row level security;
alter table avisos_enviados    enable row level security;
alter table avisos_testes      enable row level security;
alter table avisos_config      enable row level security;
revoke all on avisos_subscricoes, avisos_enviados, avisos_testes, avisos_config from anon, authenticated;
-- A função "avisos" entra como service_role; os projetos Supabase novos já não lhe dão acesso sozinhos.
grant select, insert, update, delete on avisos_subscricoes, avisos_enviados, avisos_testes, avisos_config to service_role;
grant select on pessoas, disponibilidade to service_role;

-- ---- funções para o site ----

create or replace function avisos_guardar(p_endpoint text, p_p256dh text, p_auth text, p_pessoa uuid,
  p_so_fds boolean, p_lembrete boolean, p_bom_dia boolean, p_resumo boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_endpoint is null or p_endpoint not like 'https://%' then
    raise exception 'O endpoint tem de começar por https://.';
  end if;
  if char_length(p_endpoint) > 1000 then raise exception 'O endpoint é demasiado comprido.'; end if;
  if coalesce(char_length(p_p256dh), 0) not between 1 and 200 or coalesce(char_length(p_auth), 0) not between 1 and 200 then
    raise exception 'As chaves da subscrição não são válidas.';
  end if;
  if not exists (select 1 from pessoas where id = p_pessoa) then
    raise exception 'Essa pessoa não existe no grupo.';
  end if;
  insert into avisos_subscricoes (endpoint, p256dh, auth, pessoa_id, so_fds, lembrete, bom_dia, resumo)
  values (p_endpoint, p_p256dh, p_auth, p_pessoa, coalesce(p_so_fds, false), coalesce(p_lembrete, true),
          coalesce(p_bom_dia, true), coalesce(p_resumo, false))
  on conflict (endpoint) do update set
    p256dh = excluded.p256dh, auth = excluded.auth, pessoa_id = excluded.pessoa_id, so_fds = excluded.so_fds,
    lembrete = excluded.lembrete, bom_dia = excluded.bom_dia, resumo = excluded.resumo, atualizado_em = now();
end;
$$;

create or replace function avisos_ler(p_endpoint text)
returns table (pessoa_id uuid, so_fds boolean, lembrete boolean, bom_dia boolean, resumo boolean)
language sql stable security definer set search_path = public as $$
  select s.pessoa_id, s.so_fds, s.lembrete, s.bom_dia, s.resumo from avisos_subscricoes s where s.endpoint = p_endpoint;
$$;

create or replace function avisos_apagar(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from avisos_subscricoes where endpoint = p_endpoint;
$$;

revoke execute on function avisos_guardar(text, text, text, uuid, boolean, boolean, boolean, boolean) from public;
revoke execute on function avisos_ler(text) from public;
revoke execute on function avisos_apagar(text) from public;
grant execute on function avisos_guardar(text, text, text, uuid, boolean, boolean, boolean, boolean) to anon, authenticated;
grant execute on function avisos_ler(text) to anon, authenticated;
grant execute on function avisos_apagar(text) to anon, authenticated;

-- ---- chamar a função de envio (só o dono, o relógio e o gatilho) ----
-- O URL e o segredo vêm do Vault (avisos_url, avisos_segredo); se faltar algum, não faz nada.

create or replace function avisos_chamar(corpo jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_url text; v_segredo text;
begin
  select decrypted_secret into v_url     from vault.decrypted_secrets where name = 'avisos_url';
  select decrypted_secret into v_segredo from vault.decrypted_secrets where name = 'avisos_segredo';
  if v_url is null or v_segredo is null then return null; end if;
  return net.http_post(url := v_url, body := corpo,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-avisos-segredo', v_segredo));
end;
$$;

-- Para testar pelo SQL Editor: select avisos_forcar('lembrete');  ('bom_dia' ou 'resumo')
create or replace function avisos_forcar(tipo text) returns bigint
language sql security definer set search_path = public as $$
  select avisos_chamar(jsonb_build_object('acao', 'forcar', 'tipo', tipo));
$$;

revoke execute on function avisos_chamar(jsonb) from public, anon, authenticated;
revoke execute on function avisos_forcar(text) from public, anon, authenticated;

-- ---- dia bom: quando alguém marca Livre, a função vê logo se o dia ficou bom ----
-- Nunca impede a marcação: qualquer erro aqui é ignorado.

create or replace function avisos_bom_dia_gatilho() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform avisos_chamar(jsonb_build_object('acao', 'bom_dia', 'dia', new.dia, 'pessoa_id', new.pessoa_id));
  exception when others then null;
  end;
  return new;
end;
$$;
revoke execute on function avisos_bom_dia_gatilho() from public, anon, authenticated;

drop trigger if exists avisos_bom_dia on disponibilidade;
create trigger avisos_bom_dia after insert or update of estado on disponibilidade
  for each row when (new.estado = 'y') execute function avisos_bom_dia_gatilho();
