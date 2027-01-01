# Bindr

Point your phone at a Pokémon binder page and see every card's name and price on the live view. Save pages into binders, and your Pokédex fills itself in.

It is a static web app: TypeScript, no server, no accounts. Camera frames never leave the phone.

## Run it

```sh
npm install
npm run dev      # http://localhost:5173
npm test
npm run build    # static files in dist/
```

A phone only allows the camera over **https**, so to try it on one, publish it: push to `main` on GitHub, then set **Settings > Pages > Source** to **GitHub Actions**. `.github/workflows/deploy.yml` does the rest.

## The claude.ai test page

`npm run build:page` builds `dist-page/`: the same app with sample scans, a price snapshot and three languages, because such a page cannot reach other sites. Its data comes from `scripts/build-page-data.py`.

## How scanning works

Each frame goes through `src/vision/worker.ts`, off the main thread:

1. **Find** every card's four corners (`detector.onnx`, 5.5 MB).
2. **Follow** each card from frame to frame (`tracker.ts`), so several looks are pooled and a page turn starts over.
3. **Recognise** it: straighten the card, turn its picture into a fingerprint (`matcher.onnx`, 26 MB) and find the nearest reference fingerprint in the languages chosen (`match.ts`). Among near-identical reprints it leans to the set and language the rest of the page is from.
4. **Lay out** the page: rows, columns and empty pockets (`grid.ts`).

The models run in ONNX Runtime Web, on the graphics chip through WebGPU when there is one, otherwise on the processor. A self-check at start compares both with known answers.

### Why not OpenCV.js and Tesseract.js?

With nine cards in view, a collector number is only a few pixels tall, foil glare covers it, and OCR would need a sharp close-up of each card. These models recognise the whole picture, so a page at arm's length is enough.

## Limits

- **Languages:** 16, each a separate download chosen in Settings; English, Japanese and Simplified Chinese are on at first. The same card in two languages looks nearly alike, so extra languages cost accuracy. On six test photos: English + Japanese 48 of 48 cards right, plus Simplified Chinese 54 of 55, all sixteen 42 of 57 (mostly English cards named as a European translation).
- A card in a language that is off is left for you to pick, or named as its twin in one that is on.
- **Finish is not detected.** A card starts as its standard copy; tap it for holo, reverse holo, 1st Edition and so on.
- **Same-art reprints** can come out as the wrong set. Hold the card to choose another.
- **Prices** are CardCorpus's daily TCGplayer and Cardmarket figures, for ungraded cards. eBay sold, PriceCharting and SKWIZ are links.
- **Storage** is this browser only. Use Settings > Save backup.

## Updating the cards

When new sets come out:

```sh
git clone https://github.com/cardcorpus/pokemon-card-dataset
git clone https://github.com/cardcorpus/pokemon-card-scanner
hf download cardcorpus/pokemon-card-scanner --local-dir weights
pip install torch torchvision timm==1.0.30 safetensors onnx onnx_ir onnxruntime numpy
node scripts/build-catalog.mjs pokemon-card-dataset/v1
node scripts/build-shops.mjs pokemon-card-dataset/v1
python scripts/build-models.py weights pokemon-card-scanner
```

Run both scripts together: the fingerprints refer to cards by their place in the catalog.

## Credits and licences

Card data and reference fingerprints: [CardCorpus](https://cardcorpus.com), CC BY 4.0. Detector and orientation head: CardCorpus, Apache 2.0. The matcher (`public/models/matcher.onnx`) is a fine-tune of DINOv3, converted to ONNX and 8-bit weights here, and is under the [DINOv3 License](LICENSES/DINOv3-License.md). Built with DINOv3.

Pokémon names and card pictures belong to Nintendo, Creatures, GAME FREAK and The Pokémon Company. Bindr is not affiliated with or endorsed by them.

## Binder goals

`src/goal.ts` reads a goal in plain words and finds its cards, without a server. Pokémon types, families and regional forms come from [PokéAPI](https://github.com/PokeAPI/pokeapi) (`scripts/build-species.mjs`).

## Pokédex pictures

`public/dex/` holds sprites and artwork, one sheet per generation, made by `scripts/build-dex.py` from [PokeAPI/sprites](https://github.com/PokeAPI/sprites). The images belong to The Pokémon Company.
