# Setup

How each service behind the app is set up, and where its secrets are kept. Secrets are kept only in `local/secrets/` in the build workspace, which git ignores; none are in the code. Everything here was set up on 4 November 2026.

## Supabase

- Project `punch-list` (`ulwewwyhestgxpxdiwme`), organization ross-built-platform, Canada Central.
- The database is the migrations in `supabase/migrations`, applied in order (see The live database in `phase-1.md`).
- Sign in is by email with a six digit code: the Magic Link and Confirm Sign Up templates carry the code (`{{ .Token }}`), subject "Your Ross Built sign in code" (to change to "Your Punch List sign in code" now that any company signs up), and the code length is 6.
- Anyone signs up (6 November, `many_companies` migration): after the code, someone new names their company and becomes its admin (`public.start_company`), then adds their people under People; someone an admin added goes straight in. `public.my_account` says where a signed-in email stands. Delete My Account (`public.delete_my_account`) takes the sign in away and the person's name, email and phone off their records; the last person at a company takes the whole company with it, photos included.
- The Before User Created hook still runs `public.hook_only_ross_built_people` (the name the Auth settings point at). It now lets anyone sign up, and turns away only someone switched off at their company: "That email is switched off at Ross Built. Ask an admin there to switch it back on."
- Email: Supabase's own sender only sends to the organization's team. jake@rossbuilt.com is invited to the team as a Developer, and with the invitation still open his codes already arrive (checked 5 November: a code reached his inbox in about a minute and a half). Keep the invitation; it may be what lets them through. Before anyone outside that team signs in, the email needs its own sender (custom SMTP, for example Resend with a verified domain), set in Authentication, Emails, SMTP Settings. A second person was added under People on 10 November, and their code did arrive that morning, sent by Supabase's own sender (the Auth log shows it), so Supabase counts that address as one it sends to; most likely it was added to the team the same way. No custom sender is set yet.
- Checked end to end on 5 November: a code emailed to jake@rossbuilt.com signed him in, PowerSync accepted that sign in and finished the first sync (the `mine` and `ross_built` streams; only his own People row so far, since no jobs are loaded), and the test session was signed out.
- PowerSync's database role, `powersync_role`: can log in and replicate, reads past the access rules (PowerSync's sync config is the gate for the phones), and can only read the tables in `public`, which are exactly the tables in the `powersync` publication. It was made by hand, not in a migration. Its password was made in the build workspace and only its SCRAM hash was sent to the database. PowerSync keeps the password; the workspace's own copy is gone.

## The company's page (6 November 2026)

- The page: `apps/company-page`, one small web page (about 33 KB, the script inside it), built by `node tools/build-company-page.mjs` into `apps/company-page/dist`. It is on Expo's hosting for the Punch List project: `https://punch-list.expo.app`, with each link at `https://punch-list.expo.app/c#<token>`. The token goes after the #, so the hosting never sees it. `https://punch-list.expo.app/c#sample` is the sample page, answered in the browser and sent nowhere; the preview's links all go there.
- To put a new version up, from `apps/mobile` with the Expo token from `local/secrets/expo.env` in the environment:

  ```
  node tools/build-company-page.mjs
  cd apps/mobile && npx eas-cli@latest deploy --export-dir ../company-page/dist --non-interactive --prod
  ```

