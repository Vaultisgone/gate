-- Do not let anonymous visitors probe the invite list by email.
revoke execute on function public.is_invited(text) from anon;
grant execute on function public.is_invited(text) to authenticated;
