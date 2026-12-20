-- Aspire Academy Limited
-- Additive only: existing members and ledger rows are kept.
-- Signup metadata may record a pending intent. It never approves access.
-- Payment is never implied by a role.

begin;

create sequence if not exists public.aspire_tx_seq;

create table if not exists public.aspire_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  role text not null default 'member',
  status text not null default 'pending',
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.aspire_members add column if not exists disabled_at timestamptz;
alter table public.aspire_members add column if not exists can_manage_accounts boolean not null default false;
alter table public.aspire_members add column if not exists can_approve_finance boolean not null default false;
alter table public.aspire_members add column if not exists can_record boolean not null default false;
alter table public.aspire_members add column if not exists can_pay boolean not null default false;
alter table public.aspire_members add column if not exists can_submit boolean not null default false;
alter table public.aspire_members add column if not exists can_export boolean not null default false;
alter table public.aspire_members add column if not exists updated_at timestamptz not null default now();

create unique index if not exists aspire_members_user_id_key on public.aspire_members(user_id);

create table if not exists public.aspire_ledger (
  id uuid primary key default gen_random_uuid(),
  created_by uuid default auth.uid(),
  transaction_date date not null default ((now() at time zone 'Pacific/Auckland')::date),
  kind text not null,
  amount numeric(14,2) not null,
  description text not null default '',
  counterparty text,
  status text not null default 'pending',
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.aspire_ledger add column if not exists transaction_number text;
alter table public.aspire_ledger add column if not exists category_id uuid;
alter table public.aspire_ledger add column if not exists gst_treatment text not null default 'none';
alter table public.aspire_ledger add column if not exists gst_amount numeric(14,2) not null default 0;
alter table public.aspire_ledger add column if not exists payment_account_id uuid;
alter table public.aspire_ledger add column if not exists transfer_account_id uuid;
alter table public.aspire_ledger add column if not exists payment_method text;
alter table public.aspire_ledger add column if not exists payment_status text not null default 'unpaid';
alter table public.aspire_ledger add column if not exists paid_on date;
alter table public.aspire_ledger add column if not exists shareholder_id uuid;
alter table public.aspire_ledger add column if not exists budget_item_id uuid;
alter table public.aspire_ledger add column if not exists funding_type text;
alter table public.aspire_ledger add column if not exists review_note text;
alter table public.aspire_ledger add column if not exists voided_at timestamptz;
alter table public.aspire_ledger add column if not exists reversal_of uuid;
alter table public.aspire_ledger add column if not exists source text not null default 'user';
alter table public.aspire_ledger add column if not exists source_reimbursement_id uuid;
alter table public.aspire_ledger add column if not exists statement_line_id uuid;
alter table public.aspire_ledger add column if not exists updated_at timestamptz not null default now();

update public.aspire_ledger
set transaction_number = 'ASP-LEGACY-' || left(replace(id::text, '-', ''), 12)
where transaction_number is null;
alter table public.aspire_ledger alter column transaction_number set not null;
create unique index if not exists aspire_ledger_number_key on public.aspire_ledger(transaction_number);
create index if not exists aspire_ledger_date_idx on public.aspire_ledger(transaction_date desc, id);

create table if not exists public.aspire_founding_accounts (
  email text primary key,
  full_name text not null,
  role text not null,
  can_manage_accounts boolean not null,
  can_approve_finance boolean not null,
  can_record boolean not null,
  can_pay boolean not null,
  can_submit boolean not null,
  can_export boolean not null,
  auto_approve boolean not null default false
);

create table if not exists public.aspire_signup_intents (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.aspire_categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  kind text not null,
  gst_treatment text not null default 'none',
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.aspire_settings (
  id integer primary key check (id = 1),
  gst_registered boolean not null default false,
  gst_effective_on date,
  gst_rate numeric,
  financial_year_start_month integer,
  currency text not null default 'NZD',
  updated_at timestamptz not null default now(),
  check (gst_rate is null or (gst_rate >= 0 and gst_rate < 1)),
  check (financial_year_start_month is null or financial_year_start_month between 1 and 12)
);

create table if not exists public.aspire_shareholders (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  member_user_id uuid unique,
  agreed_capital numeric(14,2),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (agreed_capital is null or agreed_capital >= 0)
);

create table if not exists public.aspire_shareholder_movements (
  id uuid primary key default gen_random_uuid(),
  shareholder_id uuid references public.aspire_shareholders(id),
  movement_type text not null,
  direction text not null,
  amount numeric(14,2) not null check (amount > 0),
  ledger_id uuid,
  note text,
  occurred_on date not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  check (movement_type in ('share_capital','shareholder_loan','reimbursement_payable','dividend','loan_repayment','personal_advance')),
  check (direction in ('increase','decrease'))
);

create table if not exists public.aspire_budget_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category_id uuid,
  planned_amount numeric(14,2),
  funding_source text,
  payer_name text,
  status text not null default 'draft',
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (planned_amount is null or planned_amount >= 0)
);

create table if not exists public.aspire_bank_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null,
  opening_balance numeric(14,2) not null default 0,
  statement_balance numeric(14,2),
  statement_on date,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind in ('business','savings','cash','petty_cash','other'))
);

create table if not exists public.aspire_bank_lines (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.aspire_bank_accounts(id),
  occurred_on date not null,
  amount numeric(14,2) not null check (amount > 0),
  direction text not null check (direction in ('in','out')),
  description text,
  external_ref text,
  import_hash text,
  source text not null default 'book' check (source in ('book','statement')),
  match_status text not null default 'unmatched' check (match_status in ('unmatched','matched','booked','ignored')),
  ledger_id uuid,
  match_group uuid,
  created_at timestamptz not null default now()
);
create unique index if not exists aspire_bank_lines_hash_idx
  on public.aspire_bank_lines(account_id, import_hash) where import_hash is not null;

create table if not exists public.aspire_reimbursements (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  applicant_id uuid not null,
  payer_user_id uuid,
  payer_name text,
  expense_date date not null,
  amount numeric(14,2) not null check (amount > 0),
  category_id uuid,
  purpose text not null,
  status text not null default 'draft',
  payment_account_id uuid,
  paid_on date,
  ledger_expense_id uuid,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status in ('draft','submitted','under_review','approved','paid','reconciled','rejected','returned','cancelled'))
);

create table if not exists public.aspire_reimbursement_items (
  id uuid primary key default gen_random_uuid(),
  reimbursement_id uuid not null references public.aspire_reimbursements(id) on delete cascade,
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  category_id uuid,
  position integer not null default 0
);

create table if not exists public.aspire_documents (
  id uuid primary key default gen_random_uuid(),
  ledger_id uuid,
  reimbursement_id uuid,
  storage_path text not null unique,
  file_name text not null,
  mime text not null,
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  invoice_number text,
  supplier text,
  document_date date,
  amount numeric(14,2),
  ocr_payload jsonb,
  confirmed_at timestamptz,
  confirmed_by uuid,
  duplicate_of uuid,
  uploaded_by uuid not null,
  created_at timestamptz not null default now()
);
create index if not exists aspire_documents_ledger_idx on public.aspire_documents(ledger_id);

create table if not exists public.aspire_approval_rules (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  mode text not null default 'single',
  min_amount numeric(14,2),
  approver_ids uuid[] not null default '{}',
  block_self boolean not null default true,
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (mode in ('single','any','all')),
  check (min_amount is null or min_amount >= 0)
);

create table if not exists public.aspire_approvals (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  subject_id uuid not null,
  status text not null default 'pending',
  requested_by uuid not null,
  amount numeric(14,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (subject, subject_id)
);

create table if not exists public.aspire_approval_events (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  subject_id uuid not null,
  actor_id uuid not null,
  decision text not null,
  comment text,
  created_at timestamptz not null default now()
);
create index if not exists aspire_approval_events_subject_idx
  on public.aspire_approval_events(subject, subject_id, created_at);

create table if not exists public.aspire_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  before_state jsonb,
  after_state jsonb,
  created_at timestamptz not null default now()
);
create index if not exists aspire_audit_created_idx on public.aspire_audit_log(created_at desc);

create table if not exists public.aspire_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null,
  title text not null,
  body text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.aspire_notification_prefs (
  user_id uuid not null,
  kind text not null,
  in_app boolean not null default true,
  email boolean not null default false,
  primary key (user_id, kind)
);

create table if not exists public.aspire_chart_accounts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  account_type text not null,
  parent_id uuid references public.aspire_chart_accounts(id),
  gst_treatment text not null default 'none',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (account_type in ('asset','liability','equity','revenue','expense')),
  check (gst_treatment in ('inclusive','exclusive','zero_rated','exempt','none'))
);

alter table public.aspire_ledger drop constraint if exists aspire_ledger_category_fk;
alter table public.aspire_ledger
  add constraint aspire_ledger_category_fk foreign key (category_id) references public.aspire_categories(id);
alter table public.aspire_ledger drop constraint if exists aspire_ledger_shareholder_fk;
alter table public.aspire_ledger
  add constraint aspire_ledger_shareholder_fk foreign key (shareholder_id) references public.aspire_shareholders(id);
alter table public.aspire_ledger drop constraint if exists aspire_ledger_budget_fk;
alter table public.aspire_ledger
  add constraint aspire_ledger_budget_fk foreign key (budget_item_id) references public.aspire_budget_items(id);
alter table public.aspire_ledger drop constraint if exists aspire_ledger_account_fk;
alter table public.aspire_ledger
  add constraint aspire_ledger_account_fk foreign key (payment_account_id) references public.aspire_bank_accounts(id);
alter table public.aspire_ledger drop constraint if exists aspire_ledger_transfer_fk;
alter table public.aspire_ledger
  add constraint aspire_ledger_transfer_fk foreign key (transfer_account_id) references public.aspire_bank_accounts(id);

-- Existing production tables were created with narrower check constraints.
-- Drop those before rewriting legacy roles, statuses, and ledger kinds.
do $$
declare r record;
begin
  for r in
    select rel.relname, c.conname
    from pg_constraint c
    join pg_class rel on rel.oid = c.conrelid
    join pg_namespace n on n.oid = rel.relnamespace
    where n.nspname = 'public'
      and rel.relname in ('aspire_members', 'aspire_ledger')
      and c.contype = 'c'
      and (
        pg_get_constraintdef(c.oid) ilike '%role%'
        or pg_get_constraintdef(c.oid) ilike '%status%'
        or pg_get_constraintdef(c.oid) ilike '%kind%'
      )
  loop
    execute format('alter table public.%I drop constraint if exists %I', r.relname, r.conname);
  end loop;
end $$;

-- Preserve abilities already exercised by approved legacy rows.
-- Reviewer is split: only Henry's legacy reviewer row gains account administration.
update public.aspire_members
set
  can_approve_finance = can_approve_finance or role = 'reviewer',
  can_manage_accounts = can_manage_accounts or (lower(email) = 'henry.liu.akl@gmail.com' and role = 'reviewer'),
  can_record = can_record or (status = 'approved' and coalesce(role, '') <> 'viewer'),
  can_export = can_export or (status = 'approved' and coalesce(role, '') <> 'viewer'),
  can_submit = coalesce(role, '') <> 'viewer',
  role = case
    when lower(email) = 'henry.liu.akl@gmail.com' and role = 'reviewer' then 'account_admin'
    when role = 'reviewer' then 'finance_approver'
    when role is null or btrim(role) = '' then 'member'
    else role
  end;

