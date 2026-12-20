-- Opened Aspire accounts can record shareholder contributions.
-- Apply after 20261220_aspire_shareholder_book.sql.

begin;

update public.aspire_members
set can_record = true, updated_at = now()
where status = 'approved'
  and disabled_at is null
  and can_record is distinct from true;

create or replace function public.aspire_attach_member(p_user_id uuid, p_email text, p_full_name text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := left(btrim(coalesce(p_full_name, '')), 150);
begin
  if not public.aspire_can('manage_accounts') then
    raise exception '只有主账户可以开通 Aspire 账号';
  end if;
  if p_user_id is null or v_email = '' or length(v_name) < 1 then
    raise exception '请填写姓名和邮箱';
  end if;
  if v_email = 'henry.liu.akl@gmail.com' then
    raise exception '主账户不需要再次开通';
  end if;
  insert into public.aspire_members (
    user_id, email, full_name, role, status, can_manage_accounts, can_approve_finance,
    can_record, can_pay, can_submit, can_export, reviewed_by, reviewed_at
  ) values (
    p_user_id, v_email, v_name, 'member', 'approved', false, false,
    true, false, false, false, auth.uid(), now()
  )
  on conflict (user_id) do update
    set email = excluded.email,
        full_name = excluded.full_name,
        status = 'approved',
        disabled_at = null,
        can_record = true,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        updated_at = now();
  perform public.aspire_audit_write('member.open', 'aspire_members', p_user_id::text, null,
    jsonb_build_object('email', v_email, 'full_name', v_name));
end;
$$;

create or replace function public.aspire_record_contribution(
  p_date date,
  p_shareholder_name text,
  p_amount numeric,
  p_kind text,
  p_note text
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text := left(btrim(coalesce(p_shareholder_name, '')), 80);
  v_note text := left(btrim(coalesce(p_note, '')), 1000);
  v_shareholder uuid;
  v_id uuid := gen_random_uuid();
  v_amount numeric;
begin
  if not public.aspire_is_active() then
    raise exception '没有记录股东投入的权限';
  end if;
  if p_kind not in ('capital', 'loan') then raise exception '只能记录出资或借款'; end if;
  if p_date is null then raise exception '请填写日期'; end if;
  if length(v_name) < 1 then raise exception '请填写股东姓名'; end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 100000000 then raise exception '金额无效'; end if;
  if length(v_note) < 2 then v_note := case when p_kind = 'loan' then '股东借款' else '股东投入' end; end if;
  v_amount := round(p_amount, 2);
  select id into v_shareholder
  from public.aspire_shareholders
  where lower(name) = lower(v_name) and active
  limit 1;
  if v_shareholder is null then
    insert into public.aspire_shareholders (name) values (v_name) returning id into v_shareholder;
  end if;
  insert into public.aspire_ledger (
    id, transaction_number, created_by, transaction_date, kind, amount, description, counterparty,
    gst_treatment, gst_amount, payment_status, shareholder_id, status, source, reviewed_by, reviewed_at
  ) values (
    v_id, public.aspire_next_reference('ASP', p_date), auth.uid(), p_date, p_kind, v_amount, v_note, v_name,
    'none', 0, 'not_applicable', v_shareholder, 'approved', 'user', auth.uid(), now()
  );
  perform public.aspire_post_movement(
    v_shareholder,
    case when p_kind = 'loan' then 'shareholder_loan' else 'share_capital' end,
    'increase', v_amount, v_id, v_note, p_date
  );
  perform public.aspire_audit_write('contribution.record', 'aspire_ledger', v_id::text, null,
    jsonb_build_object('shareholder', v_name, 'kind', p_kind, 'amount', v_amount));
  return v_id;
end;
$$;

revoke all on function public.aspire_attach_member(uuid, text, text) from public, anon;
revoke all on function public.aspire_record_contribution(date, text, numeric, text, text) from public, anon;
grant execute on function public.aspire_attach_member(uuid, text, text) to authenticated;
grant execute on function public.aspire_record_contribution(date, text, numeric, text, text) to authenticated;

commit;
