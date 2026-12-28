# Pierre Ford of Lynnwood regression suite

Run the offline suite from the repository root on the workstation that holds the private caller archive, the saved Bland agent export and Chrome.

```sh
LYNNWOOD_AGENT_EXPORT=../vehicle-fix/saved.json LYNNWOOD_PRIVATE_ARCHIVE=.. node regression/lynnwood/run-suite.mjs
```

The command runs the Node tests, archive audit, change drafts, email excerpts, service additions and headless browser flows. It continues past failing groups and exits nonzero if any group fails. No calls, external messages or dealer submissions are required. Keep transcripts and credentials out of the repository.

## Scope

- Match short IDs to the full call ID in history.json. Archive checks vary by case. Graph checks establish that the route is configured. They cannot prove the caller reached the right person.
- The booking fixture uses the saved webhook request and response mappings. Intake and later replies may be scripted. Synthetic contact information replaces real customer details. Service excerpts use specific turn indices. Compare the terminal status and the selected operations.
- Split-turn checks try both a combined extraction and a last-reply-only extraction. A CONTENT mismatch is a failure even when the last status is review_ready. For the overheating case, verify both the original symptoms and the later grinding concern.
- The email checks use local parsing of selected speech transcripts and sample a maximum of two replies. The output distinguishes basic format from a placeholder. Neither proves a mailbox is correct or reachable.
- Changes use original service wording, structured inputs and scripted interpreter outputs. They exercise confirmation of a corrected draft. They do not exercise notification delivery or appointment management.
- The six pickup and valet handoffs are expected. If the portal only offers drop-off, the script explicitly accepts it. Check the OPTIONS lines when comparing the requested transportation with the reviewed transportation. A vehicle left unresolved after clarification counts as an incomplete booking. The separately confirmed truck and EV variants must never overwrite those outcomes.
- The simulated calendar displays one month at a time and pads single-digit dates on review. Also exercise the dealer form when the next Monday crosses into a new month. Confirm the OPTIONS line shows same-calendar and the selected date.

## Dealer form check

With the local private archive and export paths set, preview.mjs can also run against the dealer portal using the preconfigured LYNNWOOD_REYNOLDS_URL and BROWSERLESS_API_KEY. This uses external browser time. The review-only server checks that booking is disabled and maps the submit step to /booking/review. It does not click Add Appointment. The addVehicle fixture is offline only. Keep the original attempt separate when rerunning an ID. Check the actual transport choice, field availability and date, including any acceptance of a different year or drop-off.

A successful form review leaves voice recognition, spoken reassurance, dealership receipt, real reservation creation and saved-profile restrictions unverified.


## Comparing timings

Compare the elapsed time of the first availability_found event in each paired run. The default script compresses all caller turns and measures startup, intake and any scripted clarifications. To measure residual wait separately, rerun the same IDs with LYNNWOOD_PACED=true. This simulates time for answers and prints the availability start and first response. A still_searching response is a progress event, not an open slot or evidence that a caller heard reassurance.

## New and returning vehicle checks

Use the same archive and agent export settings as above with LYNNWOOD_OFFLINE=true and run the following command from the repository root.

```sh
node regression/lynnwood/preview.mjs 7b587512 7b587512-saved 34283197 34283197-saved 7b587512-unknownYear
```

The electric case uses the recorded Mackie and Magi fields and the regular maintenance request. The new profile replay supplies 2023 as a synthetic reply to the model year question. The unknownYear variant keeps the original uncertainty and verifies a single handoff. The truck case uses the original S250 and alignment request. Scripted continuations accept tire rotation or specify four-wheel alignment, then agree to drop-off. The saved profile cases verify that the Corsair is used without copying mileage or adding comments. Local browser tests exercise fallback behavior without API credentials. They do not verify live OpenAI availability.