- The function: `supabase/functions/company-page`, deployed with verify_jwt off (the link is the only key). Every call is a POST with the token in its body; it checks the link, answers through the `trade_*` database functions as the service role (nobody else can call them), and signs the photos for an hour. Supabase does not serve web pages from functions, which is why the page itself is on Expo's hosting.
- The job's station is built into the same place by the same command: `https://punch-list.expo.app/s/#<token>` on a tablet and `https://punch-list.expo.app/tv/#<token>` on a TV, with `#sample` for the sample. Without the slash the hosting answers with the company's page, so every page starts by sending /s, /tv and /o on to the same address with the slash (found and fixed on 8 November: station links from builds 13 to 15 opened the company's page until then; they work again with nothing to update). Its calls go to the same function with the station's token as `s`: alone for the board (`station_page`), or with a company for that company's list, opened through the company's own link (`station_company` finds it, or makes it), which never leaves the function. The app gets, makes and turns off the station's link through `job_station`, so it needs a signal. `npx tsx tools/station-e2e.ts` walks it against a stand-in, after `COMPANY_PAGE_FUNCTION=http://localhost:4321/fn node tools/build-company-page.mjs`.
- Later: the page can move to the company's own address (for example `link.rossbuilt.com`, or one for Punch List) by pointing a domain at Expo's hosting and setting `EXPO_PUBLIC_COMPANY_PAGE_URL` in the app's build.

## Reading the plans (7 November 2026)

- The function: `supabase/functions/read-plans`, live since 7 November (version 2 since build 13, with the allowance; version 3 since build 14, with Read a List), deployed with verify_jwt on (the caller signs in). The phone puts the plans in the job's folder in the photos bucket (`<job>/plans/read-<id>.pdf`, or each picture whole and in pieces as `read-<id>-<sheet>-<piece>.jpg`) and calls it with where they are. It checks the caller is switched on at a company with some of this month's allowance for Claude left and can see the job, signs each file for ten minutes, gives Claude the links (a PDF as a document, pictures as images), and answers with Claude's reply. While Claude reads it sends a space every ten seconds, so the phone's connection stays open. Once Claude has answered it takes the files out of storage, as the service role, and counts what the reading cost against the company.
- `{ check: true }` answers whether the Claude key is set. The app shows Read the Plans only once it says yes, and asks again every five minutes, so setting the key needs no new build.
- `PLANS_MODEL` can name another model; it is Sonnet otherwise. To deploy: `supabase functions deploy read-plans` (or through the Supabase connector), with `index.ts`, `core.js` and `claude.ts`.
- Version 4 (live since 8 November, once Jake said to) also asks Claude which page or picture shows each level's floor plan (`sheet`), so the app keeps that sheet as the level's plan in Plans. The phone keeps it from pictures of the sheets; a page of a PDF is kept on the preview, where the page is drawn with the PDF reader, and on the iPhone a screenshot of it goes in with Add a Plan.
- Limits: a PDF up to 30 MB (Claude reads up to 32 MB and 100 pages at once), up to six pictures. On Supabase's free plan a function can run for 150 seconds, which is room for a set of plans; a very big set may need the floor plan pages sent on their own.

## Claude in the app (7 November 2026)

- The function: `supabase/functions/ai`, live since 7 November (version 1; version 2 since build 14, with Round 2's tasks; version 6 since build 17, with the parts switched off), deployed with verify_jwt on. Every other use of Claude on the iPhone goes through it: Fill In From Photo, Say It, the same work written twice (as an item is written, and Find Duplicates), and standard wording. The phone names one of the tasks in `packages/core/src/claude.ts` and sends its input, with a photo or a few when the task takes them; the function builds the words from the core, so nothing else can be asked on the key. Quick questions go to Haiku, photos and Say It to Sonnet (`QUICK_MODEL` and `SHARP_MODEL` can name others).
- Both functions need the Claude key as a function secret: in the Supabase dashboard, Edge Functions, Secrets, add `ANTHROPIC_API_KEY` (from console.anthropic.com, API Keys). Until it is there the app hides Claude's buttons, and it asks again every five minutes, so adding the key needs no new build.
- What each answer cost is counted in `ai_usage`, through `ai_end`, at each model's price (Sonnet 5.6: 2 dollars a million tokens in, 10 out; Haiku 5.5: 10 cents in, 50 out). Each company has a monthly allowance: 10 dollars on a trial and 25 on a plan, unless the console gives it its own (Ross Built's is 200 dollars). Once it is used, the functions ask nothing more until the first of the month, and the app says so. An admin sees this month's cost on the Me screen, under Claude.
- The words, the tasks and the prices come from `packages/core`, so the iPhone, the preview and the functions ask the same way, and the two functions share `supabase/functions/_shared/claude.ts`. `npm run build:functions` writes `core.js` and `claude.ts` into each function's folder (a function cannot reach other folders once it is deployed), and a unit test fails when they are behind.
- `DENO=/path/to/deno npm run test:functions` runs both functions on this computer against stand-ins for Supabase and Claude: who they turn away, the tasks and photos they take, the model each task goes to, the allowance, the counting, the open connection while Claude works, and for read-plans the links Claude gets and the files taken away.
- Say It writes down what is said on the iPhone itself with Apple's speech recognition (`expo-speech-recognition`, on the phone when the phone can), so it needs a new build and asks for the microphone and speech recognition the first time. The preview link has no microphone: the words are typed there.
- Round 2 asks Claude four more things through `ai`: the done check (the photo of the problem and the done photo, on Sonnet), a company from a business card or an email signature (Sonnet), what a new item waits on, and which column is which in a spreadsheet (both Haiku). Read a List sends a punch list's PDF or pages through `read-plans` with `kind: list` and the job's names as `input`; it is counted as `read-list`.
- **The owner's page** is built by the same command into `/o`: `https://punch-list.expo.app/o/#<token>`, with `#sample` for the sample. Its calls go to `company-page` with the owner's link as `o`, through the `owner_*` database functions as the service role: `owner_page`, `owner_add_item` (the function makes the item's id and puts the photo at `<job>/<item>/owner-<uuid>.jpg` first, and takes it away again when the item does not come in) and `owner_sign_off`. The app gets, makes, renames and turns off the link through `owner_link`. A company's page in Spanish: `company-page` translates the list's lines on the builder's allowance (`org_ai_allowance`, task `translate`, Haiku), each line once, and keeps them in `translations` by the line's SHA-256; it waits up to 12 seconds, then finishes in the background for the next opening. `ai` writes the owner's weekly update (`owner-update`, Sonnet) and sums up the companies' answers (`company-summary`, Haiku). Live since 8 November: the migration `owners_and_companies` (live as 20261108190856), `company-page` version 4, `ai` version 3, and the pages published again, once Jake said to.
- A company's done photo comes to `company-page` as `action: photo`, a JPEG in base64 made smaller on the phone (the one call allowed past 8,000 characters, up to 3,000,000). The function asks `trade_photo_folder` for the item's folder, puts the photo at `<job>/<item>/done-<uuid>.jpg` as the service role, then `trade_add_photo` puts it on the item (at most ten done photos on an item); if that refuses, the file is taken away again. Live since 7 November: the migration `done_photos` (live as 20261108031902), `company-page` version 3, and the companies' pages and the station published again.
- Merging two items is the database function `merge_items`: the one kept takes the other's photos and comments, what waited on the other waits on it, and the other is removed, with a line in Activity. On the phone it needs a signal and every change made on the phone up first. Not the Same in Find Duplicates is kept on each phone.

## Claude's limits, the console and billing (22 December 2026)

- **Who gets into the console:** the emails in `platform_admins`, and nobody else. Add one in the SQL editor: `insert into public.platform_admins (email) values ('<email, in small letters>');` They sign in at `https://punch-list.expo.app/console/` with a code sent to that email, which has to have an account in the app already.
- **The limits** are in `platform_settings`, changed in the console under Settings. Every question goes through `ai_begin` (consent, the switches, the limits, then a hold on what it could cost) and `ai_end` (what it did cost, counted in `ai_usage`, and the hold let go). A hold left behind lets go after ten minutes.
- **Consent** is in `ai_consents`, by person. When what is sent changes, change the words on the sheet (`ClaudeConsent.tsx`) and the privacy policy, and make `ai_consent_version()` one more: everyone is asked again.
- **Problems** the functions write down are in `platform_problems`, with the task and the kind of error and nothing anyone wrote. The console's changes are in `platform_log`, which cannot be changed or deleted.
- **The pages:** `tools/build-company-page.mjs` builds the console and the account page only when `apps/mobile/.env` has `EXPO_PUBLIC_SUPABASE_ANON_KEY` (the public key). It says so when they are left out: a release needs them.
- **Stripe:** in Stripe, a product with a monthly price; a webhook to `https://ulwewwyhestgxpxdiwme.supabase.co/functions/v1/billing` for `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated` and `customer.subscription.deleted`; and the customer portal switched on, with ending a plan allowed. Then in Supabase, Edge Functions, Secrets: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_PRICE_ID`. Use the test keys first. Until all three are there, the account page says to write for a plan. Deploy `billing` with verify_jwt off.
- **A plan and a trial:** an open or late subscription is `paid`; one that ended puts the company where a trial leaves it. A company marked free in the console stays free whatever Stripe says.
- **Checks:** `npx tsx tools/console-e2e.ts` walks both pages in a browser on a local database with the migrations applied. `npm run test:functions` has the limits and Stripe, against stand-ins.

## Notifications (8 November 2026)

- The app: `expo-notifications` (in `app.json`'s plugins, which gives the iPhone build the push entitlement). Once someone turns notifications on (from Updates, or in Me), the app asks iOS once, gets the phone's Expo push token for the project (`extra.eas.projectId` in `app.json`) and keeps it on the server for whoever is signed in with `save_push_token`; turning them off or signing out takes the phone off with `drop_push_token`. Each time the app opens, the token is kept up to date. Tapping a notification opens its item, or its job. The preview page only shows the steps: it has no phone to tell.
- The database: `push_tokens` (nobody reads or writes it directly), `save_push_token` and `drop_push_token` for the app, and for the company-page function only, `push_targets` (from a company's link or the owner's link: the switched-on people on the job's team, or the company's admins when the job has nobody on its team; nobody for a link taken back or a closed job) and `forget_push_tokens`. Migration `search_words_and_notifications` (live as 20261109164927), which also keeps a photo's words.
- The sender: `company-page`, once the page has its answer, so telling the team never slows or fails the page. It tells for Done, Confirmed and a comment from a company's page (or the station), and for what the owner adds and their sign off; not for a done photo alone, the hours, Not Done or anything turned away. It posts to Expo's push service (`https://exp.host/--/api/v2/push/send`, at most 100 at once), with the job's name as the title and Activity's words as the line, and forgets a phone Expo says is no longer registered. `EXPO_ACCESS_TOKEN` (a function secret) is needed only if enhanced push security is turned on for the project on Expo; it is not. `EXPO_PUSH_URL` points it at a stand-in for the function checks.
- **What only Jake can do: the Apple push key.** Expo sends to iPhones with a push key from Apple, and Apple makes one only for someone signed in with the Apple ID (Expo's tools cannot make one with the App Store Connect key). About five minutes:
  1. On developer.apple.com, Certificates, Identifiers and Profiles, Keys: add a key named Punch List Push with Apple Push Notifications service (APNs) checked, for both the sandbox and production. Download the `.p8` file (Apple offers it once) and note its Key ID.
  2. On expo.dev, in the punch-list project's Credentials, iOS, `com.rossbuilt.punchlist`: add a push key, with the `.p8` file, its Key ID and the team ID `HZVH9SG629`.
  Or, on a Mac: `npx eas-cli@latest credentials -p ios`, the production profile, Push Notifications, and let it make the key after signing in with the Apple ID. Nothing in the app changes: notifications start reaching iPhones once the key is there.
- **Push at Apple, done 9 November** once Jake said to: the app ID has the Push Notifications capability, and a new App Store profile with it is on Expo for the builds (the old one stopped being valid when Push was turned on). Both were made with the App Store Connect key in `local/secrets/`: `npx eas-cli@latest credentials:configure-build -p ios -e production` with `apple.env` in the environment, answering no to reusing the old profile and yes to a new one. A build started from GitHub cannot do this itself, since Expo's builders have no Apple sign in.
- **Live on 9 November,** once Jake said to: the migration (live as 20261109164927), `ai` version 4 and `company-page` version 5. Each function was deployed as one line that imports its `index.ts` from GitHub at the commit it was checked at (fe2b2ae here), so the deployed code is the committed code exactly and its `core.js` is not typed out again; Supabase bundles it at deploy time. Checked live right after: `ai` turns away someone not signed in, and `company-page` answers every kind of link.
- Android needs its own Firebase setup for notifications (Round 5).

## PowerSync

- Organization jakeross838, project Punch List, instance Production (United States): `https://6aeb7afcb0047aeb6df99617.powersync.journeyapps.com`.
- `powersync/service.yaml` is the instance: the database's direct connection as `powersync_role`, and sign in with Supabase Auth (`supabase: true`; PowerSync reads the project's signing keys itself). `powersync/sync-config.yaml` is what each phone receives. `powersync/cli.yaml` links the folder to the instance.
- The PowerSync access token is `PS_ADMIN_TOKEN` in `local/secrets/powersync.env`.
- To change the instance or the sync config, edit the files, then deploy with the PowerSync command line (version 0.10.3; on Node 22 it needs the flag shown):

  ```
  mkdir -p /tmp/pscli && (cd /tmp/pscli && npm install powersync@0.10.3)
  set -a && . local/secrets/powersync.env && set +a
  node --js-explicit-resource-management /tmp/pscli/node_modules/powersync/bin/run.js deploy
  node --js-explicit-resource-management /tmp/pscli/node_modules/powersync/bin/run.js status
  ```

- **The Free plan takes the instance down after 7 days with no deploy and no phone connecting.** It was found down on 22 December 2026 (`fetch instances` said `is_provisioned: false`, the address answered nothing and `pg_replication_slots` was empty): phones kept saving to Supabase, but nothing came back down to them. `deploy` puts it back up with the same settings and copies the data again, in a few minutes; nothing is lost. Check it at every release: `select slot_name, active from pg_replication_slots` has one active row.
- The database role's password is kept by PowerSync itself (`secret_ref: default_password`), so a deploy needs only `PS_ADMIN_TOKEN`.
- Checked: the connection test, the sync config check and the deploy pass; the first copy of the database is done and every synced table replicates; a request with no sign in is refused.
- Deployed again on 5 November for build 4, with the plans (`plan_sheets`) and the items' new columns: run from the repository root, since the command line looks for the `powersync` folder there. Supabase changes go in first, then the sync config, then the build, so a phone never asks for a table the database does not have yet.
- Deployed again on 6 November for build 5: the `company` stream (renamed from `ross_built`) also sends the signed-in person's company, from the new `orgs` table, after the `many_companies` migrations went in.

## Expo

- Account jakeross, project `@jakeross/punch-list` (`037db08a-8ab6-4f77-8840-8c82789b503b`). The account is on Expo's Starter plan since 9 November 2026: the free plan's iOS builds for the month had run out at build 15. The plan and its usage are on expo.dev under the account's Settings, Billing. Jake's other Expo account, jakeross's team, does not hold this app and stays on the free plan.
- `apps/mobile/eas.json` has two build profiles: `production`, the TestFlight build, with build numbers kept by Expo, and `simulator`, which checks the iPhone build without Apple.
- The app's three public settings are Expo environment variables (production, preview and development): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` and `EXPO_PUBLIC_POWERSYNC_URL`. For local runs they are in `apps/mobile/.env`, which git ignores.
- The Expo access token is `EXPO_TOKEN` in `local/secrets/expo.env`.
- Builds start from GitHub. The build workspace cannot send the project to Expo (its network blocks the upload), so Expo takes the code from `github.com/jakeross838/punch-list` once the Expo GitHub app is installed on that repository and linked to the project, with `apps/mobile` as the base directory. Jake installed the Expo GitHub app on 5 November, and the project is linked to the repository with `/apps/mobile` as the base directory.
- First builds, 5 November: the simulator build and the production build (build 2) both finished from GitHub, in about 9 and 6 minutes.
- The iPhone project generates cleanly (`expo prebuild`) and has one PowerSync library requirement, `powersync-sqlite-core` 0.5. The app uses PowerSync's callback forms, so the async iterator polyfill PowerSync mentions for Expo is not needed.

## Apple and TestFlight

- Apple Developer Program: active since 2 November 2026, on Jake's Apple Account (jakeross838@gmail.com), as an individual. Team ID `HZVH9SG629`.
- Bundle identifier `com.rossbuilt.punchlist`, registered at Apple. The name on the iPhone is Punch List.
- App Store Connect record: Ross Built Punch List (Apple ID `6831305928`, SKU `rossbuilt-punchlist`), in `apps/mobile/eas.json` under `submit`.
- App Store Connect API key: Expo EAS Punch List, Admin. The key file, its key ID and the issuer ID are in `local/secrets/` (the `.p8` file and `apple.env`), never in the repo, which is public. Apple lets the key file be downloaded only once; the copy in `local/secrets/` and Jake's are the only ones.
- Signing: the distribution certificate and the App Store provisioning profile were made with `eas credentials` and the API key, and are kept by Expo. Both expire 5 November 2027. The profile was made again on 9 November with Push Notifications (see Notifications).
- The app says it uses no encryption that needs an export declaration, so TestFlight builds do not stop on that question.
- TestFlight: the internal group Ross Built has every build, and Jake is in it. Apple invites the group when a processed build is ready.
- Someone else on TestFlight (first done 10 November): an internal group takes only people on the App Store Connect team, so the person is invited to the team first, with Jake's OK each time: role Developer, only this app visible, no access to certificates (`POST /v1/userInvitations` with the key). The invitation lasts three days. Once they accept, with an Apple Account for that email, they are put in the Ross Built group (`POST /v1/betaTesters` with the group) and Apple emails them the TestFlight invitation. For more than a few people an external group with a public link asks less of each person, but it needs Apple's beta review once, and a sign in the reviewer can use: the email sender below.
- To ship a new build to TestFlight:
  1. Push to `main`, then on expo.dev, Builds, Build from GitHub: iOS, git ref `main`, profile `production`. Expo numbers the builds. A build takes about 5 to 10 minutes. The same can be started from the build workspace with Expo's API and `EXPO_TOKEN` from `local/secrets/expo.env`: the `githubApp { createGitHubBuild(buildInput: ...) }` mutation with the project's id, `gitRef: "main"`, `platform: IOS`, `buildProfile: "production"` and `baseDirectory: "apps/mobile"` (written without a leading slash: with one, the build cannot read `eas.json`; left out, the job looks for `eas.json` at the top of the repository). Build 4 was started this way on 5 November, and build 5 (the simple app, with sign up) on 6 November: about 6 minutes to build, 2 to upload and process. Build 6 (walk right away, managing jobs, the company's page) followed the same day, from commit beed1bd. Build 7 (behaving like an iPhone app, and each company's work numbered in order) came from commit f0f62fb that afternoon. Build 8 (the Close and Delete actions no longer showing through every other job) came from commit 8ce3b54 on 7 November. Build 9 (markup that looks professional, and one Assigned To) came from commit 277135f the same day; its migration (`assigned_to`, live as 20261107175101) went on first, once Jake said to. Build 10 (the job's station) came from commit 37cc340 that afternoon; its migration (`job_station`, live as 20261107181556), the company-page function (version 2) and the station's pages went live first, once Jake said to. Build 11 (Read the Plans, and typing locations in by level, with the new document picker) came from commit bf319aa and is in internal testing; the read-plans function (version 1) went live first, once Jake said to, and it needs no migration. Build 12 (the familiar look) came from commit ae965c4 and was never sent: Jake asked for the Nightwork look back first. Build 13 (Round 1: Claude on the walk, Find Duplicates and the Sample Job, in the Nightwork look) came from commit 31f42e1 on 7 November and is in internal testing; its migration (`claude_use_and_merging`, live as 20261108004916), the ai function (version 1) and read-plans (version 2) went live first, and the companies' pages and the station were published again, once Jake said to. Build 14 (Round 2: done photos and Claude's done check, Read a List and spreadsheets, a new job from another job's setup, companies from a card or a signature, and what an item waits on) came from main on 7 November, after the full preview walk passed; its migration (`done_photos`, live as 20261108031902), the ai function (version 2), read-plans (version 3) and company-page (version 3) went live first, and the companies' pages and the station were published again, once Jake said to. Build 15 (the rest of Round 2: crop and straighten, Plans back, the floor plans kept from Read the Plans, and the usual work after the plans) came from commit 78b03db the same night, after the full preview walk passed; it needs no database change, and it keeps floor plans from Read the Plans on the iPhone once read-plans version 4 is live. Build 16 (Rounds 3, 4 and 5 on the app's side) came from commit 019c1b5 on 9 November, the first build on the Starter plan: about 8 minutes to build and 4 to upload and process, after the full preview walk and Expo's project checks passed; its three migrations, the functions and the pages went live first, once Jake said to. Build 17 (the parts put away for now: type and order, hours, visits and the Owner's Page switched off) came from commit f405c76 on 10 November, after the full preview walk passed as shipped and with every part on: about 6 minutes to build and 4 to upload and process. It needs no database change; the companies' pages, `ai` (version 6) and `send-email` (version 2) went live while it built, once Jake said to. Build 18 (the app opens on the jobs and nothing else; Today, Updates, My Items, and Starred and Recent are the first rows in Me) came from commit 85f0e89 on 11 November, after the walk passed both ways: 7 minutes to build and 4 to upload and process. No database change and nothing new on the companies' pages; the `ai` function's copy of Help changed with it and is deployed once Jake says to. The two migrations from build 6 (`walk_and_delete_job`, `company_page`, which now also says what each item holds up) went onto the live project once Jake said to, the same afternoon, and the files carry their live versions.
  2. Download the build's .ipa (the build's Artifact link) into an empty folder and run `node tools/upload-testflight.mjs <ipa> <version> <build number>`. It uploads straight to App Store Connect with Apple's build upload API and the key in `local/secrets/`, in about 3 minutes, the same calls Expo's submit makes (build 3, 5 November).
  3. Apple processes the build (a few minutes) and TestFlight offers it to the Ross Built group by itself, with a notice to Jake.
  - The other way to upload is `npx eas-cli submit -p ios --id <build id> --non-interactive`, with the key added to the submit profile for that one run (`ascApiKeyPath`, `ascApiKeyId` and `ascApiKeyIssuerId` from `apple.env`) and `eas.json` put back as committed. It waits in Expo's free submission queue first (about 35 minutes on 5 November). The key cannot be stored on Expo for automatic uploads without signing in with the Apple ID's password, which is not done here.
- Expo's free plan queues builds and submissions, and stops iOS builds once the month's are used (they ran out on 8 November). On the Starter plan each build is paid from the plan's monthly credit, and build 16 started within a minute.

## Sign in with Apple and Google (Round 5)

The app shows Continue with Apple and Continue with Google on Sign In once the server has them switched on: it asks Supabase's settings each time Sign In opens, so nothing needs a new build.

- **Apple, on the iPhone:** in Supabase, Authentication, Sign In / Providers, Apple: switch it on and put the app's bundle id `com.rossbuilt.punchlist` in Client IDs. That is all the iPhone's own sheet needs. The app's side has Sign In with Apple turned on (`ios.usesAppleSignIn` in `app.json`), and Apple allows it for the app since 9 November: EAS's own capability sync failed on it (Apple no longer takes the setting name EAS sends), so it was turned on with the same App Store Connect key straight through Apple's API (`APPLE_ID_AUTH`, with `APPLE_ID_AUTH_APP_CONSENT` set to `PRIMARY_APP_CONSENT`), and `credentials:configure-build` then made the new App Store profile with it and Push.
- **Apple, on Android:** a Services ID and a key made at developer.apple.com (Certificates, Identifiers and Profiles), with `https://ulwewwyhestgxpxdiwme.supabase.co/auth/v1/callback` as the return address, then the Services ID and the key's secret in the same Apple provider in Supabase.
- **Google:** in Google Cloud, an OAuth client of the Web application kind, with `https://ulwewwyhestgxpxdiwme.supabase.co/auth/v1/callback` as its redirect address; its Client ID and secret go in Supabase's Google provider.
- **Both:** in Supabase, Authentication, URL Configuration, add `punchlist://signed-in` to the Redirect URLs, where the browser comes back to the app.
- Someone joining a company signs in with the email their admin added. Apple can hide the email; the address Apple gives shows on Start Your Company, and the admin adds that one instead.

## Email from the app (Round 5)

Lists and invitations can go from the app's own address through Resend, answered to whoever sent them. Until it is set up, the app opens Mail as before.

1. At resend.com, an account, and the sending domain checked (its DNS records added where the domain is kept). Ross Built's domain is kept at GoDaddy, and its mail comes in through a filter to Microsoft 365. Send from a subdomain (`mail.` the domain): Resend's three records then sit beside the domain's own without touching them, and the company's filter has no reason to take mail from its own name, arriving from outside, for a forgery.
2. In Supabase, Edge Functions, Secrets: `RESEND_API_KEY` (the key from Resend), `EMAIL_FROM` (the address it goes from, for example `lists@` the domain). The From name is each company's own name. The invitation points at `punch-list.expo.app/start`, which says how to get going; where its Get the App button goes is `GET_THE_APP` when the pages are built (TestFlight's public link, later the App Store page), and without it the page says the app is not open to everyone yet.
3. The `send-email` function deployed: live since 9 November (version 1), and version 2 since build 17, with the parts switched off, so a list's email no longer asks how long the work takes. Until the secrets above are there it answers that email is not set up, and the app opens Mail.
4. The sign in codes can come from the same address: Supabase, Authentication, Emails, SMTP Settings, with Resend's SMTP details (`smtp.resend.com`, port 465, user `resend`, the key as the password).

**Adding someone in one step (22 December 2026, build 23).** Add Person takes an email, starts the name from it, and sends the instructions by itself: from the app's address once the steps above are done, otherwise from Mail, written and ready to send. What it waits for, in order:

1. The steps above, 1 to 4. The sign in codes are the part that matters: Supabase's own sender is only for its own team.
2. An outside tester group on TestFlight with a public link (`POST /v1/betaGroups`, then the build added and sent to Apple's beta review with the contact, a phone number and the notes in `app-store.md`). Apple's reviewer signs in with an emailed code, so this comes after 1.
3. The pages built and released with `GET_THE_APP` set to that link. That is all: `start/open.json` beside the page then says the app is open, and every phone from build 23 on starts sending the instructions. Until then Add Person adds them and says nothing was sent.

A company sends at most 300 emails a day from the app (`EMAILS_A_DAY` changes it); each one is counted in `email_sends`.

## Android (Round 5)

- The app is `com.rossbuilt.punchlist` on Android too. `npx eas-cli@latest build -p android --profile android-test` makes an APK to install on a phone straight from Expo's page; `--profile production` makes the bundle for Google Play. The first Android build has Expo make the app's Android signing key and keep it.
- Google Play: a developer account (a one time fee), the app made with the same package name, and Expo's submit step pointed at a Google service account key (kept in `local/`, never in the repository).
- Notifications on Android go through Firebase: a Firebase project with an Android app named `com.rossbuilt.punchlist`, its `google-services.json` added on expo.dev as a file environment variable named `GOOGLE_SERVICES_JSON` (the app's `app.config.ts` picks it up; the file stays out of the public repository), and the FCM V1 service account key added in the project's Credentials, Android. Until then the app works on Android without notifications.

## Plans (Round 5)

- Each company is on a free trial of 30 days from when it starts, or paid, or free. Ross Built and every company already using the app on the day Round 5 went live are free.
- A plan is paid on the web, at `/account/`, or outside the app and marked Paid in the console (the app sells nothing). The console also gives more trial. The phones have it within a moment.
- Once a trial ends with no plan, the company still sees everything, comments and downloads; nothing else changes until a plan starts. Companies' and owners' pages keep working.

## The pages beside the companies' pages (Round 5)

`node tools/build-company-page.mjs` also builds the Privacy Policy (`/privacy/`), the Terms of Use (`/terms/`) and Support (`/support/`) from `apps/company-page/legal`, on the same hosting as the companies' pages (`https://punch-list.expo.app`). Me links to the first two. They name Jake and his work email; change the words there and build again.

## The speed check (Round 5)

`npm run preview:build && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers npm run test:speed` opens the preview page with a big job added (`apps/mobile/src/data/sampleBig.ts`: a thousand items, three thousand photos, fifteen hundred comments), with the processor four times slower, and fails when any of the day's steps takes longer than its budget.

## Fish from Buildertrend (9 November 2026)

A one-time, read-only import of a job's Completion List out of Buildertrend, so the job does not start empty in the app. Nothing is ever written to Buildertrend, and none of a job's own data is in this repository: the read, the hints and the list stay in `local/`.

**How the read gets out.** No pasted session. Jake's Chrome is signed in to Buildertrend, and a few lines run in a Buildertrend tab do the three reads `readForImport` does (the task field definitions, the tags, and `POST /apix/v2/Tasks/list` for the job), plus each company's record (`GET /api/Subs/<id>`) for its people. The page can hand only about 1,400 characters back at a time, so nothing comes back that way. Instead the page sends what it read to a temporary holding table in the app's own database, and says only the SHA-256 of what it sent:

```js
// In a tab on buildertrend.net. Reads only. <URL> and <KEY> are the app's Supabase address and publishable key.
const H = { accept: 'application/json, text/plain, */*', portaltype: '1' };
const get = (p) => fetch(p, { credentials: 'include', headers: H }).then((r) => r.json());
const list = await fetch('/apix/v2/Tasks/list', { method: 'POST', credentials: 'include', headers: { ...H, 'content-type': 'application/merge-patch+json' }, body: JSON.stringify({ jobIds: [JOB] }) }).then((r) => r.json());
// Every task carries every tag on the account, each with a selected flag: keep a task's own.
const tasks = list.tasks.map((t) => ({ ...t, tags: (t.tags ?? []).filter((x) => x.selected === true) }));
const bytes = new TextEncoder().encode(JSON.stringify({ readAt: new Date().toISOString(), jobId: JOB, definitions: await get('/apix/v2/CustomFields/15/definitions'), tags: await get('/apix/v2/Tasks/tags'), list: { ...list, tasks, watchers: undefined } }));
const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
let binary = ''; for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
const b64 = btoa(binary);
for (let part = 0; part * 1e6 < b64.length; part++) await fetch('<URL>/rest/v1/rpc/import_mailbox_put_raw', { method: 'POST', headers: { apikey: '<KEY>', Authorization: 'Bearer <KEY>', 'content-type': 'application/json' }, body: JSON.stringify({ part, body: b64.slice(part * 1e6, (part + 1) * 1e6) }) });
sha256;
```

Fish's list was 38 megabytes as Buildertrend sends it and 2.5 with each task's own tags only.

**The mailbox.** `tools/import-mailbox.sql` makes the holding table and three functions: the page may only add a part (it is told no key), and the workspace reads a part and puts the finished list back with a key kept in `local/secrets/import.key`, of which the database knows only the hash. It is run by hand on the live project with Jake's OK, never as a migration, is not in the sync, and is removed as soon as the list is loaded. `node tools/import-mailbox.mjs get raw 0 local/fish-raw.json <sha256>` brings the read into the workspace and refuses it when the hash is not the one the page said.

**The import.** `npm run import:buildertrend -- from local/fish-raw.json subs local/fish-subs.json hints local/fish-hints.json` writes `local/fish-import.json` and says, in plain sentences, everything that did not fit. The hints are what the job's own list needs said (`ImportOptions` in `packages/buildertrend/src/importList.ts`): its room list with levels, as Job Setup takes it pasted; other names for a place; a company's name spelled properly; a title for one over 80 characters; and whether the Action Items come too. What the first real read showed, and what the import does about it:

- Every tag on the account comes with every task, marked selected or not; a dropdown with nothing picked is -1; the Location field is gone; Duration and Priority were added. Duration becomes the estimated time at 8 hours a day, and Priority 1 High becomes the app's Priority.
- Groups left from before the room standard are named for a trade (Stucco, Carpentry), each item with its place as a second tag and at the end of its title. With a room list given, such a group is not a location: its items go to the location their tag names, and the place comes off the title.
- Waiting On is a short dropdown (Subcontractor, Owner, Supplier), kept as it reads. An open item that is not ready and says nothing waits on Not Said, since the app takes no item that waits on nothing.
- Purchase or Change Order holds words as often as a number (None, Ross Built, Owner): only a number is kept.
- In the app the trade follows the company, so each item comes in under its company's own trade (the tag on most of its items), and each company is on the job once.
- Work a company marked complete itself comes in open with the day it was marked done, under To Check: only the builder completes an item. Work the builder completed comes in complete, dated by Buildertrend's last status change.
- Tasks typed Task inside a room group are items of that room. The other open ones typed Task are the builder's Action Items: they come in ready, assigned to the person they are assigned to, at the location their tag names or at Office. Their due dates do not come: the app has no place for one yet.
- A company's people are one for each email on its Buildertrend record, with its phone on the first; a company with only a phone has one person, reached by text.

**The loader.** `node tools/import-mailbox.mjs put local/fish-import.json` puts the list in the mailbox, and `tools/load-import.sql` loads it into a job that is already in the app, as a function in `pg_temp` that is gone when the session ends. Through the Supabase tool, which runs statements but not files, the function went the same way as the list: put in the mailbox, then run only if its SHA-256 was the tested file's, so what ran live was what was rehearsed, to the byte. It adds the job's locations after the ones it has, the trades the list uses (a starter trade the list has its own word for is renamed to that word: HVAC to Air Conditioning, Cabinets to Cabinetry, Trim Carpentry to Carpentry, Landscaping to Landscape), the companies, each on the job under its own trade, their people, and the items in walk order so their numbers follow it. Anything already there is left as it is, so a second run adds nothing. Open work is dated the day it is loaded, since what the app measures from that date (how long a company takes to confirm) starts then; done work keeps the day it went on the list in Buildertrend. The items are added by nobody, so Updates reads "Buildertrend added 760 items from a list".

**Rehearsed first.** The load was run on a fresh local database set up like the live job (the migrations, then the job with its nine starting areas), twice: the second run added nothing. Every loaded item was then checked with the app's own rules (`checkItem`), against the list field by field, and for its number following the walk order.

**After the load.** A query on the live job compares every loaded item with the list, field by field, and counts what is there. A second read of Buildertrend, fingerprinted in the page and compared with the first read's fingerprint here, says whether anything changed in between. Then the mailbox is removed and its key deleted. Fish was loaded on 9 November 2026: `phase-1.md`, Fish from Buildertrend.

**Bringing a loaded job up to date.** Buildertrend's list keeps moving after a load. To bring the job in line with it again: read it the same way, make the list with the same hints (`out local/<job>-import-<date>.json`), and keep the list the job was last brought in line with, since the update compares the two.

- `tools/update-import.sql` weighs three values for each thing about each item: what the earlier list said, what the list says now, and what the job has. Where the list changed it and the job still has what the earlier list said, the job takes the list's. Where someone changed it in the app since, the app's is kept and the item is named in what comes back. Where the list did not change it, nothing happens. So nothing done in the app is overwritten, and a second run changes nothing. Ready, Waiting On and Ready By are weighed together, and so are open, done by its company and complete.
- It does not add: `tools/load-import.sql` runs first with the later list and adds what is not on the job yet. An item no longer on the list is left as it is and named.
- Each change is in the item's history like any other, marked as brought in, so Updates says Buildertrend made it; many items changed at once read as one line, "Buildertrend updated 108 items from a list".
- `tools/check-import.sql` only reads: it compares every item on the job with the list, thing by thing, and names the items that differ. After an update that is only what the app changed.
- In the mailbox, the later list goes where the loader reads it (`node tools/import-mailbox.mjs put <file>`), and the earlier list and the three functions go in the raw box (`raw <part> <file>`; `function <sql file> <out file>` writes a tool's function out of its file). Each statement run on the live project names the SHA-256 of the function and the lists it uses, and stops if any is not the one that was rehearsed.
- Rehearse first on a local database that matches the live job: the same fingerprint of every item (number, words, place, company, trade, readiness, status and times) there and live. Run the loader, the update and the check on it, then the same statements live, and compare the fingerprint again.
- `npm run test:import` rehearses all of it on a made up list (`supabase/test/import`): the load, changes made in the app, the update with a later list, what was kept, and a second run.
- Since 13 November 2026 every Buildertrend task of type Punch list carries a tag named "Punch list" beside its trade. The import does not read it as a trade (`LIST_TAG_NAMES`).

Fish was brought up to date on 17 November 2026: `phase-1.md`, Fish brought up to date.

## Parts switched off (10 November 2026)

Some parts of the app are finished enough to keep and not finished enough to put in front of people. They are switched off in one place, `packages/core/src/features.ts`, which the phone app, the companies' pages and the server functions all read, so a part is out of sight everywhere at once. Nothing is deleted: the database, the sync and what is already entered stay as they are.

- **The switches,** all four off in what ships (`SHIPPED`):
  - `types`: Type (Deficiency, Incomplete, Additional), the order behind additional work (purchase order, variance purchase order or change order) and To Be Quoted. With it off every item is just an item.
  - `hours`: How Long It Takes, on the item and on the company's page.
  - `visits`: what was left of the schedule after its screens came out on 6 November: Past Due, who is on site, and the visit lines in Updates.
  - `ownerPage`: the Owner's Page on a job's menu. The Job Station is not behind a switch.
- **To switch a part back on for everyone:** set it to `true` in `SHIPPED`, run `npm run build:functions`, then release all three: a new build, the companies' pages published again, and the `ai` and `send-email` functions deployed (their `core.js` carries the switches; each goes up as one line that imports its `index.ts` from GitHub at the commit, as under Notifications).
- **For one build or one run,** without changing the code: `EXPO_PUBLIC_FEATURES`, a list such as `types,hours`, or `all`. `EXPO_PUBLIC_FEATURES=all npm run preview:build` builds the preview with everything on. On Expo, an environment variable of that name does the same for every build it applies to, until it is taken away again.
- **In the code,** ask `featureOn('types')` while drawing or when called, never at the top of a file: the app sets the switches as it starts (`apps/mobile/src/constants/features.ts`, the first thing `_layout.tsx` takes in), and a value worked out before that would be stale.
- **What is saved does not change.** `bought_out` is still kept by the type and the order (`hasOrder` in `rules.ts`), which is what the database's own check and trigger hold it to, so an item made while the parts are off is right when they come back. `isPriced` is what the screens ask: with `types` off it says yes for every item, so nothing sits apart under To Be Quoted.
- **The tests run both ways.** `npm test` runs the suite with every part on (`vitest.config.ts` sets `EXPO_PUBLIC_FEATURES=all`), so the parts out of sight stay checked, and `packages/core/test/features.test.ts` checks the app as it ships. The preview walk and the companies' page check take `EXPO_PUBLIC_FEATURES` too, and are run both ways before a release: as shipped, `npm run preview:build && npx tsx tools/preview-e2e.ts`; with everything on, the same two with `EXPO_PUBLIC_FEATURES=all` in front of each. The companies' page check tells each page it opens which parts are on, so one build of the page is checked both ways.
- **The companies' pages** still get each item's type and hours from the database functions; the page leaves them out. The owner's page is still built into `/o`: no job has a link to it, and the app no longer offers one.

## Photos on the phone (1 December 2026)

A photo's row comes down with the data; its picture is a file, moved apart from the data by `apps/mobile/src/data/live/photos.ts`.

- **Where a picture is kept:** in the app's own documents, in the folder `photos`, named for its photo: `<photo id>.jpg` as it came (or as it came down), `<photo id>-up.jpg` once it is made smaller. The phone's own table `photo_files` has one line a picture: its address and whether it has gone up. That table is only on the phone.
- **The address goes stale, the name does not.** An iPhone gives an app's folder a new name each time the app is updated, and the pictures move with it. So an address is never used as it was written down: `photoHere` (`photoFiles.ts`) works it out again from the file's name in the folder as it is today, each time a picture is read, sent or made smaller. On Android the folder does not move, and the same code changes nothing.
- **When the app opens,** before anything is sent, `repairFiles` puts the list right once (`repairPhotoFiles` in the core, which is what the unit tests cover): a picture found in today's folder gets today's address; one that is on the server and not on the phone is taken off the list, so it comes down again like any picture from another phone; one that is on the phone, marked sent, with no place on the server, is marked not sent, so it goes up. A removed photo is never sent.
- **What is waiting to go up** (`PHOTOS_WAITING`), which Me shows and which Sign Out and Delete the Job wait on, counts only pictures that will be sent: not one whose photo was removed first, and not a line whose photo is no longer on the phone.
- **Why:** build 16's drafts showed no photos after builds 17 and 18 were installed. The pictures were on the phone and on the server the whole time; the app was looking for them in the folder as build 16 had it.

## What a release needs when the build workspace is new (1 December 2026)

The build workspace does not last. On 1 December it had been replaced since build 18: the repository came back from GitHub, and everything in `local/` was gone, which is where the keys for a release are kept on purpose, since the repository is public. Nothing in the app or on the server was affected. Before the next build can go out from a new workspace, these come back:

- `npm install`, and for the walk through the preview, `npm run preview:build`. Playwright and its browser are on the machine already; Deno, for `tools/functions-check.ts`, comes from its GitHub release (`DENO=/path/to/deno`).
- **First, look in the session's own record.** The keys were saved to `local/secrets/` by commands in this project's build session, and that session's record is private to Jake's account and outlasts the workspace. On 1 December all of them were put back from it without Jake doing anything: the Expo token named Punch List build workspace, the Apple key's ID, the Issuer ID and the team ID, with the key file itself from the session's attachments. Only if that fails does anything below need Jake.
- **Expo:** `local/secrets/expo.env` with `EXPO_TOKEN`, an access token from expo.dev (Account settings, Access tokens). Or no token at all: a browser signed in to expo.dev starts the build from the project's Builds page, Build from GitHub, and has the link to the build's `.ipa`.
- **Apple:** `local/secrets/apple.env` with `EXPO_ASC_API_KEY_PATH` (the `.p8` key file), `EXPO_ASC_KEY_ID` (in the key file's name) and `EXPO_ASC_ISSUER_ID`. The Issuer ID is on App Store Connect, Users and Access, Integrations, App Store Connect API, over the list of keys. The key file cannot be downloaded from Apple a second time: Jake has the only other copy.
- `local/asc/build-state.mjs` is a few lines that ask App Store Connect for a build's state with the same key (`/v1/builds` for the app, then each build's `buildBetaDetail`), written again when needed; `tools/upload-testflight.mjs` says when the upload is done. A build is out when Apple shows it `VALID` and `IN_BETA_TESTING` and the Ross Built group lists it.
- The lists read from Buildertrend (`local/<job>-import-<date>.json`) went too, and with them the earlier list that Bringing a loaded job up to date compares with. Before the first job is brought up to date again, that earlier list has to be made again from the job itself (what each item's history marked `import` last set), and nothing does that yet.

## Clearing a job's list, and putting it back (16 December 2026)

The app has no way to take a whole list off a job, so when Jake asked for one job's list to be cleared it was done on the database, with his say so, by the statement below. It is the app's own Remove for every item at once: items are never deleted (`items_never_delete`), only marked removed, so a cleared list can be put back.

```sql
update public.items set status = 'removed'
where job_id = '<the job>' and status <> 'removed';
```

- **One statement, on purpose.** The database's rules for an item that stops being open (`items_release` lets go of whatever waited on it) run once the whole statement is done. By then nothing on the job is open, so nothing is let go and every item keeps what it waits on. Item by item, the ones waiting on a removed item would have been made ready on the way.
- **What the database changes by itself:** who completed an item and when are emptied when it stops being complete. The item's history keeps both, with the status it had, all at the one time of the statement and with no person (it reads as Someone in Activity).
- **Nothing else changes:** read a fingerprint of every item without `status`, `completed_at`, `completed_by` and `updated_at` before and after; it is the same.
- **Write down the time it ran** (`select now()` in the same statement), to the microsecond. Putting back goes by it.

To put the list back as it was, with the time the clearing ran:

```sql
with was as (
  select h.item_id,
    max(h.before) filter (where h.field = 'status') as status,
    max(h.before) filter (where h.field = 'completed_at') as completed_at,
    max(h.before) filter (where h.field = 'completed_by') as completed_by
  from public.item_history h
  where h.job_id = '<the job>' and h.at = '<the time it ran>' and h.person_id is null
  group by h.item_id
  having max(h.after) filter (where h.field = 'status') = 'removed'
)
update public.items i
set status = w.status, completed_at = w.completed_at::timestamptz, completed_by = w.completed_by::uuid
from was w
where i.id = w.item_id and i.status = 'removed';
```

- It puts back only the items that statement removed, each open or complete as it was, with who completed it and when. Items removed before stay removed, and a second run changes nothing.
- **What does not come back:** a company's confirmation of an item (`confirmed_at`), which the database takes back whenever an item is opened again. Items made since the clearing stay, with their own numbers.
- **Rehearsed** on a local copy of the made up test job (600 items, with 70 completed by two people on two days, 21 marked done by their company, two waiting on another item, two confirmed, two removed before and a draft): cleared, then put back, every item was as before but the two confirmations, and a second put back changed nothing.

The first job's list was cleared this way on 16 December 2026 at 15:56:14.103636 UTC: `phase-1.md`, Fish cleared for a new list.
