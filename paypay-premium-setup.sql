-- GachaLog Premium: PayPay 30日更新用の追加設定
-- Supabase SQL Editorで一度だけ実行してください。
-- 既存のStripe月額自動更新設定は変更しません。

alter table public.gachalog_subscriptions
  add column if not exists payment_provider text
    check (payment_provider in ('stripe','paypay')),
  add column if not exists provider_payment_id text;

create unique index if not exists gachalog_subscriptions_provider_payment_id_idx
  on public.gachalog_subscriptions (provider_payment_id)
  where provider_payment_id is not null;

-- PayPay決済の重複処理を防ぐ記録テーブル
create table if not exists public.gachalog_paypay_payments (
  payment_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  paid_at timestamptz not null default now()
);

alter table public.gachalog_paypay_payments enable row level security;
revoke all on public.gachalog_paypay_payments from anon, authenticated;

-- Stripe Webhook（service_role）からのみ呼び出す。
-- 同じPayment IDが再送されても、Premium期間を二重延長しない。
create or replace function public.grant_gachalog_paypay_premium(
  p_user_id uuid,
  p_payment_id text
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period_end timestamptz;
begin
  if p_user_id is null or p_payment_id is null or length(p_payment_id) = 0 then
    raise exception 'user_id and payment_id are required';
  end if;

  insert into public.gachalog_paypay_payments (payment_id, user_id)
  values (p_payment_id, p_user_id)
  on conflict (payment_id) do nothing;

  if not found then
    select s.current_period_end into v_period_end
    from public.gachalog_subscriptions s
    where s.user_id = p_user_id;
    return v_period_end;
  end if;

  insert into public.gachalog_subscriptions (
    user_id, status, current_period_end, payment_provider,
    provider_payment_id, provider_subscription_id, updated_at
  )
  values (
    p_user_id, 'active', now() + interval '30 days', 'paypay',
    p_payment_id, null, now()
  )
  on conflict (user_id) do update set
    status = 'active',
    current_period_end = greatest(
      coalesce(public.gachalog_subscriptions.current_period_end, now()),
      now()
    ) + interval '30 days',
    payment_provider = 'paypay',
    provider_payment_id = excluded.provider_payment_id,
    provider_subscription_id = null,
    updated_at = now()
  returning current_period_end into v_period_end;

  return v_period_end;
end;
$$;

revoke all on function public.grant_gachalog_paypay_premium(uuid, text) from public, anon, authenticated;
grant execute on function public.grant_gachalog_paypay_premium(uuid, text) to service_role;
