-- GachaLog: 全ユーザーの商品即時公開
-- Supabase SQL Editorで実行してください。
-- 無料会員・Premium会員を問わず、ログインユーザーが登録した商品を即時公開します。
-- 既存の確認待ち商品は自動公開せず、そのまま残します。

alter table public.products
  add column if not exists submitted_by uuid references auth.users(id) on delete set null;

alter table public.products enable row level security;

-- 以前の申請制・Premium限定公開ポリシーを削除
drop policy if exists "Authenticated users can submit products" on public.products;
drop policy if exists "Users can submit pending products or publish as Premium" on public.products;
drop policy if exists "Authenticated users can add published products" on public.products;

-- 自分のユーザーIDを登録者として設定した公開商品だけ追加可能
create policy "Authenticated users can add published products"
on public.products for insert to authenticated
with check (
  auth.uid() = submitted_by
  and status = 'published'
);

grant insert on public.products to authenticated;
grant usage, select on sequence public.products_id_seq to authenticated;

create index if not exists products_submitted_by_idx
on public.products (submitted_by);
