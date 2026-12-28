create table if not exists public.order_risk_audit (
  id bigint generated always as identity primary key,
  order_id uuid null references public.orders(id) on delete set null,
  order_number bigint not null,
  event_type text not null check (event_type in ('classified','reviewed','review_reopened','status_changed')),
  risk_score integer not null default 0,
  risk_reasons text[] not null default '{}',
  review_status text not null,
  order_status text not null,
  actor_id uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists order_risk_audit_order_created_idx
  on public.order_risk_audit (order_id, created_at desc);

alter table public.order_risk_audit enable row level security;
revoke all on table public.order_risk_audit from anon, authenticated;
grant select on table public.order_risk_audit to authenticated;

drop policy if exists "Admins can read order risk audit" on public.order_risk_audit;
create policy "Admins can read order risk audit"
  on public.order_risk_audit
  for select
  to authenticated
  using (
    exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

create or replace function private.log_order_risk_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.order_risk_audit
      (order_id, order_number, event_type, risk_score, risk_reasons, review_status, order_status)
    values
      (new.id, new.order_number, 'classified', coalesce(new.risk_score, 0),
       coalesce(new.risk_reasons, '{}'::text[]), new.review_status, new.status);
    return new;
  end if;

  if new.reviewed_at is distinct from old.reviewed_at then
    insert into public.order_risk_audit
      (order_id, order_number, event_type, risk_score, risk_reasons, review_status, order_status, actor_id)
    values
      (new.id, new.order_number,
       case when new.reviewed_at is null then 'review_reopened' else 'reviewed' end,
       coalesce(new.risk_score, 0), coalesce(new.risk_reasons, '{}'::text[]),
       new.review_status, new.status, coalesce(new.reviewed_by, (select auth.uid())));
  end if;

  if new.status is distinct from old.status then
    insert into public.order_risk_audit
      (order_id, order_number, event_type, risk_score, risk_reasons, review_status, order_status, actor_id)
    values
      (new.id, new.order_number, 'status_changed', coalesce(new.risk_score, 0),
       coalesce(new.risk_reasons, '{}'::text[]), new.review_status, new.status,
       (select auth.uid()));
  end if;

  return new;
end;
$$;

revoke all on function private.log_order_risk_audit() from public, anon, authenticated;
drop trigger if exists log_order_risk_audit on public.orders;
create trigger log_order_risk_audit
  after insert or update of reviewed_at, status
  on public.orders
  for each row
  execute function private.log_order_risk_audit();
