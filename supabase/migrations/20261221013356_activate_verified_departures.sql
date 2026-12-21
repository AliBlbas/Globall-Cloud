-- Activate only after the loading screen and server checks are available.
create trigger gc_loading_gate before update of status,loading_pass on public.cargo_loads
 for each row execute function private.gc_loading_gate();
