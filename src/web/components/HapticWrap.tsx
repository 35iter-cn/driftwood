import type { ParentProps } from "solid-js";

// iOS exposes the Taptic Engine only through native switch controls, and since
// iOS 26.5 only through a trusted tap landing on the switch or its label. A
// label with display:contents keeps layout untouched while every real tap on
// the wrapped media toggles the hidden switch, so the system tick fires. On
// platforms with navigator.vibrate the same taps call hapticTick() instead.
export default function HapticWrap(props: ParentProps) {
  return (
    <label class="contents">
      <input
        type="checkbox"
        {...{ switch: true }}
        class="hidden"
        tabindex={-1}
        aria-hidden="true"
      />
      {props.children}
    </label>
  );
}
