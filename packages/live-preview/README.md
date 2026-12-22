# zipreader Live Preview

An editor extension for VS Code and VSCodium. It shows a draft ZIP beside the editor in the zipreader renderer.

- The preview reads the editor buffer and updates as you type.
- Only the blocks that changed are replaced.
- The preview scrolls with the editor.
- The extension serves the static build itself on a free port of `127.0.0.1`.
- A rendered diff compares the editor text with a commit, in a unified or a split layout.

## Build and install

```sh
pnpm build
cd packages/live-preview
pnpm package
codium --install-extension zipreader-live-preview.vsix
```

`pnpm build` in the repository root writes the static site to `out/`. `pnpm package` compiles the TypeScript sources to `dist/` and copies the preview route of that build into the extension.

## Use

Open a draft `.md` or `.rst` file and run one of these commands.

| Command | Result |
| --- | --- |
| `zipreader Live Preview: Open Beside` | The rendered draft |
| `zipreader Live Preview: Rendered Diff, Unified` | Old and new blocks in one column |
| `zipreader Live Preview: Rendered Diff, Split` | The old document on the left and the new one on the right |
| `zipreader Live Preview: Compare With a Commit` | Sets the commit, branch or tag of the old side |

The buttons at the top right of the preview change the mode.

The diff reads the old text with `git show`. It compares the rendered blocks, then the words inside each changed block. A file that the commit does not contain shows as added.

## Settings

| Setting | Default | Use |
| --- | --- | --- |
| `zipreaderLivePreview.site` | empty | Folder of a static zipreader build that replaces the one inside the extension |
| `zipreaderLivePreview.delay` | `250` | Milliseconds between the last key and the update |
| `zipreaderLivePreview.base` | `HEAD` | Commit, branch or tag of the old side of the diff |
