-- ============================================================
-- 排查用：先确认你连的是正确的项目和库
-- 在 Supabase Dashboard → SQL Editor 整段运行，把结果截图发给对方
-- ============================================================

-- A. 当前库与账号（Supabase 项目一般返回 postgres）
select current_database() as db, current_user as usr, now() as ts;

-- B. public schema 下现有的表（应能看到 profiles，以及待建的 messages）
select tablename
from pg_tables
where schemaname = 'public'
order by tablename;

-- C. profiles 是否存在、大约多少行
select count(*) as profiles_count from public.profiles;

-- D. messages 是否已经存在、有哪些列
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'messages'
order by ordinal_position;

-- E. messages 的策略（若表不存在，这里会返回 0 行）
select policyname, cmd, roles
from pg_policies
where schemaname = 'public' and tablename = 'messages';

-- F. 账号与等级（检查管理员是否生效）
select username, minecraft_name, role, level
from public.profiles
order by level desc;