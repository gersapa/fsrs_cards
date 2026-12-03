---
title: "Pronunciation"
summary: "Install a local voice once, enable the helper per profile, add custom word pronunciations, and speak words or selections in Review without a network request."
status: "Active"
date: "2026-12-02"
---

# Pronunciation

The **Pronunciation Helper** speaks card text in **Review** with a local text-to-speech
voice. It runs on this device, keeps its settings in the active profile, and makes no
network request while it speaks. This page covers setup, use, and troubleshooting; the
feature itself is summarised in [Settings](settings.md) and [Review](review.md).

## Install a voice

The app ships without a voice. Install the pinned English voice once from a source
checkout:

```powershell
python scripts/download_pronunciation_voice.py --list
python scripts/download_pronunciation_voice.py --accept-license
```

The script downloads the LibriTTS-R medium voice (about 93 MB), verifies the archive's
SHA-256, checks that the model files are present, and writes a `voice.json` manifest with
the voice's licence and attribution. Use `--force` to replace an existing copy. The voice
model is CC BY 4.0; Piper and its espeak-ng bridge carry their own licences, recorded in
the manifest and printed by the script.

By default the voice is installed where the desktop app reads it:

- **Windows:** `%LOCALAPPDATA%\app.fsrscards.workbench\models\pronunciation`
- **macOS:** `~/Library/Application Support/app.fsrscards.workbench/models/pronunciation`
- **Linux:** `$XDG_DATA_HOME/app.fsrscards.workbench/models/pronunciation` (or
  `~/.local/share/...`)

For a dev stack started with `pnpm dev:stack` or `pnpm api:dev`, the backend is run from
`apps/api`, so install into the repository's `apps/api/data/models/pronunciation` folder:

```powershell
python scripts/download_pronunciation_voice.py --accept-license `
  --dest "D:\_Projects\fsrs_cards\apps\api\data\models\pronunciation"