insert into public.aspire_founding_accounts
  (email, full_name, role, can_manage_accounts, can_approve_finance, can_record, can_pay, can_submit, can_export, auto_approve)
values
  ('henry.liu.akl@gmail.com', 'Henry Liu', 'account_admin', true, false, false, false, true, true, true),
  ('yutongli049@gmail.com', 'Yutong Li', 'member', false, false, false, false, true, false, true)
on conflict (email) do nothing;

insert into public.aspire_settings (id, gst_registered, gst_rate, gst_effective_on, financial_year_start_month, currency)
values (1, false, null, null, null, 'NZD')
on conflict (id) do nothing;

insert into public.aspire_categories (code, name, kind, gst_treatment, sort_order)
select code, name, kind, 'none', sort_order
from (values
  ('tuition', '学费收入', 'income', 10),
  ('other-income', '其他服务收入', 'income', 20),
  ('rent', '场地租金', 'expense', 30),
  ('utilities', '水电网络', 'expense', 40),
  ('wages', '员工工资', 'expense', 50),
  ('teaching-equipment', '教学设备', 'expense', 60),
  ('furniture', '办公家具', 'expense', 70),
  ('materials', '教学耗材', 'expense', 80),
  ('software', '软件订阅', 'expense', 90),
  ('marketing', '市场推广', 'expense', 100),
  ('professional', '专业服务', 'expense', 110),
  ('bank-fees', '银行手续费', 'expense', 120),
  ('other-expense', '其他费用', 'expense', 130)
) as seed(code, name, kind, sort_order)
where not exists (select 1 from public.aspire_categories);

insert into public.aspire_chart_accounts (code, name, account_type, gst_treatment)
select code, name, account_type, 'none'
from (values
  ('1000', '现金及银行', 'asset'),
  ('1200', '应收账款', 'asset'),
  ('1600', '固定资产', 'asset'),
  ('2100', '应付报销', 'liability'),
  ('2200', '股东借款', 'liability'),
  ('3000', '股本', 'equity'),
  ('3900', '留存收益', 'equity'),
  ('4000', '学费收入', 'revenue'),
  ('4900', '其他收入', 'revenue'),
  ('5100', '经营费用', 'expense')
) as seed(code, name, account_type)
where not exists (select 1 from public.aspire_chart_accounts);

insert into public.aspire_budget_items (name, notes, status, created_by)
select name, '启动预算尚未填写金额', 'draft', null
from (values
  ('房租'), ('租赁押金'), ('教学一体机'), ('教室家具'), ('教具及教材'),
  ('办公设备'), ('装修'), ('市场宣传'), ('其他启动成本')
) as seed(name)
where not exists (select 1 from public.aspire_budget_items);

insert into public.aspire_approval_rules (subject, mode, min_amount, approver_ids, block_self, active)
select subject, 'single', null, '{}', true, true
from (values
  ('reimbursement'), ('expense'), ('income'), ('capital'), ('loan'), ('budget'), ('adjustment'), ('transfer')
) as seed(subject)
where not exists (select 1 from public.aspire_approval_rules);

-- Historical capital and loans stay visible, without being booked as income.
insert into public.aspire_shareholder_movements
  (shareholder_id, movement_type, direction, amount, ledger_id, note, occurred_on, created_by)
select null,
  case l.kind when 'capital' then 'share_capital' when 'loan' then 'shareholder_loan' else 'loan_repayment' end,
  'increase', l.amount, l.id, '由已审核历史账目生成', l.transaction_date, l.created_by
from public.aspire_ledger l
where l.status = 'approved'
  and l.voided_at is null
  and l.kind in ('capital', 'loan', 'loan_repayment')
  and not exists (select 1 from public.aspire_shareholder_movements m where m.ledger_id = l.id);

create or replace function public.aspire_is_active()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.aspire_members
    where user_id = (select auth.uid())
      and status = 'approved'
      and disabled_at is null
  );
$$;

create or replace function public.aspire_can(p_capability text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.aspire_members m
    where m.user_id = (select auth.uid())
      and m.status = 'approved'
      and m.disabled_at is null
      and case p_capability
        when 'manage_accounts' then m.can_manage_accounts
        when 'approve_finance' then m.can_approve_finance
        when 'record' then m.can_record
        when 'pay' then m.can_pay
        when 'submit' then m.can_submit
        when 'export' then m.can_export
        else false
      end
  );
$$;

