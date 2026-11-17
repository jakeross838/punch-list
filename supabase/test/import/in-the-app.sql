-- What people did in the app after the load, as the app does it: signed in, under the access rules.
set role authenticated;
set request.jwt.claims = '{"email":"dana@example.test"}';

-- Changed in the app, and the list changed it too, another way: the app's is kept.
update public.items set ready = false, waiting_on = '{Owner}', ready_by = '2026-12-01' where bt_external_id = 'b-both';
-- Completed in the app, and complete on the list now: nothing to do, and it stays Dana's.
update public.items set status = 'complete' where bt_external_id = 'c-same';
-- A title typed in the app on an item the list did not touch.
update public.items set title = 'Install outlet covers and plates' where bt_external_id = 'f-app-only';
-- Removed from the list in the app; Buildertrend says complete.
update public.items set status = 'removed' where bt_external_id = 'n-removed';

reset role;
reset request.jwt.claims;
