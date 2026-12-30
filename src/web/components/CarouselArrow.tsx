export default function CarouselArrow(props: {
  dir: 1 | -1;
  disabled: boolean;
  onActivate: () => void;
  label: string;
  reveal?: "hover" | "always";
}) {
  const hover = props.reveal !== "always";
  return (
    <button
      type="button"
      aria-label={props.label}
      aria-disabled={props.disabled ? "true" : false}
      class={`absolute top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-[rgba(15,20,25,0.75)] text-white transition-opacity duration-150 md:flex ${
        hover
          ? `opacity-0 group-hover:opacity-60 focus-visible:opacity-60 ${props.disabled ? "" : "hover:opacity-100"}`
          : `opacity-50 hover:opacity-100 focus-visible:opacity-100`
      } ${props.dir === -1 ? "left-2" : "right-2"} ${props.disabled ? "pointer-events-none" : ""}`}
      onClick={() => props.onActivate()}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        class="h-5 w-5"
      >
        <path d={props.dir === -1 ? "M14.5 18l-6-6 6-6" : "M9.5 6l6 6-6 6"} />
      </svg>
    </button>
  );
}
