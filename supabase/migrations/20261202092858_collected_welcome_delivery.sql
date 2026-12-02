begin;

-- The composite foreign key prevents a welcome record from being attached to
-- another company's subscriber. Existing subscriber IDs and behaviour stay intact.
create unique index if not exists subscribers_company_id_id_welcome_idx
  on public.subscribers (company_id, id);

create table public.newsletter_welcome_deliveries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  subscriber_id bigint not null,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'sent', 'failed', 'review', 'suppressed')),
  version integer not null default 0 check (version >= 0),
  attempts integer not null default 0 check (attempts >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  first_attempt_at timestamptz,
  last_attempt_at timestamptz,
  lease_until timestamptz,
  claim_token uuid,
  sent_at timestamptz,
  provider_message_id text,
  last_error text,
  payload jsonb check (payload is null or jsonb_typeof(payload) = 'object'),
  constraint newsletter_welcome_company_subscriber_key unique (company_id, subscriber_id),
  constraint newsletter_welcome_subscriber_fkey foreign key (company_id, subscriber_id)
    references public.subscribers(company_id, id) on delete cascade
);

create index newsletter_welcome_company_created_idx
  on public.newsletter_welcome_deliveries (company_id, created_at desc);

alter table public.newsletter_welcome_deliveries enable row level security;
revoke all on public.newsletter_welcome_deliveries from public, anon, authenticated;
grant select on public.newsletter_welcome_deliveries to authenticated;
grant all on public.newsletter_welcome_deliveries to service_role;

create policy "Company admins can read their welcome deliveries"
on public.newsletter_welcome_deliveries for select to authenticated
using (
  exists (
    select 1 from public.company_users cu
    where cu.company_id = newsletter_welcome_deliveries.company_id
      and cu.user_id = (select auth.uid()) and cu.role = 'company_admin'
  )
  or exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.platform_admin = true
  )
);

-- This trigger queues only new website-consent signups, never historical rows,
-- imports, reactivations or ASFP subscribers. Only trusted server inserts enqueue;
-- other authenticated insert paths retain their existing behaviour.
create function public.queue_collected_welcome()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('service_role', 'postgres') then
    return new;
  end if;
  if new.company_id = '4ed11d06-ac99-411e-98e5-3348baa9a6c4'::uuid
     and new.active is true
     and new.member_type like 'Website newsletter consent %' then
    insert into public.newsletter_welcome_deliveries (company_id, subscriber_id)
      values (new.company_id, new.id)
      on conflict (company_id, subscriber_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.queue_collected_welcome() from public, anon, authenticated;
grant execute on function public.queue_collected_welcome() to service_role;
create trigger queue_collected_welcome_after_insert
  after insert on public.subscribers for each row
  execute function public.queue_collected_welcome();

comment on table public.newsletter_welcome_deliveries is
  'One durable welcome per new website signup. No backfill. Payload and provider idempotency key remain stable across retries.';

commit;
