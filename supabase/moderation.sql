-- ============================================================
-- 管理功能：删除消息 / 清空频道 / 禁言
-- 在 Supabase Dashboard → SQL Editor 整段运行（可重复执行）
-- ------------------------------------------------------------
-- 前端只负责按钮，真正的权限全部由这里的 RLS 决定：
--   · 只有 profiles.role = 'admin' 的账号能删消息、能禁言
--   · 被禁言的账号仍然能读，但不能往公共频道发言
-- ============================================================

-- 1) 给 profiles 增加「禁言到期时间」字段（null = 未被禁言）
alter table public.profiles add column if not exists muted_until timestamptz;

-- 2) 管理员判定函数
--    用 security definer 读取 profiles，避免 RLS 在 profiles 自身策略里递归
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- 3) 当前用户是否处于禁言中
create or replace function public.is_muted()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and muted_until is not null and muted_until > now()
  );
$$;

-- 4) 成员目录：所有登录用户都能看到全部账号（成员列表 / 私聊用）
--    如果你不希望公开成员名单，删掉这一段即可；前端会退回匿名读取。
drop policy if exists "profiles read all" on public.profiles;
create policy "profiles read all" on public.profiles
  for select using (true);

-- 5) 公共频道：管理员可以删除任意消息
drop policy if exists "messages delete admin" on public.messages;
create policy "messages delete admin" on public.messages
  for delete to authenticated using (public.is_admin());

-- 6) 公共频道：登录用户可发，但被禁言时不能发
--    （替换 chat.sql 里的同名策略）
drop policy if exists "messages insert authenticated" on public.messages;
create policy "messages insert authenticated" on public.messages
  for insert to authenticated
  with check (auth.uid() is not null and not public.is_muted());

-- 7) 管理员可以修改任意 profile 的禁言状态
--    注意：RLS 只能控制到行，不能只放开 muted_until 一列；
--    这里仅授予管理员，普通用户改不了别人的行。
drop policy if exists "profiles update mute admin" on public.profiles;
create policy "profiles update mute admin" on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 8) 自检（可选）
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'profiles' and column_name = 'muted_until';

select policyname, cmd, roles
from pg_policies
where schemaname = 'public' and tablename in ('messages', 'profiles')
order by tablename, policyname;
