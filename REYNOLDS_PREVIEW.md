# Lynnwood scheduling preview

The current phone service continues to use Ford GuestXP. This branch can run a separate, authenticated, review-only preview. Do not point live calls to preview. It cannot submit appointments. Leave the Alpha Labs cancellation and rescheduling alerts in place.

Run Node 22 or later with the locked dependencies, a private staging WEBHOOK_SECRET and the existing BROWSERLESS_API_KEY. Set SCHEDULER_PROVIDER=reynolds-preview and LYNNWOOD_REYNOLDS_URL to the public dealer-specific service portal iframe URL from https://www.pierrefordoflynnwood.com/service-appointment.htm. Only the Lynnwood Reynolds origin is supported. Do not use the Honda token. Run npm test and npm start. Verify that /health reports reynolds-preview and booking_enabled false. Use separate staging storage and no outbound alert credentials.

## Preview flow

Use one call_id per conversation. The existing /policy endpoint can warm up lookup during intake. For isolated testing, /profile/lookup accepts a caller_phone or lookup_phone. The preview suggests a single saved Ford or Lincoln only after the name and callback confirmation. It does not use masked contact data to replace caller details. Continue through /prepare, /availability and /booking/review. Close with /sessions/close. A date change reopens the calendar on the same page. A corrected vehicle or service resets the form in the same browser. Pickup, valet and mobile service continue to require staff. If the desired transportation row is absent, the caller must choose another option before changing it.

The per-process rate limit pauses new portal work following an HTTP 429. Retry-After in seconds or HTTP date takes priority, with a 30-second fallback. No automated submit or repeat submit is available. No proxy rotation or stealth modifications are involved.

## Timing and new vehicles

The first scheduling policy request can open the landing page while intake continues, even without an account type. The named account path can start lookup in the same session. Vehicle entry can proceed once make, year and model are known. The driver waits for service collection to finish before choosing operations. Availability can overlap the confirmation method question. The prompt node named prewarm_session does not itself issue an HTTP call.

Set LYNNWOOD_PACED=true on the replay runner to space answers over 38 seconds. Measure the residual availability wait from the availability request. A fast replay answers all questions immediately, so it measures almost all the browser work as waiting. These tests do not measure speech recognition or carrier latency.

When a profile has saved vehicles, the preview prefers a matching card, then the first saved card. An alternate card uses estimated mileage and leaves portal notes blank. The availability and review responses carry requested_vehicle, verified_vehicle and vehicle_update_required separately. A mismatch can affect the services and times Reynolds offers. This preview does not send a vehicle change alert.

Profiles with no saved vehicles use the make, year and model pickers. Exact matches skip the helper. After a miss, the existing OpenAI recovery helper receives vehicle fields and menu options. A unique close spelling with helper agreement can be selected. A single Ford heavy-duty truck match and an electric Mach-E transcription have local fallbacks. The caller must supply a usable model year. A corrected address after email_in_use can reuse the same slot.

For a routine EV maintenance request the preview uses a dedicated EV maintenance operation if listed. When only tire rotation is available for maintenance, the caller must accept it. Separate symptoms retain their own service selections. Declining the suggested work without a replacement leads to advisor assistance.

## Remaining release checks

Verify the new portal's contact handling for fleet accounts, detailed diagnostic notes, the absence of a waiter row on tested days, and dates across a month boundary. Verify consent, fee acknowledgment and submission on an authorized test only. Match the active reservation and validate which management actions are available and whether authentication is required. A vehicle match by itself is insufficient to change a reservation. Keep the existing staff alerts for actions the portal cannot complete.

## Repeatable live-form check

Run `node scripts/reynolds-preview.mjs` with one authorized test input as JSON on standard input. Use the same fields as /availability, including caller_phone, customer_account_type, customer_name, customer_email, vehicle_year, vehicle_make, vehicle_model, vehicle_type, vehicle_mileage, service_concern, transport_option and preferred_date. For a date switch include alternate_date and alternate_time_preference. The check uses the preview driver directly and never presses Add Appointment. Keep test data outside the repository.

During the December 17 preview, one returning Lincoln Corsair and two first-visit cases (Ford Maverick and Lincoln Navigator) reached review for oil, rotation and wiper replacement. A separate first-available webhook check returned a progress event at 15 seconds and completed about 3.3 seconds later. This is an observed test, not a latency guarantee.

