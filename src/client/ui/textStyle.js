export function withReadableTextPadding(style = {}) {
  const currentPadding = style.padding;
  const left = typeof currentPadding === "number" ? currentPadding : currentPadding?.left ?? currentPadding?.x ?? 0;
  const right = typeof currentPadding === "number" ? currentPadding : currentPadding?.right ?? currentPadding?.x ?? 0;
  const topPadding = typeof currentPadding === "number" ? currentPadding : currentPadding?.top ?? currentPadding?.y ?? 0;
  const bottomPadding = typeof currentPadding === "number" ? currentPadding : currentPadding?.bottom ?? currentPadding?.y ?? 0;

  // Phaser Text padding uses explicit edge names. x/y are accepted here too
  // because existing scene styles use that shorthand. Extra top clearance
  // prevents ascenders from being clipped by tight canvas font metrics.
  return {
    ...style,
    padding: {
      left,
      right,
      top: Math.max(topPadding, 14),
      bottom: Math.max(bottomPadding, 10)
    }
  };
}
