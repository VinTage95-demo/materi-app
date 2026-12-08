# Design QA

final result: passed

## Reference

- `C:/Users/Admin/AppData/Local/Temp/codex-clipboard-f834f8c5-8ed1-4b90-b2d6-33949c5f4c77.png`
- `C:/Users/Admin/AppData/Local/Temp/codex-clipboard-743b2fe6-2644-4190-8847-d676f3c1e967.png`
- `C:/Users/Admin/AppData/Local/Temp/codex-clipboard-9e3930bd-5999-4cab-811e-9a46756e2efd.png`

## Prototype Capture

- `C:/Users/Admin/OneDrive/Documents/MAT/output/timat-ui-check.png`
- `C:/Users/Admin/OneDrive/Documents/MAT/output/timat-template-check.png`
- `C:/Users/Admin/OneDrive/Documents/MAT/output/timat-comments-check.png`
- `C:/Users/Admin/OneDrive/Documents/MAT/output/timat-fix-polish-check.png`
- `C:/Users/Admin/OneDrive/Documents/MAT/output/timat-fix-cloud-check.png`

## Checks

- Ti-Note-like shell: passed. Top bar, left module rail, project tree, main board, right inspector, and bottom bar are present.
- Ti-MAT-specific workflow: passed. Projects, required three-source import, Tracking, Specifications/OCR, Mapping, MAT Preview, Fix Notes, QC Double, Exports, and Settings modules are visible.
- Mapping board: passed. Source nodes connect visually toward required MAT fields, with readiness status and export controls.
- Runtime render: passed after fixing `Map` icon shadowing the global `Map` constructor.
- Layout at 1440 x 900: passed. No blank screen; topbar actions remain on one row; text remains readable. The mapping canvas intentionally scrolls horizontally for dense node content, matching the Ti-Note reference behavior.
- Interaction polish checkpoint: passed. Topbar actions, project selector, project tree source nodes, material group filters, Overview flow steps, Auto map, CSV/QC export, Fix creation, and bottom utility buttons now have visible behavior or navigation.
- Friendly feedback: passed. A persistent action feedback bar confirms user actions without blocking the workflow.
- Browser/app identity: passed. `index.html` title is `Ti-MAT - Hồ sơ đệ trình vật liệu`; favicon `/timat-icon.svg` returns 200; in-app brand mark displays `MAT`.
- Ti-Note behavior template checkpoint: passed. The rail follows workflow order, Library/Knowledge/Trash are present, Preview/Fix/QC remain accessible by actions or flow rather than crowding the rail, and the main board stays the primary working stage.
- Publish mode checkpoint: passed. Mutation controls are conditionally hidden and a read-only strip gives users a clear way back to Edit.
- Feedback loop checkpoint: passed. Fix mode can create viewport-relative pins on the stage, and unresolved count is shown on the Fix button.
- Import safety checkpoint: passed at UI level. Import cards now create a preview report before Apply updates the source metadata.
- Comment/Fix checkpoint: passed. Comments opens as a route-capable utility screen, supports current/all scopes, shows unresolved count, and can promote a comment into a Fix note.
- Fix polish checkpoint: passed. Protected zones prevent pinning on headings/cards/comments/Fix notes, pins are smaller, Fix mode has a guide strip, and Fix notes have direct Done/Delete actions.
- Fix cloud checkpoint: passed at build/render level. Fix mode now uses a capture layer for drag-to-cloud annotation, inline note drafting, target context capture, and action suggestions for data processing.
- Simplified Fix checkpoint: passed at build level. Fix now focuses on Khoanh mây, comment entry, and simple statuses; Claude handoff is a separate Markdown file.

## Notes

- This QA validates the current desktop-first checkpoint. Mobile layout has responsive fallbacks but has not been visually tuned to the same level.