## Pierre Ford regression suite, December 23

The dealer is Pierre Ford and Lincoln of Lynnwood, dealerStub `Ford-Pierre-Lynwood`. The archived agent is AlphaDrive Enterprise `fc7151d2-7cb3-4ebd-83a7-5e54d0d7a457` at 1.0.3. The suite uses the webhook bodies and response mappings from a local export. The agent environments still use the prior provider. No agent nodes or prompts are required to run this suite.

`regression/lynnwood/history.json` covers the 97 calls returned for the tester line from November 1 through December 23, the additional historical regression records, and six December incidents. Short call prefixes refer to private trace files where the original ID was abbreviated. The anonymized case inputs in `flows.mjs` include continuations for incomplete conversations. A case with no recorded caller speech is inventory only. Never mark all entries passed based on a manifest count.

Run from the repository root with dependencies installed. Keep the export and original evidence outside the repository. LYNNWOOD_AGENT_EXPORT must name the local saved version JSON with snapshot.behavior.nodes. LYNNWOOD_PRIVATE_ARCHIVE points at the restricted workspace folder containing the prior-suite JSON, dec17 files and reynolds/private-caller-turns. No API key or customer data belongs in a checked-in fixture.

```sh
node --test
node regression/lynnwood/archive.mjs
LYNNWOOD_OFFLINE=true node regression/lynnwood/preview.mjs
```

The archive checker processes stored caller turns locally, tests selected utterances and checks route definitions. Graph checks do not execute a transfer. The offline runner launches a private headless Chrome session and intercepts all requests. Its simulated calendar and limited vehicle list exercise the actual selectors and service code without contacting the dealership. Its times and models are test data. The live-form runner uses synthetic contacts and the real portal through Browserless. With the existing Browserless and portal variables configured, select cases explicitly, for example

```sh
LYNNWOOD_OFFLINE=false node regression/lynnwood/preview.mjs d22b4eed 9d994cf7
```

Both runners start a local review-only process and redirect the booking payload to /booking/review. Neither dials, sends email, clicks Add Appointment or exercises speech recognition. The live runner uses selected non-contact service and refusal excerpts if the private archive is supplied. Other fields are structured test inputs. It supplies a four-wheel choice when asked, accepts a drop-off alternative and uses a test year correction for some missing models. These are scripted alternatives. The harness reports unresolved vehicle identities separately and exits nonzero on those or on unexpected errors. Separate cases supply an explicit F-250 or Mustang Mach-E correction to exercise the path after clarification. Those replies are synthetic. The missing mileage path uses the portal's estimate checkbox.

Guest fleet names with two or more words use the first word and remaining words in the portal's required name fields. A single-word organization uses its name and the role Fleet. Existing business profiles must match the submitted contact. Only one exact saved vehicle can skip guest intake. An appointment management link can coexist with a new booking entry.

The preview selects matching menu items and adds a single Diagnostic for symptoms without a dedicated operation. A diesel request for The Works uses oil and filter plus rotation where available. This covers the core maintenance items and does not promise the gas package. If there is only one alignment option, the preview selects it. With two options it requests the caller's choice.

The review response keeps the service summary in booking_notes. The optional notes_status field reports filled, mismatch or unavailable. Only filled means the full text was observed in the form. A missing editor leaves the operation choices intact. No review status proves an appointment was submitted or notes were delivered.

For a release, run the same cases through a separately bound Bland test agent, verify audible timing, corrections and transfer consent, confirm real dealer acceptance and calendar management on authorized test records, and confirm no booking alerts are routed to unintended recipients. Reset the evidence for changed components before making a release decision.

## Live voice test

The separate voice test service uses SCHEDULER_PROVIDER=reynolds-live. The /book endpoint completes the caller-confirmed selection in the existing browser. It submits once and waits for Reynolds to display success. The /booking/review endpoint remains read-only. For this number Alpha Labs delivery is not configured. Confirmed change requests use the existing Service fallback. No application-level browser count is imposed. Provider limits still apply.

The isolated submit group in run-suite.mjs clicks the fixture button in a network-blocked browser. It does not submit an appointment to the dealer.
