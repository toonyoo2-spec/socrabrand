create table public.math_homework_transcriptions (
 course_id text not null, question_id bigint not null, primary key(course_id,question_id),
 foreign key(course_id,question_id) references public.math_question_index(course_id,question_id) on delete cascade,
 state text not null default 'queued' check(state in ('queued','running','attention')),
 attempts integer not null default 0, available_at timestamptz not null default now(),
 claim uuid, detail text
);
alter table public.math_homework_transcriptions enable row level security;
revoke all on public.math_homework_transcriptions from public, anon, authenticated;
grant select(course_id,question_id,state,detail) on public.math_homework_transcriptions to authenticated;
create policy read_selected_homework on public.math_homework_transcriptions for select to authenticated using
 (exists(select 1 from public.math_homework_picks h where (h.course_id,h.question_id)=(math_homework_transcriptions.course_id,math_homework_transcriptions.question_id)));

create function math_private.queue_homework_text() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.math_question_index q where (q.course_id,q.question_id)=(new.course_id,new.question_id) and nullif(trim(q.gothic_content->>'stem'),'') is null) then
  insert into public.math_homework_transcriptions(course_id,question_id) values(new.course_id,new.question_id)
   on conflict(course_id,question_id) do update set state='queued',attempts=0,available_at=now(),claim=null,detail=null
   where math_homework_transcriptions.state='attention';
  perform realtime.send('{}','submitted','math-review-3fa68b7112dcc4aa64fadb197732648a35148d4c',false);
 end if;
 return new;
end $$;
revoke all on function math_private.queue_homework_text() from public,anon,authenticated;
create trigger prepare_homework after insert or update of question_id on public.math_homework_picks
 for each row execute function math_private.queue_homework_text();
insert into public.math_homework_transcriptions(course_id,question_id)
 select distinct q.course_id,q.question_id from public.math_homework_picks h join public.math_question_index q using(course_id,question_id)
 where nullif(trim(q.gothic_content->>'stem'),'') is null;

create function public.math_homework_text_worker(p_key text,p_action text,p_id bigint default null,p_claim uuid default null,
 p_content jsonb default null,p_detail text default null,p_retry boolean default false)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.math_homework_transcriptions%rowtype; item jsonb; delay integer;
begin
 if not exists(select 1 from math_private.review_worker_config where key_hash=encode(sha256(convert_to(p_key,'UTF8')),'hex')) then raise insufficient_privilege; end if;
 if p_action='next' then
  delete from public.math_homework_transcriptions t where
   not exists(select 1 from public.math_homework_picks h where (h.course_id,h.question_id)=(t.course_id,t.question_id))
   or exists(select 1 from public.math_question_index q where (q.course_id,q.question_id)=(t.course_id,t.question_id) and nullif(trim(q.gothic_content->>'stem'),'') is not null);
  select * into j from public.math_homework_transcriptions where state in ('queued','running') and available_at<=now()
   order by available_at,question_id limit 1 for update skip locked;
  if not found then
   select greatest(1,ceil(extract(epoch from min(available_at)-now()))::integer) into delay from public.math_homework_transcriptions where state in ('queued','running') having count(*)>0;
   return jsonb_build_object('wait',delay);
  end if;
  update public.math_homework_transcriptions set state='running',attempts=attempts+1,claim=gen_random_uuid(),available_at=now()+interval '20 minutes'
   where (course_id,question_id)=(j.course_id,j.question_id) returning * into j;
  select to_jsonb(q) into item from public.math_question_index q where (course_id,question_id)=(j.course_id,j.question_id);
  return jsonb_build_object('question',item,'claim',j.claim);
 end if;
 select * into j from public.math_homework_transcriptions where question_id=p_id and claim=p_claim and state='running' for update;
 if not found then return 'false'::jsonb; end if;
 if p_action='save' then
  if nullif(trim(p_content->>'stem'),'') is null or jsonb_typeof(p_content->'choices') is distinct from 'array'
    or jsonb_typeof(p_content->'figures') is distinct from 'array' or jsonb_typeof(p_content->'tables') is distinct from 'array' then raise invalid_parameter_value; end if;
  update public.math_question_index set gothic_content=p_content where (course_id,question_id)=(j.course_id,p_id) and nullif(trim(gothic_content->>'stem'),'') is null
    and exists(select 1 from public.math_homework_picks where (course_id,question_id)=(j.course_id,p_id));
  delete from public.math_homework_transcriptions where (course_id,question_id)=(j.course_id,p_id);
 elsif p_action='error' then
  update public.math_homework_transcriptions set state=case when p_retry and attempts<4 then 'queued' else 'attention' end,
    claim=null,detail=left(p_detail,250),available_at=now()+interval '30 seconds'*attempts where (course_id,question_id)=(j.course_id,p_id);
 else raise invalid_parameter_value; end if;
 return 'true'::jsonb;
end $$;
revoke all on function public.math_homework_text_worker(text,text,bigint,uuid,jsonb,text,boolean) from public,authenticated,anon;
grant execute on function public.math_homework_text_worker(text,text,bigint,uuid,jsonb,text,boolean) to anon;
