-- 私信保存发送时的等级：管理员用 API KEY 解锁后（聊天里显示 Lv100），
-- 对方也能看到发送者的 Lv100，而不是数据库 profiles.level 的 Lv1。
-- 在 Supabase SQL Editor 整段运行一次即可；可重复执行，不影响已有数据。

alter table public.direct_messages
  add column if not exists sender_level smallint not null default 1
  check (sender_level between 1 and 100);

-- 回填数据库管理员的历史私信（普通成员保持默认 1）。
update public.direct_messages dm
set sender_level = greatest(1, least(100, p.level))
from public.profiles p
where p.id = dm.sender_id
  and p.role = 'admin'
  and dm.sender_level = 1;