-- Payment is never implied by a role.
create or replace function public.aspire_role_preset(p_role text)
returns table (
  can_manage_accounts boolean,
  can_approve_finance boolean,
  can_record boolean,
  can_pay boolean,
  can_submit boolean,
  can_export boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    p_role = 'account_admin',
    p_role = 'finance_approver',
    p_role = 'finance_operator',
    false,
    p_role in ('account_admin', 'finance_approver', 'finance_operator', 'member'),
    p_role in ('account_admin', 'finance_approver', 'finance_operator', 'accountant');
$$;

create or replace function public.aspire_audit_write(
  p_action text, p_entity text, p_entity_id text, p_before jsonb, p_after jsonb
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.aspire_audit_log(actor_id, action, entity, entity_id, before_state, after_state)
  values ((select auth.uid()), p_action, p_entity, p_entity_id, p_before, p_after);
end;
$$;

create or replace function public.aspire_notify(
  p_user_id uuid, p_kind text, p_title text, p_body text
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_user_id is null then return; end if;
  if exists (
    select 1 from public.aspire_notification_prefs
    where user_id = p_user_id and kind = p_kind and in_app = false
  ) then return; end if;
  insert into public.aspire_notifications(user_id, kind, title, body)
  values (p_user_id, p_kind, p_title, p_body);
end;
$$;

create or replace function public.aspire_notify_capability(
  p_capability text, p_kind text, p_title text, p_body text
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_user uuid;
begin
  for v_user in
    select user_id from public.aspire_members
    where status = 'approved' and disabled_at is null
      and case p_capability
        when 'manage_accounts' then can_manage_accounts
        when 'approve_finance' then can_approve_finance
        when 'pay' then can_pay
        else false
      end
  loop
    perform public.aspire_notify(v_user, p_kind, p_title, p_body);
  end loop;
end;
$$;

create or replace function public.aspire_compute_gst(p_date date, p_treatment text, p_amount numeric)
returns numeric
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_registered boolean;
  v_rate numeric;
  v_effective date;
begin
  if p_treatment not in ('inclusive', 'exclusive', 'zero_rated', 'exempt', 'none') then
    raise exception 'GST 处理方式无效';
  end if;
  if p_treatment in ('zero_rated', 'exempt', 'none') then
    return 0;
  end if;
  select gst_registered, gst_rate, gst_effective_on
    into v_registered, v_rate, v_effective
  from public.aspire_settings where id = 1;
  if coalesce(v_registered, false) is not true then
    raise exception '公司未登记 GST，不能按含税或不含税入账。';
  end if;
  if v_rate is null or v_rate < 0 or v_rate >= 1 then
    raise exception 'GST 税率尚未配置。';
  end if;
  if v_effective is not null and p_date < v_effective then
    raise exception '交易日期早于 GST 生效日。';
  end if;
  if p_treatment = 'inclusive' then
    return round(p_amount - (p_amount / (1 + v_rate)), 2);
  end if;
  return round(p_amount * v_rate, 2);
end;
$$;

create or replace function public.aspire_next_reference(p_prefix text, p_date date)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return p_prefix || '-' || to_char(p_date, 'YYYYMMDD') || '-' || lpad(nextval('public.aspire_tx_seq')::text, 4, '0');
end;
$$;

create or replace function public.aspire_capture_signup()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if coalesce(new.raw_user_meta_data->>'aspire_application', '') = 'true' then
    insert into public.aspire_signup_intents(user_id, email, full_name)
    values (new.id, new.email, left(coalesce(new.raw_user_meta_data->>'full_name', ''), 150))
    on conflict (user_id) do nothing;
  end if;
  return new;
exception when others then
  raise warning 'aspire signup intent skipped: %', sqlerrm;
  return new;
end;
$$;

create or replace function public.aspire_insert_member(
  p_user_id uuid, p_email text, p_name text, p_approved boolean
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := 'member';
  v_manage boolean := false;
  v_approve boolean := false;
  v_record boolean := false;
  v_pay boolean := false;
  v_submit boolean := true;
  v_export boolean := false;
  v_founding public.aspire_founding_accounts%rowtype;
begin
  select * into v_founding from public.aspire_founding_accounts where email = lower(coalesce(p_email, ''));
  if found and v_founding.auto_approve then
    v_role := v_founding.role;
    v_manage := v_founding.can_manage_accounts;
    v_approve := v_founding.can_approve_finance;
    v_record := v_founding.can_record;
    v_pay := v_founding.can_pay;
    v_submit := v_founding.can_submit;
    v_export := v_founding.can_export;
    p_approved := true;
  end if;
  insert into public.aspire_members (
    user_id, email, full_name, role, status, can_manage_accounts, can_approve_finance,
    can_record, can_pay, can_submit, can_export, reviewed_at
  ) values (
    p_user_id, p_email, left(coalesce(nullif(btrim(p_name), ''), split_part(coalesce(p_email, ''), '@', 1)), 150),
    v_role, case when p_approved then 'approved' else 'pending' end,
    v_manage, v_approve, v_record, v_pay, v_submit, v_export,
    case when p_approved then now() else null end
  );
  perform public.aspire_audit_write('member.insert', 'aspire_members', p_user_id::text, null,
    jsonb_build_object('status', case when p_approved then 'approved' else 'pending' end, 'role', v_role));
  if not p_approved then
    perform public.aspire_notify_capability('manage_accounts', 'registration', '新的 Aspire 注册申请', coalesce(p_email, ''));
  end if;
end;
$$;

create or replace function public.aspire_claim(p_full_name text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_intent public.aspire_signup_intents%rowtype;
begin
  if v_uid is null then raise exception '需要登录'; end if;
  if exists (select 1 from public.aspire_members where user_id = v_uid) then
    update public.aspire_members
    set full_name = left(btrim(p_full_name), 150), updated_at = now()
    where user_id = v_uid and status = 'pending' and p_full_name is not null and length(btrim(p_full_name)) > 0;
    return;
  end if;
  select email into v_email from auth.users where id = v_uid;
  if exists (select 1 from public.aspire_founding_accounts where email = lower(coalesce(v_email, '')) and auto_approve) then
    perform public.aspire_insert_member(v_uid, v_email, coalesce(p_full_name, ''), true);
    return;
  end if;
  select * into v_intent from public.aspire_signup_intents where user_id = v_uid;
  if not found then return; end if;
  perform public.aspire_insert_member(v_uid, v_email, coalesce(nullif(btrim(coalesce(p_full_name, '')), ''), v_intent.full_name), false);
  delete from public.aspire_signup_intents where user_id = v_uid;
end;
$$;

create or replace function public.aspire_apply(p_full_name text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_member public.aspire_members%rowtype;
begin
  if v_uid is null then raise exception '需要登录'; end if;
  if p_full_name is null or length(btrim(p_full_name)) < 2 then raise exception '请填写姓名'; end if;
  select email into v_email from auth.users where id = v_uid;
  select * into v_member from public.aspire_members where user_id = v_uid;
  if not found then
    perform public.aspire_insert_member(v_uid, v_email, p_full_name, false);
    return;
  end if;
  if v_member.status = 'disabled' then raise exception '账号已停用'; end if;
  if v_member.status = 'approved' then return; end if;
  update public.aspire_members
  set full_name = left(btrim(p_full_name), 150),
      status = 'pending',
      reviewed_by = null,
      reviewed_at = null,
      updated_at = now()
  where user_id = v_uid;
  perform public.aspire_audit_write('member.reapply', 'aspire_members', v_uid::text, to_jsonb(v_member),
    jsonb_build_object('status', 'pending'));
  perform public.aspire_notify_capability('manage_accounts', 'registration', 'Aspire 注册申请已重新提交', coalesce(v_email, ''));
end;
$$;

create or replace function public.aspire_review_application(
  p_user_id uuid, p_decision text, p_role text
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_before public.aspire_members%rowtype;
  v_preset record;
begin
  if not public.aspire_can('manage_accounts') then raise exception '只有账号管理员可以审核注册'; end if;
  if p_user_id = auth.uid() then raise exception '不能审核自己的注册申请'; end if;
  select * into v_before from public.aspire_members where user_id = p_user_id for update;
  if not found or v_before.status <> 'pending' then raise exception '没有待审核的申请'; end if;
  if p_decision = 'rejected' then
    update public.aspire_members
    set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
    where user_id = p_user_id;
    perform public.aspire_audit_write('member.reject', 'aspire_members', p_user_id::text, to_jsonb(v_before), jsonb_build_object('status', 'rejected'));
    perform public.aspire_notify(p_user_id, 'registration', 'Aspire 注册申请未通过', '请联系 Henry。');
    return;
  end if;
  if p_decision <> 'approved' then raise exception '无效的审核决定'; end if;
  if p_role not in ('account_admin', 'finance_approver', 'finance_operator', 'member', 'viewer', 'accountant') then
    raise exception '未知角色';
  end if;
  select * into v_preset from public.aspire_role_preset(p_role);
  update public.aspire_members
  set status = 'approved', role = p_role, disabled_at = null,
      can_manage_accounts = v_preset.can_manage_accounts,
      can_approve_finance = v_preset.can_approve_finance,
      can_record = v_preset.can_record,
      can_pay = false,
      can_submit = v_preset.can_submit,
      can_export = v_preset.can_export,
      reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
  where user_id = p_user_id;
  perform public.aspire_audit_write('member.approve', 'aspire_members', p_user_id::text, to_jsonb(v_before),
    jsonb_build_object('status', 'approved', 'role', p_role));
  perform public.aspire_notify(p_user_id, 'registration', 'Aspire 账号已开通', '可以使用 Aspire Academy Limited 财务工作台。');
end;
$$;

create or replace function public.aspire_set_access(
  p_user_id uuid,
  p_role text,
  p_disabled boolean,
  p_manage boolean,
  p_approve boolean,
  p_record boolean,
  p_pay boolean,
  p_submit boolean,
  p_export boolean,
  p_reason text
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_before public.aspire_members%rowtype;
  v_other_admins integer;
begin
  if not public.aspire_can('manage_accounts') then raise exception '只有账号管理员可以变更权限'; end if;
  if p_reason is null or length(btrim(p_reason)) < 2 then raise exception '请填写权限变更原因'; end if;
  if p_role not in ('account_admin', 'finance_approver', 'finance_operator', 'member', 'viewer', 'accountant') then
    raise exception '未知角色';
  end if;
  select * into v_before from public.aspire_members where user_id = p_user_id for update;
  if not found or v_before.status not in ('approved', 'disabled') then raise exception '只能调整已开通的账号'; end if;
  select count(*) into v_other_admins from public.aspire_members
  where status = 'approved' and disabled_at is null and can_manage_accounts and user_id <> p_user_id;
  if v_other_admins = 0 and (p_disabled or not p_manage) then
    raise exception '不能取消最后一位账号管理员';
  end if;
  update public.aspire_members
  set role = p_role,
      status = case when p_disabled then 'disabled' else 'approved' end,
      disabled_at = case when p_disabled then coalesce(disabled_at, now()) else null end,
      can_manage_accounts = p_manage,
      can_approve_finance = p_approve,
      can_record = p_record,
      can_pay = p_pay,
      can_submit = p_submit,
      can_export = p_export,
      updated_at = now()
  where user_id = p_user_id;
  perform public.aspire_audit_write('member.access', 'aspire_members', p_user_id::text, to_jsonb(v_before),
    jsonb_build_object('role', p_role, 'disabled', p_disabled, 'manage', p_manage, 'approve', p_approve,
      'record', p_record, 'pay', p_pay, 'submit', p_submit, 'export', p_export, 'reason', btrim(p_reason)));
end;
$$;

create or replace function public.aspire_validate_entry(
  p_date date, p_kind text, p_amount numeric, p_description text, p_shareholder_id uuid,
  p_payment_account_id uuid, p_transfer_account_id uuid, p_funding_type text, p_category_id uuid
) returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_date is null or p_date > ((now() at time zone 'Pacific/Auckland')::date + 366) then
    raise exception '交易日期无效';
  end if;
  if p_kind not in ('income', 'expense', 'capital', 'loan', 'loan_repayment', 'dividend', 'transfer') then
    raise exception '交易类型无效';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 100000000 then raise exception '金额无效'; end if;
  if p_description is null or length(btrim(p_description)) < 2 or length(p_description) > 1000 then
    raise exception '请填写用途说明';
  end if;
  if p_kind in ('capital', 'loan', 'loan_repayment', 'dividend') and p_shareholder_id is null then
    raise exception '这笔资金往来需要选择股东。';
  end if;
  if p_kind = 'transfer' and (p_payment_account_id is null or p_transfer_account_id is null or p_payment_account_id = p_transfer_account_id) then
    raise exception '内部转账需要两个不同的资金账户。';
  end if;
  if p_funding_type is not null and p_funding_type not in ('share_capital', 'shareholder_loan', 'reimbursement_payable', 'dividend', 'loan_repayment') then
    raise exception '资金来源无效';
  end if;
  if p_funding_type is not null and p_shareholder_id is null then
    raise exception '填写资金来源时需要选择股东。';
  end if;
  if p_category_id is not null and not exists (select 1 from public.aspire_categories where id = p_category_id and active) then
    raise exception '财务分类无效';
  end if;
  return round(p_amount, 2);
end;
$$;

create or replace function public.aspire_add_transaction(
  p_date date,
  p_kind text,
  p_amount numeric,
  p_description text,
  p_counterparty text default null,
  p_category_id uuid default null,
  p_gst_treatment text default 'none',
  p_payment_account_id uuid default null,
  p_payment_method text default null,
  p_shareholder_id uuid default null,
  p_budget_item_id uuid default null,
  p_transfer_account_id uuid default null,
  p_funding_type text default null
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid := gen_random_uuid();
  v_amount numeric;
  v_gst numeric;
begin
  if not public.aspire_can('record') then raise exception '没有财务录入权限'; end if;
  v_amount := public.aspire_validate_entry(p_date, p_kind, p_amount, p_description, p_shareholder_id, p_payment_account_id, p_transfer_account_id, p_funding_type, p_category_id);
  v_gst := public.aspire_compute_gst(p_date, coalesce(p_gst_treatment, 'none'), v_amount);
  insert into public.aspire_ledger (
    id, transaction_number, created_by, transaction_date, kind, amount, description, counterparty,
    category_id, gst_treatment, gst_amount, payment_account_id, transfer_account_id, payment_method,
    payment_status, shareholder_id, budget_item_id, funding_type, status, source
  ) values (
    v_id, public.aspire_next_reference('ASP', p_date), auth.uid(), p_date, p_kind, v_amount, btrim(p_description),
    nullif(btrim(coalesce(p_counterparty, '')), ''), p_category_id, coalesce(p_gst_treatment, 'none'), v_gst,
    p_payment_account_id, p_transfer_account_id, nullif(btrim(coalesce(p_payment_method, '')), ''),
    case when p_kind in ('income', 'expense') then 'unpaid' else 'not_applicable' end,
    p_shareholder_id, p_budget_item_id, p_funding_type, 'pending', 'user'
  );
  perform public.aspire_audit_write('ledger.insert', 'aspire_ledger', v_id::text, null, jsonb_build_object('kind', p_kind, 'amount', v_amount));
  perform public.aspire_notify_capability('approve_finance', 'approval', '有新的财务记录待审批', p_kind || ' ' || v_amount::text);
  return v_id;
end;
$$;

create or replace function public.aspire_update_transaction(
  p_id uuid,
  p_date date,
  p_kind text,
  p_amount numeric,
  p_description text,
  p_counterparty text default null,
  p_category_id uuid default null,
  p_gst_treatment text default 'none',
  p_payment_account_id uuid default null,
  p_payment_method text default null,
  p_shareholder_id uuid default null,
  p_budget_item_id uuid default null,
  p_transfer_account_id uuid default null,
  p_funding_type text default null
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_before public.aspire_ledger%rowtype;
  v_amount numeric;
  v_gst numeric;
begin
  select * into v_before from public.aspire_ledger where id = p_id for update;
  if not found then raise exception '记录不存在'; end if;
  if v_before.created_by is distinct from auth.uid() then raise exception '只能修改自己尚未入账的记录'; end if;
  if v_before.status not in ('pending', 'returned') or v_before.voided_at is not null then
    raise exception '已审核记录不能直接修改，请使用冲销。';
  end if;
  v_amount := public.aspire_validate_entry(p_date, p_kind, p_amount, p_description, p_shareholder_id, p_payment_account_id, p_transfer_account_id, p_funding_type, p_category_id);
  v_gst := public.aspire_compute_gst(p_date, coalesce(p_gst_treatment, 'none'), v_amount);
  update public.aspire_ledger
  set transaction_date = p_date, kind = p_kind, amount = v_amount, description = btrim(p_description),
      counterparty = nullif(btrim(coalesce(p_counterparty, '')), ''), category_id = p_category_id,
      gst_treatment = coalesce(p_gst_treatment, 'none'), gst_amount = v_gst,
      payment_account_id = p_payment_account_id, transfer_account_id = p_transfer_account_id,
      payment_method = nullif(btrim(coalesce(p_payment_method, '')), ''),
      shareholder_id = p_shareholder_id, budget_item_id = p_budget_item_id, funding_type = p_funding_type,
      status = 'pending', updated_at = now()
  where id = p_id;
  perform public.aspire_audit_write('ledger.update', 'aspire_ledger', p_id::text, to_jsonb(v_before), jsonb_build_object('amount', v_amount, 'kind', p_kind));
end;
$$;

create or replace function public.aspire_rule_for(p_subject text, p_amount numeric)
returns public.aspire_approval_rules
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select * from public.aspire_approval_rules
  where active and subject = p_subject and (min_amount is null or p_amount >= min_amount)
  order by min_amount desc nulls last
  limit 1;
$$;

create or replace function public.aspire_post_movement(
  p_shareholder_id uuid, p_type text, p_direction text, p_amount numeric, p_ledger_id uuid, p_note text, p_date date
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_type is null or p_amount is null or p_amount <= 0 then return; end if;
  insert into public.aspire_shareholder_movements
    (shareholder_id, movement_type, direction, amount, ledger_id, note, occurred_on, created_by)
  values (p_shareholder_id, p_type, p_direction, round(p_amount, 2), p_ledger_id, p_note, p_date, auth.uid());
end;
$$;

create or replace function public.aspire_book_line(
  p_account_id uuid, p_date date, p_amount numeric, p_direction text, p_description text, p_ledger_id uuid, p_group uuid
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_account_id is null then return; end if;
  insert into public.aspire_bank_lines
    (account_id, occurred_on, amount, direction, description, source, match_status, ledger_id, match_group)
  values (p_account_id, p_date, round(p_amount, 2), p_direction, p_description, 'book', 'booked', p_ledger_id, p_group);
end;
$$;

create or replace function public.aspire_decide_transaction(
  p_id uuid, p_decision text, p_comment text default null
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.aspire_ledger%rowtype;
  v_rule public.aspire_approval_rules%rowtype;
  v_subject text;
  v_since timestamptz;
  v_approvals uuid[];
  v_done boolean := false;
  v_group uuid;
begin
  if not public.aspire_can('approve_finance') then raise exception '没有财务审批权限'; end if;
  if p_decision not in ('approved', 'rejected', 'returned') then raise exception '无效的审批决定'; end if;
  select * into v_row from public.aspire_ledger where id = p_id for update;
  if not found or v_row.status not in ('pending', 'returned') then raise exception '没有可审批的记录'; end if;
  if v_row.created_by = auth.uid() then raise exception '不能审核自己提交的记录。'; end if;
  v_subject := case
    when v_row.kind in ('loan', 'loan_repayment') then 'loan'
    when v_row.kind = 'dividend' then 'adjustment'
    else v_row.kind
  end;
  v_rule := public.aspire_rule_for(v_subject, v_row.amount);
  if v_rule.id is not null and coalesce(array_length(v_rule.approver_ids, 1), 0) > 0
     and not (auth.uid() = any(v_rule.approver_ids)) then
    raise exception '你不在该事项的指定审批人中。';
  end if;
  if coalesce(v_rule.block_self, true) and v_row.created_by = auth.uid() then
    raise exception '不能审核自己提交的记录。';
  end if;
  insert into public.aspire_approval_events(subject, subject_id, actor_id, decision, comment)
  values (v_subject, p_id, auth.uid(), p_decision, nullif(btrim(coalesce(p_comment, '')), ''));
  if p_decision = 'rejected' then
    update public.aspire_ledger set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(btrim(coalesce(p_comment, '')), ''), updated_at = now() where id = p_id;
  elsif p_decision = 'returned' then
    update public.aspire_ledger set status = 'returned', review_note = nullif(btrim(coalesce(p_comment, '')), ''), updated_at = now() where id = p_id;
  else
    select coalesce(max(created_at), '-infinity') into v_since
    from public.aspire_approval_events
    where subject = v_subject and subject_id = p_id and decision = 'returned';
    select coalesce(array_agg(distinct actor_id), '{}') into v_approvals
    from public.aspire_approval_events
    where subject = v_subject and subject_id = p_id and decision = 'approved' and created_at > v_since;
    if v_rule.id is null or v_rule.mode in ('single', 'any') then
      v_done := true;
    else
      if coalesce(array_length(v_rule.approver_ids, 1), 0) = 0 then raise exception '多人审批需要先指定审批人。'; end if;
      v_done := v_rule.approver_ids <@ v_approvals;
    end if;
    if v_done then
      update public.aspire_ledger
      set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(),
          review_note = nullif(btrim(coalesce(p_comment, '')), ''), updated_at = now()
      where id = p_id;
      if v_row.reversal_of is not null then
        update public.aspire_ledger set voided_at = now(), updated_at = now()
        where id = v_row.reversal_of and voided_at is null;
        insert into public.aspire_shareholder_movements
          (shareholder_id, movement_type, direction, amount, ledger_id, note, occurred_on, created_by)
        select shareholder_id, movement_type, case when direction = 'increase' then 'decrease' else 'increase' end,
          amount, p_id, '冲销', occurred_on, auth.uid()
        from public.aspire_shareholder_movements where ledger_id = v_row.reversal_of;
        insert into public.aspire_bank_lines
          (account_id, occurred_on, amount, direction, description, source, match_status, ledger_id)
        select account_id, occurred_on, amount, case when direction = 'in' then 'out' else 'in' end,
          left('冲销 ' || coalesce(description, ''), 300), 'book', 'booked', p_id
        from public.aspire_bank_lines where ledger_id = v_row.reversal_of and source = 'book';
      elsif v_row.kind = 'capital' then
        perform public.aspire_post_movement(v_row.shareholder_id, 'share_capital', 'increase', v_row.amount, p_id, v_row.description, v_row.transaction_date);
      elsif v_row.kind = 'loan' then
        perform public.aspire_post_movement(v_row.shareholder_id, 'shareholder_loan', 'increase', v_row.amount, p_id, v_row.description, v_row.transaction_date);
      elsif v_row.kind = 'loan_repayment' then
        perform public.aspire_post_movement(v_row.shareholder_id, 'loan_repayment', 'increase', v_row.amount, p_id, v_row.description, v_row.transaction_date);
      elsif v_row.kind = 'dividend' then
        perform public.aspire_post_movement(v_row.shareholder_id, 'dividend', 'increase', v_row.amount, p_id, v_row.description, v_row.transaction_date);
      elsif v_row.funding_type is not null then
        perform public.aspire_post_movement(v_row.shareholder_id, v_row.funding_type, 'increase', v_row.amount, p_id, v_row.description, v_row.transaction_date);
      end if;
      if v_row.reversal_of is null and v_row.kind = 'transfer' then
        v_group := gen_random_uuid();
        perform public.aspire_book_line(v_row.payment_account_id, v_row.transaction_date, v_row.amount, 'out', v_row.description, p_id, v_group);
        perform public.aspire_book_line(v_row.transfer_account_id, v_row.transaction_date, v_row.amount, 'in', v_row.description, p_id, v_group);
      elsif v_row.reversal_of is null and v_row.kind in ('capital', 'loan') then
        perform public.aspire_book_line(v_row.payment_account_id, v_row.transaction_date, v_row.amount, 'in', v_row.description, p_id, null);
      elsif v_row.reversal_of is null and v_row.kind in ('loan_repayment', 'dividend') then
        perform public.aspire_book_line(v_row.payment_account_id, v_row.transaction_date, v_row.amount, 'out', v_row.description, p_id, null);
      end if;
      if v_row.statement_line_id is not null then
        update public.aspire_bank_lines
        set match_status = 'matched', ledger_id = p_id, match_group = coalesce(match_group, gen_random_uuid())
        where id = v_row.statement_line_id and source = 'statement';
      end if;
    end if;
  end if;
  perform public.aspire_audit_write('ledger.decide', 'aspire_ledger', p_id::text, to_jsonb(v_row),
    jsonb_build_object('decision', p_decision, 'done', v_done));
  perform public.aspire_notify(v_row.created_by, 'approval', '财务记录有新的审批意见', coalesce(p_decision, ''));
end;
$$;

create or replace function public.aspire_mark_paid(
  p_id uuid, p_account_id uuid, p_paid_on date, p_method text default null
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_row public.aspire_ledger%rowtype;
begin
  if not public.aspire_can('pay') then raise exception '没有银行付款权限'; end if;
  if p_account_id is null or p_paid_on is null then raise exception '请填写付款账户和付款日期'; end if;
  select * into v_row from public.aspire_ledger where id = p_id for update;
  if not found or v_row.status <> 'approved' or v_row.voided_at is not null then raise exception '只有已审核且未冲销的记录可以登记付款'; end if;
  if v_row.kind not in ('income', 'expense') then raise exception '这类记录不使用单独的付款步骤'; end if;
  if v_row.payment_status = 'paid' then raise exception '已经登记过付款'; end if;
  update public.aspire_ledger
  set payment_status = 'paid', payment_account_id = p_account_id, paid_on = p_paid_on,
      payment_method = coalesce(nullif(btrim(coalesce(p_method, '')), ''), payment_method), updated_at = now()
  where id = p_id;
  perform public.aspire_book_line(p_account_id, p_paid_on, v_row.amount, case when v_row.kind = 'income' then 'in' else 'out' end, v_row.description, p_id, null);
  perform public.aspire_audit_write('ledger.pay', 'aspire_ledger', p_id::text, to_jsonb(v_row), jsonb_build_object('paid_on', p_paid_on, 'account', p_account_id));
end;
$$;

create or replace function public.aspire_reverse_transaction(p_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.aspire_ledger%rowtype;
  v_id uuid := gen_random_uuid();
begin
  if not public.aspire_can('record') then raise exception '没有财务录入权限'; end if;
  if p_reason is null or length(btrim(p_reason)) < 2 then raise exception '请填写冲销原因'; end if;
  select * into v_row from public.aspire_ledger where id = p_id for update;
  if not found or v_row.status <> 'approved' or v_row.voided_at is not null or v_row.reversal_of is not null then
    raise exception '只能冲销已入账且尚未冲销的记录';
  end if;
  if exists (select 1 from public.aspire_ledger where reversal_of = p_id and status <> 'rejected') then
    raise exception '这笔记录已经有冲销草稿';
  end if;
  insert into public.aspire_ledger (
    id, transaction_number, created_by, transaction_date, kind, amount, description, counterparty,
    category_id, gst_treatment, gst_amount, shareholder_id, budget_item_id, funding_type,
    payment_status, status, source, reversal_of
  ) values (
    v_id, public.aspire_next_reference('ASP', v_row.transaction_date), auth.uid(), v_row.transaction_date,
    v_row.kind, v_row.amount, left('冲销: ' || btrim(p_reason) || ' / ' || v_row.description, 1000),
    v_row.counterparty, v_row.category_id, v_row.gst_treatment, v_row.gst_amount, v_row.shareholder_id,
    v_row.budget_item_id, v_row.funding_type, 'not_applicable', 'pending', 'reversal', p_id
  );
  perform public.aspire_audit_write('ledger.reverse', 'aspire_ledger', v_id::text, to_jsonb(v_row), jsonb_build_object('reason', btrim(p_reason)));
  perform public.aspire_notify_capability('approve_finance', 'approval', '有冲销记录待审批', v_row.transaction_number);
  return v_id;
end;
$$;

create or replace function public.aspire_save_reimbursement(
  p_id uuid,
  p_payer_user_id uuid,
  p_payer_name text,
  p_expense_date date,
  p_purpose text,
  p_category_id uuid,
  p_items jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_row public.aspire_reimbursements%rowtype;
  v_item jsonb;
  v_amount numeric := 0;
  v_line numeric;
  v_count integer := 0;
begin
  if not public.aspire_can('submit') then raise exception '没有提交报销的权限'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception '请添加报销明细'; end if;
  if p_expense_date is null then raise exception '请填写费用发生日期'; end if;
  if p_purpose is null or length(btrim(p_purpose)) < 2 then raise exception '请填写支出用途'; end if;
  if p_payer_user_id is null and length(btrim(coalesce(p_payer_name, ''))) < 2 then raise exception '请填写实际垫付人'; end if;
  if p_id is not null then
    select * into v_row from public.aspire_reimbursements where id = p_id for update;
    if not found then raise exception '报销不存在'; end if;
    if v_row.applicant_id <> auth.uid() or v_row.status not in ('draft', 'returned') then
      raise exception '只能修改自己的草稿或退回件';
    end if;
    v_id := p_id;
    delete from public.aspire_reimbursement_items where reimbursement_id = v_id;
  else
    v_id := gen_random_uuid();
    insert into public.aspire_reimbursements (
      id, reference, applicant_id, payer_user_id, payer_name, expense_date, amount, category_id, purpose, status
    ) values (
      v_id, public.aspire_next_reference('RB', coalesce(p_expense_date, ((now() at time zone 'Pacific/Auckland')::date))),
      auth.uid(), p_payer_user_id, nullif(btrim(coalesce(p_payer_name, '')), ''), p_expense_date, 0.01,
      p_category_id, btrim(p_purpose), 'draft'
    );
  end if;
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_count := v_count + 1;
    if v_count > 30 then raise exception '一次报销最多 30 条明细'; end if;
    v_line := round((v_item->>'amount')::numeric, 2);
    if v_line is null or v_line <= 0 then raise exception '明细金额无效'; end if;
    if length(btrim(coalesce(v_item->>'description', ''))) < 2 then raise exception '请填写明细说明'; end if;
    insert into public.aspire_reimbursement_items(reimbursement_id, description, amount, category_id, position)
    values (v_id, left(btrim(v_item->>'description'), 300), v_line, nullif(v_item->>'category_id', '')::uuid, v_count);
    v_amount := v_amount + v_line;
  end loop;
  if v_count = 0 then raise exception '请添加报销明细'; end if;
  update public.aspire_reimbursements
  set payer_user_id = p_payer_user_id,
      payer_name = nullif(btrim(coalesce(p_payer_name, '')), ''),
      expense_date = p_expense_date,
      amount = round(v_amount, 2),
      category_id = p_category_id,
      purpose = btrim(p_purpose),
      updated_at = now()
  where id = v_id;
  perform public.aspire_audit_write('reimbursement.save', 'aspire_reimbursements', v_id::text, to_jsonb(v_row), jsonb_build_object('amount', round(v_amount, 2)));
  return v_id;
end;
$$;

create or replace function public.aspire_transition_reimbursement(
  p_id uuid, p_action text, p_comment text default null, p_payment_account uuid default null, p_paid_on date default null
) returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.aspire_reimbursements%rowtype;
  v_next text;
  v_actor uuid := auth.uid();
  v_applicant boolean;
  v_approver boolean;
  v_ledger uuid;
  v_shareholder uuid;
begin
  select * into v_row from public.aspire_reimbursements where id = p_id for update;
  if not found then raise exception '报销不存在'; end if;
  v_applicant := v_row.applicant_id = v_actor;
  v_approver := public.aspire_can('approve_finance') and not v_applicant;
  v_next := case
    when p_action = 'submit' and v_row.status in ('draft', 'returned') and v_applicant and public.aspire_can('submit') then 'submitted'
    when p_action = 'cancel' and v_row.status in ('draft', 'submitted', 'returned') and v_applicant then 'cancelled'
    when p_action = 'review' and v_row.status = 'submitted' and v_approver then 'under_review'
    when p_action = 'approve' and v_row.status = 'under_review' and v_approver then 'approved'
    when p_action = 'reject' and v_row.status in ('submitted', 'under_review') and v_approver then 'rejected'
    when p_action = 'return' and v_row.status = 'under_review' and v_approver then 'returned'
    when p_action = 'pay' and v_row.status = 'approved' and public.aspire_can('pay') then 'paid'
    when p_action = 'reconcile' and v_row.status = 'paid' and (public.aspire_can('record') or public.aspire_can('pay')) then 'reconciled'
    else null
  end;
  if v_next is null and v_applicant and p_action in ('review', 'approve', 'reject', 'return') then
    raise exception '申请人不能审核自己的报销。';
  end if;
  if v_next is null then raise exception '当前状态不能执行该操作。'; end if;
  if p_action = 'pay' then
    if p_payment_account is null or p_paid_on is null then raise exception '请填写付款账户和付款日期'; end if;
    v_ledger := gen_random_uuid();
    insert into public.aspire_ledger (
      id, transaction_number, created_by, transaction_date, kind, amount, description, category_id,
      gst_treatment, gst_amount, payment_account_id, payment_status, paid_on, status, source, source_reimbursement_id, reviewed_by, reviewed_at
    ) values (
      v_ledger, public.aspire_next_reference('ASP', p_paid_on), v_row.applicant_id, v_row.expense_date, 'expense',
      v_row.amount, left('报销 ' || v_row.reference || ' / ' || v_row.purpose, 1000), v_row.category_id,
      'none', 0, p_payment_account, 'paid', p_paid_on, 'approved', 'reimbursement_payment', p_id, v_actor, now()
    );
    perform public.aspire_book_line(p_payment_account, p_paid_on, v_row.amount, 'out', v_row.purpose, v_ledger, null);
    select id into v_shareholder from public.aspire_shareholders where member_user_id = coalesce(v_row.payer_user_id, v_row.applicant_id) and active limit 1;
    perform public.aspire_post_movement(v_shareholder, 'reimbursement_payable', 'decrease', v_row.amount, v_ledger, v_row.reference, p_paid_on);
  end if;
  if p_action = 'approve' then
    select id into v_shareholder from public.aspire_shareholders where member_user_id = coalesce(v_row.payer_user_id, v_row.applicant_id) and active limit 1;
    perform public.aspire_post_movement(v_shareholder, 'reimbursement_payable', 'increase', v_row.amount, null, v_row.reference, v_row.expense_date);
  end if;
  update public.aspire_reimbursements
  set status = v_next, review_note = nullif(btrim(coalesce(p_comment, '')), ''),
      payment_account_id = coalesce(p_payment_account, payment_account_id),
      paid_on = coalesce(p_paid_on, paid_on),
      ledger_expense_id = coalesce(v_ledger, ledger_expense_id),
      updated_at = now()
  where id = p_id;
  insert into public.aspire_approval_events(subject, subject_id, actor_id, decision, comment)
  values ('reimbursement', p_id, v_actor, p_action, nullif(btrim(coalesce(p_comment, '')), ''));
  perform public.aspire_audit_write('reimbursement.transition', 'aspire_reimbursements', p_id::text, to_jsonb(v_row), jsonb_build_object('status', v_next));
  if v_next = 'submitted' then
    perform public.aspire_notify_capability('approve_finance', 'reimbursement', '新的报销申请', v_row.reference);
  else
    perform public.aspire_notify(v_row.applicant_id, 'reimbursement', '报销状态已更新', v_row.reference || ' → ' || v_next);
  end if;
  return v_next;
end;
$$;

create or replace function public.aspire_register_document(
  p_path text,
  p_name text,
  p_mime text,
  p_size integer,
  p_ledger_id uuid default null,
  p_reimbursement_id uuid default null,
  p_invoice_number text default null,
  p_supplier text default null,
  p_document_date date default null,
  p_amount numeric default null,
  p_confirmed boolean default false
) returns table (id uuid, duplicate_of uuid)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid := gen_random_uuid();
  v_duplicate uuid;
begin
  if not public.aspire_is_active() then raise exception '没有 Aspire 操作权限'; end if;
  if not (public.aspire_can('record') or public.aspire_can('submit')) then raise exception '没有上传凭证的权限'; end if;
  if p_confirmed is not true then raise exception '请先人工确认发票内容。'; end if;
  if p_mime not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp') then raise exception '只接受 PDF、JPG、PNG 或 WEBP'; end if;
  if p_size is null or p_size <= 0 or p_size > 10485760 then raise exception '文件大小无效'; end if;
  if p_path is null or p_path like '%..%' or p_path not like (auth.uid()::text || '/%') or p_path like '/%' then
    raise exception '附件路径无效';
  end if;
  if p_ledger_id is not null and not exists (select 1 from public.aspire_ledger where id = p_ledger_id) then
    raise exception '关联交易不存在';
  end if;
  if p_reimbursement_id is not null and not exists (select 1 from public.aspire_reimbursements where id = p_reimbursement_id) then
    raise exception '关联报销不存在';
  end if;
  if nullif(btrim(coalesce(p_invoice_number, '')), '') is not null then
    select d.id into v_duplicate from public.aspire_documents d
    where lower(coalesce(d.invoice_number, '')) = lower(btrim(p_invoice_number))
      and lower(coalesce(d.supplier, '')) = lower(btrim(coalesce(p_supplier, '')))
      and d.amount is not distinct from round(p_amount, 2)
    limit 1;
  end if;
  insert into public.aspire_documents (
    id, ledger_id, reimbursement_id, storage_path, file_name, mime, size_bytes,
    invoice_number, supplier, document_date, amount, confirmed_at, confirmed_by, duplicate_of, uploaded_by
  ) values (
    v_id, p_ledger_id, p_reimbursement_id, p_path, left(coalesce(p_name, 'file'), 180), p_mime, p_size,
    nullif(btrim(coalesce(p_invoice_number, '')), ''), nullif(btrim(coalesce(p_supplier, '')), ''),
    p_document_date, case when p_amount is null then null else round(p_amount, 2) end,
    now(), auth.uid(), v_duplicate, auth.uid()
  );
  perform public.aspire_audit_write('document.register', 'aspire_documents', v_id::text, null,
    jsonb_build_object('path', p_path, 'duplicate_of', v_duplicate));
  return query select v_id, v_duplicate;
end;
$$;

create or replace function public.aspire_save_shareholder(
  p_id uuid, p_name text, p_member_user_id uuid, p_agreed_capital numeric, p_active boolean
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_before jsonb;
begin
  if not (public.aspire_can('manage_accounts') or public.aspire_can('record')) then raise exception '没有维护股东账户的权限'; end if;
  if p_name is null or length(btrim(p_name)) < 2 then raise exception '请填写股东名称'; end if;
  if p_agreed_capital is not null and p_agreed_capital < 0 then raise exception '约定出资不能为负数'; end if;
  select to_jsonb(s) into v_before from public.aspire_shareholders s where s.id = p_id;
  insert into public.aspire_shareholders (id, name, member_user_id, agreed_capital, active)
  values (v_id, left(btrim(p_name), 150), p_member_user_id, p_agreed_capital, coalesce(p_active, true))
  on conflict (id) do update set
    name = excluded.name,
    member_user_id = excluded.member_user_id,
    agreed_capital = excluded.agreed_capital,
    active = excluded.active,
    updated_at = now();
  perform public.aspire_audit_write('shareholder.save', 'aspire_shareholders', v_id::text, v_before,
    jsonb_build_object('name', btrim(p_name), 'agreed_capital', p_agreed_capital));
  return v_id;
end;
$$;

create or replace function public.aspire_assign_movement(p_id uuid, p_shareholder_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_before jsonb;
begin
  if not (public.aspire_can('manage_accounts') or public.aspire_can('record')) then raise exception '没有维护股东账户的权限'; end if;
  select to_jsonb(m) into v_before from public.aspire_shareholder_movements m where m.id = p_id;
  if v_before is null then raise exception '资金往来不存在'; end if;
  update public.aspire_shareholder_movements set shareholder_id = p_shareholder_id where id = p_id;
  perform public.aspire_audit_write('movement.assign', 'aspire_shareholder_movements', p_id::text, v_before,
    jsonb_build_object('shareholder_id', p_shareholder_id));
end;
$$;

create or replace function public.aspire_save_budget(
  p_id uuid, p_name text, p_category_id uuid, p_planned numeric, p_funding text, p_payer text, p_notes text, p_action text
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_before public.aspire_budget_items%rowtype;
begin
  if p_action = 'save' and not public.aspire_can('record') then raise exception '没有维护预算的权限'; end if;
  if p_action = 'cancel' and not public.aspire_can('record') then raise exception '没有维护预算的权限'; end if;
  if p_name is null or length(btrim(p_name)) < 2 then raise exception '请填写预算项目'; end if;
  if p_planned is not null and p_planned < 0 then raise exception '预算金额无效'; end if;
  select * into v_before from public.aspire_budget_items where id = p_id;
  if p_action = 'submit' then
    if not public.aspire_can('record') then raise exception '没有提交预算的权限'; end if;
    if v_before.id is null then raise exception '请先保存预算项目'; end if;
    insert into public.aspire_approvals (subject, subject_id, status, requested_by, amount)
    values ('budget', v_before.id, 'pending', auth.uid(), p_planned)
    on conflict (subject, subject_id) do update set status = 'pending', amount = excluded.amount, requested_by = auth.uid(), updated_at = now();
    update public.aspire_budget_items set status = 'submitted', updated_at = now() where id = v_before.id;
    perform public.aspire_notify_capability('approve_finance', 'budget', '预算项目待审批', v_before.name);
    return v_before.id;
  end if;
  insert into public.aspire_budget_items (id, name, category_id, planned_amount, funding_source, payer_name, notes, status, created_by)
  values (v_id, left(btrim(p_name), 150), p_category_id, p_planned, nullif(btrim(coalesce(p_funding, '')), ''),
    nullif(btrim(coalesce(p_payer, '')), ''), nullif(btrim(coalesce(p_notes, '')), ''),
    case when p_action = 'cancel' then 'cancelled' else coalesce(v_before.status, 'draft') end, auth.uid())
  on conflict (id) do update set
    name = excluded.name, category_id = excluded.category_id, planned_amount = excluded.planned_amount,
    funding_source = excluded.funding_source, payer_name = excluded.payer_name, notes = excluded.notes,
    status = excluded.status, updated_at = now();
  perform public.aspire_audit_write('budget.save', 'aspire_budget_items', v_id::text, to_jsonb(v_before),
    jsonb_build_object('planned', p_planned, 'action', p_action));
  return v_id;
end;
$$;

create or replace function public.aspire_decide_approval(
  p_id uuid, p_decision text, p_comment text default null
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_row public.aspire_approvals%rowtype;
begin
  if not public.aspire_can('approve_finance') then raise exception '没有财务审批权限'; end if;
  if p_decision not in ('approved', 'rejected', 'returned') then raise exception '无效的审批决定'; end if;
  select * into v_row from public.aspire_approvals where id = p_id for update;
  if not found or v_row.status <> 'pending' then raise exception '没有待审批事项'; end if;
  if v_row.requested_by = auth.uid() then raise exception '不能审核自己提交的记录。'; end if;
  update public.aspire_approvals set status = p_decision, updated_at = now() where id = p_id;
  if v_row.subject = 'budget' and p_decision = 'approved' then
    update public.aspire_budget_items set status = 'approved', updated_at = now() where id = v_row.subject_id;
  elsif v_row.subject = 'budget' and p_decision = 'rejected' then
    update public.aspire_budget_items set status = 'rejected', updated_at = now() where id = v_row.subject_id;
  elsif v_row.subject = 'budget' and p_decision = 'returned' then
    update public.aspire_budget_items set status = 'draft', updated_at = now() where id = v_row.subject_id;
  end if;
  insert into public.aspire_approval_events(subject, subject_id, actor_id, decision, comment)
  values (v_row.subject, v_row.subject_id, auth.uid(), p_decision, nullif(btrim(coalesce(p_comment, '')), ''));
  perform public.aspire_audit_write('approval.decide', 'aspire_approvals', p_id::text, to_jsonb(v_row), jsonb_build_object('decision', p_decision));
  perform public.aspire_notify(v_row.requested_by, 'approval', '审批结果', coalesce(p_decision, ''));
end;
$$;

create or replace function public.aspire_save_bank_account(
  p_id uuid, p_name text, p_kind text, p_opening numeric, p_active boolean
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid := coalesce(p_id, gen_random_uuid());
begin
  if not public.aspire_can('record') then raise exception '没有维护资金账户的权限'; end if;
  if p_kind not in ('business', 'savings', 'cash', 'petty_cash', 'other') then raise exception '账户类型无效'; end if;
  if p_name is null or length(btrim(p_name)) < 2 then raise exception '请填写账户名称'; end if;
  insert into public.aspire_bank_accounts (id, name, kind, opening_balance, active)
  values (v_id, left(btrim(p_name), 150), p_kind, coalesce(round(p_opening, 2), 0), coalesce(p_active, true))
  on conflict (id) do update set name = excluded.name, kind = excluded.kind, opening_balance = excluded.opening_balance, active = excluded.active, updated_at = now();
  perform public.aspire_audit_write('bank.save', 'aspire_bank_accounts', v_id::text, null, jsonb_build_object('name', btrim(p_name), 'opening', p_opening));
  return v_id;
end;
$$;

create or replace function public.aspire_set_statement(
  p_account_id uuid, p_balance numeric, p_on date
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.aspire_can('record') then raise exception '没有维护资金账户的权限'; end if;
  if p_on is null or p_balance is null then raise exception '请填写对账余额和日期'; end if;
  update public.aspire_bank_accounts
  set statement_balance = round(p_balance, 2), statement_on = p_on, updated_at = now()
  where id = p_account_id;
  if not found then raise exception '资金账户不存在'; end if;
  perform public.aspire_audit_write('bank.statement', 'aspire_bank_accounts', p_account_id::text, null,
    jsonb_build_object('statement_balance', p_balance, 'statement_on', p_on));
end;
$$;

create or replace function public.aspire_import_bank_lines(p_account_id uuid, p_lines jsonb)
returns table (inserted integer, skipped integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_line jsonb;
  v_inserted integer := 0;
  v_skipped integer := 0;
  v_wrote integer := 0;
  v_amount numeric;
  v_direction text;
  v_date date;
  v_hash text;
begin
  if not public.aspire_can('record') then raise exception '没有导入流水的权限'; end if;
  if not exists (select 1 from public.aspire_bank_accounts where id = p_account_id) then raise exception '资金账户不存在'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then raise exception '流水格式无效'; end if;
  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    v_date := (v_line->>'date')::date;
    v_amount := round((v_line->>'amount')::numeric, 2);
    v_direction := v_line->>'direction';
    if v_date is null or v_amount is null or v_amount <= 0 or v_direction not in ('in', 'out') then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    v_hash := md5(p_account_id::text || '|' || v_date::text || '|' || v_amount::text || '|' || v_direction || '|' || coalesce(v_line->>'description', '') || '|' || coalesce(v_line->>'reference', ''));
    insert into public.aspire_bank_lines (account_id, occurred_on, amount, direction, description, external_ref, import_hash, source, match_status)
    values (p_account_id, v_date, v_amount, v_direction, left(coalesce(v_line->>'description', ''), 300), left(coalesce(v_line->>'reference', ''), 120), v_hash, 'statement', 'unmatched')
    on conflict (account_id, import_hash) where import_hash is not null do nothing;
    get diagnostics v_wrote = row_count;
    if v_wrote > 0 then v_inserted := v_inserted + 1; else v_skipped := v_skipped + 1; end if;
  end loop;
  perform public.aspire_audit_write('bank.import', 'aspire_bank_lines', p_account_id::text, null, jsonb_build_object('inserted', v_inserted, 'skipped', v_skipped));
  return query select v_inserted, v_skipped;
end;
$$;

create or replace function public.aspire_confirm_match(p_line_ids uuid[], p_ledger_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_lines numeric;
  v_books numeric;
  v_group uuid := gen_random_uuid();
begin
  if not public.aspire_can('record') then raise exception '没有对账权限'; end if;
  if p_line_ids is null or p_ledger_ids is null or cardinality(p_line_ids) = 0 or cardinality(p_ledger_ids) = 0 then
    raise exception '请选择流水和账目';
  end if;
  select coalesce(sum(amount), 0) into v_lines from public.aspire_bank_lines
  where id = any(p_line_ids) and source = 'statement' and match_status = 'unmatched';
  select coalesce(sum(amount), 0) into v_books from public.aspire_ledger
  where id = any(p_ledger_ids) and status = 'approved' and voided_at is null;
  if (select count(*) from public.aspire_bank_lines where id = any(p_line_ids) and source = 'statement' and match_status = 'unmatched') <> cardinality(p_line_ids)
     or (select count(*) from public.aspire_ledger where id = any(p_ledger_ids) and status = 'approved' and voided_at is null) <> cardinality(p_ledger_ids) then
    raise exception '选择的记录不能匹配';
  end if;
  if round(v_lines, 2) <> round(v_books, 2) or v_lines <= 0 then raise exception '两边金额必须相等。'; end if;
  update public.aspire_bank_lines set match_status = 'matched', match_group = v_group, ledger_id = case when cardinality(p_ledger_ids) = 1 then p_ledger_ids[1] else ledger_id end
  where id = any(p_line_ids);
  perform public.aspire_audit_write('bank.match', 'aspire_bank_lines', v_group::text, null,
    jsonb_build_object('lines', p_line_ids, 'ledger', p_ledger_ids));
end;
$$;

create or replace function public.aspire_save_rule(
  p_id uuid, p_subject text, p_mode text, p_min_amount numeric, p_approver_ids uuid[], p_block_self boolean, p_active boolean
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_block boolean := coalesce(p_block_self, true);
begin
  if not public.aspire_can('manage_accounts') then raise exception '只有账号管理员可以配置审批规则'; end if;
  if p_subject not in ('reimbursement', 'expense', 'income', 'capital', 'loan', 'budget', 'adjustment', 'transfer') then
    raise exception '审批事项无效';
  end if;
  if p_mode not in ('single', 'any', 'all') then raise exception '审批方式无效'; end if;
  if p_min_amount is not null and p_min_amount < 0 then raise exception '金额门槛无效'; end if;
  if p_mode = 'all' and coalesce(array_length(p_approver_ids, 1), 0) < 1 then raise exception '多人审批需要先指定审批人。'; end if;
  if p_subject = 'reimbursement' then v_block := true; end if;
  insert into public.aspire_approval_rules (id, subject, mode, min_amount, approver_ids, block_self, active, created_by)
  values (v_id, p_subject, p_mode, p_min_amount, coalesce(p_approver_ids, '{}'), v_block, coalesce(p_active, true), auth.uid())
  on conflict (id) do update set subject = excluded.subject, mode = excluded.mode, min_amount = excluded.min_amount,
    approver_ids = excluded.approver_ids, block_self = excluded.block_self, active = excluded.active, updated_at = now();
  perform public.aspire_audit_write('rule.save', 'aspire_approval_rules', v_id::text, null,
    jsonb_build_object('subject', p_subject, 'mode', p_mode, 'min_amount', p_min_amount, 'block_self', v_block));
  return v_id;
end;
$$;

create or replace function public.aspire_save_settings(
  p_registered boolean, p_effective date, p_rate numeric, p_fy_month integer
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_before jsonb;
begin
  if not public.aspire_can('manage_accounts') then raise exception '只有账号管理员可以修改财务设置'; end if;
  if p_rate is not null and (p_rate < 0 or p_rate >= 1) then raise exception 'GST 税率无效'; end if;
  if p_fy_month is not null and p_fy_month not between 1 and 12 then raise exception '财年起始月无效'; end if;
  select to_jsonb(s) into v_before from public.aspire_settings s where s.id = 1;
  insert into public.aspire_settings (id, gst_registered, gst_effective_on, gst_rate, financial_year_start_month, currency)
  values (1, coalesce(p_registered, false), p_effective, p_rate, p_fy_month, 'NZD')
  on conflict (id) do update set gst_registered = excluded.gst_registered, gst_effective_on = excluded.gst_effective_on,
    gst_rate = excluded.gst_rate, financial_year_start_month = excluded.financial_year_start_month, updated_at = now();
  perform public.aspire_audit_write('settings.save', 'aspire_settings', '1', v_before,
    jsonb_build_object('registered', p_registered, 'rate', p_rate, 'effective', p_effective, 'fy', p_fy_month));
end;
$$;

create or replace function public.aspire_save_category(
  p_id uuid, p_code text, p_name text, p_kind text, p_gst text, p_active boolean
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid := coalesce(p_id, gen_random_uuid());
begin
  if not (public.aspire_can('manage_accounts') or public.aspire_can('record')) then raise exception '没有维护分类的权限'; end if;
  if p_kind not in ('income', 'expense', 'capital', 'loan', 'transfer', 'other') then raise exception '分类类型无效'; end if;
  if p_gst not in ('inclusive', 'exclusive', 'zero_rated', 'exempt', 'none') then raise exception 'GST 处理方式无效'; end if;
  if p_code is null or p_name is null then raise exception '请填写分类编号和名称'; end if;
  insert into public.aspire_categories (id, code, name, kind, gst_treatment, active)
  values (v_id, left(btrim(p_code), 40), left(btrim(p_name), 80), p_kind, p_gst, coalesce(p_active, true))
  on conflict (id) do update set code = excluded.code, name = excluded.name, kind = excluded.kind, gst_treatment = excluded.gst_treatment, active = excluded.active;
  perform public.aspire_audit_write('category.save', 'aspire_categories', v_id::text, null, jsonb_build_object('code', p_code, 'name', p_name));
  return v_id;
end;
$$;

create or replace function public.aspire_save_chart_account(
  p_id uuid, p_code text, p_name text, p_type text, p_parent uuid, p_gst text, p_active boolean
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid := coalesce(p_id, gen_random_uuid());
begin
  if not public.aspire_can('manage_accounts') then raise exception '只有账号管理员可以维护会计科目草稿'; end if;
  if p_type not in ('asset', 'liability', 'equity', 'revenue', 'expense') then raise exception '科目类型无效'; end if;
  if p_gst not in ('inclusive', 'exclusive', 'zero_rated', 'exempt', 'none') then raise exception 'GST 处理方式无效'; end if;
  insert into public.aspire_chart_accounts (id, code, name, account_type, parent_id, gst_treatment, active)
  values (v_id, left(btrim(p_code), 20), left(btrim(p_name), 80), p_type, p_parent, p_gst, coalesce(p_active, true))
  on conflict (id) do update set code = excluded.code, name = excluded.name, account_type = excluded.account_type,
    parent_id = excluded.parent_id, gst_treatment = excluded.gst_treatment, active = excluded.active;
  perform public.aspire_audit_write('chart.save', 'aspire_chart_accounts', v_id::text, null, jsonb_build_object('code', p_code, 'name', p_name));
  return v_id;
end;
$$;

create or replace function public.aspire_mark_notification(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.aspire_notifications set read_at = now() where id = p_id and user_id = auth.uid() and read_at is null;
end;
$$;

create or replace function public.aspire_set_notification_pref(p_kind text, p_in_app boolean, p_email boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception '需要登录'; end if;
  if p_kind is null or length(btrim(p_kind)) < 2 then raise exception '通知类型无效'; end if;
  insert into public.aspire_notification_prefs (user_id, kind, in_app, email)
  values (auth.uid(), left(btrim(p_kind), 40), coalesce(p_in_app, true), coalesce(p_email, false))
  on conflict (user_id, kind) do update set in_app = excluded.in_app, email = excluded.email;
end;
$$;

create or replace function public.aspire_block_financial_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  raise exception '已记录的财务数据不能删除，请使用冲销。';
end;
$$;

drop trigger if exists aspire_block_ledger_delete on public.aspire_ledger;
create trigger aspire_block_ledger_delete before delete on public.aspire_ledger
for each row execute function public.aspire_block_financial_delete();
drop trigger if exists aspire_block_document_delete on public.aspire_documents;
create trigger aspire_block_document_delete before delete on public.aspire_documents
for each row execute function public.aspire_block_financial_delete();
drop trigger if exists aspire_block_movement_delete on public.aspire_shareholder_movements;
create trigger aspire_block_movement_delete before delete on public.aspire_shareholder_movements
for each row execute function public.aspire_block_financial_delete();
drop trigger if exists aspire_block_audit_delete on public.aspire_audit_log;
create trigger aspire_block_audit_delete before delete on public.aspire_audit_log
for each row execute function public.aspire_block_financial_delete();
drop trigger if exists aspire_block_reimbursement_delete on public.aspire_reimbursements;
create trigger aspire_block_reimbursement_delete before delete on public.aspire_reimbursements
for each row execute function public.aspire_block_financial_delete();

create or replace function public.aspire_guard_ledger_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.status = 'approved' and (
    new.amount is distinct from old.amount
    or new.kind is distinct from old.kind
    or new.transaction_date is distinct from old.transaction_date
    or new.description is distinct from old.description
    or new.created_by is distinct from old.created_by
    or new.gst_amount is distinct from old.gst_amount
    or new.status is distinct from old.status
  ) then
    raise exception '已审核记录不能直接修改，请使用冲销。';
  end if;
  return new;
end;
$$;

drop trigger if exists aspire_guard_ledger_update on public.aspire_ledger;
create trigger aspire_guard_ledger_update before update on public.aspire_ledger
for each row execute function public.aspire_guard_ledger_update();

create or replace function public.aspire_guard_movement_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.amount is distinct from old.amount
     or new.movement_type is distinct from old.movement_type
     or new.direction is distinct from old.direction
     or new.ledger_id is distinct from old.ledger_id then
    raise exception '资金往来不能改写，请新增一笔更正。';
  end if;
  return new;
end;
$$;

drop trigger if exists aspire_guard_movement_update on public.aspire_shareholder_movements;
create trigger aspire_guard_movement_update before update on public.aspire_shareholder_movements
for each row execute function public.aspire_guard_movement_update();

do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename in ('aspire_members', 'aspire_ledger')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

alter table public.aspire_members enable row level security;
alter table public.aspire_members force row level security;
alter table public.aspire_ledger enable row level security;
alter table public.aspire_ledger force row level security;
alter table public.aspire_founding_accounts enable row level security;
alter table public.aspire_founding_accounts force row level security;
alter table public.aspire_signup_intents enable row level security;
alter table public.aspire_signup_intents force row level security;
alter table public.aspire_categories enable row level security;
alter table public.aspire_categories force row level security;
alter table public.aspire_settings enable row level security;
alter table public.aspire_settings force row level security;
alter table public.aspire_documents enable row level security;
alter table public.aspire_documents force row level security;
alter table public.aspire_reimbursements enable row level security;
alter table public.aspire_reimbursements force row level security;
alter table public.aspire_reimbursement_items enable row level security;
alter table public.aspire_reimbursement_items force row level security;
alter table public.aspire_shareholders enable row level security;
alter table public.aspire_shareholders force row level security;
alter table public.aspire_shareholder_movements enable row level security;
alter table public.aspire_shareholder_movements force row level security;
alter table public.aspire_budget_items enable row level security;
alter table public.aspire_budget_items force row level security;
alter table public.aspire_bank_accounts enable row level security;
alter table public.aspire_bank_accounts force row level security;
alter table public.aspire_bank_lines enable row level security;
alter table public.aspire_bank_lines force row level security;
alter table public.aspire_approval_rules enable row level security;
alter table public.aspire_approval_rules force row level security;
alter table public.aspire_approvals enable row level security;
alter table public.aspire_approvals force row level security;
alter table public.aspire_approval_events enable row level security;
alter table public.aspire_approval_events force row level security;
alter table public.aspire_audit_log enable row level security;
alter table public.aspire_audit_log force row level security;
alter table public.aspire_notifications enable row level security;
alter table public.aspire_notifications force row level security;
alter table public.aspire_notification_prefs enable row level security;
alter table public.aspire_notification_prefs force row level security;
alter table public.aspire_chart_accounts enable row level security;
alter table public.aspire_chart_accounts force row level security;

drop policy if exists aspire_members_read on public.aspire_members;
create policy aspire_members_read on public.aspire_members
for select to authenticated
using (
  user_id = (select auth.uid())
  or public.aspire_can('manage_accounts')
  or (public.aspire_is_active() and status = 'approved' and disabled_at is null)
);

drop policy if exists aspire_ledger_read on public.aspire_ledger;
create policy aspire_ledger_read on public.aspire_ledger for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_categories_read on public.aspire_categories;
create policy aspire_categories_read on public.aspire_categories for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_settings_read on public.aspire_settings;
create policy aspire_settings_read on public.aspire_settings for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_documents_read on public.aspire_documents;
create policy aspire_documents_read on public.aspire_documents for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_reimbursements_read on public.aspire_reimbursements;
create policy aspire_reimbursements_read on public.aspire_reimbursements for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_reimbursement_items_read on public.aspire_reimbursement_items;
create policy aspire_reimbursement_items_read on public.aspire_reimbursement_items for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_shareholders_read on public.aspire_shareholders;
create policy aspire_shareholders_read on public.aspire_shareholders for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_movements_read on public.aspire_shareholder_movements;
create policy aspire_movements_read on public.aspire_shareholder_movements for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_budget_read on public.aspire_budget_items;
create policy aspire_budget_read on public.aspire_budget_items for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_bank_accounts_read on public.aspire_bank_accounts;
create policy aspire_bank_accounts_read on public.aspire_bank_accounts for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_bank_lines_read on public.aspire_bank_lines;
create policy aspire_bank_lines_read on public.aspire_bank_lines for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_rules_read on public.aspire_approval_rules;
create policy aspire_rules_read on public.aspire_approval_rules for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_approvals_read on public.aspire_approvals;
create policy aspire_approvals_read on public.aspire_approvals for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_events_read on public.aspire_approval_events;
create policy aspire_events_read on public.aspire_approval_events for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_audit_read on public.aspire_audit_log;
create policy aspire_audit_read on public.aspire_audit_log for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_chart_read on public.aspire_chart_accounts;
create policy aspire_chart_read on public.aspire_chart_accounts for select to authenticated using (public.aspire_is_active());
drop policy if exists aspire_notifications_read on public.aspire_notifications;
create policy aspire_notifications_read on public.aspire_notifications for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists aspire_prefs_read on public.aspire_notification_prefs;
create policy aspire_prefs_read on public.aspire_notification_prefs for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.aspire_members from public, anon, authenticated;
revoke all on public.aspire_ledger from public, anon, authenticated;
revoke all on public.aspire_founding_accounts from public, anon, authenticated;
revoke all on public.aspire_signup_intents from public, anon, authenticated;
revoke all on public.aspire_categories from public, anon, authenticated;
revoke all on public.aspire_settings from public, anon, authenticated;
revoke all on public.aspire_documents from public, anon, authenticated;
revoke all on public.aspire_reimbursements from public, anon, authenticated;
revoke all on public.aspire_reimbursement_items from public, anon, authenticated;
revoke all on public.aspire_shareholders from public, anon, authenticated;
revoke all on public.aspire_shareholder_movements from public, anon, authenticated;
revoke all on public.aspire_budget_items from public, anon, authenticated;
revoke all on public.aspire_bank_accounts from public, anon, authenticated;
revoke all on public.aspire_bank_lines from public, anon, authenticated;
revoke all on public.aspire_approval_rules from public, anon, authenticated;
revoke all on public.aspire_approvals from public, anon, authenticated;
revoke all on public.aspire_approval_events from public, anon, authenticated;
revoke all on public.aspire_audit_log from public, anon, authenticated;
revoke all on public.aspire_notifications from public, anon, authenticated;
revoke all on public.aspire_notification_prefs from public, anon, authenticated;
revoke all on public.aspire_chart_accounts from public, anon, authenticated;

grant select on public.aspire_members to authenticated;
grant select on public.aspire_ledger to authenticated;
grant select on public.aspire_categories to authenticated;
grant select on public.aspire_settings to authenticated;
grant select on public.aspire_documents to authenticated;
grant select on public.aspire_reimbursements to authenticated;
grant select on public.aspire_reimbursement_items to authenticated;
grant select on public.aspire_shareholders to authenticated;
grant select on public.aspire_shareholder_movements to authenticated;
grant select on public.aspire_budget_items to authenticated;
grant select on public.aspire_bank_accounts to authenticated;
grant select on public.aspire_bank_lines to authenticated;
grant select on public.aspire_approval_rules to authenticated;
grant select on public.aspire_approvals to authenticated;
grant select on public.aspire_approval_events to authenticated;
grant select on public.aspire_audit_log to authenticated;
grant select on public.aspire_notifications to authenticated;
grant select on public.aspire_notification_prefs to authenticated;
grant select on public.aspire_chart_accounts to authenticated;

revoke all on function public.aspire_is_active() from public, anon;
revoke all on function public.aspire_can(text) from public, anon;
grant execute on function public.aspire_is_active() to authenticated;
grant execute on function public.aspire_can(text) to authenticated;

do $$
declare fn text;
begin
  foreach fn in array array[
    'public.aspire_claim(text)',
    'public.aspire_apply(text)',
    'public.aspire_review_application(uuid,text,text)',
    'public.aspire_set_access(uuid,text,boolean,boolean,boolean,boolean,boolean,boolean,boolean,text)',
    'public.aspire_add_transaction(date,text,numeric,text,text,uuid,text,uuid,text,uuid,uuid,uuid,text)',
    'public.aspire_update_transaction(uuid,date,text,numeric,text,text,uuid,text,uuid,text,uuid,uuid,uuid,text)',
    'public.aspire_decide_transaction(uuid,text,text)',
    'public.aspire_mark_paid(uuid,uuid,date,text)',
    'public.aspire_reverse_transaction(uuid,text)',
    'public.aspire_save_reimbursement(uuid,uuid,text,date,text,uuid,jsonb)',
    'public.aspire_transition_reimbursement(uuid,text,text,uuid,date)',
    'public.aspire_register_document(text,text,text,integer,uuid,uuid,text,text,date,numeric,boolean)',
    'public.aspire_save_shareholder(uuid,text,uuid,numeric,boolean)',
    'public.aspire_assign_movement(uuid,uuid)',
    'public.aspire_save_budget(uuid,text,uuid,numeric,text,text,text,text)',
    'public.aspire_decide_approval(uuid,text,text)',
    'public.aspire_save_bank_account(uuid,text,text,numeric,boolean)',
    'public.aspire_set_statement(uuid,numeric,date)',
    'public.aspire_import_bank_lines(uuid,jsonb)',
    'public.aspire_confirm_match(uuid[],uuid[])',
    'public.aspire_save_rule(uuid,text,text,numeric,uuid[],boolean,boolean)',
    'public.aspire_save_settings(boolean,date,numeric,integer)',
    'public.aspire_save_category(uuid,text,text,text,text,boolean)',
    'public.aspire_save_chart_account(uuid,text,text,text,uuid,text,boolean)',
    'public.aspire_mark_notification(uuid)',
    'public.aspire_set_notification_pref(text,boolean,boolean)'
  ]
  loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;

revoke all on function public.aspire_role_preset(text) from public, anon, authenticated;
revoke all on function public.aspire_audit_write(text,text,text,jsonb,jsonb) from public, anon, authenticated;
revoke all on function public.aspire_notify(uuid,text,text,text) from public, anon, authenticated;
revoke all on function public.aspire_notify_capability(text,text,text,text) from public, anon, authenticated;
revoke all on function public.aspire_compute_gst(date,text,numeric) from public, anon, authenticated;
revoke all on function public.aspire_next_reference(text,date) from public, anon, authenticated;
revoke all on function public.aspire_capture_signup() from public, anon, authenticated;
revoke all on function public.aspire_insert_member(uuid,text,text,boolean) from public, anon, authenticated;
revoke all on function public.aspire_validate_entry(date,text,numeric,text,uuid,uuid,uuid,text,uuid) from public, anon, authenticated;
revoke all on function public.aspire_rule_for(text,numeric) from public, anon, authenticated;
revoke all on function public.aspire_post_movement(uuid,text,text,numeric,uuid,text,date) from public, anon, authenticated;
revoke all on function public.aspire_book_line(uuid,date,numeric,text,text,uuid,uuid) from public, anon, authenticated;
revoke all on function public.aspire_block_financial_delete() from public, anon, authenticated;
revoke all on function public.aspire_guard_ledger_update() from public, anon, authenticated;
revoke all on function public.aspire_guard_movement_update() from public, anon, authenticated;

do $$
begin
  if to_regclass('auth.users') is not null then
    insert into public.aspire_members (
      user_id, email, full_name, role, status, can_manage_accounts, can_approve_finance,
      can_record, can_pay, can_submit, can_export, reviewed_at
    )
    select u.id, u.email, f.full_name, f.role, 'approved', f.can_manage_accounts, f.can_approve_finance,
      f.can_record, f.can_pay, f.can_submit, f.can_export, now()
    from auth.users u
    join public.aspire_founding_accounts f on lower(u.email) = f.email
    where f.auto_approve
      and not exists (select 1 from public.aspire_members m where m.user_id = u.id);
    update public.aspire_members m
    set status = 'approved',
        reviewed_at = coalesce(m.reviewed_at, now()),
        can_manage_accounts = m.can_manage_accounts or f.can_manage_accounts,
        role = case
          when m.role in ('reviewer', 'member') or m.role is null or btrim(m.role) = '' then f.role
          else m.role
        end
    from public.aspire_founding_accounts f
    where lower(m.email) = f.email and f.auto_approve and m.status in ('pending', 'approved');
  end if;
  if to_regclass('auth.users') is not null then
    drop trigger if exists aspire_capture_signup on auth.users;
    create trigger aspire_capture_signup
    after insert on auth.users
    for each row execute function public.aspire_capture_signup();
  end if;
end $$;

do $$
begin
  if to_regnamespace('storage') is null then
    return;
  end if;
  insert into storage.buckets (id, name, public)
  values ('aspire-documents', 'aspire-documents', false)
  on conflict (id) do update set public = false;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit'
  ) then
    update storage.buckets set file_size_limit = 10485760 where id = 'aspire-documents';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types'
  ) then
    update storage.buckets
    set allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
    where id = 'aspire-documents';
  end if;
  execute 'drop policy if exists aspire_documents_read on storage.objects';
  execute 'drop policy if exists aspire_documents_insert on storage.objects';
  execute $policy$
    create policy aspire_documents_read on storage.objects
    for select to authenticated
    using (bucket_id = 'aspire-documents' and public.aspire_is_active())
  $policy$;
  execute $policy$
    create policy aspire_documents_insert on storage.objects
    for insert to authenticated
    with check (
      bucket_id = 'aspire-documents'
      and public.aspire_is_active()
      and (public.aspire_can('record') or public.aspire_can('submit'))
      and name like ((select auth.uid())::text || '/%')
      and name not like '%..%'
    )
  $policy$;
end $$;

alter table public.aspire_members drop constraint if exists aspire_members_role_check;
alter table public.aspire_members
  add constraint aspire_members_role_check
  check (role in ('account_admin', 'finance_approver', 'finance_operator', 'member', 'viewer', 'accountant', 'reviewer'));
alter table public.aspire_members drop constraint if exists aspire_members_status_check;
alter table public.aspire_members
  add constraint aspire_members_status_check
  check (status in ('pending', 'approved', 'rejected', 'disabled'));
alter table public.aspire_ledger drop constraint if exists aspire_ledger_kind_check;
alter table public.aspire_ledger
  add constraint aspire_ledger_kind_check
  check (kind in ('income', 'expense', 'capital', 'loan', 'loan_repayment', 'reimbursement', 'dividend', 'transfer'));
alter table public.aspire_ledger drop constraint if exists aspire_ledger_status_check;
alter table public.aspire_ledger
  add constraint aspire_ledger_status_check
  check (status in ('pending', 'approved', 'rejected', 'returned'));

commit;
