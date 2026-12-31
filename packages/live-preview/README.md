# zipreader Live Preview

An editor extension for VS Code and VSCodium. It shows a draft ZIP beside the editor in the zipreader renderer.

- The preview reads the editor buffer and updates as you type.
- Only the blocks that changed are replaced.
- The preview scrolls with the editor.
- The extension serves the static build itself on a free port of `127.0.0.1`.
- Text selection, copy, right-click actions and in-preview find work inside the rendered page.
- A rendered diff appears when viewing a diff editor or a tracked file that differs from the base commit.

## Build and install

```sh
pnpm build
cd packages/live-preview
pnpm package
codium --install-extension zipreader-live-preview.vsix
```

`pnpm build` in the repository root writes the static site to `out/`. `pnpm package` compiles the TypeScript sources to `dist/` and copies the preview route of that build into the extension.

## Use

Open a draft `.md` or `.rst` file or diff and run one of these commands.

| Command | Result |
| --- | --- |
| `zipreader Live Preview: Open Beside` | The rendered draft, or the unified diff when opened from a diff editor |
| `zipreader Live Preview: Open in Browser` | Opens the live preview in the default browser on `127.0.0.1` |
| `zipreader Live Preview: Rendered Diff, Unified` | Old and new blocks in one column |
| `zipreader Live Preview: Rendered Diff, Split` | The old document on the left and the new one on the right |
| `zipreader Live Preview: Compare With a Commit` | Sets the commit, branch or tag of the old side |
| `zipreader Live Preview: Find` | Opens search inside the preview (`Ctrl+F` or `Cmd+F`) |

The diff controls and commands appear only when the active view is a diff editor or a file with changes relative to the base commit.

Right-click in the preview to copy selected text, copy or open a link, select all text or open find.

The diff reads the left side of a diff editor directly, or reads the base commit with `git show`. It compares the rendered blocks, then the words inside each changed block.

## Settings

| Setting | Default | Use |
| --- | --- | --- |
| `zipreaderLivePreview.site` | empty | Folder of a static zipreader build that replaces the one inside the extension |
| `zipreaderLivePreview.delay` | `250` | Milliseconds between the last key and the update |
| `zipreaderLivePreview.base` | `HEAD` | Commit, branch or tag of the old side of the diff |
| `zipreaderLivePreview.port` | `0` | Local TCP port on `127.0.0.1`, where `0` picks a free port |
