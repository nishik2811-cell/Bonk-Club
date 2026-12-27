// Opens a pop-up with the focus on the pop-up itself. Left alone, a browser focuses its first button, and an iPhone then draws the keyboard ring around it.
export function openBox(box: HTMLDialogElement | null) {
  if (!box) return;
  if (!box.open) box.showModal();
  box.tabIndex = -1; box.focus();
}
