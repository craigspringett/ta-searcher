# TA Searcher

Internal buyer-intent and hiring-alert portal for placing Heads of Talent
Acquisition (Heads of Recruitment) into seed and Series A start-ups. Built
for Craig Springett's Big Fish Recruitment as a replica of He-Giveth, the WhoFoundWho schools portal in the
`craigspringett/who-finds-leads` repository. Consultants add a company by name (Companies
House) and website; the app reads the site, the register and the company's
applicant tracking system, tracks its open roles, scores how likely it is
to need a Head of Talent, writes the scripts, and emails a weekly brief and
a new-roles alert.

Read `docs/TA-SEARCHER-BRIEF.md` first: the mapping from He-Giveth, the
decisions taken, and the questions for Craig. `docs/PORT-CONTRACTS.md` fixes
the interfaces between modules. `docs/TA-SEARCHER-REPORT.md` says what was
built and verified on 21 September 2026 and what is not yet applied.
`docs/COPY-STYLE.md` holds the copy rules.

## Stack and where things run

- Frontend: React 18 + Vite + TypeScript + Tailwind + shadcn/ui, the same
  kit as He-Giveth. Pages: `MyPatch` (`/`), `Index.tsx` (the company list
  and detail, `/companies` and `/companies/:id`), `Alerts`, `Consultants`
  (managers), `PipelineMonitoring`, `Login`. Deployed by Netlify from `main`
  (site `ta-searcher`, https://ta-searcher.netlify.app); every push to
  `main` deploys.
- Backend: Supabase project **TA Searcher**, ref `onlnizycknfuuprsmypl`
  (eu-central-1, Postgres 17). Edge functions in
  `supabase/functions/*`, the baseline migration in `supabase/migrations/`,
  cron jobs in `supabase/migrations/20260921120100_cron_jobs.sql` (pg_cron +
  pg_net, project URL and service role key from Vault, as He-Giveth).
- Identity: Companies House (`_shared/companies-house.ts`; free API key as
  the `COMPANIES_HOUSE_API_KEY` secret). `company-lookup` searches the
  register for the add form; `sync-companies-house` (04:40 UTC) refreshes
  every tracked company's record, officers (`ch_officers`) and capital
  filings (`ch_filings`, SH01 allotments). A company without a number is
  analysed from its website alone.
- Open roles: `_shared/vacancies/` (pipeline, identity, persist as
  He-Giveth) with sources `source-ashby.ts`, `source-greenhouse.ts`,
  `source-lever.ts`, `source-workable.ts` (public JSON feeds) and
  `source-careers-page.ts`; `ats-detect.ts` finds a company's board from
  its pages and `ats_boards` holds the confirmed slug per provider.
  `sync-ats-boards` (04:50 UTC) reads every confirmed feed nightly with no
  model call. Every open role counts; `role-family.ts` sorts them into
  engineering, product and design, go to market, operations, people and
  talent, leadership, other, and `isTalentLeadRole` names the role Craig
  places.
- AI: Gemini (`_shared/ai.ts`) runs the evidence pass (`_shared/facts/`,
  kinds in `types.ts`, the stage and latest-raise derivations in
  `derive.ts`) and the departures pass over the blog and news pages.
  Claude (`claude-opus-5`, `_shared/copy/generate.ts`) writes the persona
  scripts: founder, coo, people, cto, investor. `ANTHROPIC_API_KEY` and
  `GEMINI_API_KEY` are project secrets. Every model call is logged to
  `ai_usage`.
- Signals: `_shared/signals/compute.ts` (the taxonomy is the brief's table),
  the score in `_shared/score/propensity.ts`, stored in `company_signals`
  and `company_scores` by `analyze-company` and by `refresh-scores` daily
  at 06:40 UTC (`{"recomputeSignals":true}` recomputes from stored data
  after a rule change).
- Contacts: `_shared/contacts/` (extract, resolve, pages, review, edits) as
  He-Giveth with the start-up role taxonomy (founder, coo, cto, people,
  talent, exec, ea, investor). Directors from the register join the list as
  name-only people. `contact-edits` and `handle-contact-feedback` as before.
- Email: Resend, through pgmq queues drained by `process-email-queue`;
  `send-transactional-email` renders the templates in
  `_shared/transactional-email-templates/` (`new-vacancies-alert`,
  `friday-brief`, `outreach-email`, `engagement-alert`). The sending domain
  (`notify.bigfishrecruitment.co.uk`) and reply-to are constants in
  `send-transactional-email` and `auth-send-email`.
- Funding news (slice 2): `sync-funding-news` (05:20 UTC) reads UKTN,
  Sifted and Google News RSS (a general search and one per tracked
  company) into `funding_news`, one row per canonical article URL,
  keeping raise headlines only (`_shared/funding-news/`: `rss.ts` the
  parser, `detect.ts` the raise rule and the company name from the
  headline, `match.ts` the name match through the ATS employer rule,
  `sources.ts` the feeds, `run.ts` the pass; fixtures and tests beside
  them). A matched story joins the company's facts as a `funding_round`
  through `loadFundingNewsFacts` (`_shared/signals/load.ts`) in
  `analyze-company`, `recompute.ts` and the copy context, never in
  `company_facts`. `NewRaisesCard` on My patch (`src/lib/newRaises.ts`
  the rule, `newRaisesData.ts` the read) lists the fortnight's raises
  with "Add", which prefills the add form from `/companies?add=<name>`.
  Migration `20260921130000_funding_news.sql`, applied by the local test.
- Prospecting (slice 3, `docs/PROSPECTING-BRIEF.md`): the site finds the
  companies. `discover-prospects` (05:30 UTC) reads the unmatched funding
  news plus eight Google News searches, a page of the Companies House
  advanced search per SIC code and place (watermarks in
  `app_settings.prospecting`), and the Adzuna and Reed job APIs
  (`ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `REED_API_KEY`; a missing key skips
  the source) into `prospects`, one row per name key.
  `qualify-prospects` (05:40 UTC, or from the page for one id) matches the
  register, finds the website (known, the Adzuna landing, or guessed over
  seven TLDs and verified), the boards, scores the prospect
  (`_shared/prospecting/score.ts`, every line in `score_reasons`). Since
  22 September 2026 the nightly pass never adds a company: a prospect
  joins `company_searches` (single active consultant, confirmed boards, a
  queued `analyze-company`) only from the page's Add to my patch, one or
  several ticked at once (`prospectIds`); `autoPromoteScore` and
  `weeklyPromoteCap` in `app_settings.prospecting` are no longer read by
  anything that adds.
  Since 23 September the nightly pool is only the new rows with a raise
  or a talent posting (two reads in `run.ts`; `includeRegisterOnly`, body
  `all: true`, takes the register-only rows too); a register-only row
  waits until discovery flags a signal for it. Removing a company: `src/lib/removeCompany.ts`,
  from the company page and each My patch row (managers). Modules in
  `_shared/prospecting/` (sources, website, score, qualify, promote,
  discover, run) with fakes in `prospecting_test.ts`. A signed-in user
  may only dismiss or reopen a prospect (a trigger guards the other
  columns). Page `Prospects` (`/prospects`, `src/lib/prospects.ts` the
  rules, `prospectsData.ts` the reads), `RadarLine` on My patch.
  Migration `20260921150000_prospects.sql`.
- Follow-ups (ported from He-Giveth's main on 21 September 2026, behind
  `profiles.features.follow_ups`, `has_feature()`, `src/lib/features.ts`):
  `send-outreach-email` sends one consultant-written email to one company
  contact through the queue with the `outreach-email` template, from the
  consultant's own name when the domain is in `app_settings.sending_domains`
  (`_shared/sending-domains.ts`), reply-to the consultant, logging an
  `emailed` outcome; rules in `_shared/outreach/rules.ts`. Sequences:
  tables `follow_up_sequences` (one active per company) and
  `follow_up_steps`, migration `20260921160000_follow_ups.sql`; rules in
  `_shared/follow-ups/` (`schedule.ts` London time, `plan.ts` days 0, 4,
  8, 14, `stop.ts`, `prompt.ts` the start-up prompt with the five persona
  notes, `draft.ts` one Claude call per draft, `store.ts`); functions
  `follow-ups` (plan, start, skip, done, mark_sent for an email sent from
  Outlook, stop, redraft), `draft-follow-up`,
  `tick-follow-ups` (every 15 minutes, never sends), `resend-domains`
  (managers: list, add, verify a Resend domain). `handle-email-events`
  writes `email_events`. App: `EmailContactDialog`, `ContactEngagement`
  and the two buttons under a contact (`ContactsCard`'s `extra` prop),
  `StartFollowUpsDialog`, `FollowUpsCard` (company page), `FollowUpsDueCard`
  and `WarmNowCard` (My patch), page `FollowUps` (`/follow-ups`); rules in
  `src/lib/followUps.ts` and `emailEvents.ts`.
- Blocked sites (29 September 2026, the same route He-Giveth took that
  day): `analyze-company` takes `prefetch` (page URL to a
  `net._http_response` id holding its HTML; keys matched case-insensitively
  with trailing slashes stripped) and `prefetchOnly: true` (service role
  only). `fetchPage` reads a prefetched page through `http_page_result`
  before any edge fetch (`isPrefetched`); in prefetch-only mode any other
  page fails at once ("not among the prefetched pages"), nothing is
  enqueued, polled or deferred, and a row flagged `websiteAccess = "blocks
  automated reading"` whose homepage is prefetched runs as a full analysis.
  The operating routine is `scripts/analyse-blocked-site.mjs` (run from a
  machine the site allows): browser-UA homepage, up to 16 internal pages,
  seeded at ids 9000000000000 upwards, the analyser called through
  `invoke_edge_function`, the row inserted or refreshed from the reply,
  the seeded rows deleted. Sites run one at a time.
- Parked prospects (23 September 2026, Craig: "park so if they then go
  through a Series A you bring them back up again"): status `parked`
  (`parked_at`, `wake_note`; migration `20260923100000_parked_prospects.sql`,
  the guard trigger lets a signed-in user set parked, new or dismissed).
  `mergeIntoExisting` (discover.ts) brings a parked row back to `new` with
  `wake_note` ("Back from parked: a new £8m series a round on …" or
  "advertising Head of Talent") on a newer raise or a new talent posting;
  anything else leaves it parked. Page: Park per row and for the ticked,
  a Parked card with Bring back (status new, qualified again on the next
  pass) and Dismiss; the note shows on the ready list.
- Addresses for name-only people (22 September 2026, Craig: "it's really
  important I have the correct name and emails"): `_shared/contacts/enrich.ts`
  runs on every analysis after the resolver and from the `find-contacts`
  function (the Contacts card's Find addresses button; the backfill). For
  the best three name-only people with a ranked role (no investors,
  corporates, reported people or one-word names) it asks Hunter's Email
  Finder (`hunter.ts`; kept at score `FINDER_MIN_SCORE` 50), else guesses
  first@domain then first.last@domain and asks Hunter's Verifier
  (deliverable wins, risky or unknown is kept as unverified, undeliverable
  moves on). The result is always `pattern_guess` with `verification` and
  `email_source` on the contact, never `found`; the card says "Hunter,
  verified", "guessed, verified" or "guessed, unverified". Answers are
  cached on `contactsRun.enrichment` for `ENRICH_CACHE_DAYS` (30);
  `force: true` asks again. `find-contacts {action:'account'}` reads the
  plan and credits (`hunterAccountLine`). Craig's plan is Hunter Starter,
  24,000 credits a year (a Finder call is one credit).
- Editable follow-up drafts (6 October 2026, the same change as He-Giveth
  that day): `follow_up_steps.edited_at`, `edited_by_name`, `notes`
  (migration `20261006120000_follow_up_step_edits.sql`). `follow-ups`
  `save_draft { stepId, subject, body }` keeps an edit as written (logged
  as a note in the Calls history); `redraft { stepId, instructions? }`
  writes the email around the pasted notes, which stay on the step for
  later rewrites (`draft.ts`, `prompt.ts` `instructions`). An edited draft
  is never overwritten by the tick or a changed company; only a rewrite
  asked for replaces it (`draft.ts` skips `edited_at` rows unless forced).
  An instruction in the notes is binding (8 October 2026, He-Giveth's
  change of 7 October): the notes block in `prompt.ts` states the
  precedence (carry out every instruction in the body; the sender's own
  claims may be stated plainly; only the hard rules override), the draft
  schema has `notesFollowed` and `notesMissed`, and anything reported as
  missed is a failed check that the one rewrite pass carries out.
  App: Edit / Write it yourself on `FollowUpsCard` (subject, email, notes,
  Save the draft, Rewrite with these notes), Save without sending in
  `EmailContactDialog`, Preview (`FollowUpDraftPreview`) on
  `FollowUpsDueCard` and the Follow-ups page.
- Auto-send on follow-ups (8 October 2026, the same change as He-Giveth
  that day): `follow_up_sequences.auto_send` (set by the tick on Start
  follow-ups, remembered per browser, or the switch on the company page;
  action `auto_send { sequenceId, enabled }`), `follow_up_steps`
  `sent_automatically`, `auto_attempted_at`, `auto_note`; migration
  `20261008150000_follow_ups_auto_send.sql`, which also seeds
  `app_settings.follow_ups = {"auto_send": true}` (the manager switch on
  the Alerts page turns it off for everyone). `tick-follow-ups` step 4b:
  inside the email window, a due email of an auto-send run goes by
  itself when its draft has no flags or was edited by hand, through
  `send-outreach-email` `{ auto: true, sequenceStepId }` from the service
  role, which then acts as the person who started the run and applies
  the same checks (a text warning, the one-a-day rule, a block, a
  suppressed address or a send failure hold it, with the reason in
  `auto_note`; a flagged draft is held as `auto_note = 'checks'`). Steps
  show "goes by itself", "waiting for you", "held: …" and "sent
  automatically"; the Calls history gets a note.
- Pipeline board (22 September 2026): `company_searches.pipeline_stage`
  (prospect, contacted, call_booked, search_agreed, lost) and
  `pipeline_moved_at`; an outcome advances the stage on its own (trigger
  `advance_pipeline_on_outcome`, never backwards, never off lost); page
  `Pipeline` (`/pipeline`, rules in `src/lib/pipeline.ts`, reads in
  `pipelineData.ts`), `PipelineStageControl` on the company page.
  LinkedIn links (`_shared/contacts/linkedin.ts`, `src/lib/linkedin.ts`):
  `analysis_result.linkedin` is the company page from its site or Hunter,
  a contact's `linkedin` is Hunter's profile, else a people search.
  Migration `20260922100000_pipeline.sql`. Investors page (`/investors`,
  `src/lib/investors.ts`, `investorsData.ts`): the funds named in each
  analysis (`latestRaise.investors` and the investor facts), grouped, no
  table. Weekly raises digest: `send-raises-digest` (Mondays 07:00 UTC,
  `_shared/digest/build.ts`, template `raises-digest`, settings
  `app_settings.raises_digest` edited on the Alerts page by
  `RaisesDigestCard`; the sector and stage rules are
  `_shared/prospecting/sector.ts`, a copy of the ones in
  `src/lib/prospects.ts`).
- Outlook inbox reading (22 September 2026, behind the same
  `follow_ups` flag): a Microsoft Graph app registration (single tenant,
  delegated `Mail.Read` and `offline_access`; project secrets
  `MS_CLIENT_ID`, `MS_TENANT_ID`, `MS_CLIENT_SECRET`; redirect
  `.../functions/v1/ms-oauth-callback`). Tables `mail_connections` (tokens
  readable by the service role only, column grants), `oauth_states`,
  `inbox_replies` (app users read and set `handled_at`); migration
  `20260922120000_inbox.sql`. `_shared/inbox/`: `graph.ts` (the OAuth
  and Graph calls, `GraphError.reconnect`), `match.ts` (a sender is
  matched to the sequence contact, else a stored contact, else the
  company's domain; never a no-reply or a free-mail host; the quoted
  thread is stripped), `draft-reply.ts` (one Claude call, Craig's tone,
  logged to `ai_usage` as `inbox_reply`), `run.ts` (refresh the token,
  read since the watermark, insert a `replied` outcome, stop the run,
  draft at most `MAX_DRAFTS_PER_RUN` a pass, `needs_reconnect` on a
  refresh failure). Functions `ms-connect` (start, status, check,
  disconnect), `ms-oauth-callback` (`verify_jwt` off, lands on
  `/alerts?outlook=connected|error`), `read-inbox` (cron, 7, 22, 37 and
  52 minutes past every hour; idle, no Graph call and no run row, until
  an `emailed` outcome exists in the last `IDLE_AFTER_DAYS` (60), so it
  wakes on its own after the first send; Check now reads regardless).
  Nothing is ever sent from the mailbox.
  App: `OutlookCard` (Alerts page), `RepliesCard` (company page),
  `RepliesDueCard` (My patch); rules in `src/lib/inbox.ts`, reads in
  `inboxData.ts`.
- Signature images (13 October 2026): `sendEmail` (`_shared/email.ts`) turns every image on `ta-searcher.netlify.app/email/` into an inline attachment (`cid:`), because Outlook holds back web-address pictures until the reader presses download. Verified in Craig's Outlook.
- Craig's voice in follow-ups (14 October 2026, after his first five runs): the writer (`_shared/follow-ups/prompt.ts`) carries Craig's opener (Chris Donnelly and Searchable), the models sentence, "founder to founder" (second email) and the five numbers (last email, numbers straight after the greeting), the open vacancies with how long each has been open (`first_seen`, passed per title by `groupRolesByFamily`; a role listed over about nine months is treated as stale), and a "voice" guide taken from his hand edits. `follow_up_steps.original_subject` / `original_body` keep the first draft the first time he edits or changes it at send (migration `20261014160000`), and `loadVoiceExamples` (`draft.ts`) feeds his two latest edited emails of the same kind (and the draft he started from, when kept) into each new draft; they are kept out of the checked input text so a name from another company is still flagged. When a talent-side role is open (`talentRolesOpen`) the brief switches to his Talent Partner approach (Seccl, 14 October): write about that role, to the head of people, offer contingent search for it, close with "could I work it?". Checks per email kind are in `followUpDraftFlags`. The Supabase CLI deploy needs a pinned old version when the latest cannot fetch its binary: `npm install supabase@2.84.2` in a scratch folder and run its `.bin/supabase`.
- Out of office (20 October 2026, Craig): `_shared/inbox/auto-reply.ts` (`autoReplyVerdict`, tested) tells an automatic answer from a reply. In `inbox/run.ts` an out-of-office is logged as a `note` outcome ("Out of office, not a reply"), marked handled with no draft, and the follow-up run carries on; only a real reply stops a run. A message saying the person has left the company is not treated as an out-of-office, so that run still stops. Seccl and CarbonChain were restarted by hand the same day.
- Security scans are not interest (20 October 2026, Craig: Samantha Robinson, on maternity leave, showed an open and a click): an open within 60 seconds of delivery, or a click within 120, is a mail security scan or image proxy. `isAutomaticEngagement` (`src/lib/emailEvents.ts` and `_shared/email-events.ts`) keeps them in `email_events` but they never count in the engagement line or Warm right now, and `handle-email-events` sends no alert for them.
- Which opens and clicks are people (21 October 2026, Craig: Warm right now was full of scans): `email_events.automatic`, `automatic_reason` and `ip_org` (migration `20261021140000`), set by `handle-email-events` through `classifyEngagement` (`_shared/email-events.ts`): within 60 seconds of delivery (opens) or 120 (clicks); from a cloud, hosting or relay network at any time (Amazon, Google Cloud, OVH, Fastly and so on; `HOSTING_ASN`); or from Microsoft's network within five minutes of delivery. The address owner comes from a free ipinfo.io lookup (three seconds, never fatal). Only the first non-automatic open or click alerts. The app (`isAutomaticEngagement` in `src/lib/emailEvents.ts`) ignores `automatic` events in the engagement line and Warm right now; the 71 stored events were re-scored that day (62 machines).
- Several people at one company (23 October 2026, Craig): follow-ups can run to more than one contact at a company at the same time. The unique index is now one active run per person (`follow_up_sequences_one_active_per_contact`, `company_search_id` plus lower contact address; migration `20261023100000`). `follow-ups` `start` refuses only a repeat for the same person and applies the eight-week quiet period to that person's earlier runs, not the company's; `plan` no longer blocks the company. `stopDecision` takes `contactName` and `siblingContactNames` (`outcomeConcernsRun` in `_shared/follow-ups/stop.ts`): a reply or a call with one person stops only that person's run, `not_interested` and `meeting_booked` stop every run at the company, an outcome with no name or a stranger's name stops them all; the tick's call matching uses the same rule. The company card shows every active run.
- Snooze (9 November 2026, Craig): a Snooze button on every open follow-up step (company card, My patch due list, Follow-ups page; `SnoozeButton`). `follow-ups` action `snooze { stepId, until }` (`_shared/follow-ups/snooze.ts` `planSnooze`, tested): the step moves to the chosen London day at its usual time, each later open step keeps its calendar-day gap from the one before it, and the schedule rules (weekend, Thursday email to Friday, Monday noon) still apply; sent, skipped and done steps are never touched. A note goes in the Calls history and the sequence plan JSON is updated.
- Follow-up campaigns (18 November 2026, Craig; ported from He-Giveth's campaigns, branch `claude/follow-up-campaigns`, merged, deployed and applied on 18 November 2026; behind `profiles.features.follow_up_campaigns` on top of `follow_ups`, `/campaigns`, `/campaigns/new`, `/campaigns/:id`, a Campaigns link in the header): up to 15 contacts, at most 2 at one company, one shared plan (default email day 0, call 2, email 4, call 8, email 14; at most 6 stages). Each contact gets an ordinary follow-up sequence (`follow_up_sequences.campaign_id`, `auto_send` only if the campaign allows it), so replies, calls, stop rules, snooze, the Calls history and `mark_sent` from Outlook all work (a first email sent from Outlook counts as sent, so the later emails carry on). Migration `20261118100000_follow_up_campaigns.sql` holds `follow_up_campaigns` (name, angle, plan, status active/paused/stopped, `auto_after_first`, `write_alike`; RLS: select only with the flag and your own, or a manager), `follow_up_sequences.campaign_id` and `follow_up_steps.campaign_approved_at`. Function `campaigns` (create, approve_step, unapprove_step, align, set_auto, pause, resume, stop; rules and tests in `_shared/follow-ups/campaign.ts`): `create` validates and skips with a reason (not on your list, not a listed contact, suppressed, already running, in this person's quiet period), writes the sequences and steps (a stage's note, an example email and the campaign brief become the step's `notes` through `stepNotes`, which the drafter already treats as binding and which sit on top of Craig's voice), and sends nothing. The page writes the emails afterwards through `draft-follow-up`, two contacts at a time, from a queue in a ref outside the effect (a data refresh must never cancel it). Every first email is read and approved one at a time in the ordinary approve-and-send dialog (no approve all); every later email is read in `CampaignStepDialog`, and approving sets `campaign_approved_at` and `edited_at`, so it goes by itself on its day when the campaign's option is on. `tick-follow-ups` never sends a campaign email nobody approved (`campaignHoldsEmail`) and sends an approved one even if its checks flagged something (`emailIsClean`); `follow-ups` `save_draft` with changed text and any rewrite in `draft.ts` clear the approval. "All alike" writes the first contact's emails first, then `align` puts them into the others' notes as a model; "Make the others like this" does the same on demand and leaves sent, approved and edited emails alone. The picker filters by name, funding stage, sector (the register sector in each summary's first sentence, `sectorOf`), pipeline stage and open roles (hover for the list); a manager sees every company with a Consultant dropdown, anyone else only their own. Company size is not held anywhere, so there is no size filter. `scripts/local-db-test.sh` applies the migration and asserts its row security. Not in this version: staggered sending, attaching a candidate profile, fixed-text emails with merge fields, saved templates, a My patch card.
- Last activity on My patch (30 November 2026, Craig): under each company name, one small line for the latest real contact ("Follow-up email to Ilan Kadar, 30 Nov. No reply yet."), with the newest six on hover. `src/lib/lastActivity.ts` (tested) reads the logged outcomes of kind emailed, replied, spoke_to, voicemail, callback, not_interested and meeting_booked (system notes are ignored) and the email events a person caused (`automatic = false`: an open, a click or a bounce) to say replied, bounced, clicked, opened or no reply yet; `loadPatch` in `patch.ts` makes the two extra reads. A company with no contact yet shows the old last-outcome line or nothing.
- Hunter domain refresh (4 December 2026, Craig: founders and managers at every company): `find-contacts` `{action:'domain', companySearchId}` runs Hunter's domain search again for the company's website, stores it on `contactsRun.hunter` (people and up to 25 dropped people with their positions, was 10) and answers it whole; it reads nothing else and changes no contact. A domain search costs about one credit per 10 people listed.
- Never add again (21 October 2026, Craig: NewOrbit asked to be forgotten under UK GDPR): table `do_not_add` (company name, name key, web domain, company number, reason; RLS on, no access for anon or signed-in users; migration `20261021100000`). A before-insert trigger on `company_searches` refuses a company that matches by name (legal suffixes ignored), web domain (subdomains too) or Companies House number, and one on `prospects` quietly skips it so the nightly discovery carries on. To honour another erasure request: insert one row into `do_not_add`, then delete the company's rows (see `scripts/2026-10-21-erase-neworbit.sql`: ai_usage, email_send_log, email_events, inbox_replies, unsubscribe tokens, suppressed addresses, the prospect, then the `company_searches` row, which cascades to sequences, steps, outcomes, contacts, facts, scripts and vacancies). No backup is kept on purpose.
- Weekly cadence (UTC): Friday 05:00 snapshot, 05:05 `refresh-all-companies`
  queues every company into `analyze_company_queue` (ten a minute), 06:55
  `send-friday-brief`, 07:30 `auto-refresh-vacancies` compare-and-alert.
  Daily: 04:40 register, 04:50 ATS feeds, 05:20 funding news, 05:30 prospect
  discovery, 05:40 prospect qualification, 06:40 scores. Every 15 minutes:
  the follow-ups tick; 7, 22, 37 and 52 past the hour: the inbox read.
  Monday 07:00: the raises digest.

## State on 13 October 2026 (handover)

Craig talks to one session; it needs a working `SUPABASE_ACCESS_TOKEN`
(set in the Default environment's settings; a session takes it when it
starts). Live and verified that day: follow-up emails go from
craig@bigfishrecruitment.co.uk (Resend domain `bigfishrecruitment.co.uk`
verified; in `app_settings.sending_domains`); the Outlook-style signature
("Regards," photo, Director, E and M, logo, Sourcr badge, address band;
`_shared/signature.ts`, images in `public/email/`, Craig's row in
`email_signatures`); "Hey <first name>," greetings everywhere; the inbox
reader ignores mail from the team's own addresses and the connected
mailbox. Open items: Chris Donnelly's one-line quote for the first
follow-up email (`_shared/copy/value-proposition.md`, then
`node scripts/embed-value-proposition.mjs`); the 123-Reg login OhSo sent
is Craig's to keep safe; Craig tests follow-ups with a "Test Name"
contact on Dex carrying his own address (clear its runs with the SQL in
the Calls history pattern: delete the outcomes by `external_refs
->>'sequence_id'`, then the steps, then the sequences).

## Working in a cloud session

- `scripts/local-db-test.sh` applies the migrations to a throwaway
  Postgres 16 and checks the row security before anything goes live.
  `scripts/sb-sql.sh` runs SQL on the hosted project through the
  Management API with `SUPABASE_PROJECT_REF=onlnizycknfuuprsmypl` and
  `SUPABASE_ACCESS_TOKEN` set; record an applied migration in
  `supabase_migrations.schema_migrations`.
- Never print secret values. Never commit secrets.
- Deploying an edge function makes it live immediately. Deploy only after
  the change is verified locally as far as it can be.

## Safety rules

- **Never send a real email while testing.** Use `dryRun`, a test address
  you control, or pause the `process-email-queue` job and purge the queues.
- Never wipe or bulk-rewrite `company_searches` without a backup of
  `analysis_result`.
- Any backup table made in `public` must be locked at creation (RLS on,
  revoke from anon and authenticated).
- `analyze-company` costs money per run (Gemini, then Claude for the founder
  script) and takes 30 to 90 seconds. Test on two or three companies.
- Do not change cron schedules without noting it in the brief.

## Conventions

As He-Giveth: a `claude/<topic>` branch; imperative one-line commit
messages; UK spelling; ISO dates stored, UK-first parsed; consultants and
their companies are data (`consultants`, `company_consultants`); semantic
colour classes only; pure logic in `src/lib` with a Vitest test beside it;
no em dashes, no exclamation marks, sentences not labels, in every
user-facing string.

## Useful checks

```sh
npm install && npm run build          # frontend build
npx tsc --noEmit -p tsconfig.app.json # frontend types
npx eslint src                        # 0 errors expected
npm test                              # Vitest for src/lib
cd supabase/functions && DENO_NO_PACKAGE_JSON=1 deno test --allow-all --no-check --node-modules-dir=none _shared   # unit tests (Deno: curl -fsSL https://deno.land/install.sh | sh -s v2.4.5, then ~/.deno/bin)
scripts/local-db-test.sh              # every plain-SQL migration and its row security on a throwaway local Postgres 16 (168 assertions)
node scripts/embed-value-proposition.mjs   # after editing _shared/copy/value-proposition.md
```
