-- Liga o relógio dos avisos (lembrete de domingo, resumo de quinta e dias bons retidos da noite).
-- Corre isto SÓ depois de o aviso de teste chegar ao teu telemóvel (guia AVISOS.md, passo 8):
-- SQL Editor → New query → cola tudo → Run. Pode correr-se mais do que uma vez.
-- Precisa das extensões pg_cron e pg_net ligadas (Database → Extensions).
--
-- O relógio corre de hora a hora, ao minuto 0 (em UTC); a função decide pela hora de Lisboa,
-- por isso a mudança de hora não estraga nada.
-- Desligar:  select cron.unschedule('avisos-hora');

select cron.unschedule('avisos-hora') where exists (select 1 from cron.job where jobname = 'avisos-hora');
select cron.schedule('avisos-hora', '0 * * * *', $$ select avisos_chamar('{"acao":"hora"}'::jsonb) $$);
