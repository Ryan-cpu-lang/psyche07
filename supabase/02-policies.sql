-- 第二步（只加权限）：确认表已经建好后再跑这一段
alter table public.messages enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'messages' and policyname = 'messages read'
  ) then
    create policy "messages read" on public.messages
      for select using (true);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'messages' and policyname = 'messages insert authenticated'
  ) then
    create policy "messages insert authenticated" on public.messages
      for insert to authenticated with check (true);
  end if;
end $$;

select policyname, cmd from pg_policies where schemaname = 'public' and tablename = 'messages';
