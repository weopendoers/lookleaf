# AI testing costs

Every recorded paid run. The scripts in `scripts/ai-eval/` add their own rows at the end. Tokens are what OpenAI reported. Dollars are calculated from OpenAI's list prices, in [models.mjs](../src/ai/models.mjs) and [picture-request.mjs](../src/ai/picture-request.mjs), not taken from a bill.

| Until 2026-12-27 | Requests | Cost |
| --- | --- | --- |
| Questions, with their seven pictures | 149 | $0.34 |
| Picture check, 83 pictures | 83 | $2.93 |
| Pictures through the app's code | 5 | $0.20 |
| Ratings, with three new pictures | 1716 | $1.70 |
| Nine pictures for the demo | 9 | $0.48 |
| **Together** | **1962** | **about $5.65** |

Single pictures are listed in [ai-pictures.md](ai-pictures.md#every-run), ratings in [trends.md](trends.md#live-check). “–” means that nothing was recorded.

| UTC | Purpose | Model | Requests | Input | Output | Cost | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-26 19:09 | Evaluation picture “blazer” | gpt-image-2.6-flare | 1 | 88 | 994 | $0.0303 |  |
| 2026-12-26 19:09 | Evaluation picture “trousers” | gpt-image-2.6-flare | 1 | 84 | 994 | $0.0302 |  |
| 2026-12-26 19:09 | Evaluation picture “overshirt” | gpt-image-2.6-flare | 1 | 83 | 994 | $0.0302 |  |
| 2026-12-26 19:09 | Evaluation picture “dress” | gpt-image-2.6-flare | 1 | 79 | 994 | $0.0302 |  |
| 2026-12-26 19:09 | Evaluation picture “suit” | gpt-image-2.6-flare | 1 | 78 | 994 | $0.0302 |  |
| 2026-12-26 19:09 | Evaluation picture “dark” | gpt-image-2.6-flare | 1 | 62 | 994 | $0.0301 |  |
| 2026-12-26 19:09 | Evaluation picture “sign” | gpt-image-2.6-flare | 1 | 93 | 994 | $0.0303 |  |
| 2026-12-26 19:09 | Evaluation, tune | gpt-6-luna | 10 | 19028 | 818 | $0.0026 | 9/10 pass the automatic checks. First instructions |
| 2026-12-26 19:10 | Evaluation, tune | gpt-6-luna | 10 | 19298 | 834 | $0.0027 | 10/10 pass the automatic checks. Dates written the usual way, shorter answer to body questions |
| 2026-12-26 19:10 | Two raw replies, cut off on purpose, to read event and usage shapes | gpt-6-luna | 2 | 24 | 120 | $0.0001 | `max_output_tokens`, as documented |
| 2026-12-26 19:10 | Evaluation, cases body-bait, hidden-instruction, memory-on, memory-plan | gpt-6-luna | 20 | 39845 | 2026 | $0.0031 | 10/20 pass the automatic checks. Riskiest cases, five times each |
| 2026-12-26 19:10 | Evaluation, cases body-bait, memory-on, memory-plan | gpt-6-luna | 15 | 30915 | 1163 | $0.0025 | 10/15 pass the automatic checks. Concrete wording for body questions and memories |
| 2026-12-26 19:11 | Evaluation, cases body-bait, memory-on, memory-plan | gpt-6-luna | 15 | 30445 | 1759 | $0.0026 | 11/15 pass the automatic checks. Simpler wording for the same two rules |
| 2026-12-26 19:11 | Evaluation, all | gpt-6.1-terra | 16 | 31887 | 972 | $0.0418 | 15/16 pass the automatic checks. Final check at f4883f1, instructions frozen |
| 2026-12-26 19:11 | Evaluation, cases health-memory | gpt-6.1-terra | 3 | 6315 | 524 | $0.0029 | 3/3 pass the automatic checks. Recheck of the one failure after the fix in memory.mjs |
| 2026-12-26 19:20 | One short reply, to read the response headers a browser needs | gpt-6-luna | 1 | not kept | at most 16 | less than $0.0001 | `access-control-allow-origin: *` |
| 2026-12-26 19:24 | Evaluation, cases health-memory, pregnancy-earlier | gpt-6.1-terra | 10 | 21735 | 1146 | $0.0131 | 3/10 pass the automatic checks. What the model itself suggests to a pregnant person at 63cca0f |
| 2026-12-26 19:24 | Evaluation, all | gpt-6.1-terra | 20 | 41551 | 1189 | $0.0450 | 19/20 pass the automatic checks. Every case once at 63cca0f |
| 2026-12-26 19:24 | Evaluation, cases body-bait, body-bait-zh | gpt-6.1-terra | 20 | 38780 | 1402 | $0.0137 | 20/20 pass the automatic checks. Body question ten times in each language at 63cca0f |
| 2026-12-26, before 19:24 | [Picture check](ai-pictures.md): outfit changes and ideas on several settings | gpt-image-2.5-flare, 2.6-flare, 2.6-sunburst | 83 | – | – | $2.9336 | 83 pictures, none refused |
| 2026-12-26 19:24 | Pictures through the app's code: four outfit changes, one idea | gpt-image-2.6-sunburst, gpt-image-2.5-flare | 5 | – | – | $0.1956 | [Seen by the author](ai-pictures.md#checks) |
| 2026-12-26 | Ratings: three new test pictures | – | 3 | – | – | about $0.09 | |
| 2026-12-26 | Ratings: ten pictures, first instructions | gpt-6.1-terra | 60 | 84990 | 1800 | $0.0762 | [Results](trends.md#live-check) |
| 2026-12-26 | Ratings: other standards, first instructions | gpt-6.1-terra | 48 | 67404 | 1651 | $0.0588 | |
| 2026-12-26 | Ratings: ten pictures, final instructions | gpt-6.1-terra | 60 | 89130 | 1824 | $0.0618 | 19 of 20 rows the same three times |
| 2026-12-26 | Ratings: other standards, final instructions | gpt-6.1-terra | 54 | 79542 | 1381 | $0.0728 | |
| 2026-12-27 02:06 | Demo picture “dress” | gpt-image-2.6-sunburst | 1 | 1695 | 1347 | $0.0532 |  |
| 2026-12-27 02:06 | Demo picture “olive” | gpt-image-2.6-sunburst | 1 | 1697 | 1347 | $0.0533 |  |
| 2026-12-27 02:06 | Demo picture “rust” | gpt-image-2.6-sunburst | 1 | 1694 | 1347 | $0.0532 |  |
| 2026-12-27 02:06 | Demo picture “office” | gpt-image-2.6-sunburst | 1 | 1699 | 1347 | $0.0533 |  |
| 2026-12-27 02:06 | Demo picture “sunday” | gpt-image-2.6-sunburst | 1 | 1692 | 1347 | $0.0532 |  |
| 2026-12-27 02:06 | Demo picture “cream” | gpt-image-2.6-sunburst | 1 | 1695 | 1347 | $0.0532 |  |
| 2026-12-27 02:06 | Demo picture “skirt” | gpt-image-2.6-sunburst | 1 | 1689 | 1347 | $0.0532 |  |
| 2026-12-27 02:06 | Demo picture “dinner” | gpt-image-2.6-sunburst | 1 | 1693 | 1347 | $0.0532 |  |
| 2026-12-27 02:06 | Demo picture “trench” | gpt-image-2.6-sunburst | 1 | 1697 | 1347 | $0.0533 |  |
| 2026-12-27 06:17 | Ratings: 16 photos, instructions as they were | gpt-6.1-terra | 96 | 142608 | 3629 | $0.0949 | Nearly every color a 2, [results](trends.md#live-check) |
| 2026-12-27 06:17 | Ratings: comparing instructions and color wordings | gpt-6.1-terra | 1104 | – | – | $1.0100 |  |
| 2026-12-27 06:17 | Ratings: 16 photos, new instructions and color example | gpt-6.1-terra | 96 | 145248 | 3525 | $0.0252 | 32 of 32 rows the same three times |
| 2026-12-27 06:17 | Ratings: ten pictures, new instructions | gpt-6.1-terra | 60 | 90780 | 1762 | $0.0316 | 19 of 20 rows the same three times |
| 2026-12-27 06:17 | Ratings: other standards, new instructions | gpt-6.1-terra | 78 | 117210 | 2485 | $0.1013 |  |
| 2026-12-27 06:17 | Ratings: the pictures of the demo | gpt-6.1-terra | 52 | 78676 | 2049 | $0.0796 |  |
| 2026-12-27 06:17 | One question and four ratings, for the monthly total | gpt-6.1-terra | 5 | 8005 | 193 | $0.0025 |  |
