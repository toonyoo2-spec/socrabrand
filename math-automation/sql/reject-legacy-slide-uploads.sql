alter function public.math_claim_transfer(text,integer,text,uuid,uuid,boolean) rename to math_claim_transfer_v2;
create function public.math_claim_transfer(p_course text,p_lesson integer,p_channel text,p_submission uuid,p_claim uuid,p_planned boolean)
returns text language plpgsql set search_path='' as $$
begin
 if p_channel='slides' then raise exception '이전 화면의 PPT 반영이 차단되었습니다. 페이지를 새로고침해 주세요.'; end if;
 return public.math_claim_transfer_v2(p_course,p_lesson,p_channel,p_submission,p_claim,p_planned);
end $$;
revoke all on function public.math_claim_transfer(text,integer,text,uuid,uuid,boolean) from public,anon;
grant execute on function public.math_claim_transfer(text,integer,text,uuid,uuid,boolean) to authenticated;
notify pgrst,'reload schema';
