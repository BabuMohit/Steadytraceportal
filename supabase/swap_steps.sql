-- Run once in the external fictional demo project. Existing RLS applies.
create or replace function public.steadytrace_swap_steps(
  first_id text, second_id text, first_step integer, second_step integer
) returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  temporary_step integer;
begin
  perform pg_advisory_xact_lock(hashtext('steadytrace:rajesh-01'));
  perform 1 from public.assignments
    where patient_code = 'rajesh-01' and id::text in (first_id, second_id)
    order by id for update;
  if first_step = second_step or first_id = second_id or exists (
    select 1 from public.assignments where patient_code = 'rajesh-01'
    and step_order between least(first_step,second_step) and greatest(first_step,second_step)
    and id::text not in (first_id, second_id)
  ) then raise exception 'Queue order changed. Refresh and retry.'; end if;
  select max(step_order) + 1 into temporary_step from public.assignments
    where patient_code = 'rajesh-01';
  update public.assignments set step_order = temporary_step
    where patient_code = 'rajesh-01' and id::text = first_id and step_order = first_step;
  if not found then raise exception 'First assignment changed or is unavailable.'; end if;
  update public.assignments set step_order = first_step
    where patient_code = 'rajesh-01' and id::text = second_id and step_order = second_step;
  if not found then raise exception 'Second assignment changed or is unavailable.'; end if;
  update public.assignments set step_order = second_step
    where patient_code = 'rajesh-01' and id::text = first_id and step_order = temporary_step;
  if not found then raise exception 'Reorder could not finish.'; end if;
end;
$$;
revoke all on function public.steadytrace_swap_steps(text,text,integer,integer) from public;
grant execute on function public.steadytrace_swap_steps(text,text,integer,integer) to anon, authenticated;
