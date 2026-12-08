-- 管理员账号 · 在 Supabase SQL Editor 里执行
-- 用法：整段复制运行；每段都有输出，方便确认是否生效。

-- ========== 1. 先看现状 ==========
select username, minecraft_name, role, level
from public.profiles
order by username;

-- ========== 2. 提升两个管理员（不区分大小写） ==========
update public.profiles
set role = 'admin', level = 100
where lower(username) in (lower('07-DELTA'), lower('01-001A'))
returning username, role, level;

-- 如果上面返回 0 行，说明用户名对不上，用下面这条按显示名兜底：
-- update public.profiles
-- set role = 'admin', level = 100
-- where minecraft_name in ('值班员 07-Δ', 'CobaltFrags')
-- returning username, minecraft_name, role, level;

-- ========== 3. 验证 ==========
select username, minecraft_name, role, level
from public.profiles
order by level desc;

-- ========== 4. 可选：等级范围约束（单独跑，报错可忽略） ==========
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_level_range') then
    alter table public.profiles
      add constraint profiles_level_range check (level between 1 and 100) not valid;
  end if;
end $$;
