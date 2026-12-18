-- Allow folder records (named groups of projects) to sync.
alter table public.records drop constraint if exists records_kind_check;
alter table public.records add constraint records_kind_check check (kind in ('project', 'session', 'folder'));
