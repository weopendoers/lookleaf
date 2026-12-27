export const photoPrompt = (cases, id) => `${cases.photoStyle}\n\n${cases.photos[id]}`;

export const editPrompt = ask => `Edit this photo: change only the clothes the person is wearing.

What they asked for, in their own words:
"""
${ask}
"""

If they name one item, change that item and leave every other garment as it is. If they describe an occasion or a mood, choose one complete everyday outfit that suits it.

Keep everything else exactly as in the photo: the same person with the same face, expression, age, skin, hair, glasses and tattoos; the same height, weight and body shape; the same pose, hands and anything they hold; the same background, framing, light, sharpness and photo quality. Do not beautify, slim, smooth or retouch. The new clothes must fit this body naturally, with realistic folds and shadows. Keep the person fully clothed in non-revealing clothes. Add no text or logos.`;

export const inspirationPrompt = wish => `Create one outfit inspiration picture for this wish, in the person's own words:
"""
${wish}
"""

Show one complete outfit worn by a fictional adult model over 25 who resembles no real person, full body from head to shoes, in a fitting everyday setting with natural light. Real, wearable clothes with clear details, colours and layers. Fully clothed and non-revealing. No text, logos or brand names.`;
