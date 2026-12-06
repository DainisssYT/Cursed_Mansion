export function withReadableTextPadding(style = {}) {
  const currentPadding = style.padding;
  const horizontal = typeof currentPadding === "number"
    ? currentPadding
    : currentPadding?.x ?? 0;
  const vertical = typeof currentPadding === "number"
    ? currentPadding
    : currentPadding?.y ?? 0;

  // Phaser's text canvas can clip glyph ascenders when measured font metrics
  // are tighter than the actual rendered glyphs.
  return {
    ...style,
    padding: {
      x: horizontal,
      y: Math.max(vertical, 10)
    }
  };
}
