import { useMemo, type ComponentProps } from 'react';
import { parse, SvgAst, type XmlAST } from 'react-native-svg';

const entities: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

function decodeDrawingText(node: XmlAST): XmlAST {
  node.children = node.children.map((child) =>
    typeof child === 'string'
      ? child.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => entities[entity]!)
      : decodeDrawingText(child),
  );
  return node;
}

// The native SVG parser keeps entities in text nodes. Decode after parsing so
// the user's text remains text, including literal angle brackets and ampersands.
export function parseDrawingSvg(xml: string) {
  return parse(xml, decodeDrawingText);
}

export function DrawingSvgPreview({
  xml,
  override,
  ...props
}: Omit<ComponentProps<typeof SvgAst>, 'ast'> & { xml: string }) {
  const ast = useMemo(() => parseDrawingSvg(xml), [xml]);
  return <SvgAst ast={ast} override={override ?? props} />;
}
