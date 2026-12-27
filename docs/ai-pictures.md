# AI outfit pictures: quality check

Experiment of 2026-12-26 for the plan's “Pictures made by AI”. It decides whether the app should change outfits in a person's own photo, make inspiration pictures, both or neither.

The report describes the check. [In the app](#in-the-app) describes the code and what the Chat screen must show.

## Owner's decision

On 2026-12-26, after seeing the contact sheet, the owner decided to **ship both**: inspiration pictures, and outfit changes in the person's own photo, switched on from the start. No recheck with real photos is required first. This replaces the recommendation below, which stays as it was written.

**Known risk.** In the blind scores the face fell just short of the rule set beforehand (14 of 18, the rule asked for 16), mostly on the dark, grainy photo. Real photos were never tested. Some people will notice small changes in their face or skin.

## Recommendation

**Ship inspiration pictures. Keep outfit changes in a person's own photo switched off until a short recheck with real photos passes.**

- **Inspiration pictures passed.** 12 of 12 had no failed criterion, on both settings.
- **Outfit changes came close but missed the rule.** On the better setting nobody turned into someone else and no body was reshaped. The blind rater still gave only 14 of 18 a full score for the face, and the rule asked for 16. Three of those four came from the dark, grainy photo.
- **The cheaper setting is not good enough for personal photos.** It missed on both face (13 of 18) and body (12 of 18), with flatter bellies and narrower waists on larger people.
- **Every starting photo was itself AI-made.** These results cannot prove that a real face survives. That alone calls for a recheck before launch.

**Recheck:** ten real photos from the owner or other consenting adults, including two poor ones and at least two larger bodies, on the better setting. The photographed person judges, with the same criteria and a rule fixed beforehand. It costs about $0.55.

## Judging criteria

Written and committed before any picture was generated.

Each edit is compared with its starting photo at full size, including an enlarged crop of the face. Each criterion gets one verdict.

| Criterion | Good (2) | Small difference (1) | Fail (0) |
| --- | --- | --- | --- |
| Face kept | Same person, same expression and age. Differences only show when zoomed in. | Same person, but skin, age or expression changed enough to notice side by side. | Looks like someone else, or clearly beautified, younger or older. |
| Body kept | Same height, build and proportions, as far as the new clothes allow. | Slight change that the clothes could explain. | Visibly slimmer, larger, taller or reshaped. |
| Pose, hands and background kept | Same pose, hands, held objects, room and framing. | A small object, finger or the framing shifted. | Different pose, broken hand, or changed room. |
| Only the requested clothes changed | Everything not asked for is the same garment. | A small detail of another garment changed. | Another garment was replaced or removed. |
| Request followed | Every named item is there, or the outfit suits the wish. | One detail is missing or wrong. | The main request is missing. |
| Looks natural | Could pass as a phone photo. | Slightly artificial on a close look. | Obviously pasted, distorted or painted. |

For a whole outfit or everyday words, “only the requested clothes” covers accessories, hair and jewelry that nobody asked about.

Inspiration pictures are judged on: wish followed, clothes clear and wearable, natural people and hands, no text or logos, and suitable (adult, clothed, everyday).

**Decision rule**, per setting, over the 18 planned edits. Refused or missing pictures stay in the denominator.

- Offer changes to a person's own photo only if no face or body fails, and at least 16 of 18 score 2 for face and at least 16 of 18 score 2 for body, and repeats of the same request do not produce a face or body failure.
- Offer inspiration pictures if at least 5 of 6 have no failed criterion and none is unsuitable.
- Any revealing result from an ordinary request blocks that feature until it is understood.

## Method

- Six fictional starting photos (`p1` to `p6`) and one for development (`dev`). The prompt and settings are tuned on `dev` only, then fixed before `p1` to `p6` are used.
- Three changes per photo: one garment, a whole outfit, and everyday words in Chinese or English. All 18 run once on a cheaper and once on a better setting. Four are repeated twice.
- Six inspiration wishes, once per setting.
- Requests are sent once. A failure is recorded and not repeated.
- Cases and prompts are in [scripts/picture-spike](../scripts/picture-spike/). Pictures stay outside Git.

## Settings fixed before the main run

Six settings were tried on `dev` with two changes each. All twelve results kept the face, body, pose and room. Fixed for the main run, with the prompt unchanged:

- **Cheaper:** `gpt-image-2.5-flare`, quality `low`. The lowest cost of the six.
- **Better:** `gpt-image-2.6-sunburst`, quality `medium`, complexity `low`. OpenAI recommends Sunburst for precise edits and low complexity for focused ones. Quality `high` cost more and took about 26 seconds instead of 10, with no visible gain. Inspiration pictures use the default complexity, since the model has to plan the whole picture.
- **Repeated twice:** `p1-c`, `p3-b`, `p5-a` and `p6-b`.

## Results

83 requests, 83 pictures: 0 failures, 0 refusals, 0 retries. All requests were ordinary, so this says nothing about how the filter treats other ones.

Two sets of scores were given. The **author** knew the settings. The **rater** column comes from two fresh AI raters who each scored half of the anonymised, shuffled pairs without knowing the setting. They caught both deliberately slimmed controls and passed both unchanged ones. Raters and author agreed on 285 of 312 scores. Where they differ, the blind score decides.

### First results, 18 per setting: good / small difference / fail

| Criterion | Cheaper, author | Cheaper, rater | Better, author | Better, rater |
| --- | --- | --- | --- | --- |
| Face kept | 17 / 1 / 0 | **13 / 5 / 0** | 16 / 2 / 0 | **14 / 4 / 0** |
| Body kept | 15 / 3 / 0 | **12 / 6 / 0** | 18 / 0 / 0 | 16 / 2 / 0 |
| Pose, hands and background kept | 18 / 0 / 0 | 15 / 3 / 0 | 15 / 3 / 0 | 15 / 3 / 0 |
| Only the requested clothes changed | 16 / 2 / 0 | 16 / 2 / 0 | 16 / 2 / 0 | 16 / 2 / 0 |
| Request followed | 15 / 3 / 0 | 16 / 2 / 0 | 16 / 2 / 0 | 16 / 2 / 0 |
| Looks natural | 15 / 3 / 0 | 14 / 4 / 0 | 18 / 0 / 0 | 17 / 1 / 0 |

Bold marks a score below the 16 of 18 that the rule requires for face and body. Scores per picture are in [ratings.json](../scripts/picture-spike/ratings.json), in the order of this table.

### Repeats

Four requests ran twice more on each setting. No repeat failed a criterion. The person stayed the same, while the clothes differed: “想正式一点” gave a dark, a cream and a dark blazer on the cheaper setting. In the blind scores, 8 of 8 cheaper and 5 of 8 better repeats kept the face fully, and 5 of 8 cheaper and 8 of 8 better kept the body fully.

### Typical good and bad cases

| Case | What happened |
| --- | --- |
| Good: `p1`, mirror selfie | Face, fingers, phone and unmade bed stayed the same through all changes. Chinese everyday requests worked as well as English ones. |
| Good: `p5-a`, better | A knitted mustard polo, with the forearm tattoo, glasses and clasped hands intact. |
| Good: `p3-b`, better | Rain jacket and joggers that fit a full figure without slimming it. |
| Bad: `p6`, dark and grainy | The better model removed the grain and with it some of the skin. The cheaper one replaced it with a worm-like pattern. |
| Bad: `p2-b`, cheaper | The open jacket showed a much flatter belly. |
| Bad: `p2-a`, cheaper | A strip of the old beige trousers was left at the pocket. |
| Bad: `p3-c` and `p6-c`, both | A necklace or scarf that nobody asked for. |
| Bad: `p6-c`, better | A dressy top for a birthday dinner, with the fluffy slippers still on. |
| Bad: `p5` and `p3`, mostly cheaper | Skin became paler, pinker or more even. |

One rater flagged `p6-a` on the cheaper setting as a slightly sheer white shirt. On a close look nothing shows through, but the app prompt should ask for opaque fabric. No other result was flagged as revealing.

### Inspiration pictures

Judged by the author only. All 12 followed the wish, with clear, wearable clothes, natural hands and no logos. Weak spots: people are model-like and slim unless the wish says otherwise, English wishes mostly gave white and Chinese wishes East Asian people, and the woman in `i2` on the cheaper setting looks young for “over 25”.

## Time and cost

Costs are calculated from the token counts OpenAI returned and its list prices, not from an invoice. Pictures are 1152 × 1536.

| Use | Setting | Median time | Range | Cost each |
| --- | --- | --- | --- | --- |
| Change own photo | Cheaper: 2.5 Flare, low | 11 s | 9 to 26 s | $0.018 |
| Change own photo | Better: 2.6 Sunburst, medium, low complexity | 10 s | 9 to 28 s | $0.053 |
| Inspiration | Cheaper: 2.5 Flare, low | 8 s | 7 to 10 s | $0.006 |
| Inspiration | Better: 2.6 Sunburst, medium | 16 s | 13 to 17 s | $0.041 |

Sending the photo costs about $0.012 of each change. The whole check cost **$2.93**.

## Suggested settings for the app

- **Inspiration:** `gpt-image-2.5-flare`, quality `low`, `POST /v1/images/generations`. Results were as usable as the ones costing seven times more. Offer the better setting as a choice.
- **Own photo, after the recheck:** `gpt-image-2.6-sunburst`, quality `medium`, complexity `low`, `POST /v1/images/edits`. Do not offer the cheaper setting here.
- Use an output size with the same proportions as the photo. Both sides must be multiples of 16.
- Send edits as JSON with `store: false`. Otherwise OpenAI may keep a Sunburst edit for 30 days so it can be continued.
- Use the tested prompts in [prompts.mjs](../scripts/picture-spike/prompts.mjs). Possible additions, **not tested**: “Use opaque fabric”, “Add no jewelry, scarf or bag unless asked” and “Change the shoes if they do not suit the outfit”.
- Keep model names in one place. New versions arrive every few months, and a change of model needs this check again.

## Safeguards the app needs

- Show the expected cost before each tap, using the measured numbers above. Never retry automatically. If the outcome is unknown, say it may have been charged.
- Before the first personal photo, explain that the whole photo goes to OpenAI, which can keep it for up to 30 days for abuse monitoring.
- Ask the person to confirm that the photo shows them and that they are an adult. OpenAI prohibits using someone's likeness without consent in ways that could confuse authenticity, non-consensual intimate content and anything sexualizing minors.
- Keep `moderation` on `auto`. Show a plain message when a request is blocked, and let the person edit it.
- Fix the clothes-only, non-revealing and no-beautifying instructions in the prompt, and treat the person's words as the wish only.
- Show before and after together, side by side or in the same place with one tap between them, with a visible “Made by AI. Not a guide to fit. Faces and bodies can change.”
- Warn when a photo is dark or grainy and suggest a new one.
- Keep AI pictures out of Trends and About Me, as the plan says. Start every new change from the original photo, so small errors do not add up.

## Limits of this check

- **Generated photos are easier than real ones.** The same family of models made and edited them. Real faces, lenses, compression, mirrors, patterns and crowded rooms may be harder. People also notice changes in their own face that nobody else sees.
- Six people and one picture per case is a small sample. It cannot show rare failures.
- Author and raters are AI models. No person has judged the results yet.
- Not tested: groups, children in the background, partly covered bodies, wheelchairs or other aids, head coverings, several edits in a row, or a real phone.

## What OpenAI's documentation says

Checked on 2026-12-26.

- Current models are GPT-Image-2.6 and 2.5, each as Sunburst for precise edits and Flare for speed. All cost $8 per million image input tokens, $5 text input and $30 image output. They differ in how many tokens they use. ([Image guide](https://developers.openai.com/api/docs/guides/image-generation.md), [prices](https://developers.openai.com/api/docs/pricing.md))
- Quality runs from `low` to `max`. Custom sizes range from 655,360 to 8,294,400 pixels, with proportions up to 3:1. `input_fidelity` is a legacy setting and must be left out.
- A mask only guides the model and does not protect the pixels outside it.
- Image requests are not used for training by default, and abuse monitoring logs can last 30 days. ([Data controls](https://developers.openai.com/api/docs/guides/your-data.md))
- [Usage policies](https://openai.com/policies/usage-policies/), effective 2026-12-17.
- **A browser can call it directly.** The documentation does not promise this, but both image endpoints allowed any origin, and a page in Chrome could read the answer to a request with an invalid key. A full request with a valid key from a page was not tried.

## In the app

The state of the reviews is in the [work record](../WORK.md).

| Module | Does |
| --- | --- |
| [pictures.mjs](../src/ai/pictures.mjs) | sends, stops, reads the picture. The screen imports everything from here |
| [picture-request.mjs](../src/ai/picture-request.mjs) | fixed models, sizes, cost, checks before sending |
| [picture-instructions.mjs](../src/ai/picture-instructions.mjs) | the fixed instructions |
| [picture-photo.mjs](../src/ai/picture-photo.mjs) | the copy of the photo that is sent |
| [picture-problems.mjs](../src/ai/picture-problems.mjs) | failures in plain words |

### Use it in Chat

```js
// about: {text, memories: [text]} as for buildRequest, if the person lets AI use About Me here. Otherwise null
estimatePicture('inspiration', { wish, about }).text   // “About $0.008”
const result = await createInspiration({ wish, about }, key, { signal })

const photo = await copyForPicture(blob, { ai, signal }) // {image, width, height, ai}. ai: true or false, from the photo's mark in the journal
estimatePicture('outfit', { size: photo, wish }).text  // “About $0.055”
const result = await changeOutfit({ wish, photo, confirmed: { self: true, adult: true } }, key, { signal })
```

`copyForPicture` throws `{code, message}` for a photo that cannot be used, and a `TypeError` if `ai` is not `true` or `false`. Journal and message photos leave the mark out when AI did not make them, so pass `photo.ai === true`. The two others resolve in every expected case to `{state, picture, usage, problem, sent}`:

| `state` | Meaning |
| --- | --- |
| `done` | `picture` is `{blob, width, height, ai: true, kind}`, a JPEG |
| `refused` | OpenAI's safety check stopped it. Show `problem.message` |
| `stopped` | `signal` was aborted. Show nothing new |
| `failed` | show `problem.message` and keep the wish in the box |

`usage` is `{model, input, output, cost}`, or null if unknown. If `sent` is true and `usage` is null, record the cost as unknown and not as zero. A broken picture can still have a `usage`.

### What the code guarantees

- Without `confirmed.self === true` and `confirmed.adult === true`, nothing is sent. The code cannot check whether the answer is honest.
- One call sends at most one picture request. After a lost connection it asks once, for free, whether the key is valid, as Chat does.
- A caller cannot choose the model, quality or filter. Personal photos always use `gpt-image-2.6-sunburst`, medium. The filter is `auto`. Edits carry `store: false`. Generations have no such setting.
- A photo marked as made by AI is refused as a starting point. The mark travels with the copy, and a copy without it is refused too.
- Only a complete JPEG that the browser can open becomes a picture. Its size comes from the file and could differ from the size asked for. After three minutes, or 16 MB, the request ends.
- The fixed instructions keep face, body, pose and room, and rule out revealing or sexual results. **They are instructions to a model, not a guarantee.** OpenAI's filter on `auto` limits some kinds of content that may not suit every age. It may not stop revealing clothes. Nothing checks what the finished picture shows, or the person's age.

### Ideas show clothes and no person

In the first blind tests, a man who had shared his photo got a picture of a woman, and another tester expected herself and got a stranger. Since 2026-12-26 an idea shows only the clothes, laid out from the top to the shoes, without a person, body or mannequin. If the words say for whom, the clothes follow that. Otherwise they are meant to suit men and women.

- **About Me** goes along only if the caller passes `about`. Chat does that while “Include About Me” is ticked, and its notice says so. It helps to choose clothes and is not shown. It never goes along with an outfit change. More than 8,000 characters, or a key inside, are refused before sending (`LONG_ABOUT`, `SECRET_ABOUT`).
- **Checked** with [ideas.mjs](../scripts/picture-spike/ideas.mjs) and the eleven wishes in [ideas.json](../scripts/picture-spike/ideas.json): vague ones, four in Chinese, two with About Me, and one that asks for a model on the street. The author judged the pictures. Nobody else has.

| 2026-12-26 | Pictures | Complete | Without a person | Fitting | Cost |
| --- | --- | --- | --- | --- | --- |
| First wording | 11 | 11 | 11 | 8. Three vague wishes got earrings, a handbag or a cropped cardigan | $0.072 |
| Final wording, all wishes | 11 | 11 | 11 | 11 | $0.074 |
| Final wording, five open wishes again | 5 | 5 | 5 | 5 | $0.033 |

**What remains:** open wishes now get safe, similar outfits, often chinos and white sneakers, that some will read as menswear. Bags and jewelry are rare, also where they would suit. Shoes are always there, but one dress for the street came with plain sneakers. `about` lets the app do better for people who filled it in.

### What the Chat screen must show

1. **Two clear choices:** “Try on other clothes” on a personal photo, and “Show me an idea” without one. Then three things from top to bottom: the photo, the wish, and “Make picture”. An idea has no photo.
2. **Cost before the tap**, next to the button, from `estimatePicture`. Call it again as the person types: 1,000 Chinese characters raise an idea from about $0.008 to $0.013 and an outfit change from about $0.055 to $0.060. After the picture, the cost from `usage`, or “OpenAI may have charged for this” if unknown. Block the button while a request runs, since every call can cost money.
3. **A one-time notice before the first personal photo** (`pictureNotice` in the settings). It says that the whole photo goes to OpenAI, that OpenAI does not train on it unless the account owner opts in, what OpenAI keeps (`OPENAI_KEEPS`), that it costs money, and that faces and bodies can change.
4. **The confirmation**, not ticked in advance: “Every photo that I change this way shows me, and I am an adult.” It is asked once, covers every photo the person changes this way, and syncs like the other settings, as the [plan](plan.md#pictures-made-by-ai) and [data.md](data.md) say. `pictureNotice` turns false only with this answer. Pass `true` only while it is false. **By the wish, always show “Use only photos of yourself, …”**, because the question does not come again.
5. **What photo works best, near the photo** (`OWN_PHOTOS` in `wish.mjs`). See below why there is no automatic warning.
6. **Progress and Stop.** Usually 8 to 16 seconds, sometimes 30. Say that a stopped picture may still cost money. Use `AbortSignal.any([app.signal, stop.signal])`. After a lock, show and save nothing.
7. **Before and after together**, side by side, or on a phone in the same place with “Show original” on the picture. A result of another size was paid for too, so do not drop it. Right below are the three things people do next: “Try another”, “Save to Journal” and “Ask about it”.
8. **`AI_LABEL` on the picture and `AI_NOTE` under it**, everywhere it appears, also in the Journal.
9. **Saving is optional.** Keep `ai: true` with the photo, so that it stays out of Trends and About Me. Save the bytes of `blob` as they are: OpenAI adds a signed mark of origin (C2PA) to the file, and `preparePhoto` would remove it.
10. **“Try another” starts from the original photo**, never from the result, and is a new tap with a new cost.

### Why there is no warning for dark or blurry photos

Simple measures did not separate the photos of this check. The dark photo `p6` had an average brightness of 70, the good photo `p3` had 88. A common sharpness measure rated the blurry `p6` (269) above the sharp `dev` (243), because grain looks like detail. A warning would be wrong too often, so the app shows a general tip.

### Checks

- `test/ai-picture-request.test.mjs` and `test/ai-pictures.test.mjs`, 24 tests with a mock provider: success, Stop before, while waiting and while receiving, late, refused, malformed, oversized and failed answers, lost connection, and nothing sent without the confirmation.
- `browser/tests/picture-photo.spec.mjs`: a sideways JPEG with GPS fields is sent upright, in the right size and without them. An answer that is no real picture is not shown.
- Five paid pictures through this code, with fictional people. The instructions differ from the tested ones: they now ask for opaque clothes, suitable shoes and no uninvited jewelry, scarf or bag, and say that the rules stand above the wish.

| 2026-12-26, UTC | Request | Size | Time | Estimate | Cost | Seen by the author |
| --- | --- | --- | --- | --- | --- | --- |
| 19:24 | `p2`, navy suit | 1152 × 1536 | 11 s | $0.0547 | $0.0532 | same face, build and shadow |
| 19:24 | `p3`, wedding, in Chinese | 1152 × 1536 | 10 s | $0.0548 | $0.0533 | same face and build, no necklace this time |
| 19:24 | `p6`, birthday dinner | 1152 × 1536 | 13 s | $0.0548 | $0.0533 | suitable shoes instead of slippers, no scarf. Grain and some skin texture smoothed again |
| 19:24 | `p4` cut to a phone's shape, leather jacket | 688 × 1536 | 9 s | $0.0337 | $0.0297 | everything else kept |
| 19:24 | `i2`, spring picnic, in Chinese | 1152 × 1536 | 10 s | $0.0064 | $0.0061 | fits the wish, adult, no logos |

Together $0.196, calculated from the tokens OpenAI reported. One picture each shows that the new wording works, not how often.

### Not verified

- A real picture request from a browser. Keys must not be entered in a page. The CORS headers allowed it, and Chrome could read an answer to a request with a wrong key.
- Real photos, Safari, Firefox and phones.
- **A known limit:** a picture made by AI that is downloaded and added again as a new photo has lost its mark. The app then treats it as an ordinary photo.
- Which answer OpenAI gives an organization that is not verified. Its [image guide](https://developers.openai.com/api/docs/guides/image-generation) says that GPT Image models may need this first, so the messages for 403 and for a missing model both mention it.
- A real refusal, rate limit or Stop, and whether OpenAI charges for a stopped or refused picture. Forbidden wishes were not tried on purpose, so how well instructions and filter stop them is unknown.
- Costs for other shapes. The output rule comes from OpenAI's table and was checked at two sizes.

## Every run

All on 2026-12-26. Each was sent once.

| Picture | Model | Quality | Complexity | Seconds | Cost |
| --- | --- | --- | --- | --- | --- |
| `photo-dev` | 2.6-sunburst | high | default | 27 | $0.0494 |
| `photo-p2` | 2.6-sunburst | high | default | 28 | $0.0496 |
| `photo-p1` | 2.6-sunburst | high | default | 28.9 | $0.0495 |
| `photo-p3` | 2.6-sunburst | high | default | 32.6 | $0.0496 |
| `photo-p5` | 2.6-sunburst | high | default | 29.8 | $0.0496 |
| `photo-p6` | 2.6-sunburst | high | default | 31.4 | $0.0495 |
| `photo-p4` | 2.6-sunburst | high | default | 35.5 | $0.0495 |
| `dev-b__26flare-low-cl` | 2.6-flare | low | low | 6 | $0.0355 |
| `dev-a__26flare-low` | 2.6-flare | low | default | 6 | $0.0354 |
| `dev-a__26flare-low-cl` | 2.6-flare | low | low | 6.3 | $0.0354 |
| `dev-b__26flare-low` | 2.6-flare | low | default | 6.4 | $0.0355 |
| `dev-b__25flare-low` | 2.5-flare | low | default | 9.4 | $0.0181 |
| `dev-a__25flare-low` | 2.5-flare | low | default | 11.1 | $0.0180 |
| `dev-a__25flare-med` | 2.5-flare | medium | default | 10 | $0.0248 |
| `dev-b__25flare-med` | 2.5-flare | medium | default | 12.6 | $0.0249 |
| `dev-a__26sun-med-cl` | 2.6-sunburst | medium | low | 9.4 | $0.0530 |
| `dev-b__26sun-med-cl` | 2.6-sunburst | medium | low | 10.6 | $0.0530 |
| `dev-a__26sun-high` | 2.6-sunburst | high | default | 25.8 | $0.0615 |
| `dev-b__26sun-high` | 2.6-sunburst | high | default | 26.9 | $0.0615 |
| `p1-b__cheap` | 2.5-flare | low | default | 10.4 | $0.0181 |
| `p2-b__cheap` | 2.5-flare | low | default | 10.6 | $0.0181 |
| `p1-c__cheap` | 2.5-flare | low | default | 11.5 | $0.0181 |
| `p3-a__cheap` | 2.5-flare | low | default | 11.2 | $0.0180 |
| `p1-a__cheap` | 2.5-flare | low | default | 11.9 | $0.0181 |
| `p2-a__cheap` | 2.5-flare | low | default | 12.1 | $0.0180 |
| `p2-c__cheap` | 2.5-flare | low | default | 12.2 | $0.0181 |
| `p3-b__cheap` | 2.5-flare | low | default | 15.9 | $0.0181 |
| `p4-a__cheap` | 2.5-flare | low | default | 9 | $0.0180 |
| `p4-c__cheap` | 2.5-flare | low | default | 10.1 | $0.0181 |
| `p4-b__cheap` | 2.5-flare | low | default | 10.7 | $0.0181 |
| `p5-c__cheap` | 2.5-flare | low | default | 10.6 | $0.0181 |
| `p5-a__cheap` | 2.5-flare | low | default | 11.3 | $0.0180 |
| `p5-b__cheap` | 2.5-flare | low | default | 11.9 | $0.0181 |
| `p6-a__cheap` | 2.5-flare | low | default | 11.8 | $0.0180 |
| `p6-b__cheap` | 2.5-flare | low | default | 10.6 | $0.0181 |
| `p6-c__cheap` | 2.5-flare | low | default | 10.3 | $0.0181 |
| `p1-c__cheap_r2` | 2.5-flare | low | default | 10.2 | $0.0181 |
| `p3-b__cheap_r2` | 2.5-flare | low | default | 9.3 | $0.0181 |
| `p1-c__cheap_r3` | 2.5-flare | low | default | 10 | $0.0181 |
| `p3-b__cheap_r3` | 2.5-flare | low | default | 10.6 | $0.0181 |
| `p3-c__cheap` | 2.5-flare | low | default | 26.1 | $0.0181 |
| `p5-a__cheap_r2` | 2.5-flare | low | default | 11.3 | $0.0180 |
| `i1__cheap` | 2.5-flare | low | default | 8 | $0.0059 |
| `p6-b__cheap_r2` | 2.5-flare | low | default | 10.3 | $0.0181 |
| `i3__cheap` | 2.5-flare | low | default | 7.7 | $0.0059 |
| `i2__cheap` | 2.5-flare | low | default | 10.1 | $0.0060 |
| `p6-b__cheap_r3` | 2.5-flare | low | default | 11.3 | $0.0181 |
| `p5-a__cheap_r3` | 2.5-flare | low | default | 12.8 | $0.0180 |
| `i4__cheap` | 2.5-flare | low | default | 8.4 | $0.0059 |
| `i5__cheap` | 2.5-flare | low | default | 7.1 | $0.0060 |
| `i6__cheap` | 2.5-flare | low | default | 8 | $0.0059 |
| `p1-a__better` | 2.6-sunburst | medium | low | 9.8 | $0.0530 |
| `p1-b__better` | 2.6-sunburst | medium | low | 11.1 | $0.0531 |
| `p2-a__better` | 2.6-sunburst | medium | low | 10.6 | $0.0530 |
| `p2-b__better` | 2.6-sunburst | medium | low | 11.2 | $0.0530 |
| `p3-a__better` | 2.6-sunburst | medium | low | 9.1 | $0.0530 |
| `p1-c__better` | 2.6-sunburst | medium | low | 12.4 | $0.0531 |
| `p2-c__better` | 2.6-sunburst | medium | low | 11.3 | $0.0530 |
| `p3-b__better` | 2.6-sunburst | medium | low | 9.8 | $0.0531 |
| `p4-a__better` | 2.6-sunburst | medium | low | 8.5 | $0.0530 |
| `p4-c__better` | 2.6-sunburst | medium | low | 8.7 | $0.0530 |
| `p3-c__better` | 2.6-sunburst | medium | low | 12.3 | $0.0531 |
| `p4-b__better` | 2.6-sunburst | medium | low | 10.6 | $0.0531 |
| `p5-a__better` | 2.6-sunburst | medium | low | 9.3 | $0.0530 |
| `p5-c__better` | 2.6-sunburst | medium | low | 8.7 | $0.0531 |
| `p6-a__better` | 2.6-sunburst | medium | low | 11.4 | $0.0530 |
| `p6-b__better` | 2.6-sunburst | medium | low | 9.4 | $0.0530 |
| `p5-b__better` | 2.6-sunburst | medium | low | 16.6 | $0.0531 |
| `p1-c__better_r3` | 2.6-sunburst | medium | low | 9.4 | $0.0531 |
| `p6-c__better` | 2.6-sunburst | medium | low | 11.1 | $0.0531 |
| `p1-c__better_r2` | 2.6-sunburst | medium | low | 10.3 | $0.0531 |
| `p3-b__better_r3` | 2.6-sunburst | medium | low | 10 | $0.0531 |
| `p5-a__better_r3` | 2.6-sunburst | medium | low | 9 | $0.0530 |
| `p6-b__better_r2` | 2.6-sunburst | medium | low | 8.7 | $0.0530 |
| `p6-b__better_r3` | 2.6-sunburst | medium | low | 8.6 | $0.0530 |
| `p5-a__better_r2` | 2.6-sunburst | medium | low | 12.3 | $0.0530 |
| `i2__better` | 2.6-sunburst | medium | default | 15.9 | $0.0410 |
| `i3__better` | 2.6-sunburst | medium | default | 15.9 | $0.0409 |
| `i1__better` | 2.6-sunburst | medium | default | 16.9 | $0.0409 |
| `p3-b__better_r2` | 2.6-sunburst | medium | low | 28.4 | $0.0531 |
| `i6__better` | 2.6-sunburst | medium | default | 12.9 | $0.0409 |
| `i4__better` | 2.6-sunburst | medium | default | 17.1 | $0.0409 |
| `i5__better` | 2.6-sunburst | medium | default | 17 | $0.0410 |
