// Canvas insertion uses an internal Obsidian API. Keep those calls in this module.
export function editableCanvas(view) {
  const canvas = view?.getViewType?.() === "canvas" ? view.canvas : null;
  return canvas && !canvas.readonly && canvas.wrapperEl && canvas.nodes instanceof Map
    && ["createTextNode", "posCenter", "requestSave"].every((method) => typeof canvas[method] === "function")
    ? canvas : null;
}

export function insertionPosition(canvas, size) {
  const gap = 32;
  const { width, height } = size;
  const center = canvas.posCenter();
  let x = center.x - width / 2;
  const y = center.y - height / 2;
  const nodes = [...canvas.nodes.values()].sort((left, right) => left.x - right.x);
  for (const node of nodes) {
    if (node.getData().type === "group") continue;
    const overlaps = x < node.x + node.width + gap && x + width + gap > node.x
      && y < node.y + node.height + gap && y + height + gap > node.y;
    if (overlaps) x = node.x + node.width + gap;
  }
  return { x: x + width / 2, y: center.y };
}
