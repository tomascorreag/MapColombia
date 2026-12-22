// Focus handling for the `aria-modal` dialogs (Welcome, Credits, EventStory):
// focus moves into the dialog on open, Tab cycles inside it, and closing hands
// focus back to whatever opened it. Without this the markup claimed a modal
// while the keyboard stayed on the map controls behind the scrim. Not a native
// <dialog>: its top layer would sit above the loading veil.

const FOCUSABLE = 'button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

export function modal(node: HTMLElement) {
  const opener = document.activeElement as HTMLElement | null;
  node.style.outline = 'none'; // the card is a focus landing spot, not a control
  node.focus({ preventScroll: true });

  // on window, not the node: after a click on the scrim focus is on <body>
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (items.length === 0) {
      e.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const at = document.activeElement;
    const inside = at !== node && node.contains(at);
    if (e.shiftKey ? !inside || at === first : !inside || at === last) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  };
  window.addEventListener('keydown', onKey);
  return {
    destroy() {
      window.removeEventListener('keydown', onKey);
      if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    },
  };
}
