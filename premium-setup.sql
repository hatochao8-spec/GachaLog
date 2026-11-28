-- GachaLog Premium（月額300円）とPremium会員の商品直接追加
-- Supabase SQL Editorで実行してください。
-- Stripe決済連携は次の段階で追加します。このSQLだけでは課金は発生しません。

create table if not exists public.gachalog_subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'inactive'
    check (status in ('inactive','active','trialing','past_due','canceled')),
  current_period_end timestamptz,
  provider_customer_id text,
  provider_subscription_id text,
  updated_at timestamptz not null default now()
);

alter table public.gachalog_subscriptions enable row level security;
drop policy if exists "Users can view own GachaLog subscription" on public.gachalog_subscriptions;
create policy "Users can view own GachaLog subscription"
on public.gachalog_subscriptions for select to authenticated
using (auth.uid() = user_id);

revoke all on public.gachalog_subscriptions from anon, authenticated;
grant select on public.gachalog_subscriptions to authenticated;

create or replace function public.is_gachalog_premium()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.gachalog_subscriptions s
    where s.user_id = auth.uid()
      and s.status in ('active','trialing')
      and s.current_period_end > now()
  );
$$;
revoke all on function public.is_gachalog_premium() from public;
grant execute on function public.is_gachalog_premium() to authenticated;

alter table public.products enable row level security;
drop policy if exists "Authenticated users can submit products" on public.products;
drop policy if exists "Users can submit pending products or publish as Premium" on public.products;
create policy "Users can submit pending products or publish as Premium"
on public.products for insert to authenticated
with check (
  auth.uid() = submitted_by
  and (
    status = 'pending'
    or (status = 'published' and public.is_gachalog_premium())
  )
);
grant insert on public.products to authenticated;
grant usage, select on sequence public.products_id_seq to authenticated;

create index if not exists gachalog_subscriptions_status_idx
on public.gachalog_subscriptions (status, current_period_end);

-- Stripe Webhookの重複イベント処理用ログ
create table if not exists public.gachalog_stripe_webhook_events (
  event_id text primary key,
  event_type text not null,
  processed_at timestamptz not null default now()
);
alter table public.gachalog_stripe_webhook_events enable row level security;
revoke all on public.gachalog_stripe_webhook_events from anon, authenticated;
