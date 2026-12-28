import { BlockInfo, EditorView, layer, RectangleMarker } from '@codemirror/view';
import { EditorSelection } from '@codemirror/state';
import { almostEqual } from '../../common/utils';
import { getLineElement } from '../../modules/lines';

const rectPadding = 2.0;
const layerClass = 'cm-md-activeIndicator';

export interface ActiveLineRectInput {
  scrollerLeft: number;
  scrollerTop: number;
  scrollerScrollLeft: number;
  scrollerScrollTop: number;
  scrollerClientWidth: number;
  scrollerScrollWidth: number;
  contentLeft: number;
  contentWidth: number;
  lineWrapping: boolean;
  lineTop: number;
  lineHeight: number;
}

/**
 * Computes the active-line indicator rect in `.cm-scroller`'s scroll canvas coordinates
 * so left sidebars and horizontal scrolling never clip the start of the line highlight.
 */
export function computeActiveLineRect(input: ActiveLineRectInput): DOMRect {
  const left = Math.max(0, input.contentLeft - input.scrollerLeft + input.scrollerScrollLeft);
  const width = Math.max(
    input.contentWidth,
    input.scrollerClientWidth - left,
    input.lineWrapping ? 0 : input.scrollerScrollWidth - left,
  );
  const top = input.lineTop + input.scrollerScrollTop - input.scrollerTop;
  return new DOMRect(left, top, width, input.lineHeight);
}

/**
 * Line level indentations make the background of active lines partially drawn,
 * use this home-made version to have full-width indicators.
 *
 * It just finds all active lines and creates wider layers to "replace" them.
 */
export const lineIndicatorLayer = layer({
  class: 'cm-md-activeLine',
  above: false,
  markers: editor => {
    if (window.config.readOnlyMode) {
      return [];
    }

    const lineBlocks: BlockInfo[] = [];
    const ranges = editor.state.selection.ranges;

    // Find out all lines, skip overlapping ranges
    let lastBlockPos = -1;
    for (const range of ranges) {
      const lineBlock = editor.lineBlockAt(range.head);
      if (lineBlock.from > lastBlockPos) {
        lineBlocks.push(lineBlock);
        lastBlockPos = lineBlock.from;
      }
    }

    return lineBlocks.map(lineBlock => new Layer(editor, lineBlock));
  },
  update: update => {
    return update.selectionSet || update.docChanged || update.viewportChanged || update.geometryChanged;
  },
});

class Layer extends RectangleMarker {
  // Used for object equality
  private readonly rect: DOMRect;

  constructor(editor: EditorView, lineBlock: BlockInfo) {
    const scroller = editor.scrollDOM;
    const scrollerRect = scroller.getBoundingClientRect();
    const contentRect = editor.contentDOM.getBoundingClientRect();
    const lineRect = getLineElement(lineBlock.from)?.getBoundingClientRect();

    // The rect is wider than lineRect, it fills the entire contentDOM inside `.cm-scroller`
    const rectToDraw = (() => {
      // Rely on the actual line element for precise calculation
      if (lineRect !== undefined) {
        return computeActiveLineRect({
          scrollerLeft: scrollerRect.left,
          scrollerTop: scrollerRect.top,
          scrollerScrollLeft: scroller.scrollLeft,
          scrollerScrollTop: scroller.scrollTop,
          scrollerClientWidth: scroller.clientWidth,
          scrollerScrollWidth: scroller.scrollWidth,
          contentLeft: contentRect.left,
          contentWidth: contentRect.width,
          lineWrapping: window.config.lineWrapping,
          lineTop: lineRect.top,
          lineHeight: lineRect.height,
        });
      }

      // Only reached when the line isn't rendered, forRange hit-tests the DOM and is expensive
      const range = EditorSelection.range(lineBlock.from, lineBlock.to);
      const rects = RectangleMarker.forRange(editor, 'cm-md-rectMerger', range);
      if (rects.length === 0) {
        // Invalid RectangleMarker length, might be scrolling
        return new DOMRect(0, 0, 0, 0);
      }

      // The rect that is slightly taller than the caret, centered vertically
      const top = rects.reduce((acc, cur) => Math.min(acc, cur.top), 1e9);
      const height = rects.reduce((acc, cur) => Math.max(acc, cur.top + cur.height), -1e9) - top;
      const computed = computeActiveLineRect({
        scrollerLeft: scrollerRect.left,
        scrollerTop: scrollerRect.top,
        scrollerScrollLeft: scroller.scrollLeft,
        scrollerScrollTop: scroller.scrollTop,
        scrollerClientWidth: scroller.clientWidth,
        scrollerScrollWidth: scroller.scrollWidth,
        contentLeft: contentRect.left,
        contentWidth: contentRect.width,
        lineWrapping: window.config.lineWrapping,
        lineTop: scrollerRect.top + top - scroller.scrollTop - rectPadding,
        lineHeight: height + rectPadding * 2,
      });
      return new DOMRect(computed.left, top - rectPadding, computed.width, height + rectPadding * 2);
    })();

    super(layerClass, rectToDraw.left, rectToDraw.top, rectToDraw.width, rectToDraw.height);
    this.rect = rectToDraw;
  }

  eq(other: Layer): boolean {
    return almostEqual(this.rect.x, other.rect.x) &&
    almostEqual(this.rect.y, other.rect.y) &&
    almostEqual(this.rect.width, other.rect.width) &&
    almostEqual(this.rect.height, other.rect.height);
  }
}
