-- A made up job for rehearsing the import (`tools/import-test.sh`): two people at the builder, the
-- job with nothing on it, and the holding table the tools read, plain, as it is for a rehearsal.
insert into public.people (id, org, email, name, role, sees) values
  ('00000000-0000-4000-8000-0000000000a1', 'ross_built', 'pat@example.test', 'Pat Builder', 'admin', 'all'),
  ('00000000-0000-4000-8000-0000000000a2', 'ross_built', 'dana@example.test', 'Dana Field', 'admin', 'all');
insert into public.jobs (id, org, name, address) values ('00000000-0000-4000-8000-0000000000b1', 'ross_built', 'Made Up Residence', '1 Example Street');
create table public.import_mailbox (box text not null, part integer not null, body text not null, created_at timestamptz not null default now(), primary key (box, part));