```

Any backend can be pointed at another models folder by setting
`FSRS_PRONUNCIATION_MODEL_DIR` to the folder that contains the voice folders (for the
desktop app, the shell sets this automatically).

A voice folder contains `voice.json`, one `*.onnx` model, its `*.onnx.json` config,
`tokens.txt`, and an `espeak-ng-data/` folder. Do not rename the folder or split its files;
the folder name is the voice id the backend uses, and Settings shows the display name from
`voice.json`. Restart the app if the voice was installed while it was running and does not
appear; otherwise reopening Settings is enough.

## Enable it

Open **Settings → Study → Pronunciation**:

- **Enable the Pronunciation Helper in Review** turns the gestures and menu item on or
  off for this profile.
- **Language** filters the installed voices by their declared language.
- **Voice** chooses among the installed voices for that language.
- **Speed** sets playback from 0.5× to 2.0× and applies while speaking.
- **Pause before playback (ms)** waits this many milliseconds after the gesture before
  audio starts, from 0 to 5000. Zero plays as soon as the audio is ready; a longer gap is
  counted from the double-click or **Pronounce** command, not from the end of synthesis.
- **Test pronunciation** speaks “myocardial infarction” with the selected voice, after any
  configured pause.

The section shows whether a voice is installed. The choices are saved as soon as they
change, stay with the active profile, and never reach the backend settings contract.

## Use it in Review

With the helper enabled:

- **Ctrl/Cmd + double-click** a word on the card to hear that word.
- **Select text**, right-click inside the selection, and choose **Pronounce** to hear the
  phrase. The selection must stay inside one card side (front or back) and is limited to
  500 characters; a longer selection shows a hint instead of speaking a cut-off phrase.
- Right-clicking without a selection keeps the normal menu.

Links, rating buttons, typed-answer fields, multiple-choice controls, media players, and
editable fields keep their native behaviour. While the helper is enabled, **Ctrl/Cmd-click
on a link is held back** so the double-click can be recognized; use a plain click to open
the link.

**Escape** stops playback in the pane that started it, and showing that pane's next card
stops it automatically. Starting a new pronunciation stops the previous one. The first word after the app starts can take a
few seconds while the local model loads; the backend starts that load in the background
when Review or Settings asks for the voice list. A word you have already heard plays from
the local cache. When **Pause before playback** is set, the pause is measured from the
gesture; if synthesis itself takes longer, audio starts as soon as it is ready.

Review panes share one audio output but own the speech they start. Changing the card in the
pane that started a word or closing that pane stops only that pane's audio, and another
pane's card change or Escape does not interrupt it. Turning the helper off stops all
pronunciation. A new pronunciation in any pane takes over, because only one voice can play
at a time. The Settings test follows the same rule, so closing Settings stops only its test
playback.

## Custom words

Some words are not in the voice's phonemizer dictionary, or its guess is wrong.
**Settings → Study → Pronunciation → Custom words** lets you supply the IPA for
those terms. It is a small personal list, not a dictionary package.

1. Enter the **Word** or short phrase and the **IPA** to speak.
2. Choose **Suggest spacing** to see where the app would separate stressed
   syllables. The field is replaced with that form, and you can edit it.
3. Choose **Save word**. The entry appears in the list with **Play** and
   **Remove** buttons and is used by every profile on this device. **Play**
   speaks the saved word with the selected voice and pre-playback pause.

If the IPA has no spaces when you save, the app adds them before stressed
syllables. For example, it turns `ˈθaɪəˌzaɪd` into `ˈθaɪə zˌaɪd` and
`ˌhaɪpɒkˈsiːmiə` into `ˌhaɪpɒk ˈsiːmiə`. If you have already placed spaces, they
are kept.

The list is the file `custom-words.txt` beside the voice folders:

```text
# word<TAB>IPA
thiazide	ˈθaɪə zˌaɪd
hypoxemia	ˌhaɪpɒk ˈsiːmiə
```

You can edit it in any text editor; the app picks up the change the next time
it speaks. A line may also use `word = IPA`. A term matches whole words and
phrases, ignoring case. Add `thiazides` separately if the card uses the plural;
the file does not generate inflections. There is one pronunciation per spelling,
so homographs cannot depend on context. The file is shared by the profiles in a
desktop installation and is not part of the library backup.

## Storage and privacy

Speech is generated entirely on this device; card text is not sent to a speech service.
Generated WAV files are cached per profile under `cache/pronunciation/<user>/<voice>/`,
capped best-effort at about 25 MB and 400 files, and pruned oldest first. The cache is not
included in backups or exports and is removed with the profile. Removing the voice folder
disables the feature and clears the voices from Settings after the next refresh. The helper
never changes cards, notes, review history, or scheduling.

## Troubleshooting

- **“No pronunciation voice is installed.”** The models folder is empty or in the wrong
  place. Check the paths above, run the download script, and reopen Settings.
- **The Pronounce item is disabled.** The helper is off, no voice is installed for the
  chosen language, or the backend cannot reach the local runtime. The item's tooltip and
  the Settings section state which.
- **No sound, or “Click again to allow audio playback.”** The webview refused the first
  programmatic playback. Click the word or **Test pronunciation** again; after one user
  gesture playback is allowed.
- **Words play slowly the first time.** The model is loading. Subsequent words and repeats
  are faster, and repeats hit the cache.
- **A dev stack cannot find a voice.** Install into
  `apps/api/data/models/pronunciation` or set `FSRS_PRONUNCIATION_MODEL_DIR` before
  starting the backend.

## Limits

Text-to-speech is not a pronunciation dictionary: abbreviations, Latin forms, and
homographs can be stressed incorrectly. **Custom words** is an IPA override for the terms
you choose, not a complete phonetic dictionary. This slice ships English and Review only;
Browse previews, Quick Search, the note editor, additional languages, and a per-selection
language choice are follow-ups.
