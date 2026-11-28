# Carrier art editor

A full-screen web editor for [Carrier](https://github.com/getcarrier/carrier) BBS art. It reads and writes every art format Carrier reads, the way Carrier reads it, and shows a screen as a caller sees it.

It is a static single-page app (Vite + TypeScript, no framework, no server). The only runtime dependency is the bundled Inter font.

## Run

```bash
npm install
npm run dev
```

Open the URL Vite prints (http://localhost:5173).

## Build and deploy

```bash
npm run build
```

`dist/` is self-contained: relative asset paths, fonts bundled, no third-party requests. Serve it as static files from any path or host, for example `editor.carrierbbs.com`. No server code and no rewrites are needed: the app has one page. Documents and settings are stored in the browser's local storage.

## Test

```bash
npm test
```

| Suite | What it checks |
|---|---|
| `tests/conformance.test.ts` | Every stock `.ans` of the `default` and `amber` themes, plus synthetic edge-case files, against Carrier's own output: decoded text, SAUCE read and write, the cell grid, views as `art:info` finds them, display codes filled and views blanked as `ArtPresenter` does, SGR in all five colour modes, `CanvasRenderer::html()`. Stock files round-trip through the editor (open, save) byte for byte, SAUCE included, and match `php carrier art:show --html`. |
| `tests/editor.test.ts` | Editing: box corners and joined strokes, undo/redo of cell and structural edits, insert mode, flips with mirrored glyphs, moving a selection, half-block fill, layers. |
| `tests/core.test.ts` | Templates against `tools/art/build.php` (the seven stock screens byte for byte), SAUCE, CP437, pipe codes, display-code fields, views, file names, saving every format, half blocks, box drawing, checks, preview emulation. |

The reference data in `tests/fixtures/reference/` comes from Carrier itself. To regenerate it from a Carrier checkout (default `../carrier`, read only):

```bash
node tools/make-fixtures.mjs
php tools/reference.php ../carrier
```

`tools/reference.php` loads Carrier through its autoloader and calls `ArtRepository::load()`, `Mci`, `ViewExtractor` and `CanvasRenderer` directly. It also runs `php carrier art:show --html` for each stock file.

### Check the running app

```bash
npm run build
npm run shots
```

This drives the built app in headless Chrome (Playwright with the installed Chrome) and writes screenshots to `screenshots/`. It opens and saves stock art (and compares the bytes), draws with each tool, pastes and flips, saves and reopens, uses every preview mode and both themes, inserts codes and views, adds a layer and lettering, imports an image, drops a file, and checks that autosave restores the document. It needs a Carrier checkout for the stock art (`CARRIER=/path/to/carrier`).

```bash
npm run review
```

Checks layout and input at 1440×900 and 1024×700 in both themes (fit zoom, scrolling, the side panel, the dark canvas edge, tool defaults, ellipse, mirror drawing, reference image, ANSI copy and paste) and touch on a 1024×768 tablet page (one finger draws, two fingers pan and pinch). Screenshots go to `screenshots/review/`; the script exits non-zero if a check fails.

## What it does

- **Formats.** `.ans .asc .nfo .diz` (CP437; immediate wrap), `.utf8ans .pipe .txt` (UTF-8, falling back to CP437; deferred wrap), with ANSI escapes and pipe codes `|00`–`|31` in any of them. SAUCE title, author, group, date, width, height, font, comments and the iCE flag. iCE colours or blink. Width variants (`main.c132.ans`) and random variants (`matrix2.ans`) are set in the File panel.
- **Saving.** CP437 files are written the way `tools/art/build.php` writes them (CTerm SGR, no CRLF after full rows). `.utf8ans` uses aixterm SGR, `.pipe` and `.txt` use pipe codes. Characters a CP437 file cannot hold (`→` is the end-of-file byte) are flagged and saved as the nearest character.
- **Carrier codes.** Insert display codes (inline, fixed field, centred field; `|$R` padding in UTF-8 files) and views (`%VM1`, `%HM1`, `%ET1`/`%ET2`, `%TL1`, with fill and focus colour) from the Codes panel. The canvas outlines each field and view, and the area a lightbar or list will use. The Check panel shows `art:info` output and problems: unknown codes, single-dot "fields", missing login fields, views on bright backgrounds, pipe sequences in the art, width tags that do not match SAUCE, art too tall for its views.
- **Drawing.** Type (insert or overwrite), F1–F10 character sets, CP437 glyph grid, brush (the current character, or joined single/double lines), half blocks, shade ramp, line, rectangle (single or double box, character, half blocks), ellipse (character or half blocks, outline or filled), flood fill (cells or half-block pixels), eyedropper, mirror drawing left–right and top–bottom (brush, half blocks, shade, fill), select/copy/cut/paste/move/flip/fill/erase/crop, insert and delete rows and columns, 16 + 16 colours, undo/redo, grid, layers, big lettering in the stock pixel font, image import to half blocks, a reference image to trace over (opacity, position, width; kept in project files, never in the art). Each tool remembers its own style. Shortcuts: Help → Keyboard shortcuts (Ctrl+/).
- **View.** Fit (Alt+0, the default) picks the largest zoom in whole device pixels at which an 80×25 screen fits, and follows the window; Ctrl+= Ctrl+- Ctrl+0 and Ctrl+wheel zoom by hand. The side panel hides with Alt+\ or its Hide control and remembers the choice; without a choice it hides below 1100 px. Two fingers pan and pinch on a tablet; one finger or a pen draws; the middle mouse button pans.
- **Clipboard.** Ctrl+C/X/V keep cells and colours inside the editor. Edit → Copy as ANSI text (Ctrl+Shift+C) and Copy as plain text put the selection on the system clipboard; pasting ANSI or pipe-coded text keeps its colours.
- **Templates.** Every screen the board draws: `connect matrix login newuser logon main doors doorbusy logoff` and the module headers `areas bulletins lastcallers mail oneliners settings sysinfo userlist voting whosonline`, in the `default` or `amber` palette.
- **Preview.** The document is saved, loaded, filled with sample values and drawn the way `ArtPresenter` does. Lightbars, login fields and the oneliner list are drawn as the board's modules draw them. The byte stream plays through a small terminal emulator in a chosen colour mode (16-colour bold, CTerm, terminal theme, VGA 256-colour, VGA 24-bit) and terminal palette, at full speed or an emulated baud rate.
- **Files.** Open by picker or drag and drop, save by download, Save project keeps layers (`.json`), export PNG and HTML, autosave to local storage.

## Credits

- Web437 IBM VGA 8×16 by VileR, from [The Ultimate Oldschool PC Font Pack](https://int10h.org/oldschool-pc-fonts/), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
- Inter by Rasmus Andersson, SIL Open Font License, via `@fontsource-variable/inter`.
- Templates follow Carrier's `tools/art/build.php`.
