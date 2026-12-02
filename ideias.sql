-- Ideias nos dias da croquetada: o quê (e onde, opcional), dadas por quem está Livre ou Talvez nesse dia.
-- Correr no Supabase: SQL Editor → New query → colar este ficheiro inteiro → Run.
-- Precisa do supabase.sql e do admin.sql já corridos. Pode correr-se outra vez sem estragar nada.
--
-- Proteção: cada telemóvel guarda uma chave secreta (aleatória); aqui fica só o resumo dela (SHA-256).
-- O site lê as ideias diretamente, mas só cria, edita e apaga pelas funções abaixo, que verificam a chave.
-- O admin (admin.sql) pode apagar qualquer ideia.

create table if not exists ideias (
  id uuid primary key default gen_random_uuid(),
  dia date not null,
  pessoa_id uuid not null references pessoas(id) on delete cascade,
  texto text not null constraint ideia_texto_valido
    check (texto = btrim(regexp_replace(texto, '\s+', ' ', 'g')) and char_length(texto) between 1 and 80),
  onde text constraint ideia_onde_valido
    check (onde is null or (onde = btrim(regexp_replace(onde, '\s+', ' ', 'g')) and char_length(onde) between 1 and 60)),
  chave_hash bytea not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists ideias_dia on ideias (dia);

-- Permissões: o site lê tudo menos o resumo da chave; não escreve diretamente.
alter table ideias enable row level security;
revoke all on ideias from anon, authenticated;
grant select (id, dia, pessoa_id, texto, onde, criado_em, atualizado_em) on ideias to anon, authenticated;
grant delete on ideias to authenticated;
-- A função dos avisos entra como service_role; os projetos Supabase novos não lhe dão acesso sozinhos.
grant select on ideias to service_role;

drop policy if exists "ler ideias" on ideias;
create policy "ler ideias" on ideias for select to anon, authenticated using (true);
drop policy if exists "admin apaga ideias" on ideias;
create policy "admin apaga ideias" on ideias for delete to authenticated using (is_admin());

-- Texto escrito por pessoas: espaços juntos e sem pontas
create or replace function ideia_limpa(t text) returns text language sql immutable as $$
  select btrim(regexp_replace(coalesce(t, ''), '\s+', ' ', 'g'))
$$;
create or replace function ideia_resumo(chave text) returns bytea language sql immutable as $$
  select sha256(convert_to(chave, 'UTF8'))
$$;

create or replace function ideia_criar(p_pessoa uuid, p_chave text, p_dia date, p_texto text, p_onde text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_texto text := ideia_limpa(p_texto);
  v_onde text := nullif(ideia_limpa(p_onde), '');
  v_id uuid;
begin
  if p_chave is null or char_length(p_chave) < 32 then raise exception 'Chave inválida.'; end if;
  if p_dia < current_date then raise exception 'Esse dia já passou.'; end if;
  if not exists (select 1 from disponibilidade where pessoa_id = p_pessoa and dia = p_dia and estado in ('y', 'm')) then
    raise exception 'Só quem está Livre ou Talvez nesse dia pode dar ideias.';
  end if;
  if (select count(*) from ideias where pessoa_id = p_pessoa and dia = p_dia) >= 3 then
    raise exception 'Já deste 3 ideias para esse dia.';
  end if;
  if char_length(v_texto) not between 1 and 80 then raise exception 'A ideia tem de ter entre 1 e 80 caracteres.'; end if;
  if char_length(v_onde) > 60 then raise exception 'O local tem no máximo 60 caracteres.'; end if;
  insert into ideias (dia, pessoa_id, texto, onde, chave_hash)
    values (p_dia, p_pessoa, v_texto, v_onde, ideia_resumo(p_chave)) returning id into v_id;
  return v_id;
end;
$$;

create or replace function ideia_editar(p_id uuid, p_chave text, p_texto text, p_onde text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_dia date;
  v_texto text := ideia_limpa(p_texto);
  v_onde text := nullif(ideia_limpa(p_onde), '');
begin
  select dia into v_dia from ideias where id = p_id and chave_hash = ideia_resumo(coalesce(p_chave, ''));
  if not found then raise exception 'Não podes mudar esta ideia.'; end if;
  if v_dia < current_date then raise exception 'Esse dia já passou.'; end if;
  if char_length(v_texto) not between 1 and 80 then raise exception 'A ideia tem de ter entre 1 e 80 caracteres.'; end if;
  if char_length(v_onde) > 60 then raise exception 'O local tem no máximo 60 caracteres.'; end if;
  update ideias set texto = v_texto, onde = v_onde, atualizado_em = now() where id = p_id;
end;
$$;

create or replace function ideia_apagar(p_id uuid, p_chave text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from ideias where id = p_id and chave_hash = ideia_resumo(coalesce(p_chave, ''));
  if not found then raise exception 'Não podes apagar esta ideia.'; end if;
end;
$$;

revoke execute on function ideia_criar(uuid, text, date, text, text), ideia_editar(uuid, text, text, text), ideia_apagar(uuid, text) from public;
grant execute on function ideia_criar(uuid, text, date, text, text), ideia_editar(uuid, text, text, text), ideia_apagar(uuid, text) to anon, authenticated;

-- Tempo real: o site atualiza-se quando alguém dá uma ideia
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ideias') then
    alter publication supabase_realtime add table ideias;
  end if;
end $$;
