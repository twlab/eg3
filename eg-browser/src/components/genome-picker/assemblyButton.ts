// Native disabled drops keyboard focus while the assembly loads. Keep the
// button in place, block repeated activation and allow Tab to move away.
export function assemblyButton(opening: boolean, open: () => void) {
  return {
    type: "button" as const,
    "aria-busy": opening,
    "aria-disabled": opening,
    onClick: opening ? undefined : open,
  };
}
