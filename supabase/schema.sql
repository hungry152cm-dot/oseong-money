-- 오성머니 가계부 DB 설정
-- Supabase 대시보드 > SQL Editor 에 통째로 붙여넣고 Run.
-- 테이블은 직접 접근이 막혀 있고(RLS, 정책 없음), PIN을 받는 함수로만 읽고 쓸 수 있습니다.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.ledger_entries (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.ledger_auth (
  id int primary key default 1 check (id = 1),
  pin_hash text not null,
  fail_count int not null default 0,
  locked_until timestamptz
);

alter table public.ledger_entries enable row level security;
alter table public.ledger_auth enable row level security;

-- ★ 초기 PIN: 아래 '0000' 을 원하는 숫자 4자리로 바꾸고 실행하세요. (앱 설정에서도 변경 가능)
insert into public.ledger_auth (id, pin_hash)
values (1, extensions.crypt('0000', extensions.gen_salt('bf')))
on conflict (id) do nothing;

-- 내부용: PIN 확인 (5번 틀리면 5분 잠금)
create or replace function public._ledger_auth(p_pin text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare r public.ledger_auth;
begin
  select * into r from public.ledger_auth where id = 1 for update;
  if r is null then return 'pin'; end if;
  if r.locked_until is not null and r.locked_until > now() then return 'locked'; end if;
  if r.pin_hash = crypt(coalesce(p_pin, ''), r.pin_hash) then
    update public.ledger_auth set fail_count = 0, locked_until = null where id = 1;
    return 'ok';
  end if;
  update public.ledger_auth
     set fail_count   = case when r.fail_count + 1 >= 5 then 0 else r.fail_count + 1 end,
         locked_until = case when r.fail_count + 1 >= 5 then now() + interval '5 minutes' else null end
   where id = 1;
  return 'pin';
end $$;

create or replace function public.ledger_check(p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare s text := public._ledger_auth(p_pin);
begin
  if s <> 'ok' then return jsonb_build_object('ok', false, 'error', s); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ledger_list(p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare s text := public._ledger_auth(p_pin);
begin
  if s <> 'ok' then return jsonb_build_object('ok', false, 'error', s); end if;
  return jsonb_build_object('ok', true, 'entries',
    coalesce((select jsonb_agg(data order by updated_at) from public.ledger_entries), '[]'::jsonb));
end $$;

create or replace function public.ledger_save(p_pin text, p_upserts jsonb default '[]', p_deletes text[] default '{}')
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare s text := public._ledger_auth(p_pin); e jsonb;
begin
  if s <> 'ok' then return jsonb_build_object('ok', false, 'error', s); end if;
  for e in select value from jsonb_array_elements(coalesce(p_upserts, '[]'::jsonb)) loop
    insert into public.ledger_entries (id, data, updated_at) values (e->>'id', e, now())
    on conflict (id) do update set data = excluded.data, updated_at = now();
  end loop;
  delete from public.ledger_entries where id = any(coalesce(p_deletes, '{}'));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ledger_change_pin(p_pin text, p_new text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare s text := public._ledger_auth(p_pin);
begin
  if s <> 'ok' then return jsonb_build_object('ok', false, 'error', s); end if;
  if p_new !~ '^[0-9]{4}$' then return jsonb_build_object('ok', false, 'error', 'format'); end if;
  update public.ledger_auth set pin_hash = crypt(p_new, gen_salt('bf')) where id = 1;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public._ledger_auth(text) from public, anon, authenticated;
revoke all on table public.ledger_entries, public.ledger_auth from anon, authenticated;
grant execute on function public.ledger_check(text), public.ledger_list(text),
  public.ledger_save(text, jsonb, text[]), public.ledger_change_pin(text, text) to anon;
