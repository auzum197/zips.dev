# zipreader Live Preview

An editor extension for VS Code and VSCodium. It shows a draft ZIP beside the editor in the zipreader renderer.

- The preview reads the editor buffer and updates as you type.
- Only the blocks that changed are replaced.
- The preview scrolls with the editor.
- The extension serves the static build itself on a free port of `127.0.0.1`.

## Build and install

```sh
pnpm build
cd packages/live-preview
pnpm package
codium --install-extension zipreader-live-preview.vsix
```

`pnpm build` in the repository root writes the static site to `out/`. `pnpm package` compiles the TypeScript sources to `dist/` and copies the preview route of that build into the extension.

## Use

Open a draft `.md` or `.rst` file and run `zipreader Live Preview: Open Beside`.

## Settings

| Setting | Default | Use |
| --- | --- | --- |
| `zipreaderLivePreview.site` | empty | Folder of a static zipreader build that replaces the one inside the extension |
| `zipreaderLivePreview.delay` | `250` | Milliseconds between the last key and the update |
