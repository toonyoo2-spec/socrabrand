create table math_private.slide_packages (
 course_id text not null, lesson integer not null, version integer not null,
 manifest jsonb not null, previous jsonb not null, observed jsonb, submission uuid not null,
 started_at timestamptz not null default now(), delivered boolean not null default false,
 primary key(course_id,lesson,version)
);
revoke all on math_private.slide_packages from public,anon,authenticated;

create function public.math_slide_package(p_submission uuid,p_manifest jsonb,p_deliver integer default null,p_floor integer default 0,p_pages integer[] default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c text; l integer; last_package math_private.slide_packages; pending math_private.slide_packages;
 baseline jsonb; next_version integer;
begin
 select s.course_id,s.lesson into c,l from public.math_submissions s where s.id=p_submission and
 (exists(select from public.math_course_members m where m.course_id=s.course_id and m.user_id=auth.uid() and m.team_role in ('teacher','staff'))
 or exists(select from public.profiles p where p.id=auth.uid() and p.role='editor'));
 if p_floor not between 0 and 1000000 then raise invalid_parameter_value; end if;
 if c is null then raise insufficient_privilege; end if;
 if jsonb_typeof(p_manifest) is distinct from 'object' or p_manifest='{}' or pg_column_size(p_manifest)>200000 then raise invalid_parameter_value; end if;
 if exists(select from jsonb_each(p_manifest) e where length(e.key)>200 or coalesce(e.value->>'hash','') !~ '^[0-9a-f]{64}$' or coalesce(e.value->>'page','') !~ '^[1-9][0-9]{0,3}$') then raise invalid_parameter_value; end if;
 perform pg_advisory_xact_lock(hashtext(c),l);
 if p_deliver is not null then
   update math_private.slide_packages set delivered=true where course_id=c and lesson=l and version=p_deliver and manifest=p_manifest
   and not exists(select from math_private.slide_packages newer where newer.course_id=c and newer.lesson=l and newer.version>p_deliver);
   if not found then raise exception '다른 버전이 생성되었습니다. 새로고침해 주세요.'; end if;
   return jsonb_build_object('version',p_deliver);
 end if;
 select * into last_package from math_private.slide_packages where course_id=c and lesson=l and delivered order by version desc limit 1;
 baseline=coalesce(last_package.observed,last_package.manifest,'{}'::jsonb);
 if baseline=p_manifest and last_package.observed is not null then return jsonb_build_object('previous',last_package.manifest,'no_pages',true); end if;
 if baseline=p_manifest then return jsonb_build_object('version',last_package.version,'previous',last_package.previous,'repeat',true); end if;
 if not exists(select from jsonb_each(p_manifest) e where (baseline->e.key->>'hash') is distinct from (e.value->>'hash'))
 and (select array_agg(key order by (value->>'page')::int) from jsonb_each(baseline) where p_manifest ? key) is not distinct from
 (select array_agg(key order by (value->>'page')::int) from jsonb_each(p_manifest) where baseline ? key) then
   update math_private.slide_packages set observed=p_manifest where course_id=c and lesson=l and version=last_package.version;
   return jsonb_build_object('previous',baseline,'no_pages',true);
 end if;
 select * into pending from math_private.slide_packages where course_id=c and lesson=l order by version desc limit 1;
 if pending.version is not null and not pending.delivered then
   if pending.manifest=p_manifest then return jsonb_build_object('version',pending.version,'previous',pending.previous); end if;
   if pending.started_at>clock_timestamp()-interval '5 minutes' then raise exception '다른 PPT를 생성하고 있습니다. 잠시 후 다시 시도해 주세요.'; end if;
 end if;
 select greatest(p_floor,coalesce(pending.version,0),coalesce(max(version),0),
 case when exists(select from public.math_transfer_state t where t.course_id=c and t.lesson=l and t.channel='slides' and t.result_url is not null) or exists(select from public.math_staff_exports e join public.math_submissions s on s.id=e.submission_id where e.course_id=c and s.lesson=l) then 1 else 0 end)+1 into next_version from math_private.ppt_generations where course_id=c and lesson=l;
 if last_package.version is null and next_version>1 then
   if p_pages is null then return jsonb_build_object('legacy',next_version-1); end if;
   if cardinality(p_pages)=0 or exists(select from unnest(p_pages) n where not exists(select from jsonb_each(p_manifest) e where (e.value->>'page')::int=n)) then raise invalid_parameter_value; end if;
   select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into baseline from jsonb_each(p_manifest) where not ((value->>'page')::int=any(p_pages));
 end if;
 insert into math_private.slide_packages(course_id,lesson,version,manifest,previous,submission) values(c,l,next_version,p_manifest,baseline,p_submission);
 return jsonb_build_object('version',next_version,'previous',baseline);
end $$;
revoke all on function public.math_slide_package(uuid,jsonb,integer,integer,integer[]) from public,anon;
grant execute on function public.math_slide_package(uuid,jsonb,integer,integer,integer[]) to authenticated;
create or replace function public.math_ppt_version(p_submission uuid,p_key text) returns integer language plpgsql as $$
begin raise exception 'PPT 생성 방식이 바뀌었습니다. 페이지를 새로고침해 주세요.'; end $$;
notify pgrst,'reload schema';
